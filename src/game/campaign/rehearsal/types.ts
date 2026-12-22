/**
 * Pure deterministic contracts for the MALFUTURE isolated campaign rehearsal runner (#335).
 *
 * Allows mission teams to rehearse any surveyed chapter (mission, home visit, or ending)
 * with named fixtures, custom/minimum surviving forces, and optional prior history without
 * finishing earlier story content or writing into player profiles.
 *
 * Pure data & type layer: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import type {
  CampaignChapterPlans,
  CampaignCheckpointSnapshot,
  CampaignCommandId,
  CampaignDifficultyId,
  CampaignEndingId,
  CampaignHomeVisitId,
  CampaignMissionId,
  CampaignMissionIndex,
  CampaignObjectivePriority,
  SurveyGridCoord,
} from '../types.js';
import type { CampaignEvent, CampaignEventLog } from '../events.js';
import type {
  AnyCampaignCommandDraft,
  CampaignDepotDelivery,
  CampaignMissionRuntimeExtensions,
  CampaignObjectiveStatus,
  CampaignRuntimeEvent,
  CampaignRuntimeStateSnapshot,
  CampaignScenarioOutcome,
  CampaignScenarioRuntimeDef,
} from '../runtime/index.js';
import type { CampaignMapSpec, CampaignMapValidationResult, CampaignMovementClass } from '../../map/campaign/types.js';

export const CAMPAIGN_REHEARSAL_SCHEMA_VERSION = 1 as const;

export type CampaignRehearsalTargetKind = 'mission' | 'home_visit' | 'ending' | 'custom';

export type CampaignRehearsalForcePresetId = 'standard' | 'minimum_surviving' | 'custom';

export interface CampaignRehearsalDetachmentUnit {
  readonly id: number;
  readonly type: string;
  readonly label?: string;
  readonly movementClass: CampaignMovementClass;
  readonly coord: SurveyGridCoord;
  readonly offset?: { readonly du?: number; readonly dv?: number };
  readonly hp?: number;
  readonly maxHp?: number;
  readonly visionRadiusTiles?: number;
  /** True when the unit is a field-only loaner from a later chapter (must never unlock production). */
  readonly borrowed?: boolean;
  readonly carryingParcelId?: string | null;
}

export interface CampaignRehearsalStructureSeed {
  readonly id: number;
  readonly type: string;
  readonly coord: SurveyGridCoord;
  readonly complete?: boolean;
  readonly visionRadiusTiles?: number;
}

export interface CampaignRehearsalForceConfig {
  readonly preset: CampaignRehearsalForcePresetId;
  readonly label?: string;
  readonly units?: readonly CampaignRehearsalDetachmentUnit[];
  readonly buildings?: readonly CampaignRehearsalStructureSeed[];
  readonly credits?: number;
  readonly alloy?: number;
  readonly counters?: Readonly<Record<string, number>>;
}

export interface CampaignRehearsalPriorOutcomes {
  readonly completedMissionIds?: readonly CampaignMissionId[];
  readonly homeVisitChoices?: Readonly<Record<string, string>>;
  readonly paidRewardIds?: readonly string[];
  readonly witnessedDiscoveryIds?: readonly string[];
  readonly archiveItemIds?: readonly string[];
  readonly publicKnowledgeIds?: readonly string[];
  readonly dialogueLineVersions?: Readonly<Record<string, string>>;
  readonly roadState?: Readonly<Record<string, string>>;
  readonly civilianStates?: Readonly<Record<string, string>>;
  readonly attachedParcels?: Readonly<Record<string, string | null>>;
  readonly counters?: Readonly<Record<string, number>>;
}

export interface CampaignRehearsalParcelSpec {
  readonly id: string;
  readonly name: string;
  readonly coord: SurveyGridCoord;
  readonly offset?: { readonly du?: number; readonly dv?: number };
  readonly mandatory: boolean;
  /** If true, simulates an authored missing pickup (absent on map start). */
  readonly absent?: boolean;
  /** Ground/road parcel cannot be carried by air troop seats. */
  readonly requiresRoad?: boolean;
  /** Singularity Core / Bell obeys strict single-Core carrier restrictions. */
  readonly isCore?: boolean;
  readonly recoveryClasses?: readonly CampaignMovementClass[];
  readonly carrierUnitId?: number | null;
}

export type CampaignRehearsalProductionCategory = 'building' | 'unit' | 'research' | 'doctrine' | 'directive' | 'power';

export interface CampaignRehearsalActionPayloadMap {
  'unit.move': {
    readonly unitId: number;
    readonly coord: SurveyGridCoord;
    readonly offset?: { readonly du?: number; readonly dv?: number };
    /** Optional explicit tile override (for testing edge/off-path moves). */
    readonly tx?: number;
    readonly tz?: number;
    readonly witnessDiscoveryId?: string;
    readonly stealthRevealed?: boolean;
  };
  'unit.destroy': {
    readonly unitId: number;
    readonly reason?: string;
    /** Optional explicit drop tile when testing a courier killed on an unwalkable tile. */
    readonly dropCoord?: SurveyGridCoord;
    readonly dropTx?: number;
    readonly dropTz?: number;
  };
  'parcel.spawn': {
    readonly parcel: CampaignRehearsalParcelSpec;
  };
  'parcel.pickup': {
    readonly parcelId: string;
    readonly unitId: number;
  };
  'parcel.drop': {
    readonly parcelId: string;
    readonly coord?: SurveyGridCoord;
    readonly tx?: number;
    readonly tz?: number;
    readonly reason?: string;
  };
  'parcel.deliver': {
    readonly parcelId: string;
    readonly coord: SurveyGridCoord;
  };
  'parcel.destroy': {
    readonly parcelId: string;
    readonly reason?: string;
  };
  'route.seal': {
    readonly routeId: string;
    readonly crossingIds?: readonly string[];
    readonly coords?: readonly SurveyGridCoord[];
    readonly reason: string;
  };
  'route.open': {
    readonly routeId: string;
    readonly crossingIds?: readonly string[];
    readonly coords?: readonly SurveyGridCoord[];
    readonly reason: string;
  };
  'production.request': {
    readonly category: CampaignRehearsalProductionCategory;
    readonly itemId: string;
  };
  'visibility.scan': {
    readonly coord: SurveyGridCoord;
    readonly radiusTiles?: number;
    readonly label?: string;
  };
}

export type CampaignRehearsalActionKind = keyof CampaignRehearsalActionPayloadMap;

export interface CampaignRehearsalActionDraft<K extends CampaignRehearsalActionKind = CampaignRehearsalActionKind> {
  readonly simTick: number;
  readonly priority?: number;
  readonly kind: K;
  readonly payload: CampaignRehearsalActionPayloadMap[K];
}

export type AnyCampaignRehearsalActionDraft = {
  [K in CampaignRehearsalActionKind]: CampaignRehearsalActionDraft<K>;
}[CampaignRehearsalActionKind];

export type CampaignRehearsalStep = AnyCampaignCommandDraft | AnyCampaignRehearsalActionDraft;

export interface CampaignRehearsalRequest {
  readonly id?: string;
  readonly label?: string;
  readonly commandId: CampaignCommandId;
  readonly missionId?: CampaignMissionId;
  readonly homeVisitId?: CampaignHomeVisitId;
  readonly endingId?: CampaignEndingId;
  /** Optional explicit runtime scenario definition (overrides catalog auto-synthesis). */
  readonly scenario?: CampaignScenarioRuntimeDef;
  /** Optional runtime layer extensions merged onto the resolved mission scenario. */
  readonly runtimeExtensions?: CampaignMissionRuntimeExtensions;
  /** Optional authored map spec or registered map ID. Falls back to map registry or synthesized survey map. */
  readonly mapSpec?: CampaignMapSpec;
  readonly mapId?: string;
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  /** Local story flags injected for rehearsing later chapters without finishing earlier missions. */
  readonly historyFlags?: Readonly<Record<string, boolean | string | number>>;
  /** Prior outcomes injected into the ephemeral context (never persisted to profiles). */
  readonly priorOutcomes?: CampaignRehearsalPriorOutcomes;
  /** Force selection: 'standard', 'minimum_surviving', or an explicit detachment config. */
  readonly forcePreset?: CampaignRehearsalForcePresetId | CampaignRehearsalForceConfig;
  /** Optional parcels/drops to seed on the map (mandatory map pickups are also auto-tracked). */
  readonly parcels?: readonly CampaignRehearsalParcelSpec[];
  /** Coordinates already surveyed in the pre-mission briefing (visible as initial memories). */
  readonly briefingSurveyedCoords?: readonly SurveyGridCoord[];
  /** Optional proposed chapter plans to audit for unearned plan or faction-restriction leaks. */
  readonly proposedChapterPlans?: Partial<CampaignChapterPlans>;
  /** Scripted rehearsal steps (native campaign commands + spatial/drop/roster actions). */
  readonly steps?: readonly CampaignRehearsalStep[];
  /** Total 20 Hz ticks to execute (defaults to max step tick + 20, minimum 20). */
  readonly totalTicks?: number;
}

export type CampaignRehearsalDiagnosticCategory =
  | 'missing_drop'
  | 'dead_end'
  | 'map_validation'
  | 'roster_integrity'
  | 'reward_integrity'
  | 'visibility_boundary'
  | 'scenario_contract';

export type CampaignRehearsalDiagnosticSeverity = 'error' | 'warning';

export type CampaignRehearsalDiagnosticCode =
  | 'MISSING_MANDATORY_DROP'
  | 'DROP_ON_UNWALKABLE_TILE'
  | 'DROP_UNREACHABLE'
  | 'DROP_CARRIER_INELIGIBLE'
  | 'UNREACHABLE_MANDATORY_OBJECTIVE'
  | 'SEALED_MANDATORY_ROUTE'
  | 'BROKEN_OBJECTIVE_PREREQUISITE'
  | 'PREREQUISITE_CYCLE'
  | 'UNRECOVERABLE_OBJECTIVE'
  | 'UNWINNABLE_MINIMUM_FORCE'
  | 'STALLED_WITHOUT_OUTCOME'
  | 'MAP_VALIDATION_FAILED'
  | 'UNEARNED_PLAN_LEAKED'
  | 'BORROWED_UNIT_UNLOCK_LEAK'
  | 'FACTION_RESTRICTION_VIOLATION'
  | 'DUPLICATE_REWARD_PAYOUT'
  | 'UNWITNESSED_DISCOVERY_LEAK'
  | 'INVALID_REHEARSAL_TARGET';

export interface CampaignRehearsalDiagnostic {
  readonly code: CampaignRehearsalDiagnosticCode;
  readonly severity: CampaignRehearsalDiagnosticSeverity;
  readonly category: CampaignRehearsalDiagnosticCategory;
  readonly targetId?: string;
  readonly coord?: SurveyGridCoord;
  readonly movementClass?: CampaignMovementClass;
  readonly simTick?: number;
  readonly message: string;
}

export interface CampaignRehearsalObjectiveReachability {
  readonly id: string;
  readonly title: string;
  readonly kind: 'objective' | 'pickup' | 'exit' | 'side_job';
  readonly priority: CampaignObjectivePriority;
  readonly mandatory: boolean;
  readonly coords: readonly SurveyGridCoord[];
  readonly requiredMovementClasses: readonly CampaignMovementClass[];
  readonly reachableByClass: Readonly<Record<string, boolean>>;
  readonly reachableByForce: boolean;
  readonly reachable: boolean;
  readonly blockedCoords: readonly SurveyGridCoord[];
  readonly finalStatus: CampaignObjectiveStatus | 'n/a';
}

export interface CampaignRehearsalLandmarkVisibility {
  readonly coord: SurveyGridCoord;
  readonly name: string;
  readonly explored: boolean;
  readonly currentlyVisible: boolean;
  readonly rememberedOnly: boolean;
  readonly surveyedInBriefing: boolean;
}

export interface CampaignRehearsalWitnessRecord {
  readonly discoveryId: string;
  readonly coord: SurveyGridCoord;
  readonly title: string;
  readonly discovered: boolean;
  readonly orderIndex: number | null;
  readonly witnessUnitId: number | null;
  readonly witnessLabel: string | null;
  readonly stealthTarget: boolean;
  readonly requiresFriendlyWitness: boolean;
  readonly witnessVerified: boolean;
  readonly cellVisibleAtDiscovery: boolean;
}

export interface CampaignRehearsalVisibilitySummary {
  readonly totalPlayableTiles: number;
  readonly exploredTiles: number;
  readonly currentlyVisibleTiles: number;
  readonly exploredCoverageRatio: number;
  readonly visibleCoverageRatio: number;
  readonly exploredCells: readonly SurveyGridCoord[];
  readonly currentlyVisibleCells: readonly SurveyGridCoord[];
  readonly rememberedOnlyCells: readonly SurveyGridCoord[];
  readonly unexploredCells: readonly SurveyGridCoord[];
  readonly briefingSurveyedCoords: readonly SurveyGridCoord[];
  readonly landmarks: readonly CampaignRehearsalLandmarkVisibility[];
  readonly witnessGatedDiscoveries: readonly CampaignRehearsalWitnessRecord[];
  readonly blockedStealthAttempts: readonly {
    readonly discoveryId: string;
    readonly coord: SurveyGridCoord;
    readonly simTick: number;
  }[];
  readonly scansPerformed: number;
}

export interface CampaignRehearsalRewardRecord {
  readonly rewardId: string;
  readonly summary: string;
  readonly source: 'side_job' | 'field_grant' | 'direct';
  readonly simTick: number;
  readonly credits: number;
  readonly alloy: number;
  readonly heldAtDepotOverflow: boolean;
  readonly prepaidStructure?: string;
  readonly sideJobId?: string;
}

export interface CampaignRehearsalBlockedRewardRecord {
  readonly rewardId: string;
  readonly source: string;
  readonly simTick: number;
}

export interface CampaignRehearsalRewardsReport {
  readonly initialPaidRewardIds: readonly string[];
  readonly granted: readonly CampaignRehearsalRewardRecord[];
  readonly blockedDuplicates: readonly CampaignRehearsalBlockedRewardRecord[];
  readonly finalPaidRewardIds: readonly string[];
  readonly pendingDepotDeliveries: readonly CampaignDepotDelivery[];
  readonly doublePayoutViolations: number;
}

export type CampaignRehearsalProductionDecisionReason =
  | 'allowed_in_chapter_plans'
  | 'denied_borrowed_field_unit_only'
  | 'denied_faction_restriction'
  | 'denied_future_chapter_plan'
  | 'denied_no_production_base';

export interface CampaignRehearsalProductionAudit {
  readonly simTick: number;
  readonly category: CampaignRehearsalProductionCategory;
  readonly itemId: string;
  readonly allowed: boolean;
  readonly reason: CampaignRehearsalProductionDecisionReason;
}

export interface CampaignRehearsalChapterRosterReport {
  readonly commandId: CampaignCommandId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly maxYardTier: 0 | 1 | 2 | 3 | 4;
  readonly hasProductionBase: boolean;
  readonly allowedPlans: CampaignChapterPlans;
  readonly borrowedUnitTypes: readonly string[];
  readonly borrowedUnitsGrantNoProduction: boolean;
  readonly factionRestrictionsRespected: boolean;
  readonly unearnedPlansLeaked: readonly string[];
  readonly productionRequests: readonly CampaignRehearsalProductionAudit[];
  readonly intact: boolean;
}

export interface CampaignRehearsalParcelReport {
  readonly id: string;
  readonly name: string;
  readonly mandatory: boolean;
  readonly status: 'on_map' | 'carried' | 'dropped' | 'delivered' | 'missing' | 'stranded_unwalkable' | 'unreachable';
  readonly coord: SurveyGridCoord;
  readonly tx: number;
  readonly tz: number;
  readonly carrierUnitId: number | null;
}

export interface CampaignRehearsalUnitReport {
  readonly id: number;
  readonly type: string;
  readonly label: string;
  readonly movementClass: CampaignMovementClass;
  readonly borrowed: boolean;
  readonly alive: boolean;
  readonly startCoord: SurveyGridCoord;
  readonly finalCoord: SurveyGridCoord;
  readonly carryingParcelId: string | null;
}

export interface CampaignRehearsalForceReport {
  readonly preset: CampaignRehearsalForcePresetId;
  readonly label: string;
  readonly startingUnitCount: number;
  readonly survivingUnitCount: number;
  readonly borrowedUnitCount: number;
  readonly movementClasses: readonly CampaignMovementClass[];
  readonly startingCredits: number;
  readonly startingAlloy: number;
  readonly endingCredits: number;
  readonly endingAlloy: number;
  readonly units: readonly CampaignRehearsalUnitReport[];
}

export interface CampaignRehearsalCheckpointReport {
  readonly savedCount: number;
  readonly retryCount: number;
  readonly cleanRestartCount: number;
  readonly finalAttemptNumber: number;
  readonly checkpointIds: readonly string[];
  readonly snapshots: readonly CampaignCheckpointSnapshot[];
}

export interface CampaignRehearsalProfileIsolationReport {
  readonly isolated: true;
  readonly persistentWrites: 0;
  readonly storageTouched: false;
  readonly historyInjected: boolean;
  readonly injectedHistoryFlags: Readonly<Record<string, boolean | string | number>>;
  readonly injectedPriorMissions: readonly CampaignMissionId[];
}

export interface CampaignRehearsalDiagnosticsSummary {
  readonly hasErrors: boolean;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly missingDropCount: number;
  readonly deadEndCount: number;
  readonly mapIssueCount: number;
  readonly rosterViolationCount: number;
  readonly items: readonly CampaignRehearsalDiagnostic[];
}

export interface CampaignRehearsalReport {
  readonly schemaVersion: typeof CAMPAIGN_REHEARSAL_SCHEMA_VERSION;
  readonly rehearsalId: string;
  readonly label: string;
  readonly targetKind: CampaignRehearsalTargetKind;
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly chapterIndex: CampaignMissionIndex;
  readonly mapId: string;
  readonly mapSource: 'explicit' | 'registry' | 'synthesized';
  readonly seed: number;
  readonly difficulty: CampaignDifficultyId;
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly finalTick: number;
  readonly elapsedBattleTimeMs: number;
  readonly elapsedBattleTimeSec: number;
  readonly pausedBriefingMs: number;
  readonly pausedBriefingSec: number;
  readonly totalSimTimeMs: number;
  readonly briefingPauseCount: number;
  readonly orderedEventLog: readonly CampaignEvent[];
  readonly eventLog: CampaignEventLog;
  readonly runtimeEvents: readonly CampaignRuntimeEvent[];
  readonly reachableObjectives: readonly CampaignRehearsalObjectiveReachability[];
  readonly visibilitySummary: CampaignRehearsalVisibilitySummary;
  readonly rewards: CampaignRehearsalRewardsReport;
  readonly chapterRoster: CampaignRehearsalChapterRosterReport;
  readonly forceSummary: CampaignRehearsalForceReport;
  readonly parcels: readonly CampaignRehearsalParcelReport[];
  readonly checkpoints: CampaignRehearsalCheckpointReport;
  readonly mapValidation: CampaignMapValidationResult;
  readonly diagnostics: CampaignRehearsalDiagnosticsSummary;
  readonly profileIsolation: CampaignRehearsalProfileIsolationReport;
  readonly state: CampaignRuntimeStateSnapshot;
  readonly stateHash: string;
  readonly reportHash: string;
}

export type CampaignRehearsalSampleId =
  | 'sample-clean-win'
  | 'sample-deliberate-failure'
  | 'sample-retry'
  | 'sample-blocked-path';

export interface CampaignRehearsalSampleExpectations {
  readonly expectedOutcome: CampaignScenarioOutcome;
  readonly expectErrors: boolean;
  readonly requiredDiagnosticCodes?: readonly CampaignRehearsalDiagnosticCode[];
  readonly forbiddenDiagnosticCodes?: readonly CampaignRehearsalDiagnosticCode[];
  readonly requireChapterRosterIntact: true;
  readonly minRetryCount?: number;
  readonly minBlockedDuplicateRewards?: number;
  readonly minPausedBriefingMs?: number;
}

export interface CampaignRehearsalSampleFixture {
  readonly id: CampaignRehearsalSampleId;
  readonly title: string;
  readonly summary: string;
  readonly request: CampaignRehearsalRequest;
  readonly expectations: CampaignRehearsalSampleExpectations;
}

export interface CampaignRehearsalSampleVerification {
  readonly sampleId: CampaignRehearsalSampleId;
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly report: CampaignRehearsalReport;
}
