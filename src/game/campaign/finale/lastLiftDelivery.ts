/**
 * Deterministic Post-Fracture Last Lift Passenger Choice, Ten Outcomes,
 * Broken-World / Reflection Reveal, Three-Part Epilogue, Checkpoint Resume,
 * and Skirmish-Safe Menu Transition Controller (#403).
 *
 * Implements the post-Fracture arc across all five commands:
 * - Exposes strictly the 2 passenger groups belonging to the active command's
 *   approach road (rejecting groups from the other 4 roads and never assuming
 *   or revealing what the other 4 commands chose).
 * - Lets the player listen to both waiting groups (verbatim transcripts &
 *   silent-play audio descriptions), reserve either group, reverse or clear
 *   the reservation freely, and commit ONLY via an explicit `ringFreightBell()`
 *   order — with zero countdown, zero score, zero forced rescue, and
 *   `canUseAsShield: false`.
 * - Authors all 10 outcomes (5 commands x 2 groups) with exact local carryover
 *   modifiers (Venn & Apricot Street, Rill & staircase/piano, Tik's hidden
 *   ascent & private "For you" letter, Fen/growers/children/Gale's chair/hotel
 *   lodgers, and the printed street name & 1..9 surviving tractor bells).
 * - Builds ONE `CampaignFreightManifestCard` via `#331` `recordLastFreightCard`
 *   preserving both the single committed manifest and both heard calls
 *   (`heardOptionIds`) independently per command.
 * - Stages the short freight-shaft return (never cutting straight to space),
 *   lets the player discover broken Vesper by panning past the highway sign OR
 *   through the office-window reflection (staying with the car / reduced
 *   motion), and delivers the three-part epilogue:
 *     1. Month 11 Containment ("How to carry a sun" — five-command gap design
 *        bridging to modern skirmish Core handling)
 *     2. The Hospital Dispute on Blackout Megaplex (04:00 spider heist & four
 *        perspectives from `city/after.md`)
 *     3. Command-Specific Personal Last Scene (name / lesson / letter /
 *        inquiry / knock)
 * - Supports deterministic save/checkpoint resume on either side of ringing
 *   the bell without double-firing or mutating the committed manifest, and
 *   returns cleanly to the main menu leaving skirmish map generation,
 *   modern Relic rules, and the other four commands untouched.
 *
 * Pure deterministic module:
 * zero DOM, storage, fs, net, engine, ui, factionLore, or i18n imports.
 */

import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  recordCommittedIrreversibleEvent,
  type CampaignCheckpointBundleStore,
} from '../checkpoints.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import type { CampaignEventBus } from '../events.js';
import { FACTION_CALLSIGNS } from '../narrative/cast.js';
import { TRACTOR_COUNT_RULES } from '../narrative/continuity.js';
import {
  DEFAULT_PROFILE_TIMESTAMP_ISO,
  buildFreightManifestCard,
  clearActiveRun,
  dedupeStrings,
  normalizeIsoTimestamp,
  recordLastFreightCard,
  type CampaignCommandProfileRecord,
  type CampaignFreightManifestCard,
  type CampaignProfileStore,
} from '../profiles.js';
import { canonicalJsonStringify, computeCanonicalHash } from '../runtime/scenarioEngine.js';
import { CAMPAIGN_SIM_DT, CAMPAIGN_SIM_STEP_MS } from '../runtime/types.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignEndingId,
  type CampaignHomeVisitId,
  type SurveyGridCoord,
} from '../types.js';
import type { FractureStageController } from './fractureStage.js';
import { FRACTURE_CODA_SCORE_CUE_ID, FRACTURE_CODA_SCORE_TRACK_ID, JOINT_YARD_LATHE_SFX_CUE_ID } from './types.js';

// ============================================================================
// Constants & Immutable Delivery Rules
// ============================================================================

export const LAST_LIFT_DELIVERY_SCHEMA_VERSION = 1 as const;
export const LAST_LIFT_CHECKPOINT_FORMAT = 'malfuture-last-lift-delivery-checkpoint' as const;
export const CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID = `${CAMPAIGN_ENDING_ID}:freight_bell_committed` as const;

export const LAST_LIFT_ASCENT_DURATION_MS = 6_000 as const;
export const LAST_LIFT_REFLECTION_HOLD_MS = 8_000 as const;
export const LAST_LIFT_PICTURE_REST_MS = 4_000 as const;

export const LAST_LIFT_EPILOGUE_STAGE_ORDER = Object.freeze([
  'month11_containment',
  'hospital_dispute',
  'personal_closing',
] as const);
export type LastLiftEpilogueStageId = (typeof LAST_LIFT_EPILOGUE_STAGE_ORDER)[number];

export type LastLiftClosingBeatKind = 'name' | 'lesson' | 'letter' | 'inquiry' | 'knock';

export const LAST_LIFT_CLOSING_BEATS: Readonly<Record<CampaignCommandId, LastLiftClosingBeatKind>> = Object.freeze({
  ironbloom: 'name',
  glassbone: 'lesson',
  chitin: 'letter',
  aurelia: 'inquiry',
  rustborn: 'knock',
});

export interface LastLiftDeliveryRules {
  readonly countdownSec: null;
  readonly scorePoints: null;
  readonly forcedRescue: false;
  readonly canUseAsShield: false;
  readonly canMoveBothGroups: false;
  readonly winAlreadyEarnedAtWhiteLine: true;
  readonly otherFourRoadsHidden: true;
  readonly requiresOtherFactionWins: false;
  readonly withheldSixthEnding: false;
  readonly skirmishMapGenUntouched: true;
  readonly skirmishRelicRulesUntouched: true;
  readonly ascendanceDurationSec: 300;
  readonly maxVaultCores: 5;
  readonly vaultTierCount: 3;
}

export const LAST_LIFT_DELIVERY_RULES: LastLiftDeliveryRules = Object.freeze({
  countdownSec: null,
  scorePoints: null,
  forcedRescue: false,
  canUseAsShield: false,
  canMoveBothGroups: false,
  winAlreadyEarnedAtWhiteLine: true,
  otherFourRoadsHidden: true,
  requiresOtherFactionWins: false,
  withheldSixthEnding: false,
  skirmishMapGenUntouched: true,
  skirmishRelicRulesUntouched: true,
  ascendanceDurationSec: 300,
  maxVaultCores: 5,
  vaultTierCount: 3,
});

// ============================================================================
// Public Contract Types
// ============================================================================

export type LastLiftDeliveryPhase =
  | 'passenger_choice'
  | 'lift_ascent'
  | 'world_reveal'
  | 'epilogue'
  | 'completed_ready_for_menu'
  | 'returned_to_menu';

export type LastLiftCommitmentSide =
  | 'pre_commitment'
  | 'post_commitment_ascent'
  | 'post_commitment_reveal'
  | 'post_commitment_epilogue'
  | 'returned_to_menu';

export type BrokenWorldRevealMethod = 'free_camera_pan' | 'window_reflection';

export type LastLiftDeliveryErrorCode =
  | 'WRONG_ROAD_OPTION'
  | 'UNKNOWN_OPTION'
  | 'NO_RESERVATION'
  | 'RESERVATION_MISMATCH'
  | 'EXPLICIT_BELL_RING_REQUIRED'
  | 'ALREADY_COMMITTED'
  | 'NOT_COMMITTED'
  | 'PASSENGERS_CANNOT_BE_USED_AS_SHIELD'
  | 'WORLD_REVEAL_NOT_ACTIVE'
  | 'WORLD_NOT_YET_REVEALED'
  | 'EPILOGUE_NOT_COMPLETE'
  | 'NO_RETRY_AFTER_COMMITMENT'
  | 'INVALID_CHECKPOINT'
  | 'CHECKSUM_MISMATCH'
  | 'UNSUPPORTED_SCHEMA_VERSION';

export interface LastLiftDialogueTurn {
  readonly speakerId: string;
  readonly speakerName: string;
  readonly line: string;
  readonly mediumBadge: string;
}

export interface LastLiftTimedCaption {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly speaker: string | null;
  readonly mediumBadge: string;
  readonly text: string;
  readonly plainAudioDescription: string;
}

export interface LastLiftReducedMotionFrame {
  readonly frameId: string;
  readonly title: string;
  readonly anchorCoord: SurveyGridCoord;
  readonly compositionDescription: string;
  readonly visualCues: readonly string[];
}

export interface LastLiftCarryoverInput {
  readonly vennAlive?: boolean;
  readonly ironbloomStreetName?: string;
  readonly rillKeptVoice?: boolean;
  readonly staircaseAccountSettled?: boolean;
  readonly dogSilhouetteKept?: boolean;
  readonly grandmotherReunited?: boolean;
  readonly clutchesSaved?: number;
  readonly hotelLodgersGaleNameplate?: boolean;
  readonly lecternPlaqueRecovered?: boolean;
  readonly printedStreetName?: string;
  readonly survivingTractorCount?: number;
  readonly localStoryFlags?: Readonly<Record<string, boolean | string | number>>;
}

export interface LastLiftLocalCarryover {
  readonly vennAlive: boolean;
  readonly ironbloomStreetName: string;
  readonly rillKeptVoice: boolean;
  readonly staircaseAccountSettled: boolean;
  readonly dogSilhouetteKept: boolean;
  readonly tikPrivateMemoryKept: true;
  readonly grandmotherReunited: boolean;
  readonly clutchesSaved: number;
  readonly galeGuestChairArrives: true;
  readonly hotelLodgersGaleNameplate: boolean;
  readonly lecternPlaqueRecovered: boolean;
  readonly printedStreetName: string;
  readonly survivingTractorCount: number;
}

export interface LastLiftPassengerGroupSpec {
  readonly optionId: string;
  readonly outcomeId: string;
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly label: string;
  readonly groupTitle: string;
  readonly passengersDescription: string;
  readonly whatComesUp: string;
  readonly whoStaysBehind: string;
  readonly callTurns: readonly LastLiftDialogueTurn[];
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly audioCueIds: readonly string[];
  readonly canUseAsShield: false;
  readonly sourceAnchor: string;
}

export interface LastLiftRoadSpec {
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly clerkFraming: string;
  readonly familiarHomeSoundCueId: string;
  readonly familiarHomeSoundDescription: string;
  readonly options: readonly [LastLiftPassengerGroupSpec, LastLiftPassengerGroupSpec];
  readonly otherFourRoadsHidden: true;
  readonly otherFourRoadsChosenGroups: null;
}

export interface LastLiftOutcomeModifierDetails {
  readonly commandId: CampaignCommandId;
  readonly vennAlive?: boolean;
  readonly weightReader?: 'Chair Venn' | 'Green driving instructor';
  readonly apricotStreetName?: string;
  readonly tackLegsMissing?: 3;
  readonly twoLoadsFit?: false;
  readonly rillKeptVoice?: boolean;
  readonly cardNumberReader?: 'Rill (aloud, mouth wide open)' | 'Pell (stamped in silence)';
  readonly staircaseAccountSettled?: boolean;
  readonly dogSilhouetteKept?: boolean;
  readonly keyboardSender?: 'young dispatch office' | 'retired hospital wing';
  readonly tikVisibleDuringAscent?: false;
  readonly tikRevealedOnlyInLetter?: true;
  readonly tikSlabLocation?: 'across_the_gap_with_nursery' | 'across_the_gap_with_long_mother';
  readonly tikPrivateNote?: 'For you';
  readonly sharedWithChorus?: false;
  readonly grandmotherReunited?: boolean;
  readonly clutchesSaved?: number;
  readonly galeGuestChairArrives?: true;
  readonly guestChairClassification?: 'part of the room';
  readonly hotelLodgersGaleNameplate?: boolean;
  readonly lecternPlaqueRecovered?: boolean;
  readonly morningRoutine?: string;
  readonly printedStreetName?: string;
  readonly survivingTractorCount?: number;
  readonly schoolBellCount?: number;
  readonly coilPanBellContinues?: boolean;
  readonly soilVessel?: 'baking tray' | 'hubcap and return truck';
}

export interface LastLiftResolvedOutcome {
  readonly outcomeId: string;
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly optionId: string;
  readonly optionLabel: string;
  readonly broughtUpTitle: string;
  readonly leftBehindTitle: string;
  readonly ascentNarrative: string;
  readonly arrivalOutcome: string;
  readonly leftBehindCall: string;
  readonly localModifierSummary: string;
  readonly localModifierDetails: LastLiftOutcomeModifierDetails;
  readonly tikVisibleDuringAscent: false;
  readonly leftBehindAirHolds: true;
  readonly audioCueIds: readonly string[];
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly sourceAnchor: string;
}

export interface LastLiftSkirmishCoreBridge {
  readonly carrierSpeedMult: 0.65;
  readonly safeSocketBuildings: readonly ['yard', 'tech'];
  readonly tier1: string;
  readonly tier2: string;
  readonly tier3: string;
  readonly ascendanceDurationSec: 300;
}

export interface LastLiftHospitalDisputeReports {
  readonly forgeDispatch: string;
  readonly hospitalNightBook: string;
  readonly siveOrtStatement: string;
  readonly freePaper: string;
}

export interface LastLiftEpilogueStageSpec {
  readonly id: LastLiftEpilogueStageId;
  readonly index: 0 | 1 | 2;
  readonly title: string;
  readonly timeHorizonLabel: string;
  readonly durationMs: number;
  readonly scoreTrackId: string;
  readonly scoreCueId: string;
  readonly audioCueIds: readonly string[];
  readonly narration: string;
  readonly timedCaptions: readonly LastLiftTimedCaption[];
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
  readonly reducedMotionFrame: LastLiftReducedMotionFrame;
  readonly sourceAnchor: string;
  readonly fiveCommandContributions?: Readonly<Record<CampaignCommandId, string>>;
  readonly explainsSkirmishCoreRules?: true;
  readonly skirmishCoreRulesBridge?: LastLiftSkirmishCoreBridge;
  readonly disputeReports?: LastLiftHospitalDisputeReports;
  readonly closingBeatKind?: LastLiftClosingBeatKind;
  readonly commandId?: CampaignCommandId;
}

export interface LastLiftAfterActionPhoto {
  readonly streetPhotoId: string;
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly freightCard: CampaignFreightManifestCard;
  readonly originalPunchedDiskPresent: true;
  readonly diskWeightKg: 31;
  readonly diskDestination: 'Pentad dry inspection shop';
  readonly heardOptionIds: readonly string[];
  readonly bothCallsAvailableOnReplay: true;
  readonly closingBeatKind: LastLiftClosingBeatKind;
}

export interface LastLiftChoiceState {
  readonly phase: LastLiftDeliveryPhase;
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly availableOptionIds: readonly [string, string];
  readonly heardOptionIds: readonly string[];
  readonly bothGroupsHeard: boolean;
  readonly reservedOptionId: string | null;
  readonly reservationCount: number;
  readonly reservationReversalCount: number;
  readonly cardReturnCount: number;
  readonly committed: boolean;
  readonly bellRung: boolean;
  readonly bellRingCount: number;
  readonly committedOptionId: string | null;
  readonly waitElapsedMs: number;
  readonly waitElapsedTicks: number;
  readonly countdownSec: null;
  readonly scorePoints: null;
  readonly forcedRescue: false;
  readonly canUseAsShield: false;
  readonly otherFourRoadsHidden: true;
}

export interface LastLiftWorldRevealState {
  readonly active: boolean;
  readonly directCutToSpace: false;
  readonly ascentCompleted: boolean;
  readonly familiarHomeSoundCueId: string;
  readonly familiarHomeSoundDescription: string;
  readonly brokenWorldRevealed: boolean;
  readonly revealMethod: BrokenWorldRevealMethod | null;
  readonly highwaySignPassed: boolean;
  readonly clerkOpenedOfficeBlind: boolean;
  readonly vesperPolarWoundsCount: 3;
  readonly stayWithCarElapsedMs: number;
  readonly pictureRestElapsedMs: number;
  readonly pictureRestDurationMs: number;
  readonly pictureRestCompleted: boolean;
}

export interface LastLiftEpilogueProgress {
  readonly activeStageId: LastLiftEpilogueStageId | null;
  readonly activeStageIndex: number | null;
  readonly activeStageElapsedMs: number;
  readonly totalEpilogueElapsedMs: number;
  readonly totalEpilogueDurationMs: number;
  readonly firedStageOrder: readonly LastLiftEpilogueStageId[];
  readonly stageFireCounts: Readonly<Record<LastLiftEpilogueStageId, number>>;
  readonly containmentCompleted: boolean;
  readonly hospitalDisputeCompleted: boolean;
  readonly personalClosingCompleted: boolean;
  readonly allStagesCompleted: boolean;
  readonly closingBeatKind: LastLiftClosingBeatKind;
}

export interface LastLiftListenResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly group: LastLiftPassengerGroupSpec | null;
  readonly heardOptionIds: readonly string[];
  readonly bothGroupsHeard: boolean;
  readonly committed: boolean;
  readonly committedManifestMutated: false;
}

export interface LastLiftReserveResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly reservedOptionId: string | null;
  readonly reversedFromOptionId: string | null;
  readonly reservationReversalCount: number;
  readonly committed: boolean;
}

export interface LastLiftReleaseReservationResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly releasedOptionId: string | null;
  readonly reservedOptionId: null;
  readonly cardReturnCount: number;
  readonly reservationReversalCount: number;
}

export interface LastLiftShieldAttemptResult {
  readonly ok: false;
  readonly code: 'PASSENGERS_CANNOT_BE_USED_AS_SHIELD';
  readonly reason: string;
  readonly canUseAsShield: false;
}

export interface LastLiftBellRingRequest {
  readonly explicitBellRing?: boolean;
  readonly optionId?: string;
  readonly profileStore?: CampaignProfileStore;
  readonly timestampIso?: string;
  readonly dockedAtIso?: string;
  readonly isReplay?: boolean;
  readonly allowBeforeMissionNine?: boolean;
}

export interface LastLiftBellRingResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly committed: boolean;
  readonly bellRingCount: number;
  readonly phase: LastLiftDeliveryPhase;
  readonly committedOptionId: string | null;
  readonly outcome: LastLiftResolvedOutcome | null;
  readonly freightCard: CampaignFreightManifestCard | null;
  readonly profileStore: CampaignProfileStore | null;
  readonly preservedOriginalChoice: boolean;
}

export interface LastLiftWorldRevealResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly brokenWorldRevealed: boolean;
  readonly revealMethod: BrokenWorldRevealMethod | null;
  readonly clerkOpenedOfficeBlind: boolean;
  readonly highwaySignPassed: boolean;
  readonly reducedMotionFallbackUsed: boolean;
}

export interface LastLiftReturnToMenuOptions {
  readonly profileStore?: CampaignProfileStore;
  readonly timestampIso?: string;
  readonly dockedAtIso?: string;
  readonly isReplay?: boolean;
  readonly allowBeforeMissionNine?: boolean;
}

export interface LastLiftMenuTransitionResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly destination: 'main_menu' | null;
  readonly commandId: CampaignCommandId;
  readonly endingCompleted: boolean;
  readonly requiresOtherFactionWins: false;
  readonly withheldSixthEnding: false;
  readonly otherCommandProgressMutated: false;
  readonly skirmishRulesUntouched: true;
  readonly skirmishContract: {
    readonly mapGenerationUnchanged: true;
    readonly relicSocketBonusesUnchanged: true;
    readonly ascendanceDurationSec: 300;
    readonly maxVaultCores: 5;
    readonly vaultTierCount: 3;
  };
  readonly freightCard: CampaignFreightManifestCard | null;
  readonly afterActionPhoto: LastLiftAfterActionPhoto | null;
  readonly profileStore: CampaignProfileStore | null;
}

export interface LastLiftPresentationProjection {
  readonly phase: LastLiftDeliveryPhase;
  readonly commandId: CampaignCommandId;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly silentPlayParity: true;
  readonly cameraMode:
    | 'static_fixed_view'
    | 'approach_road_choice'
    | 'freight_shaft_ascent'
    | 'slab_edge_free_camera'
    | 'office_window_reflection'
    | 'epilogue_framed';
  readonly transitionKind: 'crossfade' | 'cut' | 'continuous_track';
  readonly cameraShakeEnabled: false;
  readonly cameraSweepEnabled: boolean;
  readonly cameraShakeIntensity: 0;
  readonly directCutToSpace: false;
  readonly tikVisibleInFrame: false;
  readonly otherFourRoadsHidden: true;
  readonly activeEpilogueStageId: LastLiftEpilogueStageId | null;
  readonly revealMethod: BrokenWorldRevealMethod | null;
  readonly staticComposedFrame: LastLiftReducedMotionFrame;
  readonly captions: readonly LastLiftTimedCaption[];
  readonly plainAudioDescriptions: readonly string[];
  readonly visibleTells: readonly string[];
  readonly activeAudioCueIds: readonly string[];
  readonly activeScoreTrackId: string;
  readonly activeScoreCueId: string;
}

export type LastLiftDeliveryEventKind =
  | 'group.listened'
  | 'group.reserved'
  | 'group.reservation_reversed'
  | 'group.reservation_released'
  | 'group.shield_rejected'
  | 'bell.rejected'
  | 'bell.committed'
  | 'ascent.completed'
  | 'world_reveal.revealed'
  | 'epilogue.stage_entered'
  | 'epilogue.completed'
  | 'menu.returned'
  | 'checkpoint.restored';

export interface LastLiftDeliveryEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly kind: LastLiftDeliveryEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface LastLiftDeliverySnapshot {
  readonly schemaVersion: typeof LAST_LIFT_DELIVERY_SCHEMA_VERSION;
  readonly endingId: CampaignEndingId;
  readonly playerCommandId: CampaignCommandId;
  readonly callsign: string;
  readonly simTick: number;
  readonly simMs: number;
  readonly dockedAtIso: string;
  readonly phase: LastLiftDeliveryPhase;
  readonly commitmentSide: LastLiftCommitmentSide;
  readonly reducedMotion: boolean;
  readonly subtitlesEnabled: boolean;
  readonly audioDescriptionsEnabled: boolean;
  readonly carryover: LastLiftLocalCarryover;
  readonly heardOptionIds: readonly string[];
  readonly reservedOptionId: string | null;
  readonly reservationCount: number;
  readonly reservationReversalCount: number;
  readonly cardReturnCount: number;
  readonly waitElapsedMs: number;
  readonly waitElapsedTicks: number;
  readonly bellRung: boolean;
  readonly bellRingCount: number;
  readonly committedOptionId: string | null;
  readonly committedAtTick: number | null;
  readonly committedAtIso: string | null;
  readonly freightCard: CampaignFreightManifestCard | null;
  readonly ascentElapsedMs: number;
  readonly ascentCompleted: boolean;
  readonly brokenWorldRevealed: boolean;
  readonly revealMethod: BrokenWorldRevealMethod | null;
  readonly highwaySignPassed: boolean;
  readonly clerkOpenedOfficeBlind: boolean;
  readonly stayWithCarElapsedMs: number;
  readonly pictureRestElapsedMs: number;
  readonly activeEpilogueStageIndex: number | null;
  readonly activeEpilogueStageElapsedMs: number;
  readonly totalEpilogueElapsedMs: number;
  readonly firedEpilogueStages: readonly LastLiftEpilogueStageId[];
  readonly epilogueStageFireCounts: Readonly<Record<LastLiftEpilogueStageId, number>>;
  readonly committedIrreversibleEventIds: readonly string[];
  readonly menuReturned: boolean;
}

export interface LastLiftDeliveryCheckpoint {
  readonly format: typeof LAST_LIFT_CHECKPOINT_FORMAT;
  readonly schemaVersion: typeof LAST_LIFT_DELIVERY_SCHEMA_VERSION;
  readonly checkpointId: string;
  readonly commandId: CampaignCommandId;
  readonly commitmentSide: LastLiftCommitmentSide;
  readonly savedAtTick: number;
  readonly checksum: string;
  readonly state: LastLiftDeliverySnapshot;
}

export type LastLiftCheckpointVerifyResult =
  | { readonly ok: true; readonly checkpoint: LastLiftDeliveryCheckpoint }
  | { readonly ok: false; readonly code: LastLiftDeliveryErrorCode; readonly message: string };

export interface LastLiftCheckpointRestoreResult {
  readonly ok: boolean;
  readonly code: LastLiftDeliveryErrorCode | null;
  readonly reason: string | null;
  readonly commitmentSide: LastLiftCommitmentSide | null;
  readonly phase: LastLiftDeliveryPhase;
  readonly bellRingCount: number;
  readonly committedOptionId: string | null;
  readonly duplicateTriggersPrevented: boolean;
}

export interface LastLiftInvariantViolation {
  readonly code:
    | 'ROAD_GROUP_COUNT_INVALID'
    | 'CROSS_ROAD_OPTION_LEAK'
    | 'RULE_VIOLATION'
    | 'DOUBLE_BELL_COMMIT'
    | 'MANIFEST_MISMATCH'
    | 'CHITIN_TIK_ASCENT_LEAK'
    | 'DOUBLE_EPILOGUE_STAGE_FIRE'
    | 'REDUCED_MOTION_VIOLATION'
    | 'OTHER_ROADS_ASSUMED';
  readonly message: string;
}

export interface LastLiftInvariantReport {
  readonly ok: boolean;
  readonly violations: readonly LastLiftInvariantViolation[];
}

export interface LastLiftDeliveryConfig {
  readonly playerCommandId: CampaignCommandId;
  readonly carryover?: LastLiftCarryoverInput;
  readonly profile?: CampaignCommandProfileRecord;
  readonly reducedMotion?: boolean;
  readonly subtitlesEnabled?: boolean;
  readonly audioDescriptionsEnabled?: boolean;
  readonly initialSimTick?: number;
  readonly initialSimMs?: number;
  readonly dockedAtIso?: string;
  readonly eventBus?: CampaignEventBus;
  readonly onEpilogueStage?: (stage: LastLiftEpilogueStageSpec) => void;
  readonly onAudioCue?: (cueIds: readonly string[], phase: LastLiftDeliveryPhase) => void;
}

// ============================================================================
// Internal Builders & Canonical Authoring Tables
// ============================================================================

const F_LAST_LIFT = 'docs/campaign/operations/last-lift.md';
const F_FRACTURE = 'docs/campaign/fracture.md';
const F_AFTER = 'docs/campaign/city/after.md';

function makeDialogue(speakerId: string, speakerName: string, line: string, mediumBadge: string): LastLiftDialogueTurn {
  return Object.freeze({ speakerId, speakerName, line, mediumBadge });
}

function makeCaption(
  id: string,
  startMs: number,
  endMs: number,
  speaker: string | null,
  mediumBadge: string,
  text: string,
  plainAudioDescription: string
): LastLiftTimedCaption {
  return Object.freeze({ id, startMs, endMs, speaker, mediumBadge, text, plainAudioDescription });
}

function makeFrame(
  frameId: string,
  title: string,
  anchorCoord: SurveyGridCoord,
  compositionDescription: string,
  visualCues: readonly string[]
): LastLiftReducedMotionFrame {
  return Object.freeze({
    frameId,
    title,
    anchorCoord,
    compositionDescription,
    visualCues: Object.freeze([...visualCues]),
  });
}

function readBoolFlag(
  explicit: boolean | undefined,
  flags: Readonly<Record<string, boolean | string | number>> | undefined,
  truthyKeys: readonly string[],
  falsyValues: readonly string[],
  fallback: boolean
): boolean {
  if (explicit !== undefined) return Boolean(explicit);
  if (!flags) return fallback;
  for (const key of truthyKeys) {
    if (!Object.prototype.hasOwnProperty.call(flags, key)) continue;
    const val = flags[key];
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    if (typeof val === 'string') {
      const clean = val.trim().toLowerCase();
      if (falsyValues.includes(clean)) return false;
      if (clean.length > 0) return true;
    }
  }
  return fallback;
}

function readStringFlag(
  explicit: string | undefined,
  flags: Readonly<Record<string, boolean | string | number>> | undefined,
  keys: readonly string[],
  fallback: string
): string {
  const fromExplicit = explicit?.trim();
  if (fromExplicit) return fromExplicit;
  if (flags) {
    for (const key of keys) {
      const val = flags[key];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
  }
  return fallback;
}

function readIntRangeFlag(
  explicit: number | undefined,
  flags: Readonly<Record<string, boolean | string | number>> | undefined,
  keys: readonly string[],
  min: number,
  max: number,
  fallback: number
): number {
  let raw = explicit;
  if (raw === undefined && flags) {
    for (const key of keys) {
      const val = flags[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        raw = val;
        break;
      }
      if (typeof val === 'string' && val.trim() && Number.isFinite(Number(val))) {
        raw = Number(val);
        break;
      }
    }
  }
  if (raw === undefined || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(raw)));
}

function isHomeVisitDeclined(profile: CampaignCommandProfileRecord | undefined, visitId: CampaignHomeVisitId): boolean {
  if (!profile) return false;
  return (
    profile.homeVisitStates?.[visitId] === 'declined' ||
    profile.homeVisitRecords?.[visitId]?.state === 'declined' ||
    profile.homeVisitRecords?.[visitId]?.archivedFromDecline === true
  );
}

/**
 * Resolves deterministic local carryover flags for all five commands from explicit
 * config overrides and/or `#331` `profile.localStoryFlags` (respecting declined
 * between-chapter home visits so omitted flags never default to accepted outcomes).
 */
export function resolveLastLiftCarryover(
  input?: LastLiftCarryoverInput,
  profile?: CampaignCommandProfileRecord
): LastLiftLocalCarryover {
  const flags: Readonly<Record<string, boolean | string | number>> | undefined =
    input?.localStoryFlags ?? profile?.localStoryFlags;

  const rawTractors = readIntRangeFlag(
    input?.survivingTractorCount,
    flags,
    [
      'rustborn.surviving_tractors',
      'rustborn.m8_surviving_tractors',
      'rustborn.tractor_count',
      'tractorCount',
      'local-rb-tractors',
    ],
    TRACTOR_COUNT_RULES.min,
    TRACTOR_COUNT_RULES.max,
    5
  );

  return Object.freeze({
    vennAlive: readBoolFlag(
      input?.vennAlive,
      flags,
      ['venn-alive', 'ironbloom.venn_alive', 'local-ib-venn-fate'],
      ['false', '0', 'venn-cab-destroyed', 'dead'],
      true
    ),
    ironbloomStreetName: readStringFlag(
      input?.ironbloomStreetName,
      flags,
      ['ironbloom.street_name', 'ironbloom.apricot_street'],
      'Apricot Street'
    ),
    rillKeptVoice: readBoolFlag(
      input?.rillKeptVoice,
      flags,
      [
        'rill-voice-released',
        'glassbone.rill_voice_kept',
        'glassbone.m2.rill_released',
        'glassbone.m2.rill_choice',
        'local-gb-rill-voice',
      ],
      ['false', '0', 'keep-cash-rill-distrusts', 'kept_bribe', 'silent'],
      true
    ),
    staircaseAccountSettled: readBoolFlag(
      input?.staircaseAccountSettled,
      flags,
      ['glassbone.capsule_lamp_lit', 'glassbone.stair_lamp_lit', 'local-gb-stair-lamp', 'pay-stair-lamp-lit'],
      ['false', '0', 'skip-stair-visit'],
      !isHomeVisitDeclined(profile, 'glassbone-visit-2')
    ),
    dogSilhouetteKept: readBoolFlag(
      input?.dogSilhouetteKept,
      flags,
      ['glassbone.outdoor_screen_dog', 'glassbone.dog_silhouette_kept', 'glassbone.outdoor_dog_screen'],
      ['false', '0'],
      !isHomeVisitDeclined(profile, 'glassbone-visit-3')
    ),
    tikPrivateMemoryKept: true,
    grandmotherReunited: readBoolFlag(
      input?.grandmotherReunited,
      flags,
      ['chitin.grandmother_reunited', 'local-ch-grandmother'],
      ['false', '0', 'cold-pot-left-with-drawing'],
      !isHomeVisitDeclined(profile, 'chitin-visit-3')
    ),
    clutchesSaved: readIntRangeFlag(
      input?.clutchesSaved,
      flags,
      ['chitin.clutches_saved', 'chitin.m3_clutches_saved', 'chitin.living_clutches'],
      2,
      3,
      3
    ),
    galeGuestChairArrives: true,
    hotelLodgersGaleNameplate: readBoolFlag(
      input?.hotelLodgersGaleNameplate,
      flags,
      ['aurelia.gale_nameplate_accepted', 'aurelia.hotel_lodgers_nameplate'],
      ['false', '0', 'declined'],
      !isHomeVisitDeclined(profile, 'aurelia-visit-3')
    ),
    lecternPlaqueRecovered: readBoolFlag(
      input?.lecternPlaqueRecovered,
      flags,
      ['aurelia.lectern_plaque_recovered', 'aurelia.m9_lectern_plaque_recovered', 'local-au-lectern-plaque'],
      ['false', '0', 'skip-plaque-distant-whistle'],
      true
    ),
    printedStreetName: readStringFlag(
      input?.printedStreetName,
      flags,
      ['rustborn.printed_street_name', 'rustborn.street_name', 'rustborn-07.street_name', 'local-rb-street-name'],
      'Route 04'
    ),
    survivingTractorCount: TRACTOR_COUNT_RULES.computeBellCount(rawTractors),
  });
}

// ============================================================================
// Five Roads & Ten Waiting Passenger Groups (Strict 2-Group Scope per Command)
// ============================================================================

type GroupSeed = Omit<
  LastLiftPassengerGroupSpec,
  'optionId' | 'commandId' | 'roadName' | 'gridCoord' | 'label' | 'canUseAsShield'
> & {
  readonly optionIndex: 0 | 1;
};

interface RoadSeed {
  readonly commandId: CampaignCommandId;
  readonly clerkFraming: string;
  readonly familiarHomeSoundCueId: string;
  readonly familiarHomeSoundDescription: string;
  readonly groups: readonly [GroupSeed, GroupSeed];
}

function roadSeed(seed: RoadSeed): RoadSeed {
  return Object.freeze(seed);
}

const ROAD_SEEDS: Readonly<Record<CampaignCommandId, RoadSeed>> = Object.freeze({
  ironbloom: roadSeed({
    commandId: 'ironbloom',
    clerkFraming:
      'The foundry clerk holds two oil-smudged freight cards at the Foundry road booth (E5); two crews argue over whose job it is to repair the car.',
    familiarHomeSoundCueId: 'comm:sfx:ironbloom-home-kettle-cards',
    familiarHomeSoundDescription:
      'A familiar kettle whistle and clock-punch tick drifting from the ragged slab edge past the highway sign.',
    groups: Object.freeze([
      Object.freeze({
        optionIndex: 0,
        outcomeId: 'outcome-ironbloom-dies',
        groupTitle: 'Old mold crew & die cutters',
        passengersDescription:
          'The die cutters stand in their Sunday best, each carrying the hand tool he expects to be called on to use.',
        whatComesUp:
          'Precision casting dies, the old foundry crew in their Sunday coats, and a hot rivet pressed into every hand by the contractors below.',
        whoStaysBehind: 'Contractors with their complete traveling shop and heated rivet pan.',
        callTurns: Object.freeze([
          makeDialogue(
            'old-hand',
            'Old hand',
            'Take the dies. You can always make another shop.',
            '[FOUNDRY INTERCOM]'
          ),
          makeDialogue('contractor', 'Contractor', 'Ask him what you make it in.', '[FOUNDRY INTERCOM]'),
        ]),
        plainAudioDescription:
          'Tongs clinking against Sunday coat buttons, cooling steel ticks, and two foundry voices arguing across a pan of hot rivets.',
        visibleTell:
          'Sunday-best die cutters hold steel dies and calipers beside the west approach rail; a glowing rivet pan warms opposite.',
        audioCueIds: Object.freeze([
          'comm:sfx:cooling-steel-ticks',
          'comm:sfx:foundry-hammer-horns',
          'comm:voice:ironbloom-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-foundry-road`,
      }),
      Object.freeze({
        optionIndex: 1,
        outcomeId: 'outcome-ironbloom-shop',
        groupTitle: 'Contractors & portable traveling shop',
        passengersDescription:
          'The contractors have set up a complete traveling shop with a pan of rivets already coming to heat.',
        whatComesUp:
          'The portable workshop, rivet forge, and a fresh matching clamp finished on the way up to pair with the dies below.',
        whoStaysBehind: 'Old mold crew & die cutters in their Sunday best.',
        callTurns: Object.freeze([
          makeDialogue('contractor', 'Contractor', 'Ask him what you make it in.', '[FOUNDRY INTERCOM]'),
          makeDialogue(
            'old-hand',
            'Old hand',
            'Take the dies. You can always make another shop.',
            '[FOUNDRY INTERCOM]'
          ),
        ]),
        plainAudioDescription:
          'Hissing rivet pan coming to heat, portable lathe chucks rattling on skids, and sharp banter across the lift gate.',
        visibleTell:
          'Traveling machine frames and glowing orange rivet brazier staged on skids at the east side of the Foundry road lift.',
        audioCueIds: Object.freeze([
          'comm:sfx:foundry-hammer-horns',
          'comm:sfx:foundry-gate-brakes-chalk',
          'comm:voice:ironbloom-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-foundry-road`,
      }),
    ]),
  }),

  glassbone: roadSeed({
    commandId: 'glassbone',
    clerkFraming:
      'Pell waits beside the Signal road stamping booth (E3) with two glass-edged freight cards; each group shows its street through its own lens.',
    familiarHomeSoundCueId: 'comm:amb:glassbone-home-hot-press',
    familiarHomeSoundDescription:
      'The steady hiss of the downstairs hot steam press and wet cloth drifting across the slab rim past the highway sign.',
    groups: Object.freeze([
      Object.freeze({
        optionIndex: 0,
        outcomeId: 'outcome-glassbone-racks',
        groupTitle: 'Asta’s glass racks (retired runners)',
        passengersDescription:
          'Asta’s rack holds the oldest walkable map of the lower city — intact windows along a whole row of occupied flats.',
        whatComesUp:
          'The retired runners’ glass memory racks and an eighty-year-old corner shop ready to open on the new slab.',
        whoStaysBehind: 'Young dispatch office holding the survey charts of new addresses.',
        callTurns: Object.freeze([
          makeDialogue('asta', 'Asta', 'Tell me what’s in the square.', '[OPTICAL LINK]'),
          makeDialogue(
            'young-dispatcher',
            'Dispatcher',
            'You. We’re waiting to see where to put you.',
            '[OPTICAL LINK]'
          ),
        ]),
        plainAudioDescription:
          'Clear optical chimes humming across stacked glass ribs while Asta questions the young dispatcher over a live mirror link.',
        visibleTell:
          'Amber-lit glass memory racks reflecting an intact street of occupied windows beside the Signal road platform.',
        audioCueIds: Object.freeze([
          'comm:sfx:glassbone-bottle-tones',
          'comm:sfx:glassbone-bath-shoes-freight',
          'comm:voice:glassbone-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-signal-road`,
      }),
      Object.freeze({
        optionIndex: 1,
        outcomeId: 'outcome-glassbone-charts',
        groupTitle: 'Young dispatch office & new address charts',
        passengersDescription:
          'The young dispatchers carry the only survey of where the new addresses were meant to go, marked with a glaring square of white.',
        whatComesUp:
          'The new street charts, dispatch survey frames, and an open white square waiting for Asta’s street above the rock edge.',
        whoStaysBehind: 'Asta’s glass racks holding the retired runners of Saint Orra’s.',
        callTurns: Object.freeze([
          makeDialogue(
            'young-dispatcher',
            'Dispatcher',
            'You. We’re waiting to see where to put you.',
            '[OPTICAL LINK]'
          ),
          makeDialogue('asta', 'Asta', 'Tell me what’s in the square.', '[OPTICAL LINK]'),
        ]),
        plainAudioDescription:
          'Crisp drafting sheets flapping against survey lamps, optical shutter clicks, and an earnest young dispatcher answering Asta.',
        visibleTell:
          'Illuminated drafting boards showing a stark white unmapped square reserved at the top of the new slab plan.',
        audioCueIds: Object.freeze([
          'comm:sfx:glassbone-water-door-brushes',
          'comm:sfx:glassbone-bath-shoes-freight',
          'comm:voice:glassbone-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-signal-road`,
      }),
    ]),
  }),

  chitin: roadSeed({
    commandId: 'chitin',
    clerkFraming:
      'At the Mine road loading deck (A4), two cards rest beside the brass bell. Tik steps behind one group, then the other, staying out of sight when the whistle blows.',
    familiarHomeSoundCueId: 'comm:sfx:chitin-spoon-empty-cup',
    familiarHomeSoundDescription:
      'A dry tin spoon tapping gently against the bottom of an empty cup carrying from the ragged rim past the highway sign.',
    groups: Object.freeze([
      Object.freeze({
        optionIndex: 0,
        outcomeId: 'outcome-chitin-long-mother',
        groupTitle: 'Long Mother’s great folded body',
        passengersDescription:
          'The great body has folded itself precisely into the marked freight dimensions, including the curled left foot.',
        whatComesUp:
          'Long Mother’s great folded body and the oldest unbroken memory of the Forty, ready to see the open sky with her own eye.',
        whoStaysBehind: 'The warm nursery with its small hands and low nurses humming auction-shed intervals.',
        callTurns: Object.freeze([
          makeDialogue(
            'long-mother',
            'Long Mother',
            'You can tell me which one. I’ve had some practice at not telling.',
            '[BROOD CHORUS · LOW]'
          ),
        ]),
        plainAudioDescription:
          'Deep chitin plates folding tightly into steel guides, low resonant breath, and Long Mother speaking calmly without coercion.',
        visibleTell:
          'Long Mother’s vast articulated silhouette tucked neatly inside the painted freight rectangle, left foot curled beneath.',
        audioCueIds: Object.freeze([
          'comm:sfx:chitin-filter-pipes-feet',
          'voice:long-mother:ch02-feed-doors',
          'comm:voice:chitin-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-mine-road`,
      }),
      Object.freeze({
        optionIndex: 1,
        outcomeId: 'outcome-chitin-nursery',
        groupTitle: 'Warm nursery & new clutches',
        passengersDescription:
          'The warm nursery feels far larger than the cage — there is nowhere to aim the camera without a small hand in the frame while a nurse hums auction-shed intervals.',
        whatComesUp:
          'The warm nursery beds, small clutching hands, clinking spoons, and nurses humming the old intervals.',
        whoStaysBehind: 'Long Mother’s great folded body waiting quietly at the mine rim.',
        callTurns: Object.freeze([
          makeDialogue(
            'long-mother',
            'Long Mother',
            'You can tell me which one. I’ve had some practice at not telling.',
            '[NURSERY HUM]'
          ),
        ]),
        plainAudioDescription:
          'Low nurse humming intervals from the auction shed over soft chitin rustling and spoons tapping along nursery rails.',
        visibleTell:
          'Warm bio-lit nursery hammocks crowded with small outstretched hands waving past the lift cage slats.',
        audioCueIds: Object.freeze([
          'comm:sfx:chitin-spoon-empty-cup',
          'comm:score:chitin-sea-song-spoons',
          'comm:voice:chitin-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-mine-road`,
      }),
    ]),
  }),

  aurelia: roadSeed({
    commandId: 'aurelia',
    clerkFraming:
      'On the Fleet road approach (E2), the main Helios platform has already gone up; two freight cards wait beside Director Gale’s guest chair, which rides either way as part of the room.',
    familiarHomeSoundCueId: 'comm:sfx:aurelia-home-draining-piano',
    familiarHomeSoundDescription:
      'Saltwater dripping across the strings of a lobby piano into a metal tray echoing from the slab rim past the highway sign.',
    groups: Object.freeze([
      Object.freeze({
        optionIndex: 0,
        outcomeId: 'outcome-aurelia-pots',
        groupTitle: 'Fen & growers with potted seedlings',
        passengersDescription:
          'The gardeners have stuffed every tool into their coats so every square inch of the lift floor can go to luggage-tagged seedling pots.',
        whatComesUp:
          'Fen, the Helios growers, and rows of labeled battery-plant seedlings ready for a sunlit room alongside Gale’s chair.',
        whoStaysBehind: 'Station children arranged in order of height sharing temporary gold faces.',
        callTurns: Object.freeze([
          makeDialogue(
            'fen',
            'Fen',
            'If you take the plants I’ll need a room with quite a lot of sun.',
            '[FLEET INTERCOM]'
          ),
          makeDialogue('june', 'June', 'What if I take the passengers?', '[FLEET INTERCOM]'),
          makeDialogue('fen', 'Fen', 'Same room. Get the windows open in the morning.', '[FLEET INTERCOM]'),
        ]),
        plainAudioDescription:
          'Terracotta rims knocking gently together, gardening shears clinking inside wool coat pockets, and Fen’s calm voice over the pier intercom.',
        visibleTell:
          'Tightly packed luggage-tagged clay pots filling the Fleet road apron beside growers with bulging tool-filled coats.',
        audioCueIds: Object.freeze([
          'comm:sfx:aurelia-dawn-glass-nails',
          'comm:sfx:aurelia-pier-shelter-bird',
          'comm:voice:aurelia-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-fleet-road`,
      }),
      Object.freeze({
        optionIndex: 1,
        outcomeId: 'outcome-aurelia-children',
        groupTitle: 'Station children sharing gold faces',
        passengersDescription:
          'The children have arranged their shared gold faces strictly in order of height; the smallest stands behind somebody else because lining up took all the room.',
        whatComesUp:
          'The station children sharing temporary gold faces, June’s patience, and Director Gale’s guest chair classified as part of the room.',
        whoStaysBehind: 'Fen and the Helios growers tending the sprouting seedling pots.',
        callTurns: Object.freeze([
          makeDialogue('june', 'June', 'What if I take the passengers?', '[FLEET INTERCOM]'),
          makeDialogue(
            'fen',
            'Fen',
            'If you take the plants I’ll need a room with quite a lot of sun. Same room. Get the windows open in the morning.',
            '[FLEET INTERCOM]'
          ),
        ]),
        plainAudioDescription:
          'Soft metallic clicks of shared gold faceplates, hurried footsteps forming a height line, and June speaking warmly through the booth handset.',
        visibleTell:
          'Row of gleaming half-gold child faceplates sorted by height on the Fleet road pier beside Gale’s wheeled green chair.',
        audioCueIds: Object.freeze([
          'comm:sfx:aurelia-ballot-drum-breath',
          'voice:june:b2-stop-number',
          'comm:voice:aurelia-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-fleet-road`,
      }),
    ]),
  }),

  rustborn: roadSeed({
    commandId: 'rustborn',
    clerkFraming:
      'On the School road approach (B1), black water drips off the wet school while Sunday’s warm kitchen still tries to take orders through a window missing its price board.',
    familiarHomeSoundCueId: 'comm:sfx:rustborn-gearbox-belt-sign',
    familiarHomeSoundDescription:
      'Two familiar gearbox knocks and a roadside sign looping on a luggage belt carrying from the slab edge past the highway sign.',
    groups: Object.freeze([
      Object.freeze({
        optionIndex: 0,
        outcomeId: 'outcome-rustborn-school',
        groupTitle: 'Wet rolling school & mine workers',
        passengersDescription:
          'Black mine water drips off the rolling school packed with rescued workers and every name on the attendance roll.',
        whatComesUp:
          'The rolling school, rescued mine workers, sandwiches for every child on the roll including the absent one, and Aunt Coil’s thrown pie tin.',
        whoStaysBehind: 'Sunday the warm kitchen with Aunt Coil and her broken axle.',
        callTurns: Object.freeze([
          makeDialogue('scrapjack', 'Scrapjack', 'What are you making?', '[SERVING WINDOW]'),
          makeDialogue('sunday', 'Sunday', 'Room.', '[SERVING WINDOW]'),
        ]),
        plainAudioDescription:
          'Black water pattering off corrugated school siding, serving window rattling open, and Sunday’s warm one-word answer.',
        visibleTell:
          'Wet articulated school cars steaming on the School road ramp while warm light spills from Sunday’s serving window beside them.',
        audioCueIds: Object.freeze([
          'comm:sfx:rustborn-tin-pavement-bell',
          'voice:sunday:day12-making-room',
          'comm:voice:day12-relay-last-lift',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-school-road`,
      }),
      Object.freeze({
        optionIndex: 1,
        outcomeId: 'outcome-rustborn-kitchen',
        groupTitle: 'Sunday the warm kitchen & Aunt Coil',
        passengersDescription:
          'Sunday idles with a broken axle, still taking orders through her serving window while Aunt Coil grips a pan handle with pliers.',
        whatComesUp:
          'Sunday the warm mobile kitchen, Aunt Coil at the stove, and a frying pan ringing on past the end of the drum.',
        whoStaysBehind: 'The wet rolling school full of rescued mine workers.',
        callTurns: Object.freeze([
          makeDialogue('scrapjack', 'Scrapjack', 'What are you making?', '[SERVING WINDOW]'),
          makeDialogue('sunday', 'Sunday', 'Room.', '[SERVING WINDOW]'),
        ]),
        plainAudioDescription:
          'Warm diesel idle under cracked linoleum, cast-iron school bell waiting to ring for each surviving tractor, and Coil clanging a pan with pliers.',
        visibleTell:
          'Curtained kitchen windows glowing warm at the School road booth beside the wet school’s cast-iron bell rope.',
        audioCueIds: Object.freeze([
          'comm:sfx:rustborn-tin-pavement-bell',
          'voice:sunday:day12-making-room',
          'comm:voice:rustborn-cast',
        ]),
        sourceAnchor: `${F_LAST_LIFT}#the-school-road`,
      }),
    ]),
  }),
});

/**
 * Builds the strict 2-group road specification for the active command ONLY.
 * Never exposes or assumes passenger choices from the other 4 roads.
 */
export function buildRoadLiftSpec(commandId: CampaignCommandId): LastLiftRoadSpec {
  const seed = ROAD_SEEDS[commandId];
  const roadDef = CAMPAIGN_ENDING.roadChoices[commandId];

  const groups = seed.groups.map((g) => {
    const opt = roadDef.options[g.optionIndex];
    return Object.freeze({
      optionId: opt.id,
      outcomeId: g.outcomeId,
      commandId,
      roadName: roadDef.roadName,
      gridCoord: roadDef.gridCoord,
      label: opt.label,
      groupTitle: g.groupTitle,
      passengersDescription: g.passengersDescription,
      whatComesUp: g.whatComesUp,
      whoStaysBehind: g.whoStaysBehind,
      callTurns: g.callTurns,
      plainAudioDescription: g.plainAudioDescription,
      visibleTell: g.visibleTell,
      audioCueIds: g.audioCueIds,
      canUseAsShield: false as const,
      sourceAnchor: g.sourceAnchor,
    });
  }) as unknown as readonly [LastLiftPassengerGroupSpec, LastLiftPassengerGroupSpec];

  return Object.freeze({
    commandId,
    roadName: roadDef.roadName,
    gridCoord: roadDef.gridCoord,
    clerkFraming: seed.clerkFraming,
    familiarHomeSoundCueId: seed.familiarHomeSoundCueId,
    familiarHomeSoundDescription: seed.familiarHomeSoundDescription,
    options: Object.freeze(groups) as readonly [LastLiftPassengerGroupSpec, LastLiftPassengerGroupSpec],
    otherFourRoadsHidden: true,
    otherFourRoadsChosenGroups: null,
  });
}

// ============================================================================
// All Ten Outcomes Resolver (5 Commands x 2 Groups + Exact Local Modifiers)
// ============================================================================

const ALL_ROAD_OPTION_TO_COMMAND: ReadonlyMap<string, CampaignCommandId> = new Map(
  CAMPAIGN_COMMAND_ORDER.flatMap((cid) =>
    CAMPAIGN_ENDING.roadChoices[cid].options.map((opt): [string, CampaignCommandId] => [opt.id, cid])
  )
);

const BASE_FREIGHT_SHAFT_ASCENT =
  'The returning car rides like an ordinary short trip up a freight shaft: a white flare through the floor slats, a slight shift in engine load, and a clean clunk as the car meets the stops. The doors open onto the same city while stars climb behind the sheared end of the street.';

interface OutcomePayload {
  readonly ascentTail: string;
  readonly arrivalOutcome: string;
  readonly leftBehindCall: string;
  readonly localModifierSummary: string;
  readonly localModifierDetails: LastLiftOutcomeModifierDetails;
  readonly audioCueIds: readonly string[];
  readonly plainAudioDescription: string;
  readonly visibleTell: string;
}

function composeResolvedOutcome(
  roadSpec: LastLiftRoadSpec,
  chosen: LastLiftPassengerGroupSpec,
  other: LastLiftPassengerGroupSpec,
  payload: OutcomePayload
): LastLiftResolvedOutcome {
  return Object.freeze({
    outcomeId: chosen.outcomeId,
    commandId: roadSpec.commandId,
    roadName: roadSpec.roadName,
    gridCoord: roadSpec.gridCoord,
    optionId: chosen.optionId,
    optionLabel: chosen.label,
    broughtUpTitle: chosen.groupTitle,
    leftBehindTitle: other.groupTitle,
    ascentNarrative: `${BASE_FREIGHT_SHAFT_ASCENT} ${payload.ascentTail}`,
    arrivalOutcome: payload.arrivalOutcome,
    leftBehindCall: payload.leftBehindCall,
    localModifierSummary: payload.localModifierSummary,
    localModifierDetails: Object.freeze(payload.localModifierDetails),
    tikVisibleDuringAscent: false,
    leftBehindAirHolds: true,
    audioCueIds: Object.freeze([...payload.audioCueIds]),
    plainAudioDescription: payload.plainAudioDescription,
    visibleTell: payload.visibleTell,
    sourceAnchor: chosen.sourceAnchor,
  });
}

function describeIronbloomWeightAndVenn(carryover: LastLiftLocalCarryover): {
  readonly weightLine: string;
  readonly details: LastLiftOutcomeModifierDetails;
  readonly voiceCue: string;
} {
  return {
    weightLine: carryover.vennAlive
      ? 'Chair Venn whispers the old gate weight to the lift operator so they know the exact spare capacity — still not enough for two loads.'
      : 'A green driving instructor reads the old gate weight off the casting — still not enough for two loads.',
    details: {
      commandId: 'ironbloom',
      vennAlive: carryover.vennAlive,
      weightReader: carryover.vennAlive ? 'Chair Venn' : 'Green driving instructor',
      apricotStreetName: carryover.ironbloomStreetName,
      tackLegsMissing: 3,
      twoLoadsFit: false,
    },
    voiceCue: carryover.vennAlive ? 'voice:venn:ib08-cab-thin' : 'comm:voice:ironbloom-cast',
  };
}

function describeGlassboneBoothModifiers(
  carryover: LastLiftLocalCarryover,
  keyboardSender: 'young dispatch office' | 'retired hospital wing'
): { readonly rillNote: string; readonly details: LastLiftOutcomeModifierDetails } {
  return {
    rillNote: carryover.rillKeptVoice
      ? 'Pell stamps the freight card after the last passenger steps through, and Rill reads the number aloud with his mouth wide open.'
      : 'Pell stamps the freight card after the last passenger steps through while Rill taps the number silently onto the booth glass.',
    details: {
      commandId: 'glassbone',
      rillKeptVoice: carryover.rillKeptVoice,
      cardNumberReader: carryover.rillKeptVoice ? 'Rill (aloud, mouth wide open)' : 'Pell (stamped in silence)',
      staircaseAccountSettled: carryover.staircaseAccountSettled,
      dogSilhouetteKept: carryover.dogSilhouetteKept,
      keyboardSender,
    },
  };
}

function buildChitinTikModifiers(
  carryover: LastLiftLocalCarryover,
  tikSlabLocation: 'across_the_gap_with_nursery' | 'across_the_gap_with_long_mother'
): LastLiftOutcomeModifierDetails {
  return {
    commandId: 'chitin',
    tikVisibleDuringAscent: false,
    tikRevealedOnlyInLetter: true,
    tikSlabLocation,
    tikPrivateNote: 'For you',
    sharedWithChorus: false,
    grandmotherReunited: carryover.grandmotherReunited,
    clutchesSaved: carryover.clutchesSaved,
  };
}

function buildAureliaChairModifiers(
  carryover: LastLiftLocalCarryover,
  morningRoutine: string
): LastLiftOutcomeModifierDetails {
  return {
    commandId: 'aurelia',
    galeGuestChairArrives: true,
    guestChairClassification: 'part of the room',
    hotelLodgersGaleNameplate: carryover.hotelLodgersGaleNameplate,
    lecternPlaqueRecovered: carryover.lecternPlaqueRecovered,
    morningRoutine,
  };
}

/**
 * Resolves any of the 10 canonical Last Lift outcomes (5 commands x 2 groups),
 * incorporating all exact local carryover modifiers (Venn, Rill, Tik, growers/
 * hotel lodgers, and printed street / 1..9 tractor bells).
 */
export function resolveLastLiftOutcome(
  commandId: CampaignCommandId,
  optionId: string,
  carryover: LastLiftLocalCarryover = resolveLastLiftCarryover()
): LastLiftResolvedOutcome | null {
  const roadSpec = buildRoadLiftSpec(commandId);
  const chosen = roadSpec.options.find((o) => o.optionId === optionId);
  if (!chosen) return null;
  const other = roadSpec.options.find((o) => o.optionId !== optionId)!;

  switch (optionId) {
    case 'ironbloom-lift-dies': {
      const ib = describeIronbloomWeightAndVenn(carryover);
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail:
          'Tack climbs off the shattered bearing on the Yard side missing three legs and still counting names.',
        arrivalOutcome:
          'When the lift doors open, every die cutter is holding a hot rivet in his hand — a parting gift from the contractors left on the road. Across the widening gap, the contractors begin dismantling their traveling shop for parts to build another lift.',
        leftBehindCall:
          'Contractors radio up from the lit lower street: "Air is holding fine under the Vitrix. We’re pulling the frame down for lift timber — keep those rivets warm."',
        localModifierSummary: `${ib.weightLine} Tack’s blank strip awaits ${carryover.ironbloomStreetName} at six minutes past six.`,
        localModifierDetails: ib.details,
        audioCueIds: [JOINT_YARD_LATHE_SFX_CUE_ID, 'comm:sfx:cooling-steel-ticks', ib.voiceCue],
        plainAudioDescription:
          'Brass booth bell, freight shaft clunk, hot rivets ticking in gloved palms, and contractors dismantling steel frames over warm radio.',
        visibleTell:
          'Die cutters step onto the Yard platform holding glowing rivets; lit windows glow across the far slab as shop rigging comes down.',
      });
    }

    case 'ironbloom-lift-shop': {
      const ib = describeIronbloomWeightAndVenn(carryover);
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail:
          'Inside the rising cage, the shop workers keep hammering through the flare until the doors meet the stops.',
        arrivalOutcome:
          'The last thing the shop workers finish on the way up is a little steel clamp whose holes match the dies left below. It will take six months of shapes drawn in chalk on opposite sides of a radio to teach the new crew how to cut a die.',
        leftBehindCall:
          'Old hand calls across the gap from the glowing lower flats: "Hold up that clamp by the lamp — we’ve got chalk on the table when you’re ready to learn."',
        localModifierSummary: `${ib.weightLine} Tack comes off the broken bearing missing three legs; ${carryover.ironbloomStreetName} waits for the blank hull strip.`,
        localModifierDetails: ib.details,
        audioCueIds: [JOINT_YARD_LATHE_SFX_CUE_ID, 'comm:sfx:foundry-hammer-horns', ib.voiceCue],
        plainAudioDescription:
          'Brass bell, freight clunk, final hammer taps seating a steel clamp in transit, and steady chalk-on-slate lessons over static.',
        visibleTell:
          'Freshly forged clamp lifts off the traveling workbench as the far foundry lights remain steady beneath its Vitrix envelope.',
      });
    }

    case 'glassbone-lift-racks': {
      const gb = describeGlassboneBoothModifiers(carryover, 'young dispatch office');
      const stairNote = carryover.staircaseAccountSettled
        ? 'The staircase interest lamp still shines across the canal memory, keeping the landing where you read the piano-lesson card sharp.'
        : 'The old staircase landing stays unlit in the archive, though the piano-lesson card price remains crystal clear.';
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail: 'Asta’s glass racks catch the white shaft flare like a row of warm parlor windows.',
        arrivalOutcome:
          'The first shared picture projected on the new slab is of a corner shop selling things that have not been available in eighty years. The young dispatch office, already out of sight below, sends up a request for the price of fresh pears.',
        leftBehindCall:
          'Young dispatchers call across the gap: "We’re intact down here — send the price of fresh pears from that corner window when you have a line."',
        localModifierSummary: `${gb.rillNote} ${stairNote}`,
        localModifierDetails: gb.details,
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:sfx:glassbone-bottle-tones',
          'voice:pell:gb09-handover-witness',
        ],
        plainAudioDescription:
          'Brass bell, freight clunk, glass racks chiming softly as the eighty-year-old corner shop projects onto wet plaster, and a stamped freight card.',
        visibleTell:
          'Projected corner shop window opens across the new Yard wall while dusk lights glow on the dispatch office far below.',
      });
    }

    case 'glassbone-lift-charts': {
      const gb = describeGlassboneBoothModifiers(carryover, 'retired hospital wing');
      const stairNote = carryover.staircaseAccountSettled
        ? 'The settled public staircase holds its place on the corrected margin beside the brown dog outdoor screen.'
        : 'Even without the staircase interest lamp, the runners still mark the exact landing where the piano card fell.';
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail: 'Survey paper rattles in the draft as the young dispatchers unroll their fresh grid.',
        arrivalOutcome:
          'The new office draws Asta’s street right at the top of the map, past the sheared edge of the rock. Before the ink dries, the old runners below send up their first correction: Number 18 belongs on the other side.',
        leftBehindCall:
          'Asta’s runners radio up before the ink dries: "Safe under Vitrix air — and move Number 18 across the street where it belongs."',
        localModifierSummary: `${gb.rillNote} ${stairNote}`,
        localModifierDetails: gb.details,
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:sfx:glassbone-water-door-brushes',
          'voice:pell:gb09-handover-witness',
        ],
        plainAudioDescription:
          'Brass bell, freight clunk, wet ink scratching across chart linen, and Pell’s metal stamp followed by a brisk correction from below.',
        visibleTell:
          'Drafting table displays Asta’s street extending beyond the rock rim with a red correction tick shifting Number 18 across the lane.',
      });
    }

    case 'chitin-lift-long-mother': {
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail:
          'Never cut to Tik during the ascent; the lift rises in deliberate quiet around Long Mother’s folded frame.',
        arrivalOutcome:
          'A huge eye opens over the rim of the slab and sees a school of silver fish caught inside a floating ball of water. For months the young across the gap ask her to sing what she saw; she invents a tune with only one part.',
        leftBehindCall:
          'Low nursery voices call up from the warm beds across the gap: "We are warm here — sing us the silver fish in the water ball."',
        localModifierSummary:
          'Tik stays unseen during the entire ascent; only the folded shed-skin letter in the closing scene reveals she rode across with the nursery and marked the corner "For you".',
        localModifierDetails: buildChitinTikModifiers(carryover, 'across_the_gap_with_nursery'),
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:score:chitin-sea-song-spoons',
          'voice:long-mother:ch02-feed-doors',
        ],
        plainAudioDescription:
          'Brass bell, freight clunk, slow unfurling of Long Mother’s frame at the slab rim, and a solitary one-part sea song drifting toward the nursery.',
        visibleTell:
          'Long Mother’s great eye reflects a drifting sphere of orbital water bright with silver fish; Tik never appears in the ascent frame.',
      });
    }

    case 'chitin-lift-nursery': {
      const reunionNote = carryover.grandmotherReunited
        ? 'With the visiting grandmother drone already beside the beds, the chorus of rattling spoons sounds twice as warm.'
        : 'All the spoons in the nursery rattle together in an unmistakable chorus of assurance.';
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail: 'Never cut to Tik during the ascent; small hands fill the frame along the warm nursery slats.',
        arrivalOutcome:
          'A child makes a little bed right at the lift door, certain the other car will come up presently. Long Mother calls in across the gap to ask if she will be warm there, and a shout of assurance rattles all the spoons together.',
        leftBehindCall:
          'Long Mother calls up gently from the lower slab: "Will the little one by the door be warm?" Every spoon in the room rattles back yes.',
        localModifierSummary: `${reunionNote} Tik stays unseen during ascent; only the folded shed-skin letter later reveals she stayed across the gap with Long Mother ("For you").`,
        localModifierDetails: buildChitinTikModifiers(carryover, 'across_the_gap_with_long_mother'),
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:sfx:chitin-spoon-empty-cup',
          'comm:score:chitin-sea-song-spoons',
        ],
        plainAudioDescription:
          'Brass bell, freight clunk, soft bedding arranged at the door, Long Mother’s distant radio question, and a joyful rattle of dozens of spoons.',
        visibleTell:
          'Small curled blanket beside the open lift doors and vibrating tin spoons chiming across the nursery rack; Tik never appears in the ascent frame.',
      });
    }

    case 'aurelia-lift-pots': {
      const lodgerNote = carryover.hotelLodgersGaleNameplate
        ? 'At dawn, the two hotel lodgers settled under Gale’s brass nameplate sit as twin small gold shapes beside the sunlit seedling shelves.'
        : 'Day and Night take calm separate shifts in Gale’s wheeled lobby chair while June opens the east blinds for the seedlings.';
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail:
          'Director Gale’s guest chair rolls off the car right behind the tagged pots under a handwritten order classifying it as part of the room.',
        arrivalOutcome:
          'Each potted seedling arrives with a little luggage label tied to its rim. That night, a face without a chin appears at the public booth across the gap, asking how much its hands have grown.',
        leftBehindCall:
          'A station child calls the public booth at dusk: "Our lights are steady — tell Fen to open the east windows and check how much my hands grew."',
        localModifierSummary: `Gale’s guest chair arrives either way as part of the room. ${lodgerNote}`,
        localModifierDetails: buildAureliaChairModifiers(
          carryover,
          'interviewing station children over radio for new bodies'
        ),
        audioCueIds: [JOINT_YARD_LATHE_SFX_CUE_ID, 'comm:sfx:aurelia-dawn-glass-nails', 'camp:sfx:shutter-latch-phone'],
        plainAudioDescription:
          'Brass bell, freight clunk, paper luggage tags rustling on clay pots, and a soft child’s voice ringing into the public glasshouse booth.',
        visibleTell:
          'Labeled seedling pots line the sunlit claims-office sill beside Gale’s wheeled green chair as dusk windows glow across the gap.',
      });
    }

    case 'aurelia-lift-children': {
      const lodgerNote = carryover.hotelLodgersGaleNameplate
        ? 'The two hotel lodgers with Gale’s nameplate join the height line by the window, teaching the youngest how to share the glass.'
        : 'Day and Night trade shifts in Gale’s wheeled chair beside June’s folded visitor-pass smile while the children crowd the receiver.';
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail:
          'Director Gale’s guest chair arrives beside the height-ordered children, classified by handwritten company order as part of the room.',
        arrivalOutcome:
          'June kneels to teach a little one whose turn it is to blink. Across the gap, Fen and the gardeners keep their camera pointed steadily at the dark soil until a small knuckle rises up through it.',
        leftBehindCall:
          'Fen calls up from the lower glasshouse: "Tell them to watch the soil monitor — the first knuckle just broke the surface."',
        localModifierSummary: `Gale’s guest chair arrives either way as part of the room. ${lodgerNote}`,
        localModifierDetails: buildAureliaChairModifiers(
          carryover,
          'children crowding receiver to hear gardeners measure sprouting bodies'
        ),
        audioCueIds: [JOINT_YARD_LATHE_SFX_CUE_ID, 'comm:sfx:aurelia-ballot-drum-breath', 'voice:june:b2-stop-number'],
        plainAudioDescription:
          'Brass bell, freight clunk, gentle laughter as June counts blinks, and a live greenhouse camera hum from the lower slab.',
        visibleTell:
          'Children in shared gold faces crowd around a monitor showing dark potting soil breaking around a rising pale knuckle.',
      });
    }

    case 'rustborn-lift-school': {
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail: 'Black water drips onto the lift grating while Aunt Coil leans out of the serving window below.',
        arrivalOutcome:
          'The last tray out of Sunday’s serving window holds sandwiches for every child on the attendance roll, including the absent one. Coil leans out to throw the pie tin into the freight car; someone takes a bite and tells the driver to radio back for the name of the pickle.',
        leftBehindCall:
          'Sunday radios up over her idling diesel: "Air’s good down here — tell whoever took the corner sandwich it’s green walnut pickle."',
        localModifierSummary: `First shipment of black earth from Kite will be addressed directly to "${carryover.printedStreetName}" (${carryover.survivingTractorCount} surviving school tractors logged from the climb).`,
        localModifierDetails: {
          commandId,
          printedStreetName: carryover.printedStreetName,
          survivingTractorCount: carryover.survivingTractorCount,
          schoolBellCount: 0,
          coilPanBellContinues: false,
          soilVessel: 'hubcap and return truck',
        },
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:sfx:rustborn-tin-pavement-bell',
          'voice:sunday:day12-making-room',
        ],
        plainAudioDescription:
          'Brass bell, freight clunk, tin pie dish spinning across steel deckplates, and amused radio chatter asking for the name of the pickle.',
        visibleTell:
          'Sandwiches wrap the attendance bench while Coil’s tossed pie tin settles beside the wet school door and Sunday’s warm window glows below.',
      });
    }

    case 'rustborn-lift-kitchen': {
      const bells = TRACTOR_COUNT_RULES.computeBellCount(carryover.survivingTractorCount);
      const bellWord = bells === 1 ? '1 time' : `${bells} times`;
      return composeResolvedOutcome(roadSpec, chosen, other, {
        ascentTail: 'Sunday’s curtains sway behind the serving window while the wet school below pulls its bell rope.',
        arrivalOutcome: `The wet school rings its cast-iron bell once for each surviving tractor (${bellWord} for ${bells} surviving ${bells === 1 ? 'tractor' : 'tractors'}). The last ring goes on well after the cable comes off the drum — that is Aunt Coil at the stove with her pliers on the handle of a pan.`,
        leftBehindCall: `Mine crews call up between cast-iron bell strokes (${bells} rings counted): "Every axle’s chocked and breathing fine — keep the stove hot!"`,
        localModifierSummary: `Exact school bell count matches surviving tractors (${bells}/9); Kite’s first earth shipment will carry the printed address "${carryover.printedStreetName}".`,
        localModifierDetails: {
          commandId,
          printedStreetName: carryover.printedStreetName,
          survivingTractorCount: bells,
          schoolBellCount: bells,
          coilPanBellContinues: true,
          soilVessel: 'baking tray',
        },
        audioCueIds: [
          JOINT_YARD_LATHE_SFX_CUE_ID,
          'comm:sfx:rustborn-tin-pavement-bell',
          'voice:sunday:day12-making-room',
          'voice:coil:rb04-original-kite',
        ],
        plainAudioDescription: `Brass booth bell, freight clunk, ${bells} clear cast-iron school bell rings answering each surviving tractor, then Coil’s rhythmic pan-and-pliers clang carrying on past the drum stop.`,
        visibleTell: `School bell swings ${bellWord} across the widening gap while sparks jump off Coil’s stove pan inside Sunday’s glowing kitchen window.`,
      });
    }

    default:
      return null;
  }
}

// ============================================================================
// Three-Part Epilogue Builder (Month 11 Containment -> Hospital Dispute -> Personal Closing)
// ============================================================================

const FIVE_COMMAND_GAP_CONTRIBUTIONS: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: 'Casts a containment safety case that springs open safely if it ever buckles.',
  glassbone: 'Reads the Starfire Core’s spin with optical light straight across the open gap.',
  chitin: 'Grows a living lining inside the housing that eats any Vitrix root trying to cross.',
  aurelia: 'Supplies the hovering magnetic cradle that keeps the inner bowl centered.',
  rustborn: 'Sunday insists every cradle be turned upside down with power off before anyone gets paid.',
});

const HOSPITAL_DISPUTE_REPORTS: LastLiftHospitalDisputeReports = Object.freeze({
  forgeDispatch:
    'A loaned safety case has been returned in good order. Persons from the hospital obstructed the return of the case by placing an unusually valuable object inside it. The union has offered to store the object while the two sides come to an agreement.',
  hospitalNightBook:
    'One battery due for exchange. One working carrier gone the way of the laundry chutes. One of our best runners standing in the loading dock in the rain with her hand out the way you do to get an animal to come to you.',
  siveOrtStatement:
    'I knew his name so I said it. They keep making it sound like I had something else on my mind. He had trouble hearing on his left once. I thought he might have had it again.',
  freePaper: 'No print run. Paper committed elsewhere.',
});

const SKIRMISH_CORE_BRIDGE: LastLiftSkirmishCoreBridge = Object.freeze({
  carrierSpeedMult: 0.65,
  safeSocketBuildings: Object.freeze(['yard', 'tech'] as const),
  tier1: '1st Core · Industrial Overdrive (+20% VTX & Alloy yield, +15% build & production speed)',
  tier2: '2nd Core · Faction Apex Protocol (each command’s particular talent)',
  tier3: '3rd Core · Singularity Supercharge (+25% defense damage & fire rate, -40% Catalyst cooldown)',
  ascendanceDurationSec: 300,
});

function buildPersonalClosingStage(
  commandId: CampaignCommandId,
  outcome: LastLiftResolvedOutcome,
  carryover: LastLiftLocalCarryover
): LastLiftEpilogueStageSpec {
  switch (commandId) {
    case 'ironbloom': {
      const makers = outcome.optionId === 'ironbloom-lift-dies' ? 'die cutters' : 'contractors';
      const dictatingCrew = outcome.optionId === 'ironbloom-lift-dies' ? 'contractors' : 'die cutters';
      const vennSentence = carryover.vennAlive
        ? 'At the back of the queue stands Chair Venn, having to ask Tack how to spell somebody’s surname.'
        : 'The line moves quietly along the bench without Venn; Tack counts straight down to your old service number.';
      const street = carryover.ironbloomStreetName;
      return Object.freeze({
        id: 'personal_closing',
        index: 2,
        title: `Ironbloom Closing · ${street}`,
        timeHorizonLabel: '06:06 · Orbital Foundry Bench',
        durationMs: 12_000,
        scoreTrackId: 'overpass-lullaby',
        scoreCueId: 'music:overpass-lullaby',
        audioCueIds: Object.freeze([
          'music:overpass-lullaby',
          'comm:sfx:cooling-steel-ticks',
          'comm:sfx:ironbloom-home-kettle-cards',
          'voice:tack:ib01-hello-47',
          ...(carryover.vennAlive ? ['voice:venn:ib08-cab-thin'] : ['comm:voice:ironbloom-cast']),
        ]),
        narration: `The first new hull carries a blank strip of metal inside it, forged by the ${makers} you brought up. A bench radio hisses and pops as the ${dictatingCrew} across the gap dictate the names letter by letter. ${vennSentence} At six minutes past six Tack reaches your old number with his punch poised over the metal: "You’ll have to give me a name. We’re phasing out numbers." You give him ${street}.`,
        timedCaptions: Object.freeze([
          makeCaption(
            'ep-ib-1',
            0,
            4200,
            null,
            '[ORBITAL FOUNDRY · 06:06]',
            `The ${makers} you brought up fitted a blank strip inside the first new hull while the ${dictatingCrew} across the gap dictate surnames over hissing radio.`,
            'Hissing bench radio spelling names letter by letter over warm foundry hammer ticks.'
          ),
          makeCaption(
            'ep-ib-2',
            4200,
            7600,
            carryover.vennAlive ? 'Chair Venn' : null,
            '[FOUNDRY BENCH]',
            vennSentence,
            carryover.vennAlive
              ? 'Quiet footsteps at the rear of the queue as Venn asks Tack for a spelling.'
              : 'Steady steel punch taps marching down the union roll.'
          ),
          makeCaption(
            'ep-ib-3',
            7600,
            12000,
            'Tack',
            '[CLOSING · NAME]',
            `"You’ll have to give me a name. We’re phasing out numbers." You give him ${street} — the brass nameplate outside the old west gate.`,
            'Metal letter punch poised cleanly at 06:06; brass plate stamped Apricot Street.'
          ),
        ]),
        plainAudioDescription:
          'Overpass Lullaby plays softly beneath hissing radio dictations, cooling steel ticks, and Tack’s crisp hammer punch stamping Apricot Street at 06:06.',
        visibleTell: `Blank hull metal strip stamped "${street.toUpperCase()}" beside the espalier fruit tree’s newly filled brass rectangle.`,
        reducedMotionFrame: makeFrame(
          'rm-epilogue-ironbloom-name',
          `Fixed Closing Frame · ${street} (06:06)`,
          'E5',
          `Static composed close-up on the blank hull strip and Tack’s letter punch at 06:06 as "${street}" is stamped in place.`,
          ['blank_hull_strip_stamped', 'apricot_street_plate_mounted', 'clock_0606']
        ),
        sourceAnchor: 'docs/campaign/ironbloom.md#after-the-fracture',
        closingBeatKind: 'name',
        commandId: 'ironbloom',
      });
    }

    case 'glassbone': {
      const sender =
        outcome.optionId === 'glassbone-lift-racks'
          ? 'young dispatch office across the gap'
          : 'retired hospital wing across the gap';
      const rillDetail = carryover.rillKeptVoice
        ? 'Rill listens openly by the doorway, calling the rhythm out loud without a hand near his jaw.'
        : 'Rill watches quietly from the doorway, counting the rhythm against the glass.';
      const stairDetail = carryover.staircaseAccountSettled
        ? 'The lesson costs exactly the figure printed on the back of that business card on the stair.'
        : 'The lesson costs exactly what you remember from the business card beneath the stair banister.';
      return Object.freeze({
        id: 'personal_closing',
        index: 2,
        title: 'Glassbone Closing · The Piano Lesson',
        timeHorizonLabel: 'New Orbital Dispatch Office',
        durationMs: 12_000,
        scoreTrackId: 'glassbone-piano-lesson',
        scoreCueId: 'comm:score:glassbone-piano-lesson',
        audioCueIds: Object.freeze([
          'comm:score:glassbone-piano-lesson',
          'comm:sfx:glassbone-bottle-tones',
          'comm:amb:glassbone-home-hot-press',
          'voice:pell:gb09-handover-witness',
          'comm:voice:glassbone-cast',
        ]),
        narration: `A courier arrives from the ${sender} with a little keyboard strapped to her back. Pell sits on the floor of the new office and gets halfway through a scale before you recognize the departure chime. A dozen runners outside begin playing the rest through her fingers. She turns off the collective link. She gets it wrong twice; on the third time through, she gets it right. ${rillDetail} ${stairDetail}`,
        timedCaptions: Object.freeze([
          makeCaption(
            'ep-gb-1',
            0,
            4000,
            null,
            '[NEW DISPATCH OFFICE]',
            `A courier from the ${sender} sets a portable keyboard on the office floor. ${rillDetail}`,
            'Footsteps on timber, leather straps unbuckling, and quiet steam-press room tone.'
          ),
          makeCaption(
            'ep-gb-2',
            4000,
            8200,
            'Pell',
            '[OFF THE COLLECTIVE LINK]',
            'Pell begins the departure chime scale as runners outside try to finish it through her fingers. She switches off the link and misses twice.',
            'Two hesitant solo keyboard attempts with optical chorus disconnected.'
          ),
          makeCaption(
            'ep-gb-3',
            8200,
            12000,
            'Pell',
            '[CLOSING · LESSON]',
            `The third time through, Pell plays all three notes cleanly alone. ${stairDetail}`,
            'Solo keyboard resolves the three-note chime cleanly on the third try.'
          ),
        ]),
        plainAudioDescription:
          'Intimate solo keyboard in the quiet office: optical link clicks off, two missed passes, then a clean unassisted third-try resolution of the chime.',
        visibleTell:
          'Pell’s optical chest lamp clicks dark as her fingers land the third-pass chord cleanly on the floor keyboard.',
        reducedMotionFrame: makeFrame(
          'rm-epilogue-glassbone-lesson',
          'Fixed Closing Frame · Floor Keyboard & Unlinked Hands',
          'E3',
          'Static composed frame on Pell seated on the new office floor with her collective link switched off, finishing the three-note chime on the third pass.',
          ['collective_link_off', 'third_try_chime_clean', 'stair_business_card_price']
        ),
        sourceAnchor: 'docs/campaign/glassbone.md#after-the-fracture',
        closingBeatKind: 'lesson',
        commandId: 'glassbone',
      });
    }

    case 'chitin': {
      const acrossGroup =
        outcome.optionId === 'chitin-lift-long-mother'
          ? 'the warm nursery you left across the gap'
          : 'Long Mother waiting across the gap';
      return Object.freeze({
        id: 'personal_closing',
        index: 2,
        title: 'Chitin Closing · For You',
        timeHorizonLabel: 'Orbital Brood Nest · Mail Crane',
        durationMs: 12_000,
        scoreTrackId: 'chitin-sea-song-spoons',
        scoreCueId: 'comm:score:chitin-sea-song-spoons',
        audioCueIds: Object.freeze([
          'comm:score:chitin-sea-song-spoons',
          'comm:sfx:chitin-spoon-empty-cup',
          'voice:tik:ch01-get-out',
          'voice:long-mother:ch02-feed-doors',
          'comm:voice:chitin-cast',
        ]),
        narration: `A sheet of thin shed skin arrives folded around two drawings. On the first, Nim — very old — sits at a table by a window eating from a cup while a very young Long Mother taps a spoon against the bottom. Underneath is a second drawing: Tik sits by a window with ${acrossGroup}, drawn with six legs too many — she always was a terrible artist. You turn the sheet to share it with the others and spot tiny scratches in the corner: "For you." You fold it back up.`,
        timedCaptions: Object.freeze([
          makeCaption(
            'ep-ch-1',
            0,
            4400,
            null,
            '[SHED-SKIN LETTER]',
            'Drawing one: very old Nim eats from a cup by a window while a very young Long Mother taps a spoon against the bottom — the exact sound Tik chose for her name.',
            'Single dry tin spoon tapping once against an empty cup under soft sea song.'
          ),
          makeCaption(
            'ep-ch-2',
            4400,
            8400,
            null,
            '[SECOND DRAWING · TIK’S RIDE]',
            `Drawing two: Tik sits by a window with ${acrossGroup}, giving herself six legs too many. Only this letter reveals which ride she took.`,
            'Paper-thin shed skin rustling softly as the second drawing unfolds.'
          ),
          makeCaption(
            'ep-ch-3',
            8400,
            12000,
            'Tik',
            '[CLOSING · LETTER]',
            'In the corner, in scratches small enough to miss, are the words "For you." You fold the letter back up without sharing it with the chorus.',
            'Shed skin folds sharply shut in complete private quiet.'
          ),
        ]),
        plainAudioDescription:
          'Gentle Chitin sea-song resonance and one bright spoon-in-cup tap fade into complete private stillness as the shed-skin letter is folded closed.',
        visibleTell:
          'Two ink-scratched drawings on translucent shed skin fold cleanly shut over the tiny corner words "For you" — kept private from the brood.',
        reducedMotionFrame: makeFrame(
          'rm-epilogue-chitin-letter',
          'Fixed Closing Frame · Folded Shed-Skin Drawing ("For you")',
          'A4',
          'Static composed close-up on the translucent shed-skin drawings of Nim, young Long Mother, and six-extra-legged Tik before folding cleanly shut over "For you".',
          ['nim_and_long_mother_cup_drawing', 'tik_across_gap_revealed', 'private_note_folded_shut']
        ),
        sourceAnchor: 'docs/campaign/chitin.md#after-the-fracture',
        closingBeatKind: 'letter',
        commandId: 'chitin',
      });
    }

    case 'aurelia': {
      const dailyScene =
        outcome.optionId === 'aurelia-lift-pots'
          ? 'Because Fen and the growers came up with you, June spends her mornings interviewing station children over the radio for their new sunlit bodies.'
          : 'Because the station children came up with you, they crowd round June’s receiver each morning to hear Fen and the growers describe how tall their bodies are getting.';
      const chairNote = carryover.hotelLodgersGaleNameplate
        ? 'Director Gale’s green chair sits beside the window glass while the two hotel lodgers’ twin gold shapes catch the morning ocean.'
        : 'Director Gale’s green chair sits beside the painted horizon line while the two hotel lodgers share quiet lobby shifts.';
      return Object.freeze({
        id: 'personal_closing',
        index: 2,
        title: 'Aurelia Closing · A Room with a View',
        timeHorizonLabel: 'Orbital Slab Claims Office · Room with a View',
        durationMs: 12_000,
        scoreTrackId: 'low-orbit-calm',
        scoreCueId: 'music:low-orbit-calm',
        audioCueIds: Object.freeze([
          'music:low-orbit-calm',
          'comm:sfx:aurelia-home-draining-piano',
          'camp:sfx:shutter-latch-phone',
          'voice:june:b2-stop-number',
          'voice:orris:b3-hearing-clear',
          'comm:voice:aurelia-cast',
        ]),
        narration: `June gets her room with a view — the old claims office on the side of the slab, with a horizon line painted across the glass where a whole ocean glides past depending on the hour. ${dailyScene} ${chairNote} Orris phones from a booth on Kite. He says he wants to file a claim for Vesper. June leaves the owner’s name blank and asks why he really called. “I wanted to know what you can see from your window.” June turns her head so he can see. For most of the time she knew him, that was all she had to do. They wore the same gold face. She pulls the phone cord across the office and describes the rain falling on the harbor until the streetlights come on.`,
        timedCaptions: Object.freeze([
          makeCaption(
            'ep-au-1',
            0,
            4000,
            null,
            '[CLAIMS OFFICE · ROOM WITH A VIEW]',
            `June’s claims office has a painted horizon line on the glass where a drifting ocean passes by. ${dailyScene}`,
            'Weightless Low Orbit Calm strings, soft radio voices, and sunlight shifting across window glass.'
          ),
          makeCaption(
            'ep-au-2',
            4000,
            7800,
            'First Director Orris',
            '[KITE PUBLIC BOOTH]',
            `Orris calls from a booth on Kite. He says he wants to file a claim for Vesper. ${chairNote}`,
            'Public payphone hook clicking open across orbital delay from Kite station.'
          ),
          makeCaption(
            'ep-au-3',
            7800,
            12000,
            'June',
            '[CLOSING · INQUIRY]',
            'Orris wants to know what she sees. June turns her head out of habit. They used to share a face. She tells him where the rain is falling.',
            'Fountain pen pauses over the paper form as an unhurried afternoon conversation continues.'
          ),
        ]),
        plainAudioDescription:
          'Sparse Low Orbit Calm and a distant draining lobby piano chord settle behind the public payphone chime from Kite as June pauses at the owner line.',
        visibleTell:
          'Painted white horizon line crosses the claims office glass as a drifting blue ocean slides past; June stretches the phone cord to the chair beside the glass.',
        reducedMotionFrame: makeFrame(
          'rm-epilogue-aurelia-inquiry',
          'Fixed Closing Frame · Claims Office Glass & Owner Box',
          'E2',
          'Static composed frame looking across June’s desk and Gale’s wheeled chair toward the painted horizon line on the window while the Kite phone stays off the hook.',
          ['painted_horizon_window', 'gale_chair_in_room', 'orris_planet_claim_owner_box']
        ),
        sourceAnchor: 'docs/campaign/aurelia.md#after-the-fracture',
        closingBeatKind: 'inquiry',
        commandId: 'aurelia',
      });
    }

    case 'rustborn': {
      const street = carryover.printedStreetName;
      const soilScene =
        outcome.optionId === 'rustborn-lift-kitchen'
          ? 'Because Sunday came up with you, the two of you spread Kite’s black garden soil together in a baking tray.'
          : 'Because Sunday stayed with the other slab, you plant half of Kite’s black soil in a hubcap and load the rest onto the return truck for her.';
      return Object.freeze({
        id: 'personal_closing',
        index: 2,
        title: `Rustborn Closing · ${street}`,
        timeHorizonLabel: 'First Anniversary · Eighty-Four Years Since Year 0',
        durationMs: 12_000,
        scoreTrackId: 'rust-twilight',
        scoreCueId: 'music:rust-twilight',
        audioCueIds: Object.freeze([
          'music:rust-twilight',
          'comm:sfx:rustborn-closing-knock',
          'comm:sfx:rustborn-tin-pavement-bell',
          'voice:sunday:day12-making-room',
          'voice:coil:rb04-original-kite',
          'comm:voice:rustborn-cast',
        ]),
        narration: `The first truck to make it back across the gap brings a sack of black soil from Kite addressed directly to "${street}", with a note from the gardener who turned up your property marker under the swing. ${soilScene} Aunt Coil wants to know how many potatoes you think you are going to get out of that. Sunday’s odometer turns cleanly through a long row of zeroes, she switches off the engine, and for the first time in eighty-four years you hear somebody knocking on the front door.`,
        timedCaptions: Object.freeze([
          makeCaption(
            'ep-rb-1',
            0,
            4200,
            null,
            `[KITE MAIL · ${street.toUpperCase()}]`,
            `First return truck delivers a sack of black Kite garden soil addressed to "${street}" — found beside your property marker under the swing.`,
            'Heavy burlap sack thumping onto timber deckplates as Rust Twilight guitars enter.'
          ),
          makeCaption(
            'ep-rb-2',
            4200,
            8000,
            'Aunt Coil',
            '[GARAGE & KITCHEN]',
            `${soilScene} Aunt Coil asks how many potatoes you expect to get out of that.`,
            'Soil pouring softly onto metal tin beside Coil’s dry gravel laugh.'
          ),
          makeCaption(
            'ep-rb-3',
            8000,
            12000,
            null,
            '[CLOSING · KNOCK]',
            'Sunday’s odometer rolls through 000000. She switches off her engine. For the first time in eighty-four years, somebody knocks on the front door.',
            'Mechanical odometer clicking to all zeroes, idling diesel cutting silent, then three clear knocks on the wooden front door.'
          ),
        ]),
        plainAudioDescription:
          'Warm Rust Twilight strings fade out as Sunday’s odometer drums roll to 000000, the diesel shuts completely silent, and three clear knocks sound on the front door.',
        visibleTell: `Parcel tag reads "${street}"; dashboard odometer clicks to 000000 and three warm highlight rings pulse along the front doorframe.`,
        reducedMotionFrame: makeFrame(
          'rm-epilogue-rustborn-knock',
          `Fixed Closing Frame · 000000 & Front Door Knock (${street})`,
          'B1',
          `Static composed frame showing the Kite topsoil tag addressed to "${street}", Sunday’s 000000 odometer, and three clear door-knock visual pulses.`,
          ['printed_street_soil_tag', 'odometer_all_zeroes', 'first_front_door_knock_84_years']
        ),
        sourceAnchor: 'docs/campaign/rustborn.md#after-the-fracture',
        closingBeatKind: 'knock',
        commandId: 'rustborn',
      });
    }
  }
}

/**
 * Builds the ordered three-part epilogue for a committed Last Lift outcome:
 * 1. Month 11 Containment ("How to carry a sun")
 * 2. Month 11 Hospital Dispute on Blackout Megaplex ("The first heist")
 * 3. Command-Specific Personal Last Scene (name / lesson / letter / inquiry / knock)
 */
export function buildEpilogueStages(
  commandId: CampaignCommandId,
  outcome: LastLiftResolvedOutcome,
  carryover: LastLiftLocalCarryover
): readonly [LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec] {
  const containmentStage: LastLiftEpilogueStageSpec = Object.freeze({
    id: 'month11_containment',
    index: 0,
    title: 'Month 11 · How to Carry a Sun',
    timeHorizonLabel: 'Eleven Months After the Fracture · Pool Research Station',
    durationMs: 12_000,
    scoreTrackId: FRACTURE_CODA_SCORE_TRACK_ID,
    scoreCueId: FRACTURE_CODA_SCORE_CUE_ID,
    audioCueIds: Object.freeze([
      FRACTURE_CODA_SCORE_CUE_ID,
      'sfx:relic_pickup',
      'camp:amb:core-socket-hum',
      'voice:sunday:b3-ticket-601',
      'comm:voice:day12-relay-last-lift',
    ]),
    narration:
      'Eleven months later, a research station moored beneath the old municipal pool watches hundreds of drifting Starfire seeds in the ice. After three indoor retrieval attempts carried away a warehouse, a rotating shop, and a miniature house, Sunday rolls into view with an egg in a three-ring gimbal. All five commands contribute to an unpowered gap case so a thin strip of old road deed passes cleanly through even with power off: Ironbloom’s breakaway case, Glassbone’s optical spin reader, Chitin’s root-eating lining, Aurelia’s hovering cradle, and Sunday’s upside-down unpowered test. A field runner slows to a careful walk under its beacon and sockets it safely at a Construction Yard or Tech Lab without lifting the roof. The foreman watches parts finish early and points out the window: "Go get another."',
    timedCaptions: Object.freeze([
      makeCaption(
        'ep-m11-1',
        0,
        3600,
        null,
        '[MONTH 11 · UNDERSIDE OF THE POOL]',
        'Hundreds of dark-centered Starfire seeds drift through the orbital ice. The first three attempts to bring one indoors took the building away.',
        'Open-orbit Fracture coda plays gently over drifting ice and station hull hum.'
      ),
      makeCaption(
        'ep-m11-2',
        3600,
        7400,
        'Sunday',
        '[FOURTH FILM · BREAKFAST TEST]',
        '"When was the last time any of you took a corner with breakfast on?" — "Is that a real egg?" — "Watch the yolk." Three rings bank hard while the bowl stays level across air.',
        'Kitchen tires corner sharply while a three-ring gimbal hums smoothly around a level bowl.'
      ),
      makeCaption(
        'ep-m11-3',
        7400,
        12000,
        'Foreman',
        '[FIVE-COMMAND GAP DESIGN]',
        'Thin deed paper slips cleanly through the unpowered gap. Ironbloom, Glassbone, Chitin, Aurelia, and Sunday publish the drawings free. A runner sockets a seed safely at a Construction Yard or Tech Lab; the roof stays put. "Go get another."',
        'Magnetic socket locks safely into the Yard; grounded harmonic hum settles steady while parts finish early.'
      ),
    ]),
    plainAudioDescription:
      'Open-orbit Fracture containment coda, three-ring gimbal test in Sunday’s kitchen, paper sliding through an unpowered gap, and a safe Construction Yard Core socket lock.',
    visibleTell:
      'Daylight shines cleanly between the unpowered gimbal ring and frame; a Yard socket pulls power without lifting the roof.',
    reducedMotionFrame: makeFrame(
      'rm-epilogue-month11-containment',
      'Fixed Frame · Month 11 Unpowered Gimbal Gap & Safe Yard Socket',
      'C2',
      'Static sequence of composed plates: drifting Starfire lights outside the round pool window, Sunday’s level egg bowl, thin paper passing cleanly through the unpowered gap, and a safe Construction Yard Core socket.',
      ['starfire_seeds_in_ice', 'unpowered_gap_paper_test', 'safe_yard_tech_lab_socket']
    ),
    sourceAnchor: `${F_FRACTURE}#how-to-carry-a-sun`,
    fiveCommandContributions: FIVE_COMMAND_GAP_CONTRIBUTIONS,
    explainsSkirmishCoreRules: true,
    skirmishCoreRulesBridge: SKIRMISH_CORE_BRIDGE,
  });

  const hospitalDisputeStage: LastLiftEpilogueStageSpec = Object.freeze({
    id: 'hospital_dispute',
    index: 1,
    title: 'Month 11 · The Hospital Dispute on Blackout Megaplex',
    timeHorizonLabel: 'Eleven Months After the Fracture · 04:00 Avenue',
    durationMs: 11_000,
    scoreTrackId: 'glass-atrium',
    scoreCueId: 'music:glass-atrium',
    audioCueIds: Object.freeze([
      'music:glass-atrium',
      'sfx:relic_alert',
      'sfx:relic_pickup',
      'comm:sfx:glassbone-water-door-brushes',
      'comm:sfx:foundry-gate-brakes-chalk',
      'comm:voice:glassbone-cast',
      'comm:voice:ironbloom-cast',
    ]),
    narration:
      'The containment drawings go out free on the old emergency frequency, and the fighting starts before the transmission finishes. The first dispute breaks out over a cased Core on a hospital roof in Blackout Megaplex: Glassbone claims hospital property, Ironbloom lent the safety case, and both have districts rounding Vesper’s dark side needing parts. At four in the morning a welding spider climbs in through an air vent and walks out the front door with the beacon lighting every window on the avenue. From a loading dock across the rain, a courier who knows him by name calls out to put it down. He does. The beacon goes on turning between them. By dawn there is a Construction Yard at either end of the avenue.',
    timedCaptions: Object.freeze([
      makeCaption(
        'ep-hosp-1',
        0,
        3600,
        null,
        '[BLACKOUT MEGAPLEX · 04:00]',
        'Before the free containment broadcast ends, Ironbloom and Glassbone both produce paperwork for a cased Core on a Blackout Megaplex hospital roof.',
        'Crystalline Glass Atrium tension rises under rain along wet avenue tiles.'
      ),
      makeCaption(
        'ep-hosp-2',
        3600,
        7400,
        'Glassbone Courier',
        '[LOADING DOCK IN THE RAIN]',
        'At 04:00 a welding spider walks out the hospital front door with the Core, waking every window. A courier who knows his name calls out from the rain: "I knew his name so I said it." He puts it down.',
        'Core beacon pulse rings down the avenue; spider legs pause on wet stone as the cased Core sets down between them.'
      ),
      makeCaption(
        'ep-hosp-3',
        7400,
        11000,
        null,
        '[DAWN · TWO CONSTRUCTION YARDS]',
        'The beacon keeps turning between them. By dawn a Construction Yard stands at either end of the avenue. Most skirmish battles begin over one question: when a white lamp goes on across the gap, whose vehicle will come?',
        'Twin Construction Yards unfold at opposite ends of the avenue as the beacon hums steadily at center.'
      ),
    ]),
    plainAudioDescription:
      'Glass Atrium night pulse, Core beacon chime waking avenue windows, quiet call in the rain, metallic set-down, and two Construction Yards deploying by dawn.',
    visibleTell:
      'Glowing Core beacon turns in the center of Blackout Megaplex avenue between an Ironbloom spider and a Glassbone runner as twin Yards unfold at dawn.',
    reducedMotionFrame: makeFrame(
      'rm-epilogue-hospital-dispute',
      'Fixed Frame · Blackout Megaplex Avenue & Two Construction Yards',
      'C3',
      'Static wide view down the rain-slick Blackout Megaplex avenue: lit hospital roof vault, pulsing Core beacon resting on the pavement between spider and courier, and two Construction Yards anchored at dawn.',
      ['hospital_roof_vault_open', 'core_beacon_set_between_them', 'two_construction_yards_at_dawn']
    ),
    sourceAnchor: `${F_AFTER}#month-11--the-first-heist-as-reported-by-each-end-of-the-avenue`,
    disputeReports: HOSPITAL_DISPUTE_REPORTS,
  });

  const personalClosingStage = buildPersonalClosingStage(commandId, outcome, carryover);

  return Object.freeze([containmentStage, hospitalDisputeStage, personalClosingStage]);
}

// ============================================================================
// Profile Store Parity (#331) & Checkpoint Store Integration (#334)
// ============================================================================

/**
 * Commits ONE `CampaignFreightManifestCard` to `#331` `CampaignProfileStore` via
 * `recordLastFreightCard`, preserving both the single committed manifest AND both
 * heard passenger calls (`heardOptionIds`) independently per command.
 *
 * Never mutates the other 4 commands in `store.commands`.
 */
export function commitFreightManifestToProfileStore(
  store: CampaignProfileStore,
  params: {
    readonly commandId: CampaignCommandId;
    readonly committedOptionId: string;
    readonly heardOptionIds: readonly string[];
    readonly callsign?: string;
    readonly streetPhotoId?: string;
    readonly dockedAtIso?: string;
    readonly timestampIso?: string;
    readonly isReplay?: boolean;
    readonly allowBeforeMissionNine?: boolean;
  }
): {
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly card: CampaignFreightManifestCard;
  readonly wasReplay: boolean;
  readonly preservedOriginalChoice: boolean;
} {
  const ts = normalizeIsoTimestamp(params.timestampIso, store.updatedAtIso);
  const first = recordLastFreightCard(store, {
    commandId: params.commandId,
    optionId: params.committedOptionId,
    callsign: params.callsign,
    streetPhotoId: params.streetPhotoId,
    dockedAtIso: params.dockedAtIso ?? ts,
    timestampIso: ts,
    isReplay: params.isReplay,
    overwriteExisting: false,
    allowBeforeMissionNine: params.allowBeforeMissionNine,
  });

  let currentStore = first.store;
  let currentProfile = first.profile;
  let currentCard = first.card;

  const extraHeard = dedupeStrings(params.heardOptionIds).filter(
    (id) => id !== params.committedOptionId && !currentCard.heardOptionIds.includes(id)
  );
  for (const heardId of extraHeard) {
    const merged = recordLastFreightCard(currentStore, {
      commandId: params.commandId,
      optionId: heardId,
      timestampIso: ts,
      isReplay: false,
      overwriteExisting: false,
      allowBeforeMissionNine: params.allowBeforeMissionNine,
    });
    currentStore = merged.store;
    currentProfile = merged.profile;
    currentCard = merged.card;
  }

  return Object.freeze({
    store: currentStore,
    profile: currentProfile,
    card: currentCard,
    wasReplay: first.wasReplay,
    preservedOriginalChoice: first.preservedOriginalChoice,
  });
}

/**
 * Records the irreversible freight-bell commitment event in a `#334` checkpoint
 * bundle store so pre-commitment retry checkpoints are invalidated once the bell rings.
 */
export function recordLastLiftCommitmentInCheckpointStore(
  store: CampaignCheckpointBundleStore,
  missionId: string = CAMPAIGN_ENDING_ID
): CampaignCheckpointBundleStore {
  const withBell = recordCommittedIrreversibleEvent(store, missionId, CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID);
  return recordCommittedIrreversibleEvent(withBell, missionId, CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
}

// ============================================================================
// Checkpoint Serialization & Verification
// ============================================================================

export function serializeLastLiftCheckpoint(checkpoint: LastLiftDeliveryCheckpoint): string {
  return canonicalJsonStringify(checkpoint);
}

export function verifyLastLiftCheckpoint(raw: unknown): LastLiftCheckpointVerifyResult {
  let candidate: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) {
      return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Last Lift checkpoint JSON is empty.' };
    }
    try {
      candidate = JSON.parse(raw);
    } catch {
      return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Last Lift checkpoint JSON could not be parsed.' };
    }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Last Lift checkpoint payload must be an object.' };
  }
  const envelope = candidate as Record<string, unknown>;
  if (envelope.format !== LAST_LIFT_CHECKPOINT_FORMAT) {
    return {
      ok: false,
      code: 'INVALID_CHECKPOINT',
      message: `Unexpected Last Lift checkpoint format "${String(envelope.format)}".`,
    };
  }
  if (envelope.schemaVersion !== LAST_LIFT_DELIVERY_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported Last Lift checkpoint schemaVersion "${String(envelope.schemaVersion)}".`,
    };
  }
  const snap = envelope.state as LastLiftDeliverySnapshot | undefined;
  if (
    typeof envelope.checkpointId !== 'string' ||
    !envelope.checkpointId.trim() ||
    typeof envelope.checksum !== 'string' ||
    !snap ||
    typeof snap !== 'object' ||
    Array.isArray(snap) ||
    snap.schemaVersion !== LAST_LIFT_DELIVERY_SCHEMA_VERSION ||
    !CAMPAIGN_COMMAND_ORDER.includes(snap.playerCommandId)
  ) {
    return { ok: false, code: 'INVALID_CHECKPOINT', message: 'Last Lift checkpoint snapshot is incomplete.' };
  }
  if (envelope.checksum !== computeCanonicalHash(snap)) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      message: 'Last Lift checkpoint failed canonical checksum verification.',
    };
  }
  return { ok: true, checkpoint: structuredClone(envelope) as unknown as LastLiftDeliveryCheckpoint };
}

// ============================================================================
// LastLiftDeliveryController
// ============================================================================

function zeroEpilogueCounts(): Record<LastLiftEpilogueStageId, number> {
  return {
    month11_containment: 0,
    hospital_dispute: 0,
    personal_closing: 0,
  };
}

function clampNonNegativeMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms);
}

/**
 * Deterministic controller for Issue #403:
 * Active-road 2-group choice -> reversible reservation -> explicit freight bell ->
 * freight-shaft return -> free-camera or reflection broken-world reveal ->
 * 3-part epilogue (Month 11 containment, hospital dispute, personal closing) ->
 * skirmish-safe return to main menu.
 */
export class LastLiftDeliveryController {
  readonly endingId: CampaignEndingId = CAMPAIGN_ENDING_ID;
  readonly playerCommandId: CampaignCommandId;
  readonly callsign: string;

  private readonly _roadSpec: LastLiftRoadSpec;
  private readonly _carryover: LastLiftLocalCarryover;
  private readonly _eventBus: CampaignEventBus | undefined;
  private readonly _onEpilogueStage: ((stage: LastLiftEpilogueStageSpec) => void) | undefined;
  private readonly _onAudioCue: ((cueIds: readonly string[], phase: LastLiftDeliveryPhase) => void) | undefined;

  private _simTick: number;
  private _simMs: number;
  private _dockedAtIso: string;
  private _phase: LastLiftDeliveryPhase;
  private _reducedMotion: boolean;
  private _subtitlesEnabled: boolean;
  private _audioDescriptionsEnabled: boolean;

  private _heardOptionIds: string[];
  private _reservedOptionId: string | null;
  private _reservationCount: number;
  private _reservationReversalCount: number;
  private _cardReturnCount: number;
  private _waitElapsedMs: number;
  private _waitElapsedTicks: number;

  private _bellRung: boolean;
  private _bellRingCount: number;
  private _committedOptionId: string | null;
  private _committedAtTick: number | null;
  private _committedAtIso: string | null;
  private _committedOutcome: LastLiftResolvedOutcome | null;
  private _freightCard: CampaignFreightManifestCard | null;

  private _ascentElapsedMs: number;
  private _ascentCompleted: boolean;

  private _brokenWorldRevealed: boolean;
  private _revealMethod: BrokenWorldRevealMethod | null;
  private _highwaySignPassed: boolean;
  private _clerkOpenedOfficeBlind: boolean;
  private _stayWithCarElapsedMs: number;
  private _pictureRestElapsedMs: number;

  private _epilogueStages:
    | readonly [LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec]
    | null;
  private _activeEpilogueStageIndex: number | null;
  private _activeEpilogueStageElapsedMs: number;
  private _totalEpilogueElapsedMs: number;
  private _firedEpilogueStages: LastLiftEpilogueStageId[];
  private _epilogueStageFireCounts: Record<LastLiftEpilogueStageId, number>;

  private _committedIrreversibleEventIds: Set<string>;
  private _menuReturned: boolean;
  private _menuTransitionResult: LastLiftMenuTransitionResult | null;

  private _eventSeq: number;
  private _events: LastLiftDeliveryEvent[];

  constructor(config: LastLiftDeliveryConfig) {
    this.playerCommandId = config.playerCommandId;
    this.callsign = FACTION_CALLSIGNS[this.playerCommandId].callsign;
    this._roadSpec = buildRoadLiftSpec(this.playerCommandId);
    this._carryover = resolveLastLiftCarryover(config.carryover, config.profile);
    this._eventBus = config.eventBus;
    this._onEpilogueStage = config.onEpilogueStage;
    this._onAudioCue = config.onAudioCue;

    this._simTick = Math.max(0, Math.floor(config.initialSimTick ?? 0));
    this._simMs = clampNonNegativeMs(config.initialSimMs ?? this._simTick * CAMPAIGN_SIM_STEP_MS);
    this._dockedAtIso = normalizeIsoTimestamp(config.dockedAtIso, DEFAULT_PROFILE_TIMESTAMP_ISO);
    this._phase = 'passenger_choice';
    this._reducedMotion = Boolean(config.reducedMotion);
    this._subtitlesEnabled = config.subtitlesEnabled !== false;
    this._audioDescriptionsEnabled = config.audioDescriptionsEnabled !== false;

    this._heardOptionIds = [];
    this._reservedOptionId = null;
    this._reservationCount = 0;
    this._reservationReversalCount = 0;
    this._cardReturnCount = 0;
    this._waitElapsedMs = 0;
    this._waitElapsedTicks = 0;

    this._bellRung = false;
    this._bellRingCount = 0;
    this._committedOptionId = null;
    this._committedAtTick = null;
    this._committedAtIso = null;
    this._committedOutcome = null;
    this._freightCard = null;

    this._ascentElapsedMs = 0;
    this._ascentCompleted = false;

    this._brokenWorldRevealed = false;
    this._revealMethod = null;
    this._highwaySignPassed = false;
    this._clerkOpenedOfficeBlind = false;
    this._stayWithCarElapsedMs = 0;
    this._pictureRestElapsedMs = 0;

    this._epilogueStages = null;
    this._activeEpilogueStageIndex = null;
    this._activeEpilogueStageElapsedMs = 0;
    this._totalEpilogueElapsedMs = 0;
    this._firedEpilogueStages = [];
    this._epilogueStageFireCounts = zeroEpilogueCounts();

    this._committedIrreversibleEventIds = new Set();
    this._menuReturned = false;
    this._menuTransitionResult = null;

    this._eventSeq = 0;
    this._events = [];
  }

  /**
   * Constructs a `LastLiftDeliveryController` directly from a completed `#402`
   * `FractureStageController`, verifying the Fracture has completed and carrying
   * forward command, accessibility settings, and simulation clock.
   */
  static fromFractureStage(
    stage: FractureStageController,
    options: Omit<LastLiftDeliveryConfig, 'playerCommandId'> = {}
  ): LastLiftDeliveryController {
    if (stage.phase !== 'fractured_complete' || stage.horizonState !== 'fractured') {
      throw new Error(
        `Cannot start Last Lift delivery before Fracture completes (phase="${stage.phase}", horizon="${stage.horizonState}").`
      );
    }
    const snap = stage.serializeState();
    return new LastLiftDeliveryController({
      ...options,
      playerCommandId: stage.playerCommandId,
      reducedMotion: options.reducedMotion ?? snap.reducedMotion,
      subtitlesEnabled: options.subtitlesEnabled ?? snap.subtitlesEnabled,
      audioDescriptionsEnabled: options.audioDescriptionsEnabled ?? snap.audioDescriptionsEnabled,
      initialSimTick: options.initialSimTick ?? snap.simTick,
      initialSimMs: options.initialSimMs ?? snap.simMs,
    });
  }

  // ---------------------------------------------------------------------------
  // Read-Only Queries & Accessibility
  // ---------------------------------------------------------------------------

  get simTick(): number {
    return this._simTick;
  }

  get simMs(): number {
    return this._simMs;
  }

  get phase(): LastLiftDeliveryPhase {
    return this._phase;
  }

  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  configureAccessibility(prefs: {
    readonly reducedMotion?: boolean;
    readonly subtitlesEnabled?: boolean;
    readonly audioDescriptionsEnabled?: boolean;
  }): void {
    const { reducedMotion, subtitlesEnabled, audioDescriptionsEnabled } = prefs;
    this._reducedMotion = reducedMotion ?? this._reducedMotion;
    this._subtitlesEnabled = subtitlesEnabled ?? this._subtitlesEnabled;
    this._audioDescriptionsEnabled = audioDescriptionsEnabled ?? this._audioDescriptionsEnabled;
  }

  getDeliveryRules(): LastLiftDeliveryRules {
    return LAST_LIFT_DELIVERY_RULES;
  }

  getRoadLiftSpec(): LastLiftRoadSpec {
    return this._roadSpec;
  }

  getAvailableGroups(): readonly [LastLiftPassengerGroupSpec, LastLiftPassengerGroupSpec] {
    return this._roadSpec.options;
  }

  getCarryover(): LastLiftLocalCarryover {
    return this._carryover;
  }

  getChoiceState(): LastLiftChoiceState {
    const [optA, optB] = this._roadSpec.options;
    return Object.freeze({
      phase: this._phase,
      commandId: this.playerCommandId,
      roadName: this._roadSpec.roadName,
      gridCoord: this._roadSpec.gridCoord,
      availableOptionIds: Object.freeze([optA.optionId, optB.optionId] as const),
      heardOptionIds: Object.freeze([...this._heardOptionIds]),
      bothGroupsHeard: this._heardOptionIds.includes(optA.optionId) && this._heardOptionIds.includes(optB.optionId),
      reservedOptionId: this._reservedOptionId,
      reservationCount: this._reservationCount,
      reservationReversalCount: this._reservationReversalCount,
      cardReturnCount: this._cardReturnCount,
      committed: this._bellRung,
      bellRung: this._bellRung,
      bellRingCount: this._bellRingCount,
      committedOptionId: this._committedOptionId,
      waitElapsedMs: this._waitElapsedMs,
      waitElapsedTicks: this._waitElapsedTicks,
      countdownSec: null,
      scorePoints: null,
      forcedRescue: false,
      canUseAsShield: false,
      otherFourRoadsHidden: true,
    });
  }

  getCommittedOutcome(): LastLiftResolvedOutcome | null {
    return this._committedOutcome;
  }

  getFreightManifestCard(): CampaignFreightManifestCard | null {
    return this._freightCard ? Object.freeze({ ...this._freightCard }) : null;
  }

  getAfterActionPhoto(): LastLiftAfterActionPhoto | null {
    if (!this._freightCard) return null;
    return Object.freeze({
      streetPhotoId: this._freightCard.streetPhotoId,
      commandId: this.playerCommandId,
      roadName: this._roadSpec.roadName,
      gridCoord: this._roadSpec.gridCoord,
      freightCard: Object.freeze({ ...this._freightCard }),
      originalPunchedDiskPresent: true,
      diskWeightKg: 31,
      diskDestination: 'Pentad dry inspection shop',
      heardOptionIds: Object.freeze([...this._freightCard.heardOptionIds]),
      bothCallsAvailableOnReplay: true,
      closingBeatKind: LAST_LIFT_CLOSING_BEATS[this.playerCommandId],
    });
  }

  getWorldRevealState(): LastLiftWorldRevealState {
    return Object.freeze({
      active: this._phase === 'world_reveal',
      directCutToSpace: false,
      ascentCompleted: this._ascentCompleted,
      familiarHomeSoundCueId: this._roadSpec.familiarHomeSoundCueId,
      familiarHomeSoundDescription: this._roadSpec.familiarHomeSoundDescription,
      brokenWorldRevealed: this._brokenWorldRevealed,
      revealMethod: this._revealMethod,
      highwaySignPassed: this._highwaySignPassed,
      clerkOpenedOfficeBlind: this._clerkOpenedOfficeBlind,
      vesperPolarWoundsCount: 3,
      stayWithCarElapsedMs: this._stayWithCarElapsedMs,
      pictureRestElapsedMs: this._pictureRestElapsedMs,
      pictureRestDurationMs: LAST_LIFT_PICTURE_REST_MS,
      pictureRestCompleted: this._brokenWorldRevealed && this._pictureRestElapsedMs >= LAST_LIFT_PICTURE_REST_MS,
    });
  }

  getEpilogueStages():
    | readonly [LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec, LastLiftEpilogueStageSpec]
    | null {
    return this._epilogueStages;
  }

  getEpilogueProgress(): LastLiftEpilogueProgress {
    const stages = this._epilogueStages;
    const totalDuration = stages ? stages.reduce((sum, s) => sum + s.durationMs, 0) : 0;
    const activeStage =
      stages && this._activeEpilogueStageIndex !== null ? stages[this._activeEpilogueStageIndex] : null;
    return Object.freeze({
      activeStageId: activeStage?.id ?? null,
      activeStageIndex: this._activeEpilogueStageIndex,
      activeStageElapsedMs: this._activeEpilogueStageElapsedMs,
      totalEpilogueElapsedMs: this._totalEpilogueElapsedMs,
      totalEpilogueDurationMs: totalDuration,
      firedStageOrder: Object.freeze([...this._firedEpilogueStages]),
      stageFireCounts: Object.freeze({ ...this._epilogueStageFireCounts }),
      containmentCompleted:
        this._epilogueStageFireCounts.month11_containment > 0 && activeStage?.id !== 'month11_containment',
      hospitalDisputeCompleted:
        this._epilogueStageFireCounts.hospital_dispute > 0 && activeStage?.id !== 'hospital_dispute',
      personalClosingCompleted:
        this._epilogueStageFireCounts.personal_closing > 0 && activeStage?.id !== 'personal_closing',
      allStagesCompleted: this._phase === 'completed_ready_for_menu' || this._phase === 'returned_to_menu',
      closingBeatKind: LAST_LIFT_CLOSING_BEATS[this.playerCommandId],
    });
  }

  getMenuTransitionResult(): LastLiftMenuTransitionResult | null {
    return this._menuTransitionResult;
  }

  getCommitmentSide(): LastLiftCommitmentSide {
    if (!this._bellRung) return 'pre_commitment';
    if (this._phase === 'lift_ascent') return 'post_commitment_ascent';
    if (this._phase === 'world_reveal') return 'post_commitment_reveal';
    if (this._phase === 'returned_to_menu') return 'returned_to_menu';
    return 'post_commitment_epilogue';
  }

  canRetryBeforeCommitment(): boolean {
    return !this._bellRung && !this._committedIrreversibleEventIds.has(CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID);
  }

  getCommittedIrreversibleEventIds(): readonly string[] {
    return Object.freeze([...this._committedIrreversibleEventIds].sort());
  }

  getEvents(): readonly LastLiftDeliveryEvent[] {
    return Object.freeze([...this._events]);
  }

  // ---------------------------------------------------------------------------
  // 1. Active-Road Listening, Reversible Reservation & Explicit Freight Bell
  // ---------------------------------------------------------------------------

  listenToGroup(optionId: string): LastLiftListenResult {
    const validated = this._validateRoadOption(optionId);
    if (!validated.ok) {
      return Object.freeze({
        ok: false,
        code: validated.code,
        reason: validated.reason,
        group: null,
        heardOptionIds: Object.freeze([...this._heardOptionIds]),
        bothGroupsHeard: this._hasHeardBothGroups(),
        committed: this._bellRung,
        committedManifestMutated: false,
      });
    }

    const group = validated.group;
    if (!this._heardOptionIds.includes(group.optionId)) {
      this._heardOptionIds.push(group.optionId);
    }
    // On replay or post-commit inspection, listening to the other call updates the heard list
    // WITHOUT ever changing `committedOptionId` or `freightCard.optionId`.
    if (this._freightCard && !this._freightCard.heardOptionIds.includes(group.optionId)) {
      this._freightCard = Object.freeze({
        ...this._freightCard,
        heardOptionIds: dedupeStrings([...this._freightCard.heardOptionIds, group.optionId]),
      });
    }

    this._emit('group.listened', `Heard waiting group "${group.label}" on ${this._roadSpec.roadName}.`, {
      optionId: group.optionId,
      groupTitle: group.groupTitle,
      heardCount: this._heardOptionIds.length,
      committed: this._bellRung,
    });
    this._onAudioCue?.(group.audioCueIds, this._phase);

    return Object.freeze({
      ok: true,
      code: null,
      reason: null,
      group,
      heardOptionIds: Object.freeze([...this._heardOptionIds]),
      bothGroupsHeard: this._hasHeardBothGroups(),
      committed: this._bellRung,
      committedManifestMutated: false,
    });
  }

  reserveGroup(optionId: string): LastLiftReserveResult {
    if (this._bellRung) {
      return Object.freeze({
        ok: false,
        code: 'ALREADY_COMMITTED',
        reason: 'The brass freight bell has already been rung; reservation cannot change.',
        reservedOptionId: this._reservedOptionId,
        reversedFromOptionId: null,
        reservationReversalCount: this._reservationReversalCount,
        committed: true,
      });
    }

    const validated = this._validateRoadOption(optionId);
    if (!validated.ok) {
      return Object.freeze({
        ok: false,
        code: validated.code,
        reason: validated.reason,
        reservedOptionId: this._reservedOptionId,
        reversedFromOptionId: null,
        reservationReversalCount: this._reservationReversalCount,
        committed: false,
      });
    }

    const prev = this._reservedOptionId;
    const reversedFromOptionId = prev !== null && prev !== validated.group.optionId ? prev : null;
    this._reservedOptionId = validated.group.optionId;
    this._reservationCount += 1;
    if (reversedFromOptionId !== null) {
      this._reservationReversalCount += 1;
      this._emit(
        'group.reservation_reversed',
        `Reversed freight card reservation from "${reversedFromOptionId}" to "${validated.group.optionId}".`,
        {
          fromOptionId: reversedFromOptionId,
          toOptionId: validated.group.optionId,
          reservationReversalCount: this._reservationReversalCount,
        }
      );
    } else {
      this._emit(
        'group.reserved',
        `Placed freight card for "${validated.group.label}" at the operating booth (reversible before bell).`,
        {
          optionId: validated.group.optionId,
          reservationCount: this._reservationCount,
        }
      );
    }

    return Object.freeze({
      ok: true,
      code: null,
      reason: null,
      reservedOptionId: this._reservedOptionId,
      reversedFromOptionId,
      reservationReversalCount: this._reservationReversalCount,
      committed: false,
    });
  }

  releaseReservation(reason: 'moved_away' | 'changed_mind' = 'moved_away'): LastLiftReleaseReservationResult {
    if (this._bellRung) {
      return Object.freeze({
        ok: false,
        code: 'ALREADY_COMMITTED',
        reason: 'Cannot return the freight card after ringing the brass bell.',
        releasedOptionId: null,
        reservedOptionId: null,
        cardReturnCount: this._cardReturnCount,
        reservationReversalCount: this._reservationReversalCount,
      });
    }
    const released = this._reservedOptionId;
    if (released !== null) {
      this._reservedOptionId = null;
      this._cardReturnCount += 1;
      this._reservationReversalCount += 1;
      this._emit('group.reservation_released', `Returned freight card for "${released}" to the clerk (${reason}).`, {
        releasedOptionId: released,
        reason,
        cardReturnCount: this._cardReturnCount,
      });
    }
    return Object.freeze({
      ok: true,
      code: null,
      reason: null,
      releasedOptionId: released,
      reservedOptionId: null,
      cardReturnCount: this._cardReturnCount,
      reservationReversalCount: this._reservationReversalCount,
    });
  }

  attemptUsePassengerAsShield(optionId: string): LastLiftShieldAttemptResult {
    this._emit('group.shield_rejected', `Blocked attempt to use passenger group "${optionId}" as cover or shield.`, {
      optionId,
      canUseAsShield: false,
    });
    return Object.freeze({
      ok: false,
      code: 'PASSENGERS_CANNOT_BE_USED_AS_SHIELD',
      reason: 'Waiting passenger groups on the Last Lift approach road can never be used as shields or cover.',
      canUseAsShield: false,
    });
  }

  ringFreightBell(request: LastLiftBellRingRequest = {}): LastLiftBellRingResult {
    if (this._bellRung) {
      this._emit('bell.rejected', 'Brass freight bell already rung; duplicate commitment blocked.', {
        code: 'ALREADY_COMMITTED',
        committedOptionId: this._committedOptionId,
        bellRingCount: this._bellRingCount,
      });
      return this._makeBellResult(
        false,
        'ALREADY_COMMITTED',
        'The brass freight bell has already been rung; manifest is locked.',
        null,
        false
      );
    }

    if (request.explicitBellRing === false) {
      this._emit('bell.rejected', 'Ringing the freight bell requires an explicit player bell-ring action.', {
        code: 'EXPLICIT_BELL_RING_REQUIRED',
      });
      return this._makeBellResult(
        false,
        'EXPLICIT_BELL_RING_REQUIRED',
        'Ringing the brass freight bell requires an explicit player confirmation.',
        null,
        false
      );
    }

    if (request.optionId !== undefined) {
      const check = this._validateRoadOption(request.optionId);
      if (!check.ok) {
        this._emit('bell.rejected', check.reason, { code: check.code, optionId: request.optionId });
        return this._makeBellResult(false, check.code, check.reason, null, false);
      }
      if (this._reservedOptionId === null) {
        this._emit('bell.rejected', 'Place a freight card in the operating booth before ringing the brass bell.', {
          code: 'NO_RESERVATION',
        });
        return this._makeBellResult(
          false,
          'NO_RESERVATION',
          'Reserve passage by taking a freight card to the operating booth before ringing the brass bell.',
          null,
          false
        );
      }
      if (this._reservedOptionId !== check.group.optionId) {
        this._emit(
          'bell.rejected',
          `Requested option "${check.group.optionId}" does not match active booth reservation "${this._reservedOptionId}".`,
          { code: 'RESERVATION_MISMATCH', reservedOptionId: this._reservedOptionId, requested: check.group.optionId }
        );
        return this._makeBellResult(
          false,
          'RESERVATION_MISMATCH',
          `Booth holds "${this._reservedOptionId}", not "${check.group.optionId}". Reverse the reservation first.`,
          null,
          false
        );
      }
    }

    if (this._reservedOptionId === null) {
      this._emit('bell.rejected', 'Cannot ring the brass freight bell without an active reservation at the booth.', {
        code: 'NO_RESERVATION',
      });
      return this._makeBellResult(
        false,
        'NO_RESERVATION',
        'Reserve passage by taking a freight card to the operating booth before ringing the brass bell.',
        null,
        false
      );
    }

    const chosenOptionId = this._reservedOptionId;
    const outcome = resolveLastLiftOutcome(this.playerCommandId, chosenOptionId, this._carryover)!;
    const ts = normalizeIsoTimestamp(request.timestampIso, this._dockedAtIso);
    const dockedIso = normalizeIsoTimestamp(request.dockedAtIso, this._dockedAtIso);
    const heardAll = dedupeStrings([...this._heardOptionIds, chosenOptionId]);

    let updatedStore: CampaignProfileStore | null = null;
    let preservedOriginalChoice = false;
    let card: CampaignFreightManifestCard;

    if (request.profileStore) {
      const committedProfile = commitFreightManifestToProfileStore(request.profileStore, {
        commandId: this.playerCommandId,
        committedOptionId: chosenOptionId,
        heardOptionIds: heardAll,
        callsign: this.callsign,
        dockedAtIso: dockedIso,
        timestampIso: ts,
        isReplay: request.isReplay,
        allowBeforeMissionNine: request.allowBeforeMissionNine,
      });
      updatedStore = committedProfile.store;
      card = committedProfile.card;
      preservedOriginalChoice = committedProfile.preservedOriginalChoice;
    } else {
      card = buildFreightManifestCard(this.playerCommandId, chosenOptionId, {
        callsign: this.callsign,
        dockedAtIso: dockedIso,
        recordedAtIso: ts,
        heardOptionIds: heardAll,
        replayCount: request.isReplay ? 1 : 0,
      })!;
    }

    this._heardOptionIds = [...heardAll];
    this._bellRung = true;
    this._bellRingCount += 1;
    this._committedOptionId = chosenOptionId;
    this._committedAtTick = this._simTick;
    this._committedAtIso = ts;
    this._committedOutcome = outcome;
    this._freightCard = Object.freeze({ ...card });
    this._epilogueStages = buildEpilogueStages(this.playerCommandId, outcome, this._carryover);
    this._committedIrreversibleEventIds.add(CAMPAIGN_LAST_LIFT_COMMITTED_EVENT_ID);
    this._phase = 'lift_ascent';
    this._ascentElapsedMs = 0;
    this._ascentCompleted = false;

    this._emit(
      'bell.committed',
      `Rung brass freight bell for "${outcome.optionLabel}" on ${this._roadSpec.roadName}.`,
      {
        optionId: chosenOptionId,
        outcomeId: outcome.outcomeId,
        heardOptionIds: [...card.heardOptionIds],
        bellRingCount: this._bellRingCount,
        tikVisibleDuringAscent: false,
      }
    );
    this._eventBus?.publish(
      'scripted.phase_changed',
      {
        phaseId: `last_lift:committed:${chosenOptionId}`,
        previousPhaseId: 'last_lift:passenger_choice',
        reason: `Brass freight bell rung for ${outcome.optionLabel}`,
      },
      { simTick: this._simTick, simSec: this._simMs / 1000 }
    );
    this._onAudioCue?.(outcome.audioCueIds, this._phase);

    return this._makeBellResult(true, null, null, updatedStore, preservedOriginalChoice);
  }

  // ---------------------------------------------------------------------------
  // 2. Broken-World Reveal (Free Camera Pan OR Office Window Reflection)
  // ---------------------------------------------------------------------------

  panCameraPastHighwaySign(
    input: { readonly panYawDeg?: number; readonly panDistanceTiles?: number } = {}
  ): LastLiftWorldRevealResult {
    return this._requestWorldReveal('free_camera_pan', input);
  }

  revealBrokenWorldInReflection(): LastLiftWorldRevealResult {
    return this._requestWorldReveal('window_reflection', {});
  }

  private _requestWorldReveal(
    requestedMethod: BrokenWorldRevealMethod,
    panInput: { readonly panYawDeg?: number; readonly panDistanceTiles?: number }
  ): LastLiftWorldRevealResult {
    if (this._phase !== 'world_reveal') {
      return this._makeRevealResult(
        false,
        'WORLD_REVEAL_NOT_ACTIVE',
        `Broken-world reveal is not active (current phase: "${this._phase}").`,
        false
      );
    }
    if (this._brokenWorldRevealed) {
      return this._makeRevealResult(
        true,
        null,
        null,
        this._reducedMotion && this._revealMethod === 'window_reflection'
      );
    }
    // Reduced-motion mode NEVER forces camera sweeps; it reveals broken Vesper in office glass reflection.
    const effectiveMethod: BrokenWorldRevealMethod = this._reducedMotion ? 'window_reflection' : requestedMethod;
    const usedFallback =
      this._reducedMotion && (requestedMethod === 'free_camera_pan' || requestedMethod === 'window_reflection');
    return this._commitWorldReveal(effectiveMethod, usedFallback, panInput);
  }

  proceedToEpilogue(): {
    readonly ok: boolean;
    readonly code: LastLiftDeliveryErrorCode | null;
    readonly phase: LastLiftDeliveryPhase;
    readonly activeStageId: LastLiftEpilogueStageId | null;
  } {
    if (!this._bellRung || !this._epilogueStages) {
      return Object.freeze({ ok: false, code: 'NOT_COMMITTED', phase: this._phase, activeStageId: null });
    }
    if (this._phase === 'epilogue') {
      return Object.freeze({
        ok: true,
        code: null,
        phase: this._phase,
        activeStageId:
          this._activeEpilogueStageIndex !== null ? this._epilogueStages[this._activeEpilogueStageIndex].id : null,
      });
    }
    if (this._phase !== 'world_reveal' || !this._brokenWorldRevealed) {
      return Object.freeze({
        ok: false,
        code: 'WORLD_NOT_YET_REVEALED',
        phase: this._phase,
        activeStageId: null,
      });
    }
    this._pictureRestElapsedMs = LAST_LIFT_PICTURE_REST_MS;
    this._beginEpilogue();
    return Object.freeze({
      ok: true,
      code: null,
      phase: this._phase,
      activeStageId:
        this._activeEpilogueStageIndex !== null ? this._epilogueStages[this._activeEpilogueStageIndex].id : null,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Deterministic 20 Hz Step & Millisecond Advance
  // ---------------------------------------------------------------------------

  step(dt = CAMPAIGN_SIM_DT): void {
    const deltaMs = clampNonNegativeMs(dt * 1000);
    if (deltaMs === 0) return;
    this._simTick += 1;
    this._simMs += deltaMs;
    this._tickActivePhase(deltaMs, 1);
  }

  advance(dtMs: number): void {
    const deltaMs = clampNonNegativeMs(dtMs);
    if (deltaMs === 0) return;
    const ticks = Math.max(1, Math.round(deltaMs / CAMPAIGN_SIM_STEP_MS));
    this._simTick += ticks;
    this._simMs += deltaMs;
    this._tickActivePhase(deltaMs, ticks);
  }

  // ---------------------------------------------------------------------------
  // 4. Clean Return to Main Menu (Skirmish Map Gen & Relic Rules Untouched)
  // ---------------------------------------------------------------------------

  completeAndReturnToMenu(options: LastLiftReturnToMenuOptions = {}): LastLiftMenuTransitionResult {
    if (!this._bellRung || !this._freightCard) {
      return this._makeMenuResult(
        false,
        'NOT_COMMITTED',
        'Cannot complete campaign delivery before ringing the freight bell.',
        null
      );
    }

    if (this._phase !== 'completed_ready_for_menu' && this._phase !== 'returned_to_menu') {
      return this._makeMenuResult(
        false,
        'EPILOGUE_NOT_COMPLETE',
        `Cannot return to menu before epilogue finishes (current phase: "${this._phase}").`,
        null
      );
    }

    let updatedStore: CampaignProfileStore | null = null;
    if (options.profileStore) {
      const ts = normalizeIsoTimestamp(options.timestampIso, this._committedAtIso ?? this._dockedAtIso);
      const committed = commitFreightManifestToProfileStore(options.profileStore, {
        commandId: this.playerCommandId,
        committedOptionId: this._freightCard.optionId,
        heardOptionIds: this._freightCard.heardOptionIds,
        callsign: this.callsign,
        streetPhotoId: this._freightCard.streetPhotoId,
        dockedAtIso: options.dockedAtIso ?? this._freightCard.dockedAtIso,
        timestampIso: ts,
        isReplay: options.isReplay,
        allowBeforeMissionNine: options.allowBeforeMissionNine,
      });
      updatedStore = clearActiveRun(committed.store, this.playerCommandId, ts);
      this._freightCard = Object.freeze({ ...committed.card });
    }

    const wasAlreadyReturned = this._menuReturned;
    this._menuReturned = true;
    this._phase = 'returned_to_menu';

    const result = this._makeMenuResult(true, null, null, updatedStore);
    this._menuTransitionResult = result;

    if (!wasAlreadyReturned) {
      this._emit('menu.returned', `Returned to main menu after ${this.playerCommandId} Last Lift delivery.`, {
        commandId: this.playerCommandId,
        optionId: this._freightCard.optionId,
        requiresOtherFactionWins: false,
        withheldSixthEnding: false,
        skirmishRulesUntouched: true,
      });
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // 5. Read-Only Presentation & Reduced-Motion Projection
  // ---------------------------------------------------------------------------

  projectPresentation(overrides?: {
    readonly reducedMotion?: boolean;
    readonly subtitlesEnabled?: boolean;
    readonly audioDescriptionsEnabled?: boolean;
  }): LastLiftPresentationProjection {
    const reduced = overrides?.reducedMotion ?? this._reducedMotion;
    const subtitles = overrides?.subtitlesEnabled ?? this._subtitlesEnabled;
    const audioDesc = overrides?.audioDescriptionsEnabled ?? this._audioDescriptionsEnabled;
    const [optA, optB] = this._roadSpec.options;

    if (this._phase === 'passenger_choice') {
      const focused = this._reservedOptionId === optB.optionId ? optB : optA;
      const captions: LastLiftTimedCaption[] = [
        makeCaption(
          'cap-road-clerk',
          0,
          4000,
          null,
          `[${this._roadSpec.roadName.toUpperCase()} · ${this._roadSpec.gridCoord}]`,
          this._roadSpec.clerkFraming,
          'Low radio breaths between waiting calls; no countdown timer runs.'
        ),
        ...focused.callTurns.map((t, i) =>
          makeCaption(
            `cap-call-${focused.optionId}-${i}`,
            4000 + i * 2000,
            6000 + i * 2000,
            t.speakerName,
            t.mediumBadge,
            t.line,
            focused.plainAudioDescription
          )
        ),
      ];
      return Object.freeze({
        phase: 'passenger_choice',
        commandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        cameraMode: reduced ? 'static_fixed_view' : 'approach_road_choice',
        transitionKind: reduced ? 'crossfade' : 'continuous_track',
        cameraShakeEnabled: false,
        cameraSweepEnabled: false,
        cameraShakeIntensity: 0,
        directCutToSpace: false,
        tikVisibleInFrame: false,
        otherFourRoadsHidden: true,
        activeEpilogueStageId: null,
        revealMethod: null,
        staticComposedFrame: makeFrame(
          `rm-choice-${this.playerCommandId}`,
          `Fixed View · ${this._roadSpec.roadName} (${this._roadSpec.gridCoord})`,
          this._roadSpec.gridCoord,
          `Static composed frame over ${this._roadSpec.roadName} showing "${optA.label}" and "${optB.label}" beside the brass booth bell with zero timer.`,
          ['two_waiting_groups_only', 'reversible_booth_card', 'brass_bell_ready']
        ),
        captions: Object.freeze(captions),
        plainAudioDescriptions: Object.freeze([focused.plainAudioDescription]),
        visibleTells: Object.freeze([optA.visibleTell, optB.visibleTell]),
        activeAudioCueIds: focused.audioCueIds,
        activeScoreTrackId: 'low-orbit-calm',
        activeScoreCueId: 'music:low-orbit-calm',
      });
    }

    if (this._phase === 'lift_ascent' && this._committedOutcome) {
      const out = this._committedOutcome;
      return Object.freeze({
        phase: 'lift_ascent',
        commandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        cameraMode: reduced ? 'static_fixed_view' : 'freight_shaft_ascent',
        transitionKind: reduced ? 'crossfade' : 'continuous_track',
        cameraShakeEnabled: false,
        cameraSweepEnabled: false,
        cameraShakeIntensity: 0,
        directCutToSpace: false,
        tikVisibleInFrame: false,
        otherFourRoadsHidden: true,
        activeEpilogueStageId: null,
        revealMethod: null,
        staticComposedFrame: makeFrame(
          `rm-ascent-${out.optionId}`,
          `Fixed View · Freight Shaft Return (${this._roadSpec.roadName})`,
          this._roadSpec.gridCoord,
          'Stationary interior frame of the freight car: white light flares through floor slats, load shifts, stops clunk cleanly, and doors open on the same city with stars rising behind the broken street.',
          ['white_flare_through_slats', 'doors_open_on_same_city', 'stars_behind_end_of_line']
        ),
        captions: Object.freeze([
          makeCaption(
            'cap-ascent-shaft',
            0,
            3000,
            null,
            '[FREIGHT SHAFT]',
            out.ascentNarrative,
            out.plainAudioDescription
          ),
          makeCaption(
            'cap-ascent-arrival',
            3000,
            6000,
            null,
            '[LOADING FLOOR]',
            `${out.arrivalOutcome} ${out.leftBehindCall}`,
            out.plainAudioDescription
          ),
        ]),
        plainAudioDescriptions: Object.freeze([out.plainAudioDescription]),
        visibleTells: Object.freeze([out.visibleTell]),
        activeAudioCueIds: out.audioCueIds,
        activeScoreTrackId: 'low-orbit-calm',
        activeScoreCueId: 'music:low-orbit-calm',
      });
    }

    if (this._phase === 'world_reveal') {
      const effectiveMethod: BrokenWorldRevealMethod | null = reduced
        ? this._brokenWorldRevealed
          ? 'window_reflection'
          : null
        : this._revealMethod;
      const reflectionDesc =
        'Static fixed view beside the freight car; the clerk opens the office blind and broken Vesper with three bright polar wounds fills the glass reflection.';
      const panDesc =
        'Camera pans past the highway sign at the ragged edge of the slab toward the familiar home sound, revealing broken Vesper hanging with three glowing polar wounds.';
      return Object.freeze({
        phase: 'world_reveal',
        commandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        cameraMode: reduced
          ? 'static_fixed_view'
          : effectiveMethod === 'window_reflection'
            ? 'office_window_reflection'
            : 'slab_edge_free_camera',
        transitionKind: reduced ? 'crossfade' : 'continuous_track',
        cameraShakeEnabled: false,
        cameraSweepEnabled: !reduced && effectiveMethod !== 'window_reflection',
        cameraShakeIntensity: 0,
        directCutToSpace: false,
        tikVisibleInFrame: false,
        otherFourRoadsHidden: true,
        activeEpilogueStageId: null,
        revealMethod: effectiveMethod,
        staticComposedFrame: makeFrame(
          `rm-reveal-${this.playerCommandId}`,
          'Fixed View · Office Blind & Broken Vesper Reflection',
          this._roadSpec.gridCoord,
          reflectionDesc,
          ['office_blind_opened', 'vesper_reflection_in_window', 'three_polar_wounds', 'picture_resting']
        ),
        captions: Object.freeze([
          makeCaption(
            'cap-world-home-sound',
            0,
            3500,
            null,
            '[EDGE OF THE SLAB]',
            this._roadSpec.familiarHomeSoundDescription,
            this._roadSpec.familiarHomeSoundDescription
          ),
          makeCaption(
            'cap-world-reveal',
            3500,
            8000,
            null,
            effectiveMethod === 'window_reflection' ? '[OFFICE WINDOW REFLECTION]' : '[HIGHWAY SIGN · VESPER]',
            this._brokenWorldRevealed
              ? effectiveMethod === 'window_reflection'
                ? reflectionDesc
                : panDesc
              : 'Behind the end of the line where a street used to go on, stars are coming up. Pan past the highway sign or remain by the car.',
            'Weightless Low Orbit Calm holds as broken Vesper rests silently behind the slab rim.'
          ),
        ]),
        plainAudioDescriptions: Object.freeze([
          this._roadSpec.familiarHomeSoundDescription,
          'Weightless Low Orbit Calm holds while broken Vesper rests quietly in frame.',
        ]),
        visibleTells: Object.freeze([
          this._brokenWorldRevealed
            ? effectiveMethod === 'window_reflection'
              ? 'Clerk draws open the office blind; broken Vesper with three bright polar wounds reflects cleanly across the window.'
              : 'Highway sign points into starlight above fractured Vesper’s three glowing polar wounds.'
            : 'Stars climb past the highway sign at the sheared street edge.',
        ]),
        activeAudioCueIds: Object.freeze(['music:low-orbit-calm', this._roadSpec.familiarHomeSoundCueId]),
        activeScoreTrackId: 'low-orbit-calm',
        activeScoreCueId: 'music:low-orbit-calm',
      });
    }

    // Epilogue, completed_ready_for_menu, or returned_to_menu
    const stages = this._epilogueStages;
    const stage =
      stages && this._phase === 'epilogue' && this._activeEpilogueStageIndex !== null
        ? stages[this._activeEpilogueStageIndex]
        : stages
          ? stages[stages.length - 1]
          : null;

    if (!stage) {
      // Defensive fallback (should not occur once committed)
      return Object.freeze({
        phase: this._phase,
        commandId: this.playerCommandId,
        reducedMotion: reduced,
        subtitlesEnabled: subtitles,
        audioDescriptionsEnabled: audioDesc,
        silentPlayParity: true,
        cameraMode: 'static_fixed_view',
        transitionKind: 'crossfade',
        cameraShakeEnabled: false,
        cameraSweepEnabled: false,
        cameraShakeIntensity: 0,
        directCutToSpace: false,
        tikVisibleInFrame: false,
        otherFourRoadsHidden: true,
        activeEpilogueStageId: null,
        revealMethod: this._revealMethod,
        staticComposedFrame: makeFrame('rm-idle', 'Fixed View', this._roadSpec.gridCoord, 'Static view.', []),
        captions: Object.freeze([
          makeCaption('cap-idle', 0, 1000, null, '[LAST LIFT]', this._roadSpec.clerkFraming, 'Quiet station hum.'),
        ]),
        plainAudioDescriptions: Object.freeze(['Quiet station hum.']),
        visibleTells: Object.freeze([this._roadSpec.clerkFraming]),
        activeAudioCueIds: Object.freeze(['music:low-orbit-calm']),
        activeScoreTrackId: 'low-orbit-calm',
        activeScoreCueId: 'music:low-orbit-calm',
      });
    }

    return Object.freeze({
      phase: this._phase,
      commandId: this.playerCommandId,
      reducedMotion: reduced,
      subtitlesEnabled: subtitles,
      audioDescriptionsEnabled: audioDesc,
      silentPlayParity: true,
      cameraMode: reduced ? 'static_fixed_view' : 'epilogue_framed',
      transitionKind: reduced ? 'crossfade' : 'cut',
      cameraShakeEnabled: false,
      cameraSweepEnabled: false,
      cameraShakeIntensity: 0,
      directCutToSpace: false,
      tikVisibleInFrame: false,
      otherFourRoadsHidden: true,
      activeEpilogueStageId: stage.id,
      revealMethod: reduced && this._brokenWorldRevealed ? 'window_reflection' : this._revealMethod,
      staticComposedFrame: stage.reducedMotionFrame,
      captions: stage.timedCaptions,
      plainAudioDescriptions: Object.freeze([stage.plainAudioDescription]),
      visibleTells: Object.freeze([stage.visibleTell]),
      activeAudioCueIds: stage.audioCueIds,
      activeScoreTrackId: stage.scoreTrackId,
      activeScoreCueId: stage.scoreCueId,
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Deterministic Serialization, Hashing & Pre/Post-Commitment Checkpoints
  // ---------------------------------------------------------------------------

  serializeState(): LastLiftDeliverySnapshot {
    return Object.freeze({
      schemaVersion: LAST_LIFT_DELIVERY_SCHEMA_VERSION,
      endingId: this.endingId,
      playerCommandId: this.playerCommandId,
      callsign: this.callsign,
      simTick: this._simTick,
      simMs: this._simMs,
      dockedAtIso: this._dockedAtIso,
      phase: this._phase,
      commitmentSide: this.getCommitmentSide(),
      reducedMotion: this._reducedMotion,
      subtitlesEnabled: this._subtitlesEnabled,
      audioDescriptionsEnabled: this._audioDescriptionsEnabled,
      carryover: Object.freeze({ ...this._carryover }),
      heardOptionIds: Object.freeze([...this._heardOptionIds]),
      reservedOptionId: this._reservedOptionId,
      reservationCount: this._reservationCount,
      reservationReversalCount: this._reservationReversalCount,
      cardReturnCount: this._cardReturnCount,
      waitElapsedMs: this._waitElapsedMs,
      waitElapsedTicks: this._waitElapsedTicks,
      bellRung: this._bellRung,
      bellRingCount: this._bellRingCount,
      committedOptionId: this._committedOptionId,
      committedAtTick: this._committedAtTick,
      committedAtIso: this._committedAtIso,
      freightCard: this._freightCard ? Object.freeze({ ...this._freightCard }) : null,
      ascentElapsedMs: this._ascentElapsedMs,
      ascentCompleted: this._ascentCompleted,
      brokenWorldRevealed: this._brokenWorldRevealed,
      revealMethod: this._revealMethod,
      highwaySignPassed: this._highwaySignPassed,
      clerkOpenedOfficeBlind: this._clerkOpenedOfficeBlind,
      stayWithCarElapsedMs: this._stayWithCarElapsedMs,
      pictureRestElapsedMs: this._pictureRestElapsedMs,
      activeEpilogueStageIndex: this._activeEpilogueStageIndex,
      activeEpilogueStageElapsedMs: this._activeEpilogueStageElapsedMs,
      totalEpilogueElapsedMs: this._totalEpilogueElapsedMs,
      firedEpilogueStages: Object.freeze([...this._firedEpilogueStages]),
      epilogueStageFireCounts: Object.freeze({ ...this._epilogueStageFireCounts }),
      committedIrreversibleEventIds: Object.freeze([...this._committedIrreversibleEventIds].sort()),
      menuReturned: this._menuReturned,
    });
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.serializeState());
  }

  captureCheckpoint(checkpointId: string): LastLiftDeliveryCheckpoint {
    const cleanId = checkpointId.trim() || `last-lift-cp-${this._simTick}`;
    const state = this.serializeState();
    return Object.freeze({
      format: LAST_LIFT_CHECKPOINT_FORMAT,
      schemaVersion: LAST_LIFT_DELIVERY_SCHEMA_VERSION,
      checkpointId: cleanId,
      commandId: this.playerCommandId,
      commitmentSide: state.commitmentSide,
      savedAtTick: state.simTick,
      checksum: computeCanonicalHash(state),
      state,
    });
  }

  /**
   * Restores exact deterministic state WITHOUT re-firing already-rung bell
   * events or already-fired epilogue stage callbacks.
   */
  restoreState(snapshot: LastLiftDeliverySnapshot): boolean {
    if (!snapshot || snapshot.schemaVersion !== LAST_LIFT_DELIVERY_SCHEMA_VERSION) return false;
    if (snapshot.playerCommandId !== this.playerCommandId) return false;

    if (snapshot.committedOptionId !== null) {
      const resolved = resolveLastLiftOutcome(this.playerCommandId, snapshot.committedOptionId, snapshot.carryover);
      if (!resolved) return false;
      this._committedOutcome = resolved;
      this._epilogueStages = buildEpilogueStages(this.playerCommandId, resolved, snapshot.carryover);
    } else {
      this._committedOutcome = null;
      this._epilogueStages = null;
    }

    this._simTick = snapshot.simTick;
    this._simMs = snapshot.simMs;
    this._dockedAtIso = snapshot.dockedAtIso;
    this._phase = snapshot.phase;
    this._reducedMotion = Boolean(snapshot.reducedMotion);
    this._subtitlesEnabled = Boolean(snapshot.subtitlesEnabled);
    this._audioDescriptionsEnabled = Boolean(snapshot.audioDescriptionsEnabled);

    this._heardOptionIds = [...snapshot.heardOptionIds];
    this._reservedOptionId = snapshot.reservedOptionId;
    this._reservationCount = snapshot.reservationCount;
    this._reservationReversalCount = snapshot.reservationReversalCount;
    this._cardReturnCount = snapshot.cardReturnCount;
    this._waitElapsedMs = snapshot.waitElapsedMs;
    this._waitElapsedTicks = snapshot.waitElapsedTicks;

    this._bellRung = Boolean(snapshot.bellRung);
    this._bellRingCount = snapshot.bellRingCount;
    this._committedOptionId = snapshot.committedOptionId;
    this._committedAtTick = snapshot.committedAtTick;
    this._committedAtIso = snapshot.committedAtIso;
    this._freightCard = snapshot.freightCard ? Object.freeze({ ...snapshot.freightCard }) : null;

    this._ascentElapsedMs = snapshot.ascentElapsedMs;
    this._ascentCompleted = Boolean(snapshot.ascentCompleted);

    this._brokenWorldRevealed = Boolean(snapshot.brokenWorldRevealed);
    this._revealMethod = snapshot.revealMethod;
    this._highwaySignPassed = Boolean(snapshot.highwaySignPassed);
    this._clerkOpenedOfficeBlind = Boolean(snapshot.clerkOpenedOfficeBlind);
    this._stayWithCarElapsedMs = snapshot.stayWithCarElapsedMs;
    this._pictureRestElapsedMs = snapshot.pictureRestElapsedMs;

    this._activeEpilogueStageIndex = snapshot.activeEpilogueStageIndex;
    this._activeEpilogueStageElapsedMs = snapshot.activeEpilogueStageElapsedMs;
    this._totalEpilogueElapsedMs = snapshot.totalEpilogueElapsedMs;
    this._firedEpilogueStages = [...snapshot.firedEpilogueStages];
    this._epilogueStageFireCounts = { ...zeroEpilogueCounts(), ...snapshot.epilogueStageFireCounts };
    this._committedIrreversibleEventIds = new Set(snapshot.committedIrreversibleEventIds);
    this._menuReturned = Boolean(snapshot.menuReturned);
    this._menuTransitionResult = this._menuReturned ? this._makeMenuResult(true, null, null, null) : null;

    return true;
  }

  restoreCheckpoint(
    checkpointOrRaw: LastLiftDeliveryCheckpoint | string | unknown,
    options?: { readonly isRetry?: boolean }
  ): LastLiftCheckpointRestoreResult {
    const verified = verifyLastLiftCheckpoint(checkpointOrRaw);
    if (!verified.ok) {
      return Object.freeze({
        ok: false,
        code: verified.code,
        reason: verified.message,
        commitmentSide: null,
        phase: this._phase,
        bellRingCount: this._bellRingCount,
        committedOptionId: this._committedOptionId,
        duplicateTriggersPrevented: false,
      });
    }

    const cp = verified.checkpoint;
    if (options?.isRetry && !this.canRetryBeforeCommitment()) {
      return Object.freeze({
        ok: false,
        code: 'NO_RETRY_AFTER_COMMITMENT',
        reason: 'Ringing the brass freight bell is irreversible; pre-commitment retry is disabled.',
        commitmentSide: cp.commitmentSide,
        phase: this._phase,
        bellRingCount: this._bellRingCount,
        committedOptionId: this._committedOptionId,
        duplicateTriggersPrevented: true,
      });
    }

    if (!this.restoreState(cp.state)) {
      return Object.freeze({
        ok: false,
        code: 'INVALID_CHECKPOINT',
        reason: `Checkpoint "${cp.checkpointId}" belongs to "${cp.commandId}", not "${this.playerCommandId}".`,
        commitmentSide: cp.commitmentSide,
        phase: this._phase,
        bellRingCount: this._bellRingCount,
        committedOptionId: this._committedOptionId,
        duplicateTriggersPrevented: false,
      });
    }

    const duplicateTriggersPrevented = cp.commitmentSide !== 'pre_commitment';
    this._emit(
      'checkpoint.restored',
      `Restored Last Lift checkpoint "${cp.checkpointId}" (${cp.commitmentSide}) cleanly.`,
      {
        checkpointId: cp.checkpointId,
        commitmentSide: cp.commitmentSide,
        phase: this._phase,
        bellRingCount: this._bellRingCount,
        committedOptionId: this._committedOptionId,
        duplicateTriggersPrevented,
      }
    );

    return Object.freeze({
      ok: true,
      code: null,
      reason: null,
      commitmentSide: cp.commitmentSide,
      phase: this._phase,
      bellRingCount: this._bellRingCount,
      committedOptionId: this._committedOptionId,
      duplicateTriggersPrevented,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. Runtime Invariant Auditor
  // ---------------------------------------------------------------------------

  auditInvariants(): LastLiftInvariantReport {
    const violations: LastLiftInvariantViolation[] = [];

    if (this._roadSpec.options.length !== 2) {
      violations.push({
        code: 'ROAD_GROUP_COUNT_INVALID',
        message: `Expected exactly 2 groups on ${this._roadSpec.roadName}, got ${this._roadSpec.options.length}.`,
      });
    }

    const validIds = new Set(this._roadSpec.options.map((o) => o.optionId));
    for (const group of this._roadSpec.options) {
      if (group.commandId !== this.playerCommandId || group.canUseAsShield) {
        violations.push({
          code: 'CROSS_ROAD_OPTION_LEAK',
          message: `Group "${group.optionId}" violated active-road ownership or shield prohibition.`,
        });
      }
    }

    for (const id of this._heardOptionIds) {
      if (!validIds.has(id)) {
        violations.push({
          code: 'CROSS_ROAD_OPTION_LEAK',
          message: `Heard option "${id}" does not belong to ${this.playerCommandId}.`,
        });
      }
    }

    if (this._roadSpec.otherFourRoadsChosenGroups !== null || !this._roadSpec.otherFourRoadsHidden) {
      violations.push({
        code: 'OTHER_ROADS_ASSUMED',
        message: 'Other four approach roads must remain hidden and unassumed.',
      });
    }

    const choice = this.getChoiceState();
    if (
      choice.countdownSec !== null ||
      choice.scorePoints !== null ||
      choice.forcedRescue ||
      choice.canUseAsShield ||
      LAST_LIFT_DELIVERY_RULES.requiresOtherFactionWins ||
      LAST_LIFT_DELIVERY_RULES.withheldSixthEnding
    ) {
      violations.push({
        code: 'RULE_VIOLATION',
        message: 'Last Lift choice violated untimed/no-score/no-forced-rescue/no-shield/single-command contract.',
      });
    }

    if (this._bellRingCount > 1) {
      violations.push({
        code: 'DOUBLE_BELL_COMMIT',
        message: `Freight bell rang ${this._bellRingCount} times (must be <= 1).`,
      });
    }

    if (this._bellRung) {
      if (!this._committedOptionId || !validIds.has(this._committedOptionId) || !this._freightCard) {
        violations.push({
          code: 'MANIFEST_MISMATCH',
          message: 'Committed state is missing a valid active-road freight manifest card.',
        });
      } else if (this._freightCard.optionId !== this._committedOptionId) {
        violations.push({
          code: 'MANIFEST_MISMATCH',
          message: `Manifest optionId "${this._freightCard.optionId}" diverged from committed "${this._committedOptionId}".`,
        });
      }
      if (this._committedOutcome?.tikVisibleDuringAscent) {
        violations.push({
          code: 'CHITIN_TIK_ASCENT_LEAK',
          message: 'Tik must never be shown during the Mine road ascent.',
        });
      }
    }

    for (const id of LAST_LIFT_EPILOGUE_STAGE_ORDER) {
      if (this._epilogueStageFireCounts[id] > 1) {
        violations.push({
          code: 'DOUBLE_EPILOGUE_STAGE_FIRE',
          message: `Epilogue stage "${id}" fired ${this._epilogueStageFireCounts[id]} times (must be <= 1).`,
        });
      }
    }

    const rm = this.projectPresentation({ reducedMotion: true });
    if (
      rm.cameraMode !== 'static_fixed_view' ||
      rm.transitionKind !== 'crossfade' ||
      rm.cameraShakeEnabled ||
      rm.cameraSweepEnabled ||
      rm.cameraShakeIntensity !== 0 ||
      rm.directCutToSpace ||
      rm.tikVisibleInFrame ||
      rm.captions.length === 0 ||
      rm.plainAudioDescriptions.length === 0
    ) {
      violations.push({
        code: 'REDUCED_MOTION_VIOLATION',
        message: 'Reduced-motion projection violated static framing, zero-sweep/shake, or caption parity.',
      });
    }

    return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
  }

  // ---------------------------------------------------------------------------
  // Internal State Machine Helpers
  // ---------------------------------------------------------------------------

  private _validateRoadOption(
    optionId: string
  ):
    | { readonly ok: true; readonly group: LastLiftPassengerGroupSpec }
    | { readonly ok: false; readonly code: LastLiftDeliveryErrorCode; readonly reason: string } {
    const clean = typeof optionId === 'string' ? optionId.trim() : '';
    const match = this._roadSpec.options.find((o) => o.optionId === clean);
    if (match) return { ok: true, group: match };

    const owner = ALL_ROAD_OPTION_TO_COMMAND.get(clean);
    if (owner && owner !== this.playerCommandId) {
      return {
        ok: false,
        code: 'WRONG_ROAD_OPTION',
        reason: `Option "${clean}" belongs to "${owner}", not the active "${this.playerCommandId}" road (${this._roadSpec.roadName}).`,
      };
    }
    return {
      ok: false,
      code: 'UNKNOWN_OPTION',
      reason: `Unknown freight passenger option "${clean}".`,
    };
  }

  private _hasHeardBothGroups(): boolean {
    const [a, b] = this._roadSpec.options;
    return this._heardOptionIds.includes(a.optionId) && this._heardOptionIds.includes(b.optionId);
  }

  private _tickActivePhase(deltaMs: number, ticks: number): void {
    if (this._phase === 'passenger_choice') {
      // Untimed indefinite hold: never auto-reserves, never auto-rings, never scores.
      this._waitElapsedMs += deltaMs;
      this._waitElapsedTicks += ticks;
      return;
    }

    let remaining = deltaMs;
    if (this._phase === 'lift_ascent' && remaining > 0) {
      const left = Math.max(0, LAST_LIFT_ASCENT_DURATION_MS - this._ascentElapsedMs);
      if (remaining < left) {
        this._ascentElapsedMs += remaining;
        return;
      }
      remaining -= left;
      this._ascentElapsedMs = LAST_LIFT_ASCENT_DURATION_MS;
      this._ascentCompleted = true;
      this._phase = 'world_reveal';
      this._emit('ascent.completed', 'Freight car met the upper stops; doors opened onto the same city.', {
        directCutToSpace: false,
        familiarHomeSoundCueId: this._roadSpec.familiarHomeSoundCueId,
      });
      this._onAudioCue?.(['music:low-orbit-calm', this._roadSpec.familiarHomeSoundCueId], this._phase);
    }

    if (this._phase === 'world_reveal' && remaining > 0) {
      if (!this._brokenWorldRevealed) {
        const leftToReflect = Math.max(0, LAST_LIFT_REFLECTION_HOLD_MS - this._stayWithCarElapsedMs);
        if (remaining < leftToReflect) {
          this._stayWithCarElapsedMs += remaining;
          return;
        }
        remaining -= leftToReflect;
        this._stayWithCarElapsedMs = LAST_LIFT_REFLECTION_HOLD_MS;
        this._commitWorldReveal('window_reflection', this._reducedMotion, {});
      }

      if (this._brokenWorldRevealed && this._phase === 'world_reveal' && remaining > 0) {
        const leftToRest = Math.max(0, LAST_LIFT_PICTURE_REST_MS - this._pictureRestElapsedMs);
        if (remaining < leftToRest) {
          this._pictureRestElapsedMs += remaining;
          return;
        }
        remaining -= leftToRest;
        this._pictureRestElapsedMs = LAST_LIFT_PICTURE_REST_MS;
        this._beginEpilogue();
      }
    }

    if (this._phase === 'epilogue' && remaining > 0 && this._epilogueStages) {
      this._advanceEpilogue(remaining);
    }
  }

  private _commitWorldReveal(
    method: BrokenWorldRevealMethod,
    reducedMotionFallbackUsed: boolean,
    panInput: { readonly panYawDeg?: number; readonly panDistanceTiles?: number }
  ): LastLiftWorldRevealResult {
    this._brokenWorldRevealed = true;
    this._revealMethod = method;
    this._highwaySignPassed = method === 'free_camera_pan';
    this._clerkOpenedOfficeBlind = method === 'window_reflection';
    this._pictureRestElapsedMs = 0;

    this._emit(
      'world_reveal.revealed',
      method === 'free_camera_pan'
        ? 'Camera panned past the highway sign revealing broken Vesper and its three polar wounds.'
        : 'Clerk opened the office blind; broken Vesper appeared in the window glass reflection.',
      {
        revealMethod: method,
        highwaySignPassed: this._highwaySignPassed,
        clerkOpenedOfficeBlind: this._clerkOpenedOfficeBlind,
        reducedMotionFallbackUsed,
        panYawDeg: panInput.panYawDeg ?? null,
        panDistanceTiles: panInput.panDistanceTiles ?? null,
      }
    );
    this._onAudioCue?.(['music:low-orbit-calm', this._roadSpec.familiarHomeSoundCueId], 'world_reveal');

    return this._makeRevealResult(true, null, null, reducedMotionFallbackUsed);
  }

  private _beginEpilogue(): void {
    if (!this._epilogueStages) return;
    this._phase = 'epilogue';
    this._activeEpilogueStageIndex = 0;
    this._activeEpilogueStageElapsedMs = 0;
    this._enterEpilogueStageOnce(0);
  }

  private _advanceEpilogue(deltaMs: number): void {
    const stages = this._epilogueStages;
    if (!stages) return;
    let budget = deltaMs;
    while (budget > 0 && this._phase === 'epilogue' && this._activeEpilogueStageIndex !== null) {
      const stage = stages[this._activeEpilogueStageIndex];
      const left = Math.max(0, stage.durationMs - this._activeEpilogueStageElapsedMs);
      if (budget < left) {
        this._activeEpilogueStageElapsedMs += budget;
        this._totalEpilogueElapsedMs += budget;
        budget = 0;
      } else {
        budget -= left;
        this._totalEpilogueElapsedMs += left;
        const nextIdx = this._activeEpilogueStageIndex + 1;
        if (nextIdx < stages.length) {
          this._activeEpilogueStageIndex = nextIdx;
          this._activeEpilogueStageElapsedMs = 0;
          this._enterEpilogueStageOnce(nextIdx);
        } else {
          this._activeEpilogueStageIndex = null;
          this._activeEpilogueStageElapsedMs = 0;
          this._phase = 'completed_ready_for_menu';
          this._emit(
            'epilogue.completed',
            `Completed all three epilogue chapters for ${this.playerCommandId}; ready to return to main menu.`,
            {
              commandId: this.playerCommandId,
              closingBeatKind: LAST_LIFT_CLOSING_BEATS[this.playerCommandId],
              committedOptionId: this._committedOptionId,
            }
          );
        }
      }
    }
  }

  private _enterEpilogueStageOnce(index: number): void {
    const stages = this._epilogueStages;
    if (!stages) return;
    const stage = stages[index];
    if (!stage || this._epilogueStageFireCounts[stage.id] > 0) return;

    this._epilogueStageFireCounts[stage.id] = 1;
    this._firedEpilogueStages.push(stage.id);

    this._emit('epilogue.stage_entered', `Entered epilogue stage "${stage.id}": ${stage.title}.`, {
      stageId: stage.id,
      index,
      scoreTrackId: stage.scoreTrackId,
      audioCueIds: [...stage.audioCueIds],
    });
    this._eventBus?.publish(
      'scripted.phase_changed',
      {
        phaseId: `epilogue:${stage.id}`,
        previousPhaseId: index > 0 ? `epilogue:${stages[index - 1].id}` : 'world_reveal',
        reason: stage.title,
      },
      { simTick: this._simTick, simSec: this._simMs / 1000 }
    );
    this._onEpilogueStage?.(stage);
    this._onAudioCue?.(stage.audioCueIds, 'epilogue');
  }

  private _makeBellResult(
    ok: boolean,
    code: LastLiftDeliveryErrorCode | null,
    reason: string | null,
    profileStore: CampaignProfileStore | null,
    preservedOriginalChoice: boolean
  ): LastLiftBellRingResult {
    return Object.freeze({
      ok,
      code,
      reason,
      committed: this._bellRung,
      bellRingCount: this._bellRingCount,
      phase: this._phase,
      committedOptionId: this._committedOptionId,
      outcome: this._committedOutcome,
      freightCard: this.getFreightManifestCard(),
      profileStore,
      preservedOriginalChoice,
    });
  }

  private _makeRevealResult(
    ok: boolean,
    code: LastLiftDeliveryErrorCode | null,
    reason: string | null,
    reducedMotionFallbackUsed: boolean
  ): LastLiftWorldRevealResult {
    return Object.freeze({
      ok,
      code,
      reason,
      brokenWorldRevealed: this._brokenWorldRevealed,
      revealMethod: this._revealMethod,
      clerkOpenedOfficeBlind: this._clerkOpenedOfficeBlind,
      highwaySignPassed: this._highwaySignPassed,
      reducedMotionFallbackUsed,
    });
  }

  private _makeMenuResult(
    ok: boolean,
    code: LastLiftDeliveryErrorCode | null,
    reason: string | null,
    profileStore: CampaignProfileStore | null
  ): LastLiftMenuTransitionResult {
    return Object.freeze({
      ok,
      code,
      reason,
      destination: ok ? 'main_menu' : null,
      commandId: this.playerCommandId,
      endingCompleted: ok,
      requiresOtherFactionWins: false,
      withheldSixthEnding: false,
      otherCommandProgressMutated: false,
      skirmishRulesUntouched: true,
      skirmishContract: Object.freeze({
        mapGenerationUnchanged: true,
        relicSocketBonusesUnchanged: true,
        ascendanceDurationSec: 300,
        maxVaultCores: 5,
        vaultTierCount: 3,
      }),
      freightCard: this.getFreightManifestCard(),
      afterActionPhoto: this.getAfterActionPhoto(),
      profileStore,
    });
  }

  private _emit(kind: LastLiftDeliveryEventKind, summary: string, payload: Readonly<Record<string, unknown>>): void {
    const nextSeq = this._eventSeq + 1;
    this._eventSeq = nextSeq;
    const entry: LastLiftDeliveryEvent = Object.freeze({
      seq: nextSeq,
      simTick: this._simTick,
      kind,
      summary,
      details: Object.freeze({ ...payload }),
    });
    this._events.push(entry);
  }
}

/**
 * Static contract audit across all 5 commands and all 10 passenger outcomes.
 */
export function validateLastLiftDeliveryContracts(): LastLiftInvariantReport {
  const violations: LastLiftInvariantViolation[] = CAMPAIGN_COMMAND_ORDER.flatMap((commandId) => {
    const controller = new LastLiftDeliveryController({ playerCommandId: commandId });
    const found: LastLiftInvariantViolation[] = [...controller.auditInvariants().violations];
    for (const group of controller.getAvailableGroups()) {
      if (!resolveLastLiftOutcome(commandId, group.optionId)) {
        found.push({
          code: 'MANIFEST_MISMATCH',
          message: `Failed to resolve outcome for ${commandId}/${group.optionId}.`,
        });
      }
    }
    return found;
  });
  return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
}
