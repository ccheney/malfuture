/**
 * Campaign Localization, Accessible Transcripts, Missing-Audio Recovery,
 * Offline Reading, Editorial/Spoiler Guards, and Layout Stress Helpers (#409).
 *
 * Bridges all 8 localized `campaign.json` catalogs with:
 * - `#348` `CampaignVoiceController` & `voiceCatalog` (speaker identity,
 *   interrupted-bark timing, silent mode, per-locale asset resolution & fallback)
 * - `#343` `CampaignBroadcastPlayer` & `scripts` (opening film + 3 public broadcasts,
 *   reduced-motion static framing, offline transcript export)
 * - `#332` `knowledgeGate` (blocked/unwitnessed clue suppression in localized captions)
 * - `#344` civilian archive catalog & reader (offline reading + author-note guard)
 * - `#403` Last Lift road choices, 10 outcomes, and 5 personal endings
 *
 * Pure browser-safe module: zero DOM, storage, fs, net, or external dependencies.
 */

import {
  CAMPAIGN_VOICE_LINES,
  VOICE_CAST_BY_SPEAKER_ID,
  VOICE_LINE_BY_ID,
  VOICE_MEDIUM_FILTER_PRESETS,
  resolveCampaignVoiceLocaleAsset,
  resolveCampaignVoiceUrl,
  type TimedTranscriptCue,
  type VoiceMedium,
} from '../engine/campaign/voiceCatalog.js';
import type { SilentVoiceFeedItem } from '../engine/campaign/voiceController.js';
import {
  CIVILIAN_ARCHIVE_COLLECTION_BY_ID,
  CIVILIAN_ARCHIVE_INVESTIGATION_BY_ID,
  CIVILIAN_ARCHIVE_ITEMS,
} from '../game/campaign/archive/catalog.js';
import { findAuthorNoteLeaks } from '../game/campaign/archive/reader.js';
import type {
  ArchiveCollectionId,
  ArchiveInvestigationId,
  ArchiveReaderView,
  ArchiveRecoveryReason,
  ProjectedArchiveEntry,
} from '../game/campaign/archive/types.js';
import {
  buildBroadcastTranscript,
  buildSubtitleCueForBeat,
  formatBroadcastTimestamp,
} from '../game/campaign/broadcasts/player.js';
import { resolveBroadcastScript } from '../game/campaign/broadcasts/scripts.js';
import type { BroadcastBriefingRecord, ResolvedBroadcastScript } from '../game/campaign/broadcasts/types.js';
import { CAMPAIGN_CATALOG, getCampaignMission } from '../game/campaign/catalog.js';
import { CAMPAIGN_ENDING } from '../game/campaign/ending.js';
import {
  buildEpilogueStages,
  buildRoadLiftSpec,
  resolveLastLiftCarryover,
  resolveLastLiftOutcome,
} from '../game/campaign/finale/lastLiftDelivery.js';
import {
  projectCampaignCaptionObservation,
  type CampaignGatedCaption,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
} from '../game/campaign/knowledgeGate.js';
import { CAMPAIGN_BROADCAST_ORDER, CAMPAIGN_COMMAND_ORDER } from '../game/campaign/types.js';
import { formatDurationClock, interpolateMessage, t } from './format.js';
import {
  BCP47_SPEECH_LANG,
  DEFAULT_LOCALE,
  LOCALE_NATIVE_NAMES,
  SUPPORTED_LOCALES,
  type MessageCatalog,
  type SupportedLocale,
  type TranslationParams,
} from './types.js';

// ---------------------------------------------------------------------------
// Localized Lookup Helpers
// ---------------------------------------------------------------------------

export function resolveCampaignMessage(
  key: string,
  catalog?: MessageCatalog,
  params?: TranslationParams,
  fallback?: string
): string {
  if (catalog && Object.prototype.hasOwnProperty.call(catalog, key)) {
    return interpolateMessage(catalog[key], params);
  }
  return t(key, params, fallback ?? key);
}

export function getLocalizedCampaignSpeaker(speakerId: string, catalog?: MessageCatalog, fallback?: string): string {
  const canonical = fallback ?? VOICE_CAST_BY_SPEAKER_ID.get(speakerId)?.displayName ?? speakerId;
  return resolveCampaignMessage(`campaign.a11y.speaker.${speakerId}`, catalog, undefined, canonical);
}

export function getLocalizedVoiceMediumBadge(medium: VoiceMedium, catalog?: MessageCatalog): string {
  const canonical = VOICE_MEDIUM_FILTER_PRESETS[medium].silentMediumBadge;
  return resolveCampaignMessage(`campaign.a11y.medium.${medium}`, catalog, undefined, canonical);
}

export function getLocalizedMissionCopy(
  missionId: string,
  catalog?: MessageCatalog
): { readonly title: string; readonly order: string } {
  const mission = getCampaignMission(missionId);
  const fallbackTitle = mission?.title ?? missionId;
  const fallbackOrder =
    mission?.objectives
      .filter((o) => o.priority === 'primary')
      .map((o) => o.title)
      .join('; ') ?? '';
  return Object.freeze({
    title: resolveCampaignMessage(`campaign.mission.${missionId}.title`, catalog, undefined, fallbackTitle),
    order: resolveCampaignMessage(`campaign.mission.${missionId}.order`, catalog, undefined, fallbackOrder),
  });
}

export function getLocalizedArchiveCollectionCopy(
  collectionId: ArchiveCollectionId,
  catalog?: MessageCatalog
): { readonly title: string; readonly summary: string } {
  const col = CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get(collectionId);
  const slug = col?.manifestId ?? collectionId.replace('/', '-');
  return Object.freeze({
    title: resolveCampaignMessage(`campaign.archive.collection.${slug}.title`, catalog, undefined, col?.title ?? slug),
    summary: resolveCampaignMessage(
      `campaign.archive.collection.${slug}.summary`,
      catalog,
      undefined,
      col?.summary ?? ''
    ),
  });
}

export function getLocalizedInvestigationCopy(
  investigationId: ArchiveInvestigationId,
  catalog?: MessageCatalog
): { readonly title: string; readonly lead: string } {
  const inv = CIVILIAN_ARCHIVE_INVESTIGATION_BY_ID.get(investigationId);
  return Object.freeze({
    title: resolveCampaignMessage(
      `campaign.archive.investigation.${investigationId}.title`,
      catalog,
      undefined,
      inv?.title ?? investigationId
    ),
    lead: resolveCampaignMessage(
      `campaign.archive.investigation.${investigationId}.lead`,
      catalog,
      undefined,
      inv?.leadSummary ?? ''
    ),
  });
}

export function getLocalizedLastLiftOptionCopy(
  optionId: string,
  catalog?: MessageCatalog
): { readonly label: string; readonly outcome: string } {
  let fallbackLabel = optionId;
  let fallbackOutcome = '';
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    const hit = CAMPAIGN_ENDING.roadChoices[cid].options.find((opt) => opt.id === optionId);
    if (hit) {
      fallbackLabel = hit.label;
      fallbackOutcome = hit.outcomeSummary;
      break;
    }
  }
  return Object.freeze({
    label: resolveCampaignMessage(`campaign.lastLift.option.${optionId}.label`, catalog, undefined, fallbackLabel),
    outcome: resolveCampaignMessage(
      `campaign.lastLift.option.${optionId}.outcome`,
      catalog,
      undefined,
      fallbackOutcome
    ),
  });
}

// ---------------------------------------------------------------------------
// Missing-Audio Graceful Recovery & Per-Locale Voice Packaging
// ---------------------------------------------------------------------------

export type CampaignVoiceRecoveryMode =
  | 'native_audio'
  | 'english_audio_fallback'
  | 'silent_transcript_recovery'
  | 'unknown_entry';

export interface CampaignVoicePlaybackOptions {
  readonly catalog?: MessageCatalog;
  readonly soundDisabled?: boolean;
  readonly audioFailed?: boolean;
  readonly bundledLocale?: SupportedLocale | null;
  readonly hasAssetPath?: (packagedPath: string) => boolean;
}

export interface CampaignVoicePlaybackRecovery {
  readonly ok: boolean;
  readonly entryId: string;
  readonly requestedLocale: SupportedLocale;
  readonly resolvedAudioLocale: SupportedLocale | null;
  readonly subtitleLangTag: string;
  readonly mode: CampaignVoiceRecoveryMode;
  readonly audioUrl: string | null;
  readonly packagedAudioPath: string | null;
  readonly expectedLocalePath: string | null;
  readonly audioSuppressed: boolean;
  readonly fallbackNotice: string | null;
  readonly objectiveBlocked: false;
  readonly speakerId: string | null;
  readonly speakerLabel: string;
  readonly medium: VoiceMedium | null;
  readonly mediumBadge: string;
  readonly durationMs: number;
  readonly timedCues: readonly TimedTranscriptCue[];
  readonly fullText: string;
  readonly audioDescription: string;
}

/**
 * Resolves a campaign voice entry for any of the 8 supported locales with full
 * missing-audio recovery:
 * 1. Native locale MP3 if present on disk and audio is enabled.
 * 2. English fallback MP3 + localized captions & notice if native MP3 is absent
 *    but English audio is packaged (web / English desktop builds).
 * 3. Silent timed transcript + plain sound description if audio is disabled,
 *    playback fails, or a slim single-locale non-English desktop bundle pruned
 *    the English voice directory — never throwing and never blocking objectives.
 */
export function resolveLocalizedCampaignVoicePlayback(
  entryId: string,
  requestedLocale: SupportedLocale = DEFAULT_LOCALE,
  options: CampaignVoicePlaybackOptions = {}
): CampaignVoicePlaybackRecovery {
  const safeLocale: SupportedLocale = (SUPPORTED_LOCALES as readonly string[]).includes(requestedLocale)
    ? requestedLocale
    : DEFAULT_LOCALE;
  const entry = VOICE_LINE_BY_ID.get(entryId);
  const asset = resolveCampaignVoiceLocaleAsset(entryId, safeLocale);
  if (!entry || !asset) {
    return Object.freeze({
      ok: false,
      entryId,
      requestedLocale: safeLocale,
      resolvedAudioLocale: null,
      subtitleLangTag: BCP47_SPEECH_LANG[safeLocale],
      mode: 'unknown_entry',
      audioUrl: null,
      packagedAudioPath: null,
      expectedLocalePath: null,
      audioSuppressed: true,
      fallbackNotice: resolveCampaignMessage('campaign.a11y.audioMissingSilent', options.catalog),
      objectiveBlocked: false,
      speakerId: null,
      speakerLabel: '',
      medium: null,
      mediumBadge: '',
      durationMs: 0,
      timedCues: Object.freeze([]),
      fullText: '',
      audioDescription: '',
    });
  }

  const speakerLabel = getLocalizedCampaignSpeaker(entry.speakerId, options.catalog, entry.displaySpeaker);
  const mediumBadge = getLocalizedVoiceMediumBadge(entry.medium, options.catalog);
  const localizedCues = Object.freeze(
    entry.timedTranscript.map((cue) =>
      Object.freeze({
        ...cue,
        speaker: speakerLabel,
      })
    )
  );

  const base = {
    ok: true,
    entryId: entry.id,
    requestedLocale: safeLocale,
    subtitleLangTag: asset.subtitleLangTag,
    expectedLocalePath: asset.expectedLocalePath,
    objectiveBlocked: false as const,
    speakerId: entry.speakerId,
    speakerLabel,
    medium: entry.medium,
    mediumBadge,
    durationMs: entry.durationMs,
    timedCues: localizedCues,
    fullText: entry.silentEquivalent.fullText,
    audioDescription: entry.silentEquivalent.audioDescription,
  };

  if (options.soundDisabled || options.audioFailed) {
    const noticeKey = options.soundDisabled ? 'campaign.a11y.silentModeActive' : 'campaign.a11y.audioMissingSilent';
    return Object.freeze({
      ...base,
      resolvedAudioLocale: null,
      mode: 'silent_transcript_recovery',
      audioUrl: null,
      packagedAudioPath: null,
      audioSuppressed: true,
      fallbackNotice: resolveCampaignMessage(noticeKey, options.catalog),
    });
  }

  const nativePresent = options.hasAssetPath
    ? options.hasAssetPath(asset.expectedLocalePath)
    : !asset.fallbackUsed && (!options.bundledLocale || options.bundledLocale === safeLocale);

  if (nativePresent) {
    return Object.freeze({
      ...base,
      resolvedAudioLocale: safeLocale,
      mode: 'native_audio',
      audioUrl: resolveCampaignVoiceUrl(asset.expectedLocalePath),
      packagedAudioPath: asset.expectedLocalePath,
      audioSuppressed: false,
      fallbackNotice: null,
    });
  }

  const englishPresent = options.hasAssetPath
    ? options.hasAssetPath(asset.packagedPath)
    : !options.bundledLocale || options.bundledLocale === 'en';

  if (englishPresent) {
    return Object.freeze({
      ...base,
      resolvedAudioLocale: 'en',
      mode: 'english_audio_fallback',
      audioUrl: asset.url,
      packagedAudioPath: asset.packagedPath,
      audioSuppressed: false,
      fallbackNotice: resolveCampaignMessage('campaign.a11y.audioFallbackEn', options.catalog, {
        locale: LOCALE_NATIVE_NAMES[safeLocale],
      }),
    });
  }

  return Object.freeze({
    ...base,
    resolvedAudioLocale: null,
    mode: 'silent_transcript_recovery',
    audioUrl: null,
    packagedAudioPath: null,
    audioSuppressed: true,
    fallbackNotice: resolveCampaignMessage('campaign.a11y.audioMissingSilent', options.catalog),
  });
}

// ---------------------------------------------------------------------------
// Speaker Identity, Interruption Timing & Silent-Mode Transcript Verifier
// ---------------------------------------------------------------------------

export interface LocalizedVoiceCaptionItem {
  readonly entryId: string;
  readonly lineId: string;
  readonly speakerId: string;
  readonly speakerLabel: string;
  readonly medium: VoiceMedium;
  readonly mediumBadge: string;
  readonly status: 'active' | 'completed' | 'interrupted';
  readonly startedAtMs: number;
  readonly effectiveEndMs: number;
  readonly formattedLine: string;
  readonly interruptedNotice: string | null;
  readonly formattedAudioDescription: string;
  readonly spokenCues: readonly TimedTranscriptCue[];
  readonly locale: SupportedLocale;
  readonly subtitleLangTag: string;
}

export function buildLocalizedVoiceFeed(
  feed: readonly SilentVoiceFeedItem[],
  locale: SupportedLocale = DEFAULT_LOCALE,
  catalog?: MessageCatalog
): readonly LocalizedVoiceCaptionItem[] {
  return Object.freeze(
    feed.map((item) => {
      const speakerLabel = getLocalizedCampaignSpeaker(item.speakerId, catalog, item.speakerLabel);
      const mediumBadge = getLocalizedVoiceMediumBadge(item.medium, catalog);
      const effectiveEndMs =
        item.status === 'interrupted' && item.interruptedAtMs !== null ? item.interruptedAtMs : item.endsAtMs;
      const formattedLine = resolveCampaignMessage('campaign.a11y.captionLive', catalog, {
        speaker: speakerLabel,
        medium: mediumBadge,
        text: item.fullText,
      });
      const interruptedNotice =
        item.status === 'interrupted'
          ? resolveCampaignMessage('campaign.a11y.captionInterrupted', catalog, { speaker: speakerLabel })
          : null;
      const formattedAudioDescription = resolveCampaignMessage('campaign.a11y.audioDescPrefix', catalog, {
        description: item.audioDescription,
      });
      return Object.freeze({
        entryId: item.entryId,
        lineId: item.lineId,
        speakerId: item.speakerId,
        speakerLabel,
        medium: item.medium,
        mediumBadge,
        status: item.status,
        startedAtMs: item.startedAtMs,
        effectiveEndMs,
        formattedLine,
        interruptedNotice,
        formattedAudioDescription,
        spokenCues: Object.freeze(item.spokenCues.map((c) => Object.freeze({ ...c, speaker: speakerLabel }))),
        locale,
        subtitleLangTag: BCP47_SPEECH_LANG[locale],
      });
    })
  );
}

export interface VoiceTranscriptIntegrityIssue {
  readonly code:
    | 'UNKNOWN_SPEAKER'
    | 'EMPTY_SPEAKER_LABEL'
    | 'OVERLAPPING_FEED_WINDOW'
    | 'STALE_INTERRUPTED_CUE'
    | 'UNSORTED_CUE_TIMING'
    | 'MISSING_AUDIO_DESCRIPTION';
  readonly entryId: string;
  readonly message: string;
}

export interface VoiceTranscriptIntegrityReport {
  readonly ok: boolean;
  readonly checkedItems: number;
  readonly interruptedCount: number;
  readonly speakerIds: readonly string[];
  readonly issues: readonly VoiceTranscriptIntegrityIssue[];
}

/**
 * Verifies speaker identity preservation and monotonic, non-overlapping caption
 * timing across interruptions, queued lines, silent-mode play, and Director
 * voice-change transitions.
 */
export function verifyVoiceFeedTranscriptIntegrity(
  feed: readonly SilentVoiceFeedItem[]
): VoiceTranscriptIntegrityReport {
  const issues: VoiceTranscriptIntegrityIssue[] = [];
  const speakers = new Set<string>();
  let interruptedCount = 0;
  let prevEndMs = -1;

  for (const item of feed) {
    speakers.add(item.speakerId);
    if (!VOICE_CAST_BY_SPEAKER_ID.has(item.speakerId)) {
      issues.push({
        code: 'UNKNOWN_SPEAKER',
        entryId: item.entryId,
        message: `Speaker "${item.speakerId}" is not registered in CAMPAIGN_VOICE_CAST.`,
      });
    }
    if (!item.speakerLabel.trim()) {
      issues.push({
        code: 'EMPTY_SPEAKER_LABEL',
        entryId: item.entryId,
        message: `Entry ${item.entryId} has an empty speaker label.`,
      });
    }
    if (!item.audioDescription.trim()) {
      issues.push({
        code: 'MISSING_AUDIO_DESCRIPTION',
        entryId: item.entryId,
        message: `Entry ${item.entryId} lacks a plain sound description for silent play.`,
      });
    }

    const effectiveEndMs =
      item.status === 'interrupted' && item.interruptedAtMs !== null ? item.interruptedAtMs : item.endsAtMs;
    if (prevEndMs > item.startedAtMs) {
      issues.push({
        code: 'OVERLAPPING_FEED_WINDOW',
        entryId: item.entryId,
        message: `Entry ${item.entryId} started at ${item.startedAtMs}ms before previous caption ended at ${prevEndMs}ms.`,
      });
    }
    prevEndMs = Math.max(prevEndMs, effectiveEndMs);

    let prevCueEnd = -1;
    const elapsedLimit =
      item.status === 'interrupted' && item.interruptedAtMs !== null
        ? Math.max(0, item.interruptedAtMs - item.startedAtMs)
        : null;
    if (item.status === 'interrupted') interruptedCount += 1;

    for (const cue of item.spokenCues) {
      if (cue.startMs < 0 || cue.startMs >= cue.endMs || cue.startMs <= prevCueEnd) {
        issues.push({
          code: 'UNSORTED_CUE_TIMING',
          entryId: item.entryId,
          message: `Entry ${item.entryId} cue [${cue.startMs}, ${cue.endMs}] violates strict monotonic order.`,
        });
      }
      if (elapsedLimit !== null && cue.startMs > elapsedLimit) {
        issues.push({
          code: 'STALE_INTERRUPTED_CUE',
          entryId: item.entryId,
          message: `Interrupted entry ${item.entryId} leaked cue at ${cue.startMs}ms past interruption ${elapsedLimit}ms.`,
        });
      }
      prevCueEnd = cue.endMs;
    }
  }

  return Object.freeze({
    ok: issues.length === 0,
    checkedItems: feed.length,
    interruptedCount,
    speakerIds: Object.freeze([...speakers]),
    issues: Object.freeze(issues),
  });
}

// ---------------------------------------------------------------------------
// Blocked-Clue Gating for Localized Captions (#332)
// ---------------------------------------------------------------------------

export interface LocalizedGatedCaptionEntry {
  readonly id: string;
  readonly tier: CampaignGatedCaption['tier'];
  readonly channel: CampaignGatedCaption['channel'];
  readonly speaker: string | null;
  readonly verbatimText: string | null;
  readonly formattedSoundDescription: string;
  readonly stale: boolean;
  readonly emittedAtSimSec: number;
  readonly locale: SupportedLocale;
}

export interface LocalizedGatedCaptionProjection {
  readonly scenarioId: string;
  readonly locale: SupportedLocale;
  readonly tick: number;
  readonly captions: readonly LocalizedGatedCaptionEntry[];
}

/**
 * Projects ONLY FoW-permitted campaign captions into localized caption records.
 * Blocked/unwitnessed clues and hidden cues never cross the `#332` knowledge gate.
 */
export function projectLocalizedGatedCaptions(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer,
  locale: SupportedLocale = DEFAULT_LOCALE,
  catalog?: MessageCatalog
): LocalizedGatedCaptionProjection {
  const gated = projectCampaignCaptionObservation(sim, world, viewer);
  const captions = gated.captions.map((cap) => {
    const speaker = cap.speaker
      ? VOICE_CAST_BY_SPEAKER_ID.has(cap.speaker)
        ? getLocalizedCampaignSpeaker(cap.speaker, catalog, cap.speaker)
        : cap.speaker
      : null;
    return Object.freeze({
      id: cap.id,
      tier: cap.tier,
      channel: cap.channel,
      speaker,
      verbatimText: cap.verbatimText,
      formattedSoundDescription: resolveCampaignMessage('campaign.a11y.audioDescPrefix', catalog, {
        description: cap.soundDescription,
      }),
      stale: cap.stale,
      emittedAtSimSec: cap.emittedAtSimSec,
      locale,
    });
  });

  return Object.freeze({
    scenarioId: gated.scenarioId,
    locale,
    tick: gated.tick,
    captions: Object.freeze(captions),
  });
}

// ---------------------------------------------------------------------------
// Localized Broadcast & Reduced-Motion Transcript Builder (#343)
// ---------------------------------------------------------------------------

export interface LocalizedBroadcastBeatTranscript {
  readonly beatId: string;
  readonly index: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly timestampRange: string;
  readonly title: string;
  readonly location: string;
  readonly narration: string;
  readonly turns: readonly {
    readonly speakerId: string;
    readonly speakerLabel: string;
    readonly line: string;
    readonly channelTag: string;
  }[];
  readonly formattedAudioDescription: string;
  readonly cameraSweepEnabled: boolean;
  readonly cameraShakeEnabled: boolean;
  readonly effectiveMotion: string;
}

export interface LocalizedBroadcastTranscriptView {
  readonly broadcastId: ResolvedBroadcastScript['id'];
  readonly commandId: ResolvedBroadcastScript['commandId'];
  readonly locale: SupportedLocale;
  readonly subtitleLangTag: string;
  readonly title: string;
  readonly summary: string;
  readonly horizonBadge: string;
  readonly reducedMotion: boolean;
  readonly reducedMotionBanner: string | null;
  readonly signalBreakNotice: string | null;
  readonly totalDurationMs: number;
  readonly beats: readonly LocalizedBroadcastBeatTranscript[];
  readonly briefing: BroadcastBriefingRecord;
  readonly offlineReady: true;
}

export function buildLocalizedBroadcastTranscript(
  script: ResolvedBroadcastScript,
  locale: SupportedLocale = DEFAULT_LOCALE,
  catalog?: MessageCatalog,
  options: { readonly reducedMotion?: boolean } = {}
): LocalizedBroadcastTranscriptView {
  const reducedMotion = Boolean(options.reducedMotion);
  const transcript = buildBroadcastTranscript(script);
  const title = resolveCampaignMessage(`campaign.broadcast.${script.id}.title`, catalog, undefined, script.title);
  const summary = resolveCampaignMessage(
    `campaign.broadcast.${script.id}.summary`,
    catalog,
    undefined,
    script.subtitle
  );
  const horizonBadge = resolveCampaignMessage('campaign.broadcast.horizonIntact', catalog, undefined, 'INTACT VESPER');
  const reducedMotionBanner = reducedMotion
    ? resolveCampaignMessage('campaign.a11y.reducedMotionBanner', catalog)
    : null;
  const signalBreakNotice = script.signalInterrupted
    ? resolveCampaignMessage('campaign.broadcast.aureliaSignalBreak', catalog)
    : null;

  const beats = transcript.entries.map((entry, idx) => {
    const cue = buildSubtitleCueForBeat(script, idx, reducedMotion);
    return Object.freeze({
      beatId: entry.beatId,
      index: entry.index,
      startMs: entry.startMs,
      endMs: entry.endMs,
      timestampRange: `${formatBroadcastTimestamp(entry.startMs)} - ${formatBroadcastTimestamp(entry.endMs)}`,
      title: entry.title,
      location: entry.location,
      narration: entry.narration,
      turns: Object.freeze(
        entry.turns.map((turn) =>
          Object.freeze({
            speakerId: turn.speakerId,
            speakerLabel: VOICE_CAST_BY_SPEAKER_ID.has(turn.speakerId)
              ? getLocalizedCampaignSpeaker(turn.speakerId, catalog, turn.speakerName)
              : turn.speakerName,
            line: turn.line,
            channelTag: turn.channelTag ?? 'public_frequency',
          })
        )
      ),
      formattedAudioDescription: resolveCampaignMessage('campaign.a11y.audioDescPrefix', catalog, {
        description: entry.audioDescription,
      }),
      cameraSweepEnabled: cue ? cue.cameraSweepEnabled : false,
      cameraShakeEnabled: cue ? cue.cameraShakeEnabled : false,
      effectiveMotion: cue ? cue.effectiveMotion : 'static_crossfade',
    });
  });

  return Object.freeze({
    broadcastId: script.id,
    commandId: script.commandId,
    locale,
    subtitleLangTag: BCP47_SPEECH_LANG[locale],
    title,
    summary,
    horizonBadge,
    reducedMotion,
    reducedMotionBanner,
    signalBreakNotice,
    totalDurationMs: script.totalDurationMs,
    beats: Object.freeze(beats),
    briefing: script.briefing,
    offlineReady: true,
  });
}

// ---------------------------------------------------------------------------
// Non-Color Timed-Action Equivalents
// ---------------------------------------------------------------------------

export const CAMPAIGN_TIMED_ACTION_KINDS = [
  'staged',
  'live',
  'warning',
  'critical',
  'held',
  'met',
  'expired',
  'rail_window',
  'quarry_whistle',
  'cooling_steel',
] as const;

export type CampaignTimedActionKind = (typeof CAMPAIGN_TIMED_ACTION_KINDS)[number];

export interface TimedActionIndicatorInput {
  readonly kind: CampaignTimedActionKind;
  readonly remainingSec: number;
  readonly label?: string;
  readonly stage?: number;
  readonly totalStages?: number;
}

export interface LocalizedTimedActionIndicator {
  readonly kind: CampaignTimedActionKind;
  readonly glyph: string;
  readonly shape: 'diamond' | 'clock' | 'triangle' | 'pause' | 'check' | 'cross' | 'flag';
  readonly tone: 'info' | 'warn' | 'alert' | 'neutral' | 'ok';
  readonly clockText: string;
  readonly text: string;
  readonly reliesOnColorAlone: false;
}

const TIMED_ACTION_META: Readonly<
  Record<
    CampaignTimedActionKind,
    {
      readonly key: string;
      readonly glyph: string;
      readonly shape: LocalizedTimedActionIndicator['shape'];
      readonly tone: LocalizedTimedActionIndicator['tone'];
    }
  >
> = Object.freeze({
  staged: { key: 'campaign.a11y.timer.staged', glyph: '◆', shape: 'diamond', tone: 'info' },
  live: { key: 'campaign.a11y.timer.live', glyph: '◷', shape: 'clock', tone: 'info' },
  warning: { key: 'campaign.a11y.timer.warning', glyph: '▲', shape: 'triangle', tone: 'warn' },
  critical: { key: 'campaign.a11y.timer.critical', glyph: '▲', shape: 'triangle', tone: 'alert' },
  held: { key: 'campaign.a11y.timer.held', glyph: '⏸', shape: 'pause', tone: 'neutral' },
  met: { key: 'campaign.a11y.timer.met', glyph: '✓', shape: 'check', tone: 'ok' },
  expired: { key: 'campaign.a11y.timer.expired', glyph: '✕', shape: 'cross', tone: 'alert' },
  rail_window: { key: 'campaign.a11y.timer.railWindow', glyph: '⚑', shape: 'flag', tone: 'info' },
  quarry_whistle: { key: 'campaign.a11y.timer.quarryWhistle', glyph: '▲', shape: 'triangle', tone: 'warn' },
  cooling_steel: { key: 'campaign.a11y.timer.coolingSteel', glyph: '◷', shape: 'clock', tone: 'warn' },
});

export function formatTimedActionIndicator(
  input: TimedActionIndicatorInput,
  catalog?: MessageCatalog
): LocalizedTimedActionIndicator {
  const meta = TIMED_ACTION_META[input.kind];
  const clockText = formatDurationClock(input.remainingSec);
  const text = resolveCampaignMessage(meta.key, catalog, {
    clock: clockText,
    label: input.label ?? '',
    stage: input.stage ?? 1,
    total: input.totalStages ?? 3,
  });
  return Object.freeze({
    kind: input.kind,
    glyph: meta.glyph,
    shape: meta.shape,
    tone: meta.tone,
    clockText,
    text,
    reliesOnColorAlone: false,
  });
}

// ---------------------------------------------------------------------------
// Offline Archive & Reading Bundle (#344)
// ---------------------------------------------------------------------------

export interface OfflineArchiveDocument {
  readonly itemId: string;
  readonly collectionId: ArchiveCollectionId;
  readonly collectionTitle: string;
  readonly title: string;
  readonly headerLine: string;
  readonly publicationLine: string;
  readonly artifactDateLine: string | null;
  readonly recoveryNotice: string | null;
  readonly silentReadingText: string;
  readonly formattedAudioDescription: string;
  readonly requiresNetwork: false;
}

export interface OfflineArchiveBundle {
  readonly locale: SupportedLocale;
  readonly archiveTitle: string;
  readonly offlineBadge: string;
  readonly offlineNotice: string;
  readonly documents: readonly OfflineArchiveDocument[];
  readonly investigations: readonly {
    readonly id: ArchiveInvestigationId;
    readonly title: string;
    readonly lead: string;
  }[];
  readonly requiresNetwork: false;
}

function resolveRecoveryNotice(entry: ProjectedArchiveEntry, catalog?: MessageCatalog): string | null {
  const reason: ArchiveRecoveryReason | undefined = entry.encounter.recoveryReason;
  if (!entry.recoveredViaAlternate && !reason) return null;
  const key = `campaign.archive.recovery.${reason ?? 'missed_in_mission'}`;
  return resolveCampaignMessage(key, catalog, undefined, entry.recoveryBadgeLabel ?? '');
}

export function buildOfflineArchiveReaderBundle(
  view: ArchiveReaderView,
  locale: SupportedLocale = DEFAULT_LOCALE,
  catalog?: MessageCatalog
): OfflineArchiveBundle {
  const documents = view.entries.map((entry) => {
    const item = entry.item;
    const colCopy = getLocalizedArchiveCollectionCopy(item.collectionId, catalog);
    let headerLine = colCopy.title;
    if (item.editionNumber !== undefined) {
      headerLine = resolveCampaignMessage('campaign.archive.editionHeader', catalog, {
        day: item.editionNumber,
        time: item.broadcastTimestamp ?? '06:00',
      });
    } else if (item.radioSegmentNumber !== undefined) {
      headerLine = resolveCampaignMessage('campaign.archive.radioHeader', catalog, {
        num: item.radioSegmentNumber,
      });
    }
    return Object.freeze({
      itemId: item.itemId,
      collectionId: item.collectionId,
      collectionTitle: colCopy.title,
      title: item.title,
      headerLine,
      publicationLine: resolveCampaignMessage('campaign.archive.publicationDate', catalog, {
        date: item.publicationDate,
      }),
      artifactDateLine: item.embeddedArtifactDate
        ? resolveCampaignMessage('campaign.archive.artifactDate', catalog, { date: item.embeddedArtifactDate })
        : null,
      recoveryNotice: resolveRecoveryNotice(entry, catalog),
      silentReadingText: entry.silentReadingText,
      formattedAudioDescription: resolveCampaignMessage('campaign.a11y.audioDescPrefix', catalog, {
        description: entry.audioDescription,
      }),
      requiresNetwork: false as const,
    });
  });

  const investigations = view.investigations.map((thread) => {
    const copy = getLocalizedInvestigationCopy(thread.id, catalog);
    return Object.freeze({
      id: thread.id,
      title: copy.title,
      lead: copy.lead,
    });
  });

  return Object.freeze({
    locale,
    archiveTitle: resolveCampaignMessage('campaign.archive.title', catalog, undefined, 'Vesper Street Archive'),
    offlineBadge: resolveCampaignMessage('campaign.a11y.offlineModeBadge', catalog),
    offlineNotice: resolveCampaignMessage('campaign.archive.offlineReady', catalog),
    documents: Object.freeze(documents),
    investigations: Object.freeze(investigations),
    requiresNetwork: false,
  });
}

// ---------------------------------------------------------------------------
// Offline Network-Free Audit, Editorial/Spoiler Guard & Large-String Budgets
// ---------------------------------------------------------------------------

const REMOTE_URL_RE = /(?:https?:\/\/|wss?:\/\/)/i;

export function hasRemoteUrl(text: string): boolean {
  return REMOTE_URL_RE.test(text);
}

export interface OfflineReadabilityAuditReport {
  readonly ok: boolean;
  readonly locale: SupportedLocale;
  readonly checkedCatalogKeys: number;
  readonly checkedArchiveItems: number;
  readonly checkedBroadcastScripts: number;
  readonly checkedVoicePaths: number;
  readonly checkedEpilogueStages: number;
  readonly remoteUrlHits: readonly string[];
}

export function auditOfflineCampaignReadability(
  locale: SupportedLocale,
  catalog: MessageCatalog
): OfflineReadabilityAuditReport {
  const hits: string[] = [];
  const check = (label: string, text: string) => {
    if (hasRemoteUrl(text)) hits.push(`${label}: ${text}`);
  };

  const keys = Object.keys(catalog);
  for (const key of keys) {
    check(`catalog:${locale}:${key}`, catalog[key]);
  }
  for (const item of CIVILIAN_ARCHIVE_ITEMS) {
    check(`archive:${item.itemId}`, `${item.title} ${item.silentTranscriptText} ${item.audioDescription}`);
  }
  let checkedBroadcastScripts = 0;
  for (const bid of CAMPAIGN_BROADCAST_ORDER) {
    for (const cid of CAMPAIGN_COMMAND_ORDER) {
      const script = resolveBroadcastScript(bid, cid);
      checkedBroadcastScripts += 1;
      for (const beat of script.beats) {
        check(`broadcast:${bid}:${cid}:${beat.id}`, `${beat.narration} ${beat.audioDescription}`);
      }
    }
  }
  for (const line of CAMPAIGN_VOICE_LINES) {
    check(`voice:${line.id}`, line.packagedPath);
  }
  let checkedEpilogueStages = 0;
  const carryover = resolveLastLiftCarryover();
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    const road = buildRoadLiftSpec(cid);
    for (const opt of road.options) {
      const outcome = resolveLastLiftOutcome(cid, opt.optionId, carryover);
      if (!outcome) continue;
      const stages = buildEpilogueStages(cid, outcome, carryover);
      for (const stage of stages) {
        checkedEpilogueStages += 1;
        check(
          `epilogue:${cid}:${opt.optionId}:${stage.id}`,
          `${stage.title} ${stage.narration} ${stage.plainAudioDescription}`
        );
      }
    }
  }

  return Object.freeze({
    ok: hits.length === 0,
    locale,
    checkedCatalogKeys: keys.length,
    checkedArchiveItems: CIVILIAN_ARCHIVE_ITEMS.length,
    checkedBroadcastScripts,
    checkedVoicePaths: CAMPAIGN_VOICE_LINES.length,
    checkedEpilogueStages,
    remoteUrlHits: Object.freeze(hits),
  });
}

const EXTRA_EDITORIAL_AND_JARGON_PATTERNS: readonly { readonly id: string; readonly re: RegExp }[] = Object.freeze([
  { id: 'editorial_author_note', re: /\bauthor\s+note\b/i },
  { id: 'editorial_where_turns_up', re: /\bwhere\s+(?:it|a\s+first\s+copy)\s+turns\s+up\b/i },
  { id: 'editorial_commission', re: /\bcommission(?:ed|s)?\b/i },
  { id: 'editorial_on_hand', re: /\bon\s+hand\b/i },
  { id: 'editorial_todo_marker', re: /\b(?:TODO|TBD|FIXME)\b/ },
  { id: 'editorial_placeholder_marker', re: /\b(?:lorem\s+ipsum|placeholder)\b/i },
  { id: 'editorial_staging_note', re: /\bstaging\s+note\b/i },
  { id: 'editorial_sealed_history', re: /\bsealed\s+history\b/i },
  { id: 'jargon_transport_build', re: /\b(?:webrtc|indexeddb|localhost|tauri|vite|bunx|webpack|semver)\b/i },
]);

const FORBIDDEN_FUTURE_PLAN_NAMES_RE =
  /\b(?:leviathan|dreadnought|sovereign\s+spire|catalyst\s+strike|superweapon|wonder|orbital\s+cannon|hive-titan|juggernaut)\b/i;

const APRICOT_LEAK_RE = /(?:apricot\s+street|априкот|アプリコット|애프리콧|杏树街)/i;
const TIK_ASCENT_LEAK_RE = /(?:^|[^\p{L}])(?:tik|тик|тік|ティク|티크|蒂克)(?:$|[^\p{L}])/iu;

export interface CampaignLeakViolation {
  readonly locale: SupportedLocale;
  readonly key: string;
  readonly rule: string;
  readonly detail: string;
}

export interface CampaignLeakScanReport {
  readonly ok: boolean;
  readonly locale: SupportedLocale;
  readonly scannedKeys: number;
  readonly violations: readonly CampaignLeakViolation[];
}

export function scanCampaignCatalogForLeaks(locale: SupportedLocale, catalog: MessageCatalog): CampaignLeakScanReport {
  const violations: CampaignLeakViolation[] = [];
  const entries = Object.entries(catalog);

  for (const [key, value] of entries) {
    for (const hit of findAuthorNoteLeaks(value)) {
      violations.push({ locale, key, rule: 'author_note_exclusion', detail: hit });
    }
    for (const pat of EXTRA_EDITORIAL_AND_JARGON_PATTERNS) {
      if (pat.re.test(value)) {
        violations.push({ locale, key, rule: pat.id, detail: value });
      }
    }
    if (key.startsWith('campaign.plans.')) {
      if (FORBIDDEN_FUTURE_PLAN_NAMES_RE.test(value)) {
        violations.push({ locale, key, rule: 'unrevealed_future_plan_name', detail: value });
      }
      if (/\bREADY\b/.test(value)) {
        violations.push({ locale, key, rule: 'forbidden_structure_ready_state', detail: value });
      }
    }
    if (key.startsWith('campaign.mission.ironbloom-09.') && APRICOT_LEAK_RE.test(value)) {
      violations.push({ locale, key, rule: 'apricot_street_early_leak', detail: value });
    }
    if (key.startsWith('campaign.lastLift.option.chitin-') && TIK_ASCENT_LEAK_RE.test(value)) {
      violations.push({ locale, key, rule: 'chitin_tik_ascent_leak', detail: value });
    }
  }

  return Object.freeze({
    ok: violations.length === 0,
    locale,
    scannedKeys: entries.length,
    violations: Object.freeze(violations),
  });
}

export type CampaignLayoutSlotClass = 'button' | 'badge' | 'speaker' | 'title' | 'timer' | 'banner' | 'body';

export const CAMPAIGN_LAYOUT_CHAR_BUDGETS: Readonly<Record<CampaignLayoutSlotClass, number>> = Object.freeze({
  button: 40,
  badge: 52,
  speaker: 44,
  title: 76,
  timer: 96,
  banner: 160,
  body: 260,
});

const STRESS_PLACEHOLDER_PARAMS: TranslationParams = Object.freeze({
  chapter: 9,
  clock: '12:45',
  coord: 'E5',
  date: 'Year 83, Day 12',
  day: 12,
  description: 'Distant foundry horn over rain',
  home: 'The dead-letter office',
  label: 'Ventilation Window',
  locale: 'Українська',
  location: 'Pentad Ringline',
  medium: '[GATE 47 MEGAPHONE]',
  num: 11,
  reward: 'Nano-Repair Kit',
  speaker: 'First Director Orris',
  stage: 3,
  text: 'Hold the white line.',
  time: '06:00',
  title: 'The weight of a ship',
  total: 3,
});

export function classifyCampaignLayoutSlot(key: string): CampaignLayoutSlotClass {
  if (
    key.endsWith('Btn') ||
    key === 'campaign.sideJob.abandon' ||
    key.startsWith('campaign.sideJob.status.') ||
    key.startsWith('campaign.plans.tab.') ||
    key.startsWith('campaign.plans.category.') ||
    key === 'campaign.broadcast.horizonIntact'
  ) {
    return 'button';
  }
  if (
    key.startsWith('campaign.a11y.medium.') ||
    key === 'campaign.a11y.offlineModeBadge' ||
    key === 'campaign.chapter.detachmentOnly' ||
    key === 'campaign.archive.deskRecovery' ||
    key === 'campaign.archive.encounterOrder' ||
    key === 'campaign.archive.linkedEvidence'
  ) {
    return 'badge';
  }
  if (key.startsWith('campaign.a11y.speaker.')) return 'speaker';
  if (key.startsWith('campaign.a11y.timer.')) return 'timer';
  if (
    key.endsWith('.title') ||
    key.endsWith('.name') ||
    key.endsWith('.role') ||
    key.endsWith('.book') ||
    key.endsWith('.home') ||
    key.endsWith('.label') ||
    key.includes('.act.') ||
    key === 'campaign.chapter.header' ||
    key === 'campaign.chapter.dayMeta' ||
    key === 'campaign.chapter.homeDesk' ||
    key === 'campaign.plans.unlockBanner' ||
    key === 'campaign.archive.title' ||
    key === 'campaign.broadcast.transcriptTitle' ||
    key === 'campaign.lastLift.title'
  ) {
    return 'title';
  }
  if (
    key.endsWith('.order') ||
    key.endsWith('.summary') ||
    key.endsWith('.outcome') ||
    key.endsWith('.lead') ||
    key.endsWith('.promise') ||
    key === 'campaign.lastLift.choosePrompt' ||
    key === 'campaign.lastLift.worldRevealPan'
  ) {
    return 'body';
  }
  return 'banner';
}

export interface CampaignLayoutOverflow {
  readonly key: string;
  readonly slot: CampaignLayoutSlotClass;
  readonly maxChars: number;
  readonly actualChars: number;
  readonly rendered: string;
}

export interface CampaignLayoutBudgetReport {
  readonly ok: boolean;
  readonly locale: SupportedLocale;
  readonly checkedKeys: number;
  readonly maxExpansionRatioVsEn: number;
  readonly worstExpansionKey: string;
  readonly unresolvedPlaceholderKeys: readonly string[];
  readonly overflows: readonly CampaignLayoutOverflow[];
  readonly longestBySlot: Readonly<Record<CampaignLayoutSlotClass, number>>;
}

const UNRESOLVED_TOKEN_RE = /\{[a-zA-Z0-9_]+\}/;

export function auditCampaignLocaleLayoutBudgets(
  locale: SupportedLocale,
  catalog: MessageCatalog,
  englishCatalog: MessageCatalog
): CampaignLayoutBudgetReport {
  const overflows: CampaignLayoutOverflow[] = [];
  const unresolvedPlaceholderKeys: string[] = [];
  const longestBySlot: Record<CampaignLayoutSlotClass, number> = {
    button: 0,
    badge: 0,
    speaker: 0,
    title: 0,
    timer: 0,
    banner: 0,
    body: 0,
  };

  let maxExpansionRatioVsEn = 0;
  let worstExpansionKey = '';

  const keys = Object.keys(catalog).sort();
  for (const key of keys) {
    const raw = catalog[key];
    const slot = classifyCampaignLayoutSlot(key);
    const rendered = interpolateMessage(raw, STRESS_PLACEHOLDER_PARAMS);
    if (UNRESOLVED_TOKEN_RE.test(rendered)) {
      unresolvedPlaceholderKeys.push(key);
    }
    const len = rendered.length;
    if (len > longestBySlot[slot]) longestBySlot[slot] = len;

    const maxChars = CAMPAIGN_LAYOUT_CHAR_BUDGETS[slot];
    if (len > maxChars) {
      overflows.push({ key, slot, maxChars, actualChars: len, rendered });
    }

    const enRaw = englishCatalog[key];
    if (enRaw && enRaw.length >= 12) {
      const ratio = raw.length / enRaw.length;
      if (ratio > maxExpansionRatioVsEn) {
        maxExpansionRatioVsEn = Number(ratio.toFixed(2));
        worstExpansionKey = key;
      }
    }
  }

  return Object.freeze({
    ok: overflows.length === 0 && unresolvedPlaceholderKeys.length === 0,
    locale,
    checkedKeys: keys.length,
    maxExpansionRatioVsEn,
    worstExpansionKey,
    unresolvedPlaceholderKeys: Object.freeze(unresolvedPlaceholderKeys),
    overflows: Object.freeze(overflows),
    longestBySlot: Object.freeze(longestBySlot),
  });
}

export const CAMPAIGN_CATALOG_COMMAND_COUNT = CAMPAIGN_CATALOG.commandOrder.length;
