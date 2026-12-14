/**
 * Pure deterministic civilian archive reader, encounter-order ledger, missed-item &
 * scenery-loss recovery resolver, replay/per-faction spoiler filter, author-note
 * sanitizer, optional-voice state controller, and 100%-optional-plot verifier (#344).
 *
 * Browser-safe and simulation-pure: no DOM, storage, clock, RNG, fs, net, i18n, or UI imports.
 */

import { CAMPAIGN_BROADCASTS, CAMPAIGN_CATALOG, getCampaignCommand } from '../catalog.js';
import {
  AUTHOR_NOTE_EXCLUSIONS,
  CITY_ARCHIVE_MANIFEST,
  getMissionCalendarDay,
  isSourceAuthorOnly,
} from '../narrative/continuity.js';
import { getPlayerVisibleScriptEntries, SCRIPT_ENTRY_BY_ID } from '../narrative/register/index.js';
import {
  CAMPAIGN_COMMAND_IDS,
  narrativeDayOrder,
  type CampaignChapterId,
  type CampaignCommandId,
  type CampaignMissionId,
  type NarrativeDaySlot,
} from '../narrative/types.js';
import {
  createFreshCampaignProfileStore,
  DEFAULT_PROFILE_TIMESTAMP_ISO,
  recordCampaignArchiveItems,
  recordLastFreightCard,
  recordMissionVictory,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../profiles.js';
import {
  ARCHIVE_COLLECTION_IDS,
  CIVILIAN_ARCHIVE_COLLECTION_BY_ID,
  CIVILIAN_ARCHIVE_COLLECTIONS,
  CIVILIAN_ARCHIVE_INVESTIGATIONS,
  CIVILIAN_ARCHIVE_ITEM_BY_ID,
  CIVILIAN_ARCHIVE_ITEMS,
  PRESS_EDITIONS,
  RADIO_88_4_SEGMENTS,
} from './catalog.js';
import {
  ARCHIVE_INVESTIGATION_IDS,
  type ArchiveAlternateRecoveryPath,
  type ArchiveEncounterLedger,
  type ArchiveEncounterRecord,
  type ArchiveReaderContext,
  type ArchiveReaderView,
  type ArchiveRecoveryReason,
  type ArchiveValidationIssue,
  type ArchiveValidationOptions,
  type ArchiveValidationReport,
  type ArchiveVoiceStopReason,
  type CivilianArchiveItem,
  type OptionalPlotVerificationReport,
  type ProjectedArchiveEntry,
  type ProjectedInvestigationThread,
  type RecoverableArchiveOpportunity,
} from './types.js';

// ---------------------------------------------------------------------------
// Hard Author-Note & Staging Exclusion Boundary
// ---------------------------------------------------------------------------

const EXTRA_CITY_STAGING_SNIPPETS: readonly string[] = Object.freeze([
  'where it turns up',
  'where a first copy turns up',
  'where to find it.',
  'author note',
  'staging note',
  'full spoilers',
  'sealed history',
  'writer’s reference',
  "writer's reference",
  'for the player who kept the dog',
  'how to let it unfold',
  'five walks through the same evidence',
  'none of these papers needs a completion counter',
  'open after the last lift',
  'all dates measured from the fracture',
  'the twelve editions of the harbor light printed between',
  'she makes it out even if the building falls',
  'the new plate goes up whether or not he got there',
  'play one in each campaign.',
  'put both on the office turntable',
  'leave the top of the record in',
  'follow the thread through',
  'keep the school lesson until after',
  'read at the first visit to the commons',
  'leave the window of the evening seller lit',
  'use the stalls as fragments along the alleys',
  'save the laundromat’s little white dot for the last night',
  "save the laundromat's little white dot for the last night",
  'the driver who went back',
  'the coin comes home',
  'the lost addresses',
]);

export const FORBIDDEN_AUTHOR_NOTE_SNIPPETS: readonly string[] = Object.freeze([
  ...new Set([
    ...AUTHOR_NOTE_EXCLUSIONS.flatMap((e) => e.forbiddenSnippets).map((s) => s.toLowerCase()),
    ...EXTRA_CITY_STAGING_SNIPPETS.map((s) => s.toLowerCase()),
  ]),
]);

const AUTHOR_ONLY_LINK_RE =
  /\[[^\]]+\]\([^)]*(?:notes\.md|vesper\.md|field-guide\.md|progression\.md|fracture\.md#what-happened-to-the-bell)[^)]*\)/gi;

function normalizeForLeakCheck(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function findAuthorNoteLeaks(text: string): readonly string[] {
  if (!text) return [];
  const lowerRaw = text.toLowerCase();
  const normalized = normalizeForLeakCheck(text);
  const hits: string[] = [];
  for (const snippet of FORBIDDEN_AUTHOR_NOTE_SNIPPETS) {
    const normSnip = normalizeForLeakCheck(snippet);
    if (lowerRaw.includes(snippet) || (normSnip && normalized.includes(normSnip))) {
      hits.push(snippet);
    }
  }
  return hits;
}

/**
 * Strips staging footers (below `---`), author-only markdown links, and any line
 * matching a forbidden author-only snippet from raw text before player projection.
 */
export function sanitizeArchiveText(raw: string): string {
  const withoutFooter = raw.split(/\r?\n---\r?\n/)[0] ?? raw;
  const withoutAuthorLinks = withoutFooter.replace(AUTHOR_ONLY_LINK_RE, '');
  const keptLines: string[] = [];
  for (const line of withoutAuthorLinks.split(/\r?\n/)) {
    if (findAuthorNoteLeaks(line).length > 0) continue;
    keptLines.push(line);
  }
  return keptLines.join('\n').trim();
}

function collectPlayerFacingItemStrings(item: CivilianArchiveItem): readonly string[] {
  const fields: string[] = [
    item.title,
    item.subtitle ?? '',
    item.publicationDate,
    item.embeddedArtifactDate ?? '',
    item.audioDescription,
    item.silentTranscriptText,
    item.primaryDiscoveryLocation.placeLabel,
  ];
  for (const rec of item.alternateRecoveryPaths) {
    fields.push(rec.placeLabel, rec.custodian, rec.summary);
  }
  return fields;
}

/** Hard projection-time & validation-time author-note exclusion guard. */
export function isArchiveItemSafeForPlayer(item: CivilianArchiveItem): boolean {
  if (item.audience !== 'player' || item.availableToPlayers !== true) return false;
  if (item.requiredForMainPlot !== false) return false;
  if (isSourceAuthorOnly(item.sourceSheet, item.sourceSection)) return false;
  for (const field of collectPlayerFacingItemStrings(item)) {
    if (findAuthorNoteLeaks(field).length > 0) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Effective Day & Spoiler Cap Resolution (Early Chapter Replay & Per-Faction)
// ---------------------------------------------------------------------------

export interface ResolvedReaderTimeline {
  readonly effectiveDay: NarrativeDaySlot;
  readonly replayActive: boolean;
  readonly replayMissionId: CampaignMissionId | null;
  readonly effectiveFractureCompleted: boolean;
}

export function resolveEffectiveReaderTimeline(context: ArchiveReaderContext): ResolvedReaderTimeline {
  const missionDay = context.replayMissionId ? getMissionCalendarDay(context.replayMissionId) : undefined;
  const explicitCap = context.replayChapterDay ?? missionDay;
  if (explicitCap !== undefined) {
    const capOrder = narrativeDayOrder(explicitCap);
    const currentOrder = narrativeDayOrder(context.currentDay);
    const effectiveDay: NarrativeDaySlot = capOrder <= currentOrder ? explicitCap : context.currentDay;
    return {
      effectiveDay,
      replayActive: true,
      replayMissionId: context.replayMissionId ?? null,
      effectiveFractureCompleted: false,
    };
  }
  return {
    effectiveDay: context.currentDay,
    replayActive: false,
    replayMissionId: null,
    effectiveFractureCompleted: context.fractureCompleted,
  };
}

export function isItemAllowedAtTimeline(item: CivilianArchiveItem, timeline: ResolvedReaderTimeline): boolean {
  if (!isArchiveItemSafeForPlayer(item)) return false;
  if (narrativeDayOrder(item.inWorldDay) > narrativeDayOrder(timeline.effectiveDay)) return false;
  if (narrativeDayOrder(item.knowledgeGate.minDay) > narrativeDayOrder(timeline.effectiveDay)) return false;
  if (item.knowledgeGate.requiresFractureComplete && !timeline.effectiveFractureCompleted) return false;
  return true;
}

export function canDiscoverArchiveItemPrimary(item: CivilianArchiveItem, context: ArchiveReaderContext): boolean {
  const timeline = resolveEffectiveReaderTimeline(context);
  if (!isItemAllowedAtTimeline(item, timeline)) return false;
  const gate = item.knowledgeGate;
  if (gate.requiredCommands && !gate.requiredCommands.includes(context.commandId)) return false;
  if (gate.requiredMissionId && !(context.completedMissionIds ?? []).includes(gate.requiredMissionId)) return false;
  if (gate.requiredHomeVisitId && !(context.completedHomeVisitIds ?? []).includes(gate.requiredHomeVisitId)) {
    return false;
  }
  if (gate.requiredClueIds && gate.requiredClueIds.length > 0) {
    const witnessed = new Set(context.witnessedClueIds ?? []);
    for (const clueId of gate.requiredClueIds) {
      if (!witnessed.has(clueId)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Per-Command Encounter-Order Ledger
// ---------------------------------------------------------------------------

export function createArchiveLedger(commandId: CampaignCommandId): ArchiveEncounterLedger {
  return Object.freeze({
    commandId,
    encounters: Object.freeze([]),
    destroyedSceneryIds: Object.freeze([]),
  });
}

/**
 * Hydrates an encounter ledger strictly from ONE command's profile record (#331),
 * preserving the exact saved discovery order and never importing another command's items.
 */
export function createArchiveLedgerFromProfile(
  profile: CampaignCommandProfileRecord,
  options?: {
    readonly destroyedSceneryIds?: readonly string[];
    readonly timestampIso?: string;
  }
): ArchiveEncounterLedger {
  const ts = options?.timestampIso ?? profile.updatedAtIso ?? DEFAULT_PROFILE_TIMESTAMP_ISO;
  const encounters: ArchiveEncounterRecord[] = [];
  const seen = new Set<string>();
  for (const itemId of profile.archiveItemIds) {
    if (seen.has(itemId)) continue;
    const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(itemId);
    if (!item || !isArchiveItemSafeForPlayer(item)) continue;
    seen.add(itemId);
    encounters.push(
      Object.freeze({
        itemId,
        commandId: profile.commandId,
        encounterIndex: encounters.length,
        discoveredAtDay: item.inWorldDay,
        discoveredInChapterId: item.primaryDiscoveryLocation.chapterId,
        discoverySource: 'primary' as const,
        timestampIso: ts,
      })
    );
  }
  return Object.freeze({
    commandId: profile.commandId,
    encounters: Object.freeze(encounters),
    destroyedSceneryIds: Object.freeze([...new Set(options?.destroyedSceneryIds ?? [])]),
  });
}

export function recordSceneryLoss(ledger: ArchiveEncounterLedger, sceneryId: string): ArchiveEncounterLedger {
  const clean = sceneryId.trim();
  if (!clean || ledger.destroyedSceneryIds.includes(clean)) return ledger;
  return Object.freeze({
    ...ledger,
    destroyedSceneryIds: Object.freeze([...ledger.destroyedSceneryIds, clean]),
  });
}

export interface RecordArchiveEncounterInput {
  readonly itemId: string;
  readonly context: ArchiveReaderContext;
  readonly chapterId?: CampaignChapterId | 'any_home_desk';
  readonly timestampIso?: string;
}

export interface RecordArchiveEncounterResult {
  readonly ledger: ArchiveEncounterLedger;
  readonly added: boolean;
  readonly encounter: ArchiveEncounterRecord | null;
  readonly rejectionReason?: string;
}

function appendEncounterToLedger(
  ledger: ArchiveEncounterLedger,
  encounter: ArchiveEncounterRecord
): RecordArchiveEncounterResult {
  return {
    ledger: Object.freeze({
      ...ledger,
      encounters: Object.freeze([...ledger.encounters, encounter]),
    }),
    added: true,
    encounter,
  };
}

export function recordArchiveEncounter(
  ledger: ArchiveEncounterLedger,
  input: RecordArchiveEncounterInput
): RecordArchiveEncounterResult {
  if (ledger.commandId !== input.context.commandId) {
    return {
      ledger,
      added: false,
      encounter: null,
      rejectionReason: `Ledger belongs to "${ledger.commandId}", not "${input.context.commandId}".`,
    };
  }
  const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(input.itemId);
  if (!item) {
    return { ledger, added: false, encounter: null, rejectionReason: `Unknown archive item "${input.itemId}".` };
  }
  if (!isArchiveItemSafeForPlayer(item)) {
    return {
      ledger,
      added: false,
      encounter: null,
      rejectionReason: `Item "${input.itemId}" failed author-note gate.`,
    };
  }
  const existing = ledger.encounters.find((e) => e.itemId === item.itemId);
  if (existing) {
    return { ledger, added: false, encounter: existing };
  }
  if (!canDiscoverArchiveItemPrimary(item, input.context)) {
    return {
      ledger,
      added: false,
      encounter: null,
      rejectionReason: `Knowledge gate "${item.knowledgeGate.id}" not satisfied on Day ${String(input.context.currentDay)}.`,
    };
  }
  const timeline = resolveEffectiveReaderTimeline(input.context);
  return appendEncounterToLedger(
    ledger,
    Object.freeze({
      itemId: item.itemId,
      commandId: ledger.commandId,
      encounterIndex: ledger.encounters.length,
      discoveredAtDay: timeline.effectiveDay,
      discoveredInChapterId: input.chapterId ?? item.primaryDiscoveryLocation.chapterId,
      discoverySource: 'primary',
      timestampIso: input.timestampIso ?? DEFAULT_PROFILE_TIMESTAMP_ISO,
    })
  );
}

export function syncArchiveLedgerToProfile(
  store: CampaignProfileStore,
  ledger: ArchiveEncounterLedger,
  timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
): { readonly store: CampaignProfileStore; readonly addedIds: readonly string[] } {
  return recordCampaignArchiveItems(
    store,
    ledger.commandId,
    ledger.encounters.map((e) => e.itemId),
    timestampIso
  );
}

// ---------------------------------------------------------------------------
// Missed-Item & Scenery-Loss Alternate Recovery Resolver
// ---------------------------------------------------------------------------

function mergeDestroyedScenery(ledger: ArchiveEncounterLedger, context: ArchiveReaderContext): ReadonlySet<string> {
  return new Set([...ledger.destroyedSceneryIds, ...(context.destroyedSceneryIds ?? [])]);
}

function getActiveRecoveryReasons(
  item: CivilianArchiveItem,
  context: ArchiveReaderContext,
  destroyedScenery: ReadonlySet<string>,
  timeline: ResolvedReaderTimeline
): readonly ArchiveRecoveryReason[] {
  const reasons: ArchiveRecoveryReason[] = [];
  const loc = item.primaryDiscoveryLocation;
  if (loc.hostSceneryId && destroyedScenery.has(loc.hostSceneryId)) {
    reasons.push('scenery_destroyed');
  }
  const declinedVisits = context.declinedHomeVisitIds ?? [];
  if (
    loc.chapterId !== 'any_home_desk' &&
    (declinedVisits.includes(loc.chapterId as never) ||
      (loc.chapterId.endsWith('-home') && declinedVisits.some((vid) => vid.startsWith(`${context.commandId}-visit-`))))
  ) {
    reasons.push('missed_home_visit');
  }
  if (
    loc.chapterId !== 'any_home_desk' &&
    ((context.completedMissionIds ?? []).includes(loc.chapterId as CampaignMissionId) ||
      narrativeDayOrder(timeline.effectiveDay) > narrativeDayOrder(item.inWorldDay))
  ) {
    reasons.push('missed_in_mission');
  }
  if (loc.command !== 'shared' && loc.command !== context.commandId) {
    reasons.push('wrong_shore_campaign');
  }
  return reasons;
}

export function resolveArchiveRecoveryOptions(
  ledger: ArchiveEncounterLedger,
  itemId: string,
  context: ArchiveReaderContext
): readonly ArchiveAlternateRecoveryPath[] {
  if (ledger.commandId !== context.commandId) return [];
  if (ledger.encounters.some((e) => e.itemId === itemId)) return [];
  const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(itemId);
  if (!item) return [];
  const timeline = resolveEffectiveReaderTimeline(context);
  if (!isItemAllowedAtTimeline(item, timeline)) return [];

  const destroyed = mergeDestroyedScenery(ledger, context);
  const activeReasons = getActiveRecoveryReasons(item, context, destroyed, timeline);
  if (activeReasons.length === 0) return [];

  const out: ArchiveAlternateRecoveryPath[] = [];
  for (const path of item.alternateRecoveryPaths) {
    if (narrativeDayOrder(path.availableFromDay) > narrativeDayOrder(timeline.effectiveDay)) continue;
    if (path.command !== 'shared' && path.command !== context.commandId) continue;
    if (path.reason === 'scenery_destroyed') {
      if (!activeReasons.includes('scenery_destroyed')) continue;
      if (path.lostSceneryId && !destroyed.has(path.lostSceneryId)) continue;
      out.push(path);
    } else if (path.reason === 'missed_home_visit') {
      if (activeReasons.includes('missed_home_visit') || activeReasons.includes('missed_in_mission')) {
        out.push(path);
      }
    } else if (path.reason === 'missed_in_mission' || path.reason === 'post_chapter_reprint') {
      if (
        activeReasons.includes('missed_in_mission') ||
        activeReasons.includes('wrong_shore_campaign') ||
        activeReasons.includes('missed_home_visit')
      ) {
        out.push(path);
      }
    } else if (path.reason === 'wrong_shore_campaign' && activeReasons.includes('wrong_shore_campaign')) {
      out.push(path);
    }
  }
  return out;
}

export function listRecoverableArchiveItems(
  ledger: ArchiveEncounterLedger,
  context: ArchiveReaderContext
): readonly RecoverableArchiveOpportunity[] {
  const out: RecoverableArchiveOpportunity[] = [];
  for (const item of CIVILIAN_ARCHIVE_ITEMS) {
    const paths = resolveArchiveRecoveryOptions(ledger, item.itemId, context);
    if (paths.length === 0) continue;
    // Prefer scenery_destroyed recovery first when scenery was lost
    const preferred = paths.find((p) => p.reason === 'scenery_destroyed') ?? paths[0];
    out.push(
      Object.freeze({
        itemId: item.itemId,
        collectionId: item.collectionId,
        title: item.title,
        inWorldDay: item.inWorldDay,
        reason: preferred.reason,
        recoveryPath: preferred,
      })
    );
  }
  return out;
}

export interface RecoverMissedArchiveItemInput {
  readonly itemId: string;
  readonly context: ArchiveReaderContext;
  readonly preferredRecoveryPathId?: string;
  readonly timestampIso?: string;
}

export function recoverMissedArchiveItem(
  ledger: ArchiveEncounterLedger,
  input: RecoverMissedArchiveItemInput
): RecordArchiveEncounterResult {
  if (ledger.commandId !== input.context.commandId) {
    return {
      ledger,
      added: false,
      encounter: null,
      rejectionReason: `Ledger belongs to "${ledger.commandId}", not "${input.context.commandId}".`,
    };
  }
  const existing = ledger.encounters.find((e) => e.itemId === input.itemId);
  if (existing) return { ledger, added: false, encounter: existing };

  const options = resolveArchiveRecoveryOptions(ledger, input.itemId, input.context);
  if (options.length === 0) {
    return {
      ledger,
      added: false,
      encounter: null,
      rejectionReason: `No eligible alternate recovery path for "${input.itemId}" on Day ${String(input.context.currentDay)}.`,
    };
  }
  const chosen =
    (input.preferredRecoveryPathId ? options.find((o) => o.id === input.preferredRecoveryPathId) : undefined) ??
    options.find((o) => o.reason === 'scenery_destroyed') ??
    options.find((o) => o.reason === 'missed_home_visit') ??
    options[0];
  const timeline = resolveEffectiveReaderTimeline(input.context);
  return appendEncounterToLedger(
    ledger,
    Object.freeze({
      itemId: input.itemId,
      commandId: ledger.commandId,
      encounterIndex: ledger.encounters.length,
      discoveredAtDay: timeline.effectiveDay,
      discoveredInChapterId: chosen.recoveryChapterId,
      discoverySource: 'alternate_recovery',
      recoveryPathId: chosen.id,
      recoveryReason: chosen.reason,
      timestampIso: input.timestampIso ?? DEFAULT_PROFILE_TIMESTAMP_ISO,
    })
  );
}

// ---------------------------------------------------------------------------
// Pure Spoiler-Free Reader View Projection
// ---------------------------------------------------------------------------

/**
 * Projects a strictly spoiler-safe, encounter-ordered reader view for one command.
 *
 * - Never mutates `ledger` or `context`.
 * - During early-chapter replay (`replayChapterDay` or `replayMissionId`), hides all
 *   future-day discoveries and future headlines while keeping standing ledger intact.
 * - Strictly isolates commands so a fresh second faction sees zero items or headlines
 *   from another command's campaign.
 * - Filters every item through the author-note boundary at projection time.
 * - Emits zero completion counters.
 */
export function projectArchiveReaderView(
  ledger: ArchiveEncounterLedger,
  context: ArchiveReaderContext
): ArchiveReaderView {
  const timeline = resolveEffectiveReaderTimeline(context);
  const silentReadingMode = Boolean(context.silentReadingMode);
  const voicePlaybackEnabled = silentReadingMode ? false : (context.voicePlaybackEnabled ?? true);
  const activeVoiceItemId = silentReadingMode || !voicePlaybackEnabled ? null : (context.activeVoiceItemId ?? null);

  const sameCommandEncounters =
    ledger.commandId === context.commandId
      ? [...ledger.encounters].sort((a, b) => a.encounterIndex - b.encounterIndex)
      : [];

  const entries: ProjectedArchiveEntry[] = [];
  let hiddenFutureEncounterCount = 0;

  for (const encounter of sameCommandEncounters) {
    const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(encounter.itemId);
    if (!item || !isArchiveItemSafeForPlayer(item)) continue;
    const withinTimeline = isItemAllowedAtTimeline(item, timeline);
    if (!withinTimeline) {
      hiddenFutureEncounterCount += 1;
      continue;
    }
    const recoveryPath = encounter.recoveryPathId
      ? item.alternateRecoveryPaths.find((p) => p.id === encounter.recoveryPathId)
      : undefined;
    const voiceAvailable = item.optionalVoiceCueId !== null;
    entries.push(
      Object.freeze({
        item,
        encounter,
        voiceAvailable,
        voiceActive: voiceAvailable && activeVoiceItemId === item.itemId,
        silentReadingText: sanitizeArchiveText(item.silentTranscriptText),
        audioDescription: sanitizeArchiveText(item.audioDescription),
        recoveredViaAlternate: encounter.discoverySource === 'alternate_recovery',
        recoveryBadgeLabel: recoveryPath ? `RECOVERED · ${recoveryPath.custodian}` : null,
      })
    );
  }

  const visibleItemIdSet = new Set(entries.map((e) => e.item.itemId));
  const standingEncounteredSet = new Set(sameCommandEncounters.map((e) => e.itemId));

  // Public day items available up to effectiveDay (never leaks future headlines!)
  const availableDayItems = CIVILIAN_ARCHIVE_ITEMS.filter(
    (item) =>
      !standingEncounteredSet.has(item.itemId) &&
      isItemAllowedAtTimeline(item, timeline) &&
      (item.collectionId === 'city/press' || item.collectionId === 'city/radio') &&
      canDiscoverArchiveItemPrimary(item, context)
  );

  const recoverableOpportunities =
    ledger.commandId === context.commandId ? listRecoverableArchiveItems(ledger, context) : [];

  // Linked investigations: only reveal investigations & steps already reached at <= effectiveDay
  const investigations: ProjectedInvestigationThread[] = [];
  for (const inv of CIVILIAN_ARCHIVE_INVESTIGATIONS) {
    const discoveredItemIds = inv.itemIds.filter((id) => visibleItemIdSet.has(id));
    if (discoveredItemIds.length === 0) continue;

    const reachedScriptEntryIds: string[] = [];
    const visibleSteps = inv.steps.filter((step) => {
      if (narrativeDayOrder(step.minDay) > narrativeDayOrder(timeline.effectiveDay)) return false;
      if (step.itemId) return visibleItemIdSet.has(step.itemId);
      if (step.scriptEntryId) {
        const scriptEntry = SCRIPT_ENTRY_BY_ID.get(step.scriptEntryId);
        if (!scriptEntry) return false;
        const allowedCommand = step.command === 'shared' || step.command === context.commandId;
        if (!allowedCommand) return false;
        reachedScriptEntryIds.push(step.scriptEntryId);
        return true;
      }
      return false;
    });

    investigations.push(
      Object.freeze({
        id: inv.id,
        title: inv.title,
        discoveredItemIds: Object.freeze(discoveredItemIds),
        reachedScriptEntryIds: Object.freeze([...new Set(reachedScriptEntryIds)]),
        visibleSteps: Object.freeze(visibleSteps),
      })
    );
  }

  return Object.freeze({
    commandId: context.commandId,
    effectiveDay: timeline.effectiveDay,
    replayActive: timeline.replayActive,
    replayMissionId: timeline.replayMissionId,
    standingEncounterCount: sameCommandEncounters.length,
    hiddenFutureEncounterCount,
    silentReadingMode,
    voicePlaybackEnabled,
    activeVoiceItemId,
    entries: Object.freeze(entries),
    availableDayItems: Object.freeze(availableDayItems),
    recoverableOpportunities: Object.freeze(recoverableOpportunities),
    investigations: Object.freeze(investigations),
  });
}

// ---------------------------------------------------------------------------
// Optional Voice & Silent Reading Playback Controller
// ---------------------------------------------------------------------------

export interface ArchiveVoiceControllerOptions {
  readonly silentReadingMode?: boolean;
  readonly voicePlaybackEnabled?: boolean;
  readonly onPlayCue?: (cueId: string, item: CivilianArchiveItem) => void;
  readonly onStopCue?: (cueId: string, reason: ArchiveVoiceStopReason) => void;
}

export interface ArchiveVoiceState {
  readonly silentReadingMode: boolean;
  readonly voicePlaybackEnabled: boolean;
  readonly activeItemId: string | null;
  readonly activeCueId: string | null;
  readonly lastStopReason: ArchiveVoiceStopReason | null;
}

export interface ArchiveVoiceController {
  getState(): ArchiveVoiceState;
  setSilentReadingMode(silent: boolean): ArchiveVoiceState;
  setVoicePlaybackEnabled(enabled: boolean): ArchiveVoiceState;
  playItem(item: CivilianArchiveItem): boolean;
  stop(reason: ArchiveVoiceStopReason): void;
  handleUrgentOrder(): void;
  handleClose(): void;
}

export function createArchiveVoiceController(options: ArchiveVoiceControllerOptions = {}): ArchiveVoiceController {
  let silentReadingMode = Boolean(options.silentReadingMode);
  let voicePlaybackEnabled = silentReadingMode ? false : (options.voicePlaybackEnabled ?? true);
  let activeItemId: string | null = null;
  let activeCueId: string | null = null;
  let lastStopReason: ArchiveVoiceStopReason | null = null;

  const getState = (): ArchiveVoiceState =>
    Object.freeze({
      silentReadingMode,
      voicePlaybackEnabled,
      activeItemId,
      activeCueId,
      lastStopReason,
    });

  const stop = (reason: ArchiveVoiceStopReason): void => {
    if (activeCueId !== null) {
      const prevCue = activeCueId;
      activeCueId = null;
      activeItemId = null;
      lastStopReason = reason;
      options.onStopCue?.(prevCue, reason);
    }
  };

  return {
    getState,
    setSilentReadingMode(silent: boolean): ArchiveVoiceState {
      silentReadingMode = Boolean(silent);
      if (silentReadingMode) {
        voicePlaybackEnabled = false;
        stop('silent_mode_enabled');
      }
      return getState();
    },
    setVoicePlaybackEnabled(enabled: boolean): ArchiveVoiceState {
      if (silentReadingMode && enabled) {
        silentReadingMode = false;
      }
      voicePlaybackEnabled = Boolean(enabled);
      if (!voicePlaybackEnabled) {
        stop('user_stop');
      }
      return getState();
    },
    playItem(item: CivilianArchiveItem): boolean {
      if (silentReadingMode || !voicePlaybackEnabled || !item.optionalVoiceCueId) return false;
      if (!isArchiveItemSafeForPlayer(item)) return false;
      if (activeCueId !== null) stop('item_change');
      activeItemId = item.itemId;
      activeCueId = item.optionalVoiceCueId;
      lastStopReason = null;
      options.onPlayCue?.(item.optionalVoiceCueId, item);
      return true;
    },
    stop,
    handleUrgentOrder(): void {
      stop('urgent_order');
    },
    handleClose(): void {
      stop('close');
    },
  };
}

// ---------------------------------------------------------------------------
// Comprehensive Deterministic Archive Validator
// ---------------------------------------------------------------------------

function pushErr(
  errors: ArchiveValidationIssue[],
  code: string,
  message: string,
  subjectId?: string,
  file?: string
): void {
  errors.push(Object.freeze({ code, message, ...(subjectId ? { subjectId } : {}), ...(file ? { file } : {}) }));
}

export function validateCivilianArchive(options?: ArchiveValidationOptions): ArchiveValidationReport {
  const errors: ArchiveValidationIssue[] = [];
  let authorLeakCount = 0;

  // 1. All 10 collections match CITY_ARCHIVE_MANIFEST 1-to-1
  if (CIVILIAN_ARCHIVE_COLLECTIONS.length !== 10) {
    pushErr(errors, 'COLLECTION_COUNT', `Expected 10 archive collections, got ${CIVILIAN_ARCHIVE_COLLECTIONS.length}.`);
  }
  const manifestById = new Map(CITY_ARCHIVE_MANIFEST.map((m) => [m.id, m]));
  for (const colId of ARCHIVE_COLLECTION_IDS) {
    const col = CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get(colId);
    if (!col) {
      pushErr(errors, 'MISSING_COLLECTION', `Missing collection "${colId}".`, colId);
      continue;
    }
    const manifest = manifestById.get(col.manifestId);
    if (!manifest) {
      pushErr(errors, 'MANIFEST_MISMATCH', `Collection "${colId}" manifestId "${col.manifestId}" not found.`, colId);
    } else if (manifest.file !== col.sourceSheet) {
      pushErr(
        errors,
        'MANIFEST_FILE_MISMATCH',
        `Collection "${colId}" sourceSheet "${col.sourceSheet}" != "${manifest.file}".`,
        colId,
        col.sourceSheet
      );
    }
    if (col.itemIds.length === 0) {
      pushErr(errors, 'EMPTY_COLLECTION', `Collection "${colId}" has zero items.`, colId);
    }
    if (options?.fileExists && !options.fileExists(col.sourceSheet)) {
      pushErr(errors, 'MISSING_FILE', `Missing city archive file on disk: ${col.sourceSheet}`, colId, col.sourceSheet);
    }
  }

  // 2. All 12 press editions (Days 1..12) and 11 radio segments (1..11)
  if (PRESS_EDITIONS.length !== 12) {
    pushErr(errors, 'PRESS_EDITION_COUNT', `Expected 12 Harbor Light editions, got ${PRESS_EDITIONS.length}.`);
  }
  for (let day = 1; day <= 12; day += 1) {
    const ed = PRESS_EDITIONS[day - 1];
    if (!ed || ed.editionNumber !== day || ed.inWorldDay !== day) {
      pushErr(errors, 'PRESS_DAY_ORDER', `Press edition ${day} missing or misaligned.`, ed?.itemId);
    }
  }
  if (RADIO_88_4_SEGMENTS.length !== 11) {
    pushErr(errors, 'RADIO_SEGMENT_COUNT', `Expected 11 88.4 radio segments, got ${RADIO_88_4_SEGMENTS.length}.`);
  }
  for (let seg = 1; seg <= 11; seg += 1) {
    const r = RADIO_88_4_SEGMENTS[seg - 1];
    if (!r || r.radioSegmentNumber !== seg) {
      pushErr(errors, 'RADIO_SEGMENT_ORDER', `Radio segment ${seg} missing or misnumbered.`, r?.itemId);
    }
  }

  // 3. Per-item validation (dates, gates, recovery paths, optional flag, audio cues, zero author leaks)
  const seenItemIds = new Set<string>();
  for (const item of CIVILIAN_ARCHIVE_ITEMS) {
    if (seenItemIds.has(item.itemId)) {
      pushErr(errors, 'DUPLICATE_ITEM_ID', `Duplicate archive itemId "${item.itemId}".`, item.itemId);
    }
    seenItemIds.add(item.itemId);

    if (item.requiredForMainPlot !== false) {
      pushErr(errors, 'ARCHIVE_REQUIRED_FOR_PLOT', `Item "${item.itemId}" must be optional.`, item.itemId);
    }
    if (!item.publicationDate.trim() || !item.silentTranscriptText.trim() || !item.audioDescription.trim()) {
      pushErr(
        errors,
        'INCOMPLETE_ITEM',
        `Item "${item.itemId}" missing date, transcript, or audio description.`,
        item.itemId
      );
    }
    if (item.alternateRecoveryPaths.length === 0) {
      pushErr(errors, 'MISSING_RECOVERY_PATH', `Item "${item.itemId}" has no alternate recovery path.`, item.itemId);
    }
    if (!isArchiveItemSafeForPlayer(item)) {
      authorLeakCount += 1;
      pushErr(
        errors,
        'AUTHOR_NOTE_LEAK',
        `Item "${item.itemId}" failed author-note isolation check.`,
        item.itemId,
        item.sourceSheet
      );
    }
    if (item.optionalVoiceCueId) {
      if (options?.forbiddenAudioCueIds?.has(item.optionalVoiceCueId)) {
        pushErr(
          errors,
          'FORBIDDEN_AUDIO_CUE',
          `Item "${item.itemId}" references forbidden audio cue "${item.optionalVoiceCueId}".`,
          item.itemId
        );
      }
      if (options?.validAudioCueIds && !options.validAudioCueIds.has(item.optionalVoiceCueId)) {
        pushErr(
          errors,
          'UNKNOWN_AUDIO_CUE',
          `Item "${item.itemId}" references unknown audio cue "${item.optionalVoiceCueId}".`,
          item.itemId
        );
      }
    }
    if (options?.readFile) {
      const content = options.readFile(item.sourceSheet);
      if (content !== null) {
        const normDoc = normalizeForLeakCheck(content);
        const normSec = normalizeForLeakCheck(item.sourceSection);
        if (!normDoc.includes(normSec)) {
          pushErr(
            errors,
            'MISSING_SOURCE_SECTION',
            `Section "${item.sourceSection}" not found in ${item.sourceSheet}.`,
            item.itemId,
            item.sourceSheet
          );
        }
      }
    }
  }

  // 4. All 5 linked investigations & #327 script register links
  if (CIVILIAN_ARCHIVE_INVESTIGATIONS.length !== ARCHIVE_INVESTIGATION_IDS.length) {
    pushErr(
      errors,
      'INVESTIGATION_COUNT',
      `Expected 5 linked investigations, got ${CIVILIAN_ARCHIVE_INVESTIGATIONS.length}.`
    );
  }
  for (const inv of CIVILIAN_ARCHIVE_INVESTIGATIONS) {
    if (findAuthorNoteLeaks(inv.title).length > 0 || findAuthorNoteLeaks(inv.leadSummary).length > 0) {
      authorLeakCount += 1;
      pushErr(errors, 'INVESTIGATION_AUTHOR_LEAK', `Investigation "${inv.id}" leaked an author-only phrase.`, inv.id);
    }
    for (const itemId of inv.itemIds) {
      if (!CIVILIAN_ARCHIVE_ITEM_BY_ID.has(itemId)) {
        pushErr(errors, 'UNKNOWN_INV_ITEM', `Investigation "${inv.id}" references missing item "${itemId}".`, inv.id);
      }
    }
    for (const scriptId of inv.linkedScriptEntryIds) {
      const entry = SCRIPT_ENTRY_BY_ID.get(scriptId);
      if (!entry || entry.audience !== 'player' || entry.availableToPlayers !== true) {
        pushErr(
          errors,
          'UNKNOWN_INV_SCRIPT',
          `Investigation "${inv.id}" references missing or non-player script entry "${scriptId}".`,
          inv.id
        );
      }
    }
  }

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    summary: Object.freeze({
      collectionCount: CIVILIAN_ARCHIVE_COLLECTIONS.length,
      itemCount: CIVILIAN_ARCHIVE_ITEMS.length,
      pressEditionCount: PRESS_EDITIONS.length,
      radioSegmentCount: RADIO_88_4_SEGMENTS.length,
      investigationCount: CIVILIAN_ARCHIVE_INVESTIGATIONS.length,
      authorLeakCount,
    }),
  });
}

// ---------------------------------------------------------------------------
// 100% Optional Plot Verification (Skipping Every Archive Item)
// ---------------------------------------------------------------------------

/**
 * Proves programmatically across all 5 commands that completing an entire campaign
 * while discovering ZERO civilian archive items (`archiveItemIds = []`) still unlocks
 * 100% of mandatory mission objectives, briefings, broadcasts, and Fracture / Last Lift plot beats.
 */
export function verifyZeroArchiveMainPlotCompleteness(): OptionalPlotVerificationReport {
  const issues: string[] = [];
  const verifiedCommands: CampaignCommandId[] = [];
  const archiveIdSet = new Set(CIVILIAN_ARCHIVE_ITEMS.map((i) => i.itemId));
  let store = createFreshCampaignProfileStore();

  for (const commandId of CAMPAIGN_COMMAND_IDS) {
    const cmdDef = getCampaignCommand(commandId, CAMPAIGN_CATALOG);
    for (const mission of cmdDef.missions) {
      for (const obj of mission.objectives) {
        if (obj.priority !== 'primary') continue;
        for (const req of obj.prerequisites ?? []) {
          if (archiveIdSet.has(req)) {
            issues.push(`Primary objective "${obj.id}" in "${mission.id}" depends on archive item "${req}".`);
          }
        }
      }
      const res = recordMissionVictory(store, {
        missionId: mission.id,
        commandId,
        archiveItemIds: [],
        viewedBroadcastIds: [
          ...(mission.narrative.broadcastBefore ? [mission.narrative.broadcastBefore] : []),
          ...(mission.narrative.broadcastAfter ? [mission.narrative.broadcastAfter] : []),
        ],
      });
      store = res.store;
    }

    const firstLiftOption = CAMPAIGN_CATALOG.ending.roadChoices[commandId].options[0];
    const liftRes = recordLastFreightCard(store, {
      commandId,
      optionId: firstLiftOption.id,
    });
    store = liftRes.store;

    const finalProfile = store.commands[commandId];
    if (finalProfile.archiveItemIds.length !== 0) {
      issues.push(`${commandId} unexpectedly recorded archive items when skipping all archive items.`);
    }
    if (finalProfile.completedMissionIds.length !== 9) {
      issues.push(
        `${commandId} completed ${finalProfile.completedMissionIds.length}/9 missions without archive items.`
      );
    }
    if (!finalProfile.endingUnlocked || !finalProfile.endingCompleted || !finalProfile.lastFreightCard) {
      issues.push(`${commandId} failed to unlock/complete Last Lift without archive items.`);
    }

    // Confirm all mandatory script beats for this command + shared broadcasts/ending need zero archive items
    const mandatoryEntries = getPlayerVisibleScriptEntries().filter(
      (e) => (e.command === commandId || e.command === 'shared') && e.kind !== 'side_street' && e.kind !== 'home_visit'
    );
    for (const entry of mandatoryEntries) {
      if (entry.knowledgePrerequisite.witnessRule === 'archive_discovery') {
        issues.push(`Mandatory plot beat "${entry.id}" requires archive_discovery.`);
      }
      for (const flag of entry.knowledgePrerequisite.requiredFlags ?? []) {
        if (archiveIdSet.has(flag)) {
          issues.push(`Mandatory plot beat "${entry.id}" requires archive flag "${flag}".`);
        }
      }
    }
    if (CAMPAIGN_BROADCASTS.length !== 4) {
      issues.push(`Expected 4 mandatory campaign broadcasts, found ${CAMPAIGN_BROADCASTS.length}.`);
    }
    verifiedCommands.push(commandId);
  }

  return Object.freeze({
    ok: issues.length === 0,
    verifiedCommands: Object.freeze(verifiedCommands),
    issues: Object.freeze(issues),
  });
}
