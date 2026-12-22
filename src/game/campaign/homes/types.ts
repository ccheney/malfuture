/**
 * Pure deterministic contracts for walkable faction homes, optional visits,
 * returning favors, archive replay isolation, checkpoint reward revocation,
 * and zero battle-resource leakage (#342).
 *
 * Pure data & type layer:
 * zero DOM, storage, fs, net, engine/render, UI, factionLore, or i18n imports.
 */

import type { CampaignChapterRosterPolicy } from '../chapterRoster.js';
import type { CampaignCommandProfileRecord, CampaignHomeVisitRecord, CampaignProfileStore } from '../profiles.js';
import type {
  CampaignBasePreset,
  CampaignCatalog,
  CampaignChapterPlans,
  CampaignCheckpointSnapshot,
  CampaignCommandId,
  CampaignHomeId,
  CampaignHomeVisitId,
  CampaignHomeVisitIndex,
  CampaignMissionId,
  CampaignMissionIndex,
  CampaignStartingEconomy,
  SurveyGridCoord,
} from '../types.js';

export const CAMPAIGN_HOMES_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_HOME_STEP_MS = 50 as const;
export const DEFAULT_HOME_INTERACT_RADIUS = 6 as const;

export const HOME_FAVOR_FLAG_PREFIX = 'home.favor.' as const;
export const HOME_VISIT_CHOICE_FLAG_PREFIX = 'home.visit.' as const;

export type CampaignHomeFavorCategory = 'favored_route' | 'carried_object' | 'letter' | 'alternative_scene';

export const CAMPAIGN_HOME_FAVOR_CATEGORIES = [
  'favored_route',
  'carried_object',
  'letter',
  'alternative_scene',
] as const satisfies readonly CampaignHomeFavorCategory[];

export const HOME_FAVOR_CATEGORY_PREFIX: Readonly<Record<CampaignHomeFavorCategory, string>> = Object.freeze({
  favored_route: 'home.favor.route.',
  carried_object: 'home.favor.object.',
  letter: 'home.favor.letter.',
  alternative_scene: 'home.favor.scene.',
});

export type CampaignHomeErrorCode =
  | 'INVALID_COMMAND'
  | 'INVALID_HOME'
  | 'INVALID_VISIT'
  | 'COMMAND_MISMATCH'
  | 'HOME_VISIT_LOCKED'
  | 'INVALID_CHOICE'
  | 'INVALID_STEP'
  | 'INVALID_UNIT'
  | 'INVALID_RESIDENT'
  | 'INVALID_VEHICLE'
  | 'INVALID_MISSION'
  | 'OUTING_NOT_ACTIVE'
  | 'CHECKPOINT_NOT_FOUND';

export class CampaignHomeError extends Error {
  readonly code: CampaignHomeErrorCode;

  constructor(code: CampaignHomeErrorCode, message: string) {
    super(message);
    this.name = 'CampaignHomeError';
    this.code = code;
  }
}

/** Typed returning favor unlocked by completing an optional home visit outing. */
export interface CampaignHomeFavorEffect {
  readonly id: string;
  readonly commandId: CampaignCommandId;
  readonly visitId: CampaignHomeVisitId;
  readonly choiceId: string;
  readonly category: CampaignHomeFavorCategory;
  readonly rewardId: string;
  readonly title: string;
  readonly summary: string;
  readonly targetMissionIds: readonly CampaignMissionId[];
  readonly routeId?: string;
  readonly coord?: SurveyGridCoord;
  readonly objectKind?: string;
  readonly letterText?: string;
  readonly sceneCue?: string;
}

/** Command-scoped returning-favor ledger reconstructed cleanly from `CampaignCommandProfileRecord`. */
export interface CampaignHomeFavorLedger {
  readonly commandId: CampaignCommandId;
  readonly favoredRoutes: readonly CampaignHomeFavorEffect[];
  readonly carriedObjects: readonly CampaignHomeFavorEffect[];
  readonly letters: readonly CampaignHomeFavorEffect[];
  readonly alternativeScenes: readonly CampaignHomeFavorEffect[];
  readonly allEffects: readonly CampaignHomeFavorEffect[];
  readonly storyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly paidRewardIds: readonly string[];
  readonly resolvedVisitIds: readonly CampaignHomeVisitId[];
  readonly declinedVisitIds: readonly CampaignHomeVisitId[];
}

export type CampaignHomeZoneKind =
  | 'departure_bay'
  | 'job_accept_spot'
  | 'roster_board'
  | 'public_line'
  | 'tomorrows_work'
  | 'outing_spot';

export interface CampaignHomeZoneSpec {
  readonly id: string;
  readonly kind: CampaignHomeZoneKind;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly interactRadius: number;
  readonly description: string;
}

export interface CampaignHomeUnitSpec {
  readonly id: number;
  readonly callsign: string;
  readonly unitType: string;
  readonly role: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  /** Strictly true: home detachment vehicles are issued for the visit only and never enter battle. */
  readonly homeIssuedOnly: true;
  /** True when a visit lends a later-chapter hull without unlocking its production plan. */
  readonly borrowedFromLaterChapter: boolean;
}

export interface CampaignHomeUnitState extends CampaignHomeUnitSpec {
  readonly carryingItemId: string | null;
  readonly lastOrderId: string | null;
}

export interface CampaignHomeConversationLine {
  readonly id: string;
  readonly speaker: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly durationMs: number;
}

export interface CampaignHomeResidentSpec {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly dialogueLines: readonly CampaignHomeConversationLine[];
}

export interface CampaignHomeNeighborVehicleSpec {
  readonly id: string;
  readonly displayName: string;
  readonly unitType: string;
  readonly unlocksAtMissionIndex: CampaignMissionIndex;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly observationText: string;
  /** Strictly false: inspecting a neighbor's parked vehicle never unlocks future production plans. */
  readonly grantsProductionPlan: false;
}

export interface CampaignHomeNeighborVehicleState extends CampaignHomeNeighborVehicleSpec {
  readonly observed: boolean;
}

export interface CampaignHomeOutingStepSpec {
  readonly id: string;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly physicalCue: string;
  readonly optional?: boolean;
}

export interface CampaignHomeOutingChoiceSpec {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly endingTranscript: string;
  readonly soundDescription: string;
  readonly effects: readonly CampaignHomeFavorEffect[];
  readonly storyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly archiveItemIds?: readonly string[];
}

export interface CampaignHomeOutingSpec {
  readonly visitId: CampaignHomeVisitId;
  readonly commandId: CampaignCommandId;
  readonly homeId: CampaignHomeId;
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly title: string;
  readonly unlockedAfterMissionId: CampaignMissionId;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly nextMissionId: CampaignMissionId;
  readonly visitFavorRewardId: string;
  readonly physicalRule: string;
  readonly sceneryShift: string;
  readonly detachment: readonly CampaignHomeUnitSpec[];
  readonly steps: readonly CampaignHomeOutingStepSpec[];
  readonly choices: readonly CampaignHomeOutingChoiceSpec[];
  readonly declinedFallbackSummary: string;
}

export interface CampaignWalkableHomeSpec {
  readonly homeId: CampaignHomeId;
  readonly commandId: CampaignCommandId;
  readonly title: string;
  readonly sourceSheet: string;
  readonly footprint: { readonly widthTiles: number; readonly heightTiles: number };
  readonly fixedLandmarks: readonly string[];
  readonly zones: readonly CampaignHomeZoneSpec[];
  readonly residents: readonly CampaignHomeResidentSpec[];
  readonly parkedNeighborVehicles: readonly CampaignHomeNeighborVehicleSpec[];
  readonly idleDetachment: readonly CampaignHomeUnitSpec[];
  readonly publicLineByVisit: Readonly<Record<CampaignHomeVisitIndex, string>>;
  readonly postFractureDescription: string;
  readonly postFractureEpilogueDetail: string;
  readonly outings: readonly [CampaignHomeOutingSpec, CampaignHomeOutingSpec, CampaignHomeOutingSpec];
}

export type CampaignHomeSessionMode = 'live' | 'archive_replay' | 'post_fracture_idle';

export type CampaignHomeOutingStatus =
  | 'none'
  | 'available'
  | 'active'
  | 'cancelled'
  | 'ready_to_return'
  | 'completed'
  | 'declined'
  | 'archive_heard';

export type CampaignHomeOutingCancelReason = 'move_away' | 'returned_to_departure_bay' | 'player_cancelled';

export type CampaignHomeIdleViewKind = 'roster_board' | 'public_line' | 'tomorrows_work' | 'resident_conversation';

export interface CampaignHomeRulesContract {
  readonly homeOnlyRoster: true;
  readonly productionMenusEnabled: false;
  readonly matchmakingEnabled: false;
  readonly upkeepPerSec: 0;
  readonly idleEarningsPerSec: 0;
  readonly battleBankCarryover: false;
  readonly directDepartureAvailable: true;
  readonly neighborVehiclesUnlockPlans: false;
}

export interface CampaignHomeEconomyState {
  readonly credits: 0;
  readonly alloy: 0;
  readonly powerGenerated: 0;
  readonly powerConsumed: 0;
  readonly upkeepAccrued: 0;
  readonly idleEarningsAccrued: 0;
}

export interface CampaignHomeConversationState {
  readonly residentId: string;
  readonly residentName: string;
  readonly status: 'playing' | 'completed' | 'dropped_by_order';
  readonly currentLineIndex: number;
  readonly lineElapsedMs: number;
  readonly spokenLineIds: readonly string[];
  readonly unreadLineIds: readonly string[];
}

export interface CampaignHomeConversationLogEntry {
  readonly residentId: string;
  readonly lineId: string;
  readonly speaker: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly deliveryStatus: 'spoken' | 'stored_unread';
  readonly recordedAtTick: number;
}

export interface CampaignHomeRosterBoardView {
  readonly kind: 'roster_board';
  readonly zoneLabel: string;
  readonly commandId: CampaignCommandId;
  readonly completedMissionCount: number;
  readonly totalMissions: 9;
  readonly highestUnlockedChapter: CampaignMissionIndex;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly standingPlanCounts: {
    readonly buildings: number;
    readonly units: number;
    readonly research: number;
    readonly doctrines: number;
  };
  readonly visitSummaries: readonly {
    readonly visitId: CampaignHomeVisitId;
    readonly state: CampaignHomeVisitRecord['state'];
    readonly archivedFromDecline: boolean;
    readonly archiveEndingHeard: boolean;
  }[];
  readonly persistedFavorCount: number;
}

export interface CampaignHomePublicLineView {
  readonly kind: 'public_line';
  readonly zoneLabel: string;
  readonly commandId: CampaignCommandId;
  readonly sceneryNote: string;
  readonly neighborhoodLine: string;
  readonly postFracture: boolean;
  readonly epilogueDetail: string | null;
}

export interface CampaignHomeTomorrowsWorkView {
  readonly kind: 'tomorrows_work';
  readonly zoneLabel: string;
  readonly commandId: CampaignCommandId;
  readonly nextMissionId: CampaignMissionId | null;
  readonly nextMissionTitle: string | null;
  readonly location: string | null;
  readonly districtTitle: string | null;
  readonly openingCue: string | null;
  readonly basePreset: CampaignBasePreset | null;
  readonly hidesFuturePlans: true;
}

export interface CampaignHomeResidentConversationView {
  readonly kind: 'resident_conversation';
  readonly residentId: string;
  readonly residentName: string;
  readonly role: string;
  readonly conversation: CampaignHomeConversationState;
  readonly latestLine: CampaignHomeConversationLogEntry | null;
}

export type CampaignHomeIdleView =
  | CampaignHomeRosterBoardView
  | CampaignHomePublicLineView
  | CampaignHomeTomorrowsWorkView
  | CampaignHomeResidentConversationView;

export interface CampaignHomeCheckpoint {
  readonly checkpointId: string;
  readonly label: string;
  readonly savedAtTick: number;
  readonly simTimeMs: number;
  readonly outingStatus: CampaignHomeOutingStatus;
  readonly assignedUnitIds: readonly number[];
  readonly completedStepIds: readonly string[];
  readonly selectedChoiceId: string | null;
  readonly provisionalEffectIds: readonly string[];
  readonly provisionalRewardIds: readonly string[];
  readonly committedPaidRewardIds: readonly string[];
  readonly units: readonly CampaignHomeUnitState[];
  readonly observedVehicleIds: readonly string[];
  readonly clockStarted: boolean;
  readonly clockElapsedMs: number;
  readonly profileCheckpoint: CampaignCheckpointSnapshot;
}

export type CampaignHomeEventKind =
  | 'home.entered'
  | 'home.idle_view_inspected'
  | 'home.neighbor_vehicle_observed'
  | 'home.conversation_started'
  | 'home.conversation_dropped'
  | 'home.unit_moved'
  | 'home.outing_accepted'
  | 'home.outing_step_completed'
  | 'home.outing_staged'
  | 'home.outing_cancelled'
  | 'home.checkpoint_saved'
  | 'home.checkpoint_restored'
  | 'home.rewards_revoked'
  | 'home.outing_committed'
  | 'home.reward_duplicate_blocked'
  | 'home.archive_ending_heard'
  | 'home.outing_declined'
  | 'home.departed';

export interface CampaignHomeEvent {
  readonly seq: number;
  readonly simTick: number;
  readonly kind: CampaignHomeEventKind;
  readonly summary: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface CampaignHomeMoveOrderInput {
  readonly orderId?: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly urgent?: boolean;
  readonly cancelOutingOnMoveAway?: boolean;
}

export interface CampaignHomeMoveResult {
  readonly moved: boolean;
  readonly unit: CampaignHomeUnitState;
  readonly droppedConversationResidentIds: readonly string[];
  readonly storedUnreadLineCount: number;
  readonly cancelledOuting: boolean;
  readonly revokedRewardIds: readonly string[];
}

export interface CampaignHomeAcceptResult {
  readonly accepted: boolean;
  readonly reason: string | null;
  readonly outingStatus: CampaignHomeOutingStatus;
  readonly assignedUnitId: number | null;
  readonly checkpointId: string | null;
}

export interface CampaignHomeCancelResult {
  readonly cancelled: boolean;
  readonly reason: CampaignHomeOutingCancelReason | null;
  readonly outingStatus: CampaignHomeOutingStatus;
  readonly revokedRewardIds: readonly string[];
  readonly revokedEffectIds: readonly string[];
}

export interface CampaignHomeRetryResult {
  readonly restored: boolean;
  readonly checkpointId: string | null;
  readonly outingStatus: CampaignHomeOutingStatus;
  readonly revokedRewardIds: readonly string[];
  readonly revokedEffectIds: readonly string[];
  readonly preservedCommittedPaidRewardIds: readonly string[];
}

export interface CampaignHomeCommitResult {
  readonly committed: boolean;
  readonly wasArchiveReplay: boolean;
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly visitRecord: CampaignHomeVisitRecord | null;
  readonly ledger: CampaignHomeFavorLedger;
  readonly committedEffects: readonly CampaignHomeFavorEffect[];
  readonly newlyPaidRewardIds: readonly string[];
  readonly blockedDuplicateRewardIds: readonly string[];
  readonly heardChoiceId: string | null;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalChapterPlans: CampaignChapterPlans;
}

export interface CampaignHomeResourceLeakAudit {
  readonly ok: boolean;
  readonly creditsMatchMissionSpec: boolean;
  readonly alloyMatchMissionSpec: boolean;
  readonly powerStartsFresh: boolean;
  readonly homeUnitsLeaked: number;
  readonly unearnedPlansLeaked: number;
  readonly crossCommandFavorsLeaked: number;
  readonly violations: readonly string[];
}

export interface CampaignNextMissionLaunchPlan {
  readonly commandId: CampaignCommandId;
  readonly missionId: CampaignMissionId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly title: string;
  readonly economy: CampaignStartingEconomy;
  readonly powerStartsFresh: true;
  readonly homeUnitsCarriedOver: readonly never[];
  readonly chapterPlans: CampaignChapterPlans;
  readonly activeFavorsForMission: readonly CampaignHomeFavorEffect[];
  readonly favoredRoutes: readonly CampaignHomeFavorEffect[];
  readonly carriedObjects: readonly CampaignHomeFavorEffect[];
  readonly letters: readonly CampaignHomeFavorEffect[];
  readonly alternativeScenes: readonly CampaignHomeFavorEffect[];
  readonly storyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly resourceLeakAudit: CampaignHomeResourceLeakAudit;
}

export interface CampaignHomeDepartOptions {
  readonly nextMissionId?: CampaignMissionId;
  readonly declineIfUnfinished?: boolean;
  readonly timestampIso?: string;
}

export interface CampaignHomeDepartResult {
  readonly departed: boolean;
  readonly declinedVisitId: CampaignHomeVisitId | null;
  readonly revokedRewardIds: readonly string[];
  readonly store: CampaignProfileStore;
  readonly profile: CampaignCommandProfileRecord;
  readonly nextMissionPlan: CampaignNextMissionLaunchPlan | null;
}

export interface CampaignHomeObservationResult {
  readonly observed: boolean;
  readonly vehicle: CampaignHomeNeighborVehicleState;
  readonly grantedPlanIds: readonly never[];
  readonly rosterMutated: false;
}

export interface CampaignHomeOutingSnapshot {
  readonly visitId: CampaignHomeVisitId | null;
  readonly status: CampaignHomeOutingStatus;
  readonly assignedUnitIds: readonly number[];
  readonly acceptCount: number;
  readonly cancelCount: number;
  readonly returnToBayCount: number;
  readonly completionCount: number;
  readonly clockStarted: boolean;
  readonly clockElapsedMs: number;
  readonly completedStepIds: readonly string[];
  readonly selectedChoiceId: string | null;
  readonly provisionalEffects: readonly CampaignHomeFavorEffect[];
  readonly provisionalRewardIds: readonly string[];
  readonly committedEffects: readonly CampaignHomeFavorEffect[];
  readonly committedPaidRewardIds: readonly string[];
  readonly revokedRewardIds: readonly string[];
  readonly revokedEffectIds: readonly string[];
  readonly heardChoiceIds: readonly string[];
}

export interface CampaignHomeSessionSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_HOMES_SCHEMA_VERSION;
  readonly commandId: CampaignCommandId;
  readonly homeId: CampaignHomeId;
  readonly visitId: CampaignHomeVisitId | null;
  readonly mode: CampaignHomeSessionMode;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly simTick: number;
  readonly simTimeMs: number;
  readonly rules: CampaignHomeRulesContract;
  readonly economy: CampaignHomeEconomyState;
  readonly units: readonly CampaignHomeUnitState[];
  readonly parkedNeighborVehicles: readonly CampaignHomeNeighborVehicleState[];
  readonly outing: CampaignHomeOutingSnapshot;
  readonly activeConversation: CampaignHomeConversationState | null;
  readonly conversationLog: readonly CampaignHomeConversationLogEntry[];
  readonly checkpointIds: readonly string[];
  readonly checkpoints: readonly CampaignHomeCheckpoint[];
  readonly rewardPayoutCounts: Readonly<Record<string, number>>;
}

export type CampaignHomeInvariantCode =
  | 'HOME_PRODUCTION_LEAK'
  | 'HOME_ECONOMY_NONZERO'
  | 'HOME_MATCHMAKING_ENABLED'
  | 'NEIGHBOR_VEHICLE_UNLOCKED_PLAN'
  | 'DUPLICATE_REWARD_PAYOUT'
  | 'CROSS_COMMAND_FAVOR_LEAK'
  | 'ARCHIVE_REPLAY_MUTATED_PROGRESS';

export interface CampaignHomeInvariantViolation {
  readonly code: CampaignHomeInvariantCode;
  readonly subjectId: string;
  readonly message: string;
}

export interface CampaignHomeInvariantReport {
  readonly ok: boolean;
  readonly violations: readonly CampaignHomeInvariantViolation[];
}

export interface CreateCampaignHomeSessionOptions {
  readonly commandId: CampaignCommandId;
  readonly profile: CampaignCommandProfileRecord;
  readonly visitId?: CampaignHomeVisitId | null;
  readonly mode?: CampaignHomeSessionMode;
  readonly allowIdleWithoutOuting?: boolean;
  readonly catalog?: CampaignCatalog;
}

export interface CampaignDeclinedRouteVerification {
  readonly commandId: CampaignCommandId;
  readonly winnable: boolean;
  readonly completedMissions: number;
  readonly declinedVisitIds: readonly CampaignHomeVisitId[];
  readonly allDeclinedArchived: boolean;
  readonly endingUnlocked: boolean;
  readonly endingCompleted: boolean;
  readonly fullChapterPlansIntact: boolean;
  readonly zeroFavorsRequired: boolean;
  readonly zeroResourceLeaks: boolean;
  readonly archiveReplayPreservesRecord: boolean;
  readonly otherCommandsUntouched: boolean;
  readonly issues: readonly string[];
}

export interface CampaignAllDeclinedVerificationReport {
  readonly ok: boolean;
  readonly commands: Readonly<Record<CampaignCommandId, CampaignDeclinedRouteVerification>>;
}

export interface CampaignHomeSession {
  readonly commandId: CampaignCommandId;
  readonly homeId: CampaignHomeId;
  readonly visitId: CampaignHomeVisitId | null;
  readonly mode: CampaignHomeSessionMode;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalChapterPlans: CampaignChapterPlans;
  readonly rosterPolicy: CampaignChapterRosterPolicy;
  readonly rules: CampaignHomeRulesContract;
  readonly homeSpec: CampaignWalkableHomeSpec;
  readonly outingSpec: CampaignHomeOutingSpec | null;

  getEconomy(): CampaignHomeEconomyState;
  getUnits(): readonly CampaignHomeUnitState[];
  getZones(): readonly CampaignHomeZoneSpec[];
  getZone(kindOrId: CampaignHomeZoneKind | string): CampaignHomeZoneSpec | null;
  getResidents(): readonly CampaignHomeResidentSpec[];
  getParkedNeighborVehicles(): readonly CampaignHomeNeighborVehicleState[];
  getOutingState(): CampaignHomeOutingSnapshot;
  getConversationLog(): readonly CampaignHomeConversationLogEntry[];
  getEvents(): readonly CampaignHomeEvent[];
  getCheckpoints(): readonly CampaignHomeCheckpoint[];

  step(dtMs?: number): void;
  inspectIdleView(
    kind: CampaignHomeIdleViewKind,
    options?: { readonly residentId?: string; readonly profile?: CampaignCommandProfileRecord }
  ): CampaignHomeIdleView;
  observeNeighborVehicle(vehicleId: string, unitId?: number): CampaignHomeObservationResult;
  talkToResident(residentId: string): CampaignHomeResidentConversationView;
  issueMoveOrder(unitId: number, order: CampaignHomeMoveOrderInput): CampaignHomeMoveResult;
  moveUnitToZone(
    unitId: number,
    zoneKindOrId: CampaignHomeZoneKind | string,
    options?: { readonly urgent?: boolean; readonly cancelOutingOnMoveAway?: boolean }
  ): CampaignHomeMoveResult;

  acceptOuting(unitId?: number, options?: { readonly requireProximity?: boolean }): CampaignHomeAcceptResult;
  performOutingStep(stepId: string, unitId?: number): { readonly completed: boolean; readonly stepId: string };
  stageOutingOutcome(choiceId: string): {
    readonly staged: boolean;
    readonly choice: CampaignHomeOutingChoiceSpec;
    readonly provisionalEffects: readonly CampaignHomeFavorEffect[];
    readonly provisionalRewardIds: readonly string[];
    readonly isArchiveReplay: boolean;
  };
  cancelOuting(reason?: CampaignHomeOutingCancelReason): CampaignHomeCancelResult;
  returnToDepartureBay(unitId?: number, options?: { readonly requireProximity?: boolean }): CampaignHomeCancelResult;

  saveCheckpoint(checkpointId: string, label?: string): CampaignHomeCheckpoint;
  retryFromCheckpoint(checkpointId?: string): CampaignHomeRetryResult;

  returnAndCommitOuting(store: CampaignProfileStore, timestampIso?: string): CampaignHomeCommitResult;
  departToNextMission(store: CampaignProfileStore, options?: CampaignHomeDepartOptions): CampaignHomeDepartResult;

  serializeState(): CampaignHomeSessionSnapshot;
  restoreState(snapshot: CampaignHomeSessionSnapshot): void;
  auditInvariants(profile?: CampaignCommandProfileRecord): CampaignHomeInvariantReport;
}
