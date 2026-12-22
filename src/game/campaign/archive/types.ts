/**
 * Pure immutable types and helper constructors for Vesper's civilian archive (#344).
 *
 * Covers all ten `docs/campaign/city/*.md` collections, twelve Harbor Light morning
 * paper editions, eleven 88.4 radio segments, five linked investigations, item-level
 * publication vs. embedded artifact dates, witness/day knowledge gates, missed-item
 * & scenery-loss alternate recovery paths, and strict author-note isolation.
 *
 * Browser-safe and simulation-pure: no DOM, storage, clock, RNG, fs, or UI imports.
 */

import type {
  CampaignCalendarDay,
  CampaignChapterId,
  CampaignCommandId,
  CampaignHomeVisitId,
  CampaignMissionId,
  NarrativeDaySlot,
  WitnessChannelRule,
} from '../narrative/types.js';
import type { SurveyGridCoord } from '../types.js';

export const ARCHIVE_COLLECTION_IDS = [
  'city/ships',
  'city/exchange',
  'city/late',
  'city/commons',
  'city/inside',
  'city/press',
  'city/radio',
  'city/seven-rooms',
  'city/higher',
  'city/after',
] as const;

export type ArchiveCollectionId = (typeof ARCHIVE_COLLECTION_IDS)[number];

export type ArchiveCollectionPhase = 'before_the_nine' | 'during_campaign' | 'from_other_side';

export type ArchiveItemKind =
  | 'film_reel'
  | 'market_review'
  | 'night_guide'
  | 'park_guide'
  | 'testimony'
  | 'press_edition'
  | 'radio_broadcast'
  | 'dossier'
  | 'housing_file'
  | 'post_fracture_mail';

export const ARCHIVE_INVESTIGATION_IDS = [
  'inv-old-cranes-hand',
  'inv-find-front-door',
  'inv-price-single-tooth',
  'inv-gardeners-foot',
  'inv-wait-for-bus',
] as const;

export type ArchiveInvestigationId = (typeof ARCHIVE_INVESTIGATION_IDS)[number];

export type ArchiveDiscoveryTrigger =
  | 'field_inspection'
  | 'dawn_paper_chair'
  | 'radio_dial'
  | 'home_desk'
  | 'side_street'
  | 'post_fracture_mail';

export type ArchiveRecoveryReason =
  | 'scenery_destroyed'
  | 'missed_in_mission'
  | 'missed_home_visit'
  | 'wrong_shore_campaign'
  | 'post_chapter_reprint';

export interface ArchiveKnowledgeGate {
  readonly id: string;
  readonly minDay: NarrativeDaySlot;
  readonly requiredCommands?: readonly CampaignCommandId[];
  readonly requiredMissionId?: CampaignMissionId;
  readonly requiredHomeVisitId?: CampaignHomeVisitId;
  readonly requiresFractureComplete?: boolean;
  readonly requiredWitnessRule: WitnessChannelRule;
  readonly requiredClueIds?: readonly string[];
  readonly description: string;
}

export interface ArchiveDiscoveryLocation {
  readonly id: string;
  readonly chapterId: CampaignChapterId | 'any_home_desk';
  readonly command: CampaignCommandId | 'shared';
  readonly coord?: SurveyGridCoord;
  readonly placeLabel: string;
  readonly trigger: ArchiveDiscoveryTrigger;
  readonly hostSceneryId?: string;
}

export interface ArchiveAlternateRecoveryPath {
  readonly id: string;
  readonly reason: ArchiveRecoveryReason;
  readonly lostSceneryId?: string;
  readonly availableFromDay: NarrativeDaySlot;
  readonly recoveryChapterId: CampaignChapterId | 'any_home_desk';
  readonly command: CampaignCommandId | 'shared';
  readonly placeLabel: string;
  readonly custodian: string;
  readonly summary: string;
}

export interface CivilianArchiveItem {
  readonly itemId: string;
  readonly collectionId: ArchiveCollectionId;
  readonly manifestId: string;
  readonly kind: ArchiveItemKind;
  readonly title: string;
  readonly subtitle?: string;
  readonly sourceSheet: string;
  readonly sourceSection: string;
  readonly publicationDate: string;
  readonly embeddedArtifactDate?: string;
  readonly inWorldDay: NarrativeDaySlot;
  readonly broadcastTimestamp?: string;
  readonly editionNumber?: number;
  readonly radioSegmentNumber?: number;
  readonly knowledgeGate: ArchiveKnowledgeGate;
  readonly primaryDiscoveryLocation: ArchiveDiscoveryLocation;
  readonly alternateRecoveryPaths: readonly ArchiveAlternateRecoveryPath[];
  readonly requiredForMainPlot: false;
  readonly optionalVoiceCueId: string | null;
  readonly audioDescription: string;
  readonly silentTranscriptText: string;
  readonly investigationIds: readonly ArchiveInvestigationId[];
  readonly audience: 'player';
  readonly availableToPlayers: true;
}

export interface CivilianArchiveCollection {
  readonly id: ArchiveCollectionId;
  readonly manifestId: string;
  readonly title: string;
  readonly phase: ArchiveCollectionPhase;
  readonly sourceSheet: string;
  readonly summary: string;
  readonly inWorldTimestamp: string;
  readonly earliestPlayerDay: NarrativeDaySlot;
  readonly firstCopyLocation: string;
  readonly exclusionIds: readonly string[];
  readonly itemIds: readonly string[];
}

export interface ArchiveInvestigationStep {
  readonly stepId: string;
  readonly order: number;
  readonly label: string;
  readonly itemId?: string;
  readonly scriptEntryId?: string;
  readonly command: CampaignCommandId | 'shared';
  readonly minDay: NarrativeDaySlot;
}

export interface CivilianArchiveInvestigation {
  readonly id: ArchiveInvestigationId;
  readonly title: string;
  readonly leadSummary: string;
  readonly itemIds: readonly string[];
  readonly linkedScriptEntryIds: readonly string[];
  readonly steps: readonly ArchiveInvestigationStep[];
}

export interface ArchiveEncounterRecord {
  readonly itemId: string;
  readonly commandId: CampaignCommandId;
  readonly encounterIndex: number;
  readonly discoveredAtDay: NarrativeDaySlot;
  readonly discoveredInChapterId: CampaignChapterId | 'any_home_desk';
  readonly discoverySource: 'primary' | 'alternate_recovery';
  readonly recoveryPathId?: string;
  readonly recoveryReason?: ArchiveRecoveryReason;
  readonly timestampIso: string;
}

export interface ArchiveEncounterLedger {
  readonly commandId: CampaignCommandId;
  readonly encounters: readonly ArchiveEncounterRecord[];
  readonly destroyedSceneryIds: readonly string[];
}

export interface ArchiveReaderContext {
  readonly commandId: CampaignCommandId;
  readonly currentDay: NarrativeDaySlot;
  readonly replayChapterDay?: CampaignCalendarDay;
  readonly replayMissionId?: CampaignMissionId;
  readonly fractureCompleted: boolean;
  readonly completedMissionIds?: readonly CampaignMissionId[];
  readonly completedHomeVisitIds?: readonly CampaignHomeVisitId[];
  readonly declinedHomeVisitIds?: readonly CampaignHomeVisitId[];
  readonly witnessedClueIds?: readonly string[];
  readonly destroyedSceneryIds?: readonly string[];
  readonly silentReadingMode?: boolean;
  readonly voicePlaybackEnabled?: boolean;
  readonly activeVoiceItemId?: string | null;
}

export interface ProjectedArchiveEntry {
  readonly item: CivilianArchiveItem;
  readonly encounter: ArchiveEncounterRecord;
  readonly voiceAvailable: boolean;
  readonly voiceActive: boolean;
  readonly silentReadingText: string;
  readonly audioDescription: string;
  readonly recoveredViaAlternate: boolean;
  readonly recoveryBadgeLabel: string | null;
}

export interface ProjectedInvestigationThread {
  readonly id: ArchiveInvestigationId;
  readonly title: string;
  readonly discoveredItemIds: readonly string[];
  readonly reachedScriptEntryIds: readonly string[];
  readonly visibleSteps: readonly ArchiveInvestigationStep[];
}

export interface RecoverableArchiveOpportunity {
  readonly itemId: string;
  readonly collectionId: ArchiveCollectionId;
  readonly title: string;
  readonly inWorldDay: NarrativeDaySlot;
  readonly reason: ArchiveRecoveryReason;
  readonly recoveryPath: ArchiveAlternateRecoveryPath;
}

export interface ArchiveReaderView {
  readonly commandId: CampaignCommandId;
  readonly effectiveDay: NarrativeDaySlot;
  readonly replayActive: boolean;
  readonly replayMissionId: CampaignMissionId | null;
  readonly standingEncounterCount: number;
  readonly hiddenFutureEncounterCount: number;
  readonly silentReadingMode: boolean;
  readonly voicePlaybackEnabled: boolean;
  readonly activeVoiceItemId: string | null;
  readonly entries: readonly ProjectedArchiveEntry[];
  readonly availableDayItems: readonly CivilianArchiveItem[];
  readonly recoverableOpportunities: readonly RecoverableArchiveOpportunity[];
  readonly investigations: readonly ProjectedInvestigationThread[];
}

export type ArchiveVoiceStopReason = 'close' | 'urgent_order' | 'user_stop' | 'silent_mode_enabled' | 'item_change';

export interface ArchiveValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly subjectId?: string;
  readonly file?: string;
}

export interface ArchiveValidationOptions {
  readonly fileExists?: (relPath: string) => boolean;
  readonly readFile?: (relPath: string) => string | null;
  readonly validAudioCueIds?: ReadonlySet<string>;
  readonly forbiddenAudioCueIds?: ReadonlySet<string>;
}

export interface ArchiveValidationReport {
  readonly ok: boolean;
  readonly errors: readonly ArchiveValidationIssue[];
  readonly summary: {
    readonly collectionCount: number;
    readonly itemCount: number;
    readonly pressEditionCount: number;
    readonly radioSegmentCount: number;
    readonly investigationCount: number;
    readonly authorLeakCount: number;
  };
}

export interface OptionalPlotVerificationReport {
  readonly ok: boolean;
  readonly verifiedCommands: readonly CampaignCommandId[];
  readonly issues: readonly string[];
}

// ---------------------------------------------------------------------------
// Compact pure constructors (keeps catalog data concise and clone-free)
// ---------------------------------------------------------------------------

export function makeGate(
  id: string,
  minDay: NarrativeDaySlot,
  requiredWitnessRule: WitnessChannelRule,
  description: string,
  extra?: {
    readonly requiredCommands?: readonly CampaignCommandId[];
    readonly requiredMissionId?: CampaignMissionId;
    readonly requiredHomeVisitId?: CampaignHomeVisitId;
    readonly requiresFractureComplete?: boolean;
    readonly requiredClueIds?: readonly string[];
  }
): ArchiveKnowledgeGate {
  return Object.freeze({
    id,
    minDay,
    requiredWitnessRule,
    description,
    ...(extra?.requiredCommands ? { requiredCommands: Object.freeze([...extra.requiredCommands]) } : {}),
    ...(extra?.requiredMissionId ? { requiredMissionId: extra.requiredMissionId } : {}),
    ...(extra?.requiredHomeVisitId ? { requiredHomeVisitId: extra.requiredHomeVisitId } : {}),
    ...(extra?.requiresFractureComplete ? { requiresFractureComplete: true } : {}),
    ...(extra?.requiredClueIds ? { requiredClueIds: Object.freeze([...extra.requiredClueIds]) } : {}),
  });
}

export function makeLocation(
  id: string,
  chapterId: CampaignChapterId | 'any_home_desk',
  command: CampaignCommandId | 'shared',
  placeLabel: string,
  trigger: ArchiveDiscoveryTrigger,
  extra?: { readonly coord?: SurveyGridCoord; readonly hostSceneryId?: string }
): ArchiveDiscoveryLocation {
  return Object.freeze({
    id,
    chapterId,
    command,
    placeLabel,
    trigger,
    ...(extra?.coord ? { coord: extra.coord } : {}),
    ...(extra?.hostSceneryId ? { hostSceneryId: extra.hostSceneryId } : {}),
  });
}

export function makeRecovery(
  id: string,
  reason: ArchiveRecoveryReason,
  availableFromDay: NarrativeDaySlot,
  recoveryChapterId: CampaignChapterId | 'any_home_desk',
  command: CampaignCommandId | 'shared',
  placeLabel: string,
  custodian: string,
  summary: string,
  lostSceneryId?: string
): ArchiveAlternateRecoveryPath {
  return Object.freeze({
    id,
    reason,
    availableFromDay,
    recoveryChapterId,
    command,
    placeLabel,
    custodian,
    summary,
    ...(lostSceneryId ? { lostSceneryId } : {}),
  });
}

export type CompactArchiveItemSpec = Omit<
  CivilianArchiveItem,
  'requiredForMainPlot' | 'audience' | 'availableToPlayers' | 'investigationIds'
> & {
  readonly investigationIds?: readonly ArchiveInvestigationId[];
};

export function makeArchiveItem(spec: CompactArchiveItemSpec): CivilianArchiveItem {
  return Object.freeze({
    itemId: spec.itemId,
    collectionId: spec.collectionId,
    manifestId: spec.manifestId,
    kind: spec.kind,
    title: spec.title,
    ...(spec.subtitle ? { subtitle: spec.subtitle } : {}),
    sourceSheet: spec.sourceSheet,
    sourceSection: spec.sourceSection,
    publicationDate: spec.publicationDate,
    ...(spec.embeddedArtifactDate ? { embeddedArtifactDate: spec.embeddedArtifactDate } : {}),
    inWorldDay: spec.inWorldDay,
    ...(spec.broadcastTimestamp ? { broadcastTimestamp: spec.broadcastTimestamp } : {}),
    ...(spec.editionNumber !== undefined ? { editionNumber: spec.editionNumber } : {}),
    ...(spec.radioSegmentNumber !== undefined ? { radioSegmentNumber: spec.radioSegmentNumber } : {}),
    knowledgeGate: spec.knowledgeGate,
    primaryDiscoveryLocation: spec.primaryDiscoveryLocation,
    alternateRecoveryPaths: Object.freeze([...spec.alternateRecoveryPaths]),
    requiredForMainPlot: false as const,
    optionalVoiceCueId: spec.optionalVoiceCueId,
    audioDescription: spec.audioDescription,
    silentTranscriptText: spec.silentTranscriptText,
    investigationIds: Object.freeze(spec.investigationIds ? [...spec.investigationIds] : []),
    audience: 'player' as const,
    availableToPlayers: true as const,
  });
}
