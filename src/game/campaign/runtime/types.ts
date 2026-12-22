/**
 * Deterministic runtime contracts for MALFUTURE campaign scenario execution (#329).
 *
 * Pure data & type layer: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import type {
  CampaignCheckpointPreservedField,
  CampaignCheckpointSnapshot,
  CampaignCheckpointSpec,
  CampaignCommandId,
  CampaignDifficultyId,
  CampaignObjectiveKind,
  CampaignObjectivePriority,
  CampaignObjectiveSpec,
  CampaignSideJobSpec,
  SurveyGridCoord,
} from '../types.js';
import type { CampaignEventLog } from '../events.js';

export const CAMPAIGN_RUNTIME_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_COMMAND_LOG_SCHEMA_VERSION = 1 as const;
export const CAMPAIGN_SIM_TICK_HZ = 20 as const;
export const CAMPAIGN_SIM_DT = 1 / CAMPAIGN_SIM_TICK_HZ;
export const CAMPAIGN_SIM_STEP_MS = 50 as const;

export type CampaignScenarioOutcome = 'running' | 'victory' | 'defeat';
export type CampaignObjectiveStatus = 'pending' | 'active' | 'completed' | 'failed' | 'superseded';
export type CampaignHoldStatus = 'idle' | 'holding' | 'paused' | 'contested' | 'reverted' | 'completed';
export type CampaignHoldLostBehavior = 'pause' | 'decay' | 'reset';
export type CampaignTimerStatus = 'dormant' | 'running' | 'paused' | 'completed' | 'expired' | 'cancelled';
export type CampaignSideJobStatus = 'available' | 'active' | 'abandoned' | 'completed';
export type CampaignSideJobAbandonReason = 'move_order' | 'returned_to_bay' | 'cancelled';
export type CompetingMatchEndingKind = 'elimination' | 'wonder' | 'relic' | 'resonator';
export type CampaignOutcomeTieBreak = 'victory_wins' | 'defeat_wins';

export interface CampaignDifficultyProfile {
  readonly timerScale: number;
  readonly holdScale: number;
  readonly enemyPressureMult: number;
}

export const DEFAULT_CAMPAIGN_DIFFICULTY_PROFILES: Readonly<Record<CampaignDifficultyId, CampaignDifficultyProfile>> = {
  gentle: { timerScale: 1.25, holdScale: 0.85, enemyPressureMult: 0.8 },
  standard: { timerScale: 1.0, holdScale: 1.0, enemyPressureMult: 1.0 },
  hard: { timerScale: 0.8, holdScale: 1.15, enemyPressureMult: 1.2 },
};

export interface CampaignWorldZone {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** 'proximity' checks friendly units inside radius; 'vision' checks allied fog visibility at (x, z). */
  readonly witnessMode?: 'proximity' | 'vision';
  /** Optional unit type filter for proximity/hold checks. */
  readonly unitTypes?: readonly string[];
  /** Exclude unarmed economy workers (harvester/salvager) when true. */
  readonly excludeEconomyUnits?: boolean;
}

export type CampaignCondition =
  | { readonly kind: 'discovery'; readonly discoveryId: string }
  | { readonly kind: 'discoveries_any'; readonly discoveryIds: readonly string[]; readonly minCount?: number }
  | { readonly kind: 'discoveries_all'; readonly discoveryIds: readonly string[] }
  | { readonly kind: 'discovery_tag_count'; readonly tag: string; readonly minCount: number }
  | { readonly kind: 'hold_completed'; readonly holdId: string }
  | { readonly kind: 'hold_active'; readonly holdId: string }
  | { readonly kind: 'objective_status'; readonly objectiveId: string; readonly status: CampaignObjectiveStatus }
  | { readonly kind: 'timer_status'; readonly timerId: string; readonly status: CampaignTimerStatus }
  | { readonly kind: 'trigger_fired'; readonly triggerId: string }
  | { readonly kind: 'side_job_status'; readonly sideJobId: string; readonly status: CampaignSideJobStatus }
  | { readonly kind: 'flag_equals'; readonly flag: string; readonly value: boolean | string | number }
  | { readonly kind: 'counter_at_least'; readonly counter: string; readonly min: number }
  | { readonly kind: 'counter_at_most'; readonly counter: string; readonly max: number }
  | {
      readonly kind: 'sim_team_units_at_most';
      readonly team: number;
      readonly max: number;
      readonly unitTypes?: readonly string[];
    }
  | {
      readonly kind: 'sim_team_units_at_least';
      readonly team: number;
      readonly min: number;
      readonly unitTypes?: readonly string[];
    }
  | {
      readonly kind: 'sim_team_has_building';
      readonly team: number;
      readonly buildingType: string;
      readonly completeOnly?: boolean;
    }
  | { readonly kind: 'all'; readonly conditions: readonly CampaignCondition[] }
  | { readonly kind: 'any'; readonly conditions: readonly CampaignCondition[] }
  | { readonly kind: 'not'; readonly condition: CampaignCondition };

export interface CampaignDiscoveryDef {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly title: string;
  readonly summary: string;
  readonly worldZone?: CampaignWorldZone;
  readonly requiresFriendlyWitness?: boolean;
  readonly stealthTarget?: boolean;
  readonly knowledgeId?: string;
  readonly tags?: readonly string[];
  readonly dialogueKey?: string;
  readonly defaultLineVersion?: string;
  /** Maps already-discovered ID -> alternate dialogue line version when discovered in reverse/alternate order. */
  readonly lineVersionWhenPresent?: Readonly<Record<string, string>>;
  /** Optional trigger fired immediately when this discovery is witnessed. */
  readonly onDiscoverTriggerId?: string;
  /** Optional checkpoint requested automatically when this discovery is witnessed. */
  readonly requestCheckpointId?: string;
}

export interface CampaignHoldDef {
  readonly id: string;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly durationSec: number;
  readonly difficultyScale?: Partial<Record<CampaignDifficultyId, number>>;
  readonly useDifficultyHoldScale?: boolean;
  readonly onVacated?: CampaignHoldLostBehavior;
  readonly onContested?: CampaignHoldLostBehavior;
  readonly decayRatePerSec?: number;
  /** When true, losing hold after reaching 100% reverts status back to 'reverted' and reopens linked objective. */
  readonly revertAfterCompletion?: boolean;
  readonly minFriendlyUnits?: number;
  readonly worldZone?: CampaignWorldZone;
  readonly objectiveId?: string;
  readonly enabledWhen?: CampaignCondition;
  readonly onCompleteTriggerId?: string;
  readonly requestCheckpointOnCompleteId?: string;
}

export interface CampaignTimerDef {
  readonly id: string;
  readonly label: string;
  /** Named trigger ID that starts this timer; timers never start before their trigger fires. */
  readonly startTriggerId?: string;
  /** Declarative condition that starts this timer once true. */
  readonly startWhen?: CampaignCondition;
  /** Optional condition that completes/stops this timer cleanly before expiry. */
  readonly stopWhen?: CampaignCondition;
  readonly durationSec: number;
  readonly difficultyDurationSec?: Partial<Record<CampaignDifficultyId, number>>;
  readonly difficultyMultiplier?: Partial<Record<CampaignDifficultyId, number>>;
  readonly useDifficultyTimerScale?: boolean;
  /** Remaining-second warning thresholds emitted deterministically in descending order. */
  readonly warningThresholdsSec?: readonly number[];
  readonly onExpireTriggerId?: string;
  readonly defeatOnExpire?: boolean;
  readonly expireDefeatReason?: string;
  readonly coord?: SurveyGridCoord;
}

export interface CampaignRewardDef {
  readonly id: string;
  readonly summary: string;
  readonly credits?: number;
  readonly alloy?: number;
  readonly prepaidStructure?: string;
  readonly storyFlags?: Readonly<Record<string, boolean | string | number>>;
  readonly sideJobId?: string;
}

export interface CampaignSideJobRouteChange {
  readonly routeId: string;
  readonly coords: readonly SurveyGridCoord[];
  readonly state: 'opened' | 'closed' | 'diverted' | 'collapsed';
  readonly reason: string;
}

export interface CampaignSideJobRuntimeDef {
  readonly spec: CampaignSideJobSpec;
  readonly targetProgress?: number;
  /** Optional side-job clock started ONLY on first deliberate accept action. */
  readonly startTimerIdOnAccept?: string;
  readonly parcelId?: string;
  readonly reward?: CampaignRewardDef;
  readonly onCompleteRouteChange?: CampaignSideJobRouteChange;
  readonly onCompleteTriggerId?: string;
  readonly acceptZone?: CampaignWorldZone;
  readonly returnZone?: CampaignWorldZone;
  readonly allowReacceptAfterAbandon?: boolean;
}

export interface CampaignRuntimeObjectiveDef {
  readonly id: string;
  readonly title: string;
  readonly priority: CampaignObjectivePriority;
  readonly kind: CampaignObjectiveKind;
  readonly targetCoords?: readonly SurveyGridCoord[];
  readonly prerequisites?: readonly string[];
  readonly irreversible?: boolean;
  readonly completeWhen?: CampaignCondition;
  readonly failWhen?: CampaignCondition;
  /** If true (default for primary objectives with failWhen), failing this objective causes defeat. */
  readonly failMissionOnFail?: boolean;
  readonly failDefeatReason?: string;
  readonly target?: number;
  readonly counterKey?: string;
  readonly holdId?: string;
  readonly onCompleteTriggerId?: string;
  readonly requestCheckpointOnCompleteId?: string;
}

export type CampaignTriggerAction =
  | { readonly kind: 'start_timer'; readonly timerId: string }
  | { readonly kind: 'cancel_timer'; readonly timerId: string; readonly reason?: string }
  | { readonly kind: 'set_flag'; readonly flag: string; readonly value: boolean | string | number }
  | { readonly kind: 'increment_counter'; readonly counter: string; readonly delta: number }
  | { readonly kind: 'set_counter'; readonly counter: string; readonly value: number }
  | { readonly kind: 'set_phase'; readonly phaseId: string; readonly reason: string }
  | {
      readonly kind: 'change_route';
      readonly routeId: string;
      readonly coords: readonly SurveyGridCoord[];
      readonly state: 'opened' | 'closed' | 'diverted' | 'collapsed';
      readonly reason: string;
    }
  | {
      readonly kind: 'set_hazard';
      readonly hazardId: string;
      readonly coord: SurveyGridCoord;
      readonly active: boolean;
      readonly summary: string;
    }
  | { readonly kind: 'set_civilian_state'; readonly civilianId: string; readonly state: string }
  | { readonly kind: 'set_dialogue_line'; readonly key: string; readonly version: string }
  | {
      readonly kind: 'issue_order';
      readonly orderId: string;
      readonly objectiveId?: string;
      readonly issuer: string;
      readonly summary: string;
      readonly coord?: SurveyGridCoord;
    }
  | { readonly kind: 'grant_reward'; readonly rewardId: string }
  | { readonly kind: 'request_checkpoint'; readonly checkpointId: string }
  | { readonly kind: 'commit_irreversible'; readonly eventId: string }
  | { readonly kind: 'complete_objective'; readonly objectiveId: string }
  | { readonly kind: 'fail_objective'; readonly objectiveId: string }
  | { readonly kind: 'supersede_objective'; readonly objectiveId: string }
  | { readonly kind: 'fire_trigger'; readonly triggerId: string };

export interface CampaignScriptedTriggerDef {
  readonly id: string;
  /** Lower runs first; same-priority ties break deterministically by declaration index then id. */
  readonly priority?: number;
  readonly when?: CampaignCondition;
  readonly difficulties?: readonly CampaignDifficultyId[];
  readonly once?: boolean;
  readonly actions: readonly CampaignTriggerAction[];
}

export interface CampaignOutcomeRuleDef {
  readonly id: string;
  readonly reason: string;
  readonly when: CampaignCondition;
  readonly priority?: number;
}

export interface CampaignEndingRules {
  /** Default true: replaces competing skirmish endings unless individually set to false. */
  readonly replaceSkirmishEndings?: boolean;
  readonly suppressElimination?: boolean;
  readonly suppressWonderVictory?: boolean;
  readonly suppressRelicVictory?: boolean;
  readonly suppressResonatorVictory?: boolean;
  readonly simultaneousTieBreak?: CampaignOutcomeTieBreak;
}

export interface CampaignScenarioInitialState {
  readonly phaseId?: string;
  readonly roadState?: Readonly<Record<string, string>>;
  readonly civilianStates?: Readonly<Record<string, string>>;
  readonly attachedParcels?: Readonly<Record<string, string | null>>;
  readonly publicKnowledgeIds?: readonly string[];
  readonly dialogueLineVersions?: Readonly<Record<string, string>>;
  readonly flags?: Readonly<Record<string, boolean | string | number>>;
  readonly counters?: Readonly<Record<string, number>>;
}

export interface CampaignScenarioRuntimeLayers {
  readonly difficulty?: CampaignDifficultyId;
  readonly playerTeam?: number;
  readonly discoveries?: readonly CampaignDiscoveryDef[];
  readonly holds?: readonly CampaignHoldDef[];
  readonly timers?: readonly CampaignTimerDef[];
  readonly sideJobs?: readonly CampaignSideJobRuntimeDef[];
  readonly rewards?: readonly CampaignRewardDef[];
  readonly checkpoints?: readonly CampaignCheckpointSpec[];
  readonly triggers?: readonly CampaignScriptedTriggerDef[];
  readonly victoryRules?: readonly CampaignOutcomeRuleDef[];
  readonly defeatRules?: readonly CampaignOutcomeRuleDef[];
  readonly difficultyProfiles?: Partial<Record<CampaignDifficultyId, Partial<CampaignDifficultyProfile>>>;
  readonly endingRules?: CampaignEndingRules;
  readonly initialState?: CampaignScenarioInitialState;
}

export interface CampaignScenarioRuntimeDef extends CampaignScenarioRuntimeLayers {
  readonly id: string;
  readonly title: string;
  readonly commandId: CampaignCommandId;
  readonly objectives: readonly CampaignRuntimeObjectiveDef[];
}

export interface CampaignScenarioEngineOptions {
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly initialPaidRewardIds?: readonly string[];
  readonly playerTeam?: number;
}

export interface CampaignScenarioRuntimeInput {
  readonly definition: CampaignScenarioRuntimeDef;
  readonly options?: CampaignScenarioEngineOptions;
}

export interface CampaignDiscoveryState {
  readonly id: string;
  readonly discovered: boolean;
  readonly discoveredAtTick: number | null;
  readonly discoveredAtSceneSec: number | null;
  readonly orderIndex: number | null;
  readonly witnessUnitId: number | null;
  readonly witnessLabel: string | null;
}

export interface CampaignHoldState {
  readonly id: string;
  readonly status: CampaignHoldStatus;
  readonly progressMs: number;
  readonly targetMs: number;
  readonly progressRatio: number;
  readonly friendlyCount: number;
  readonly hostileCount: number;
  readonly completionCount: number;
  readonly revertCount: number;
}

export interface CampaignTimerState {
  readonly id: string;
  readonly status: CampaignTimerStatus;
  readonly durationMs: number;
  readonly elapsedMs: number;
  readonly remainingMs: number;
  readonly remainingSec: number;
  readonly startedAtTick: number | null;
  readonly expiredAtTick: number | null;
  readonly firedWarningThresholdsSec: readonly number[];
}

export interface CampaignSideJobState {
  readonly id: string;
  readonly status: CampaignSideJobStatus;
  readonly assignedUnitId: number | null;
  readonly progress: number;
  readonly targetProgress: number;
  readonly acceptCount: number;
  readonly abandonCount: number;
  readonly lastAbandonReason: CampaignSideJobAbandonReason | null;
  readonly completionCount: number;
  readonly rewardPaid: boolean;
}

export interface CampaignObjectiveState {
  readonly id: string;
  readonly priority: CampaignObjectivePriority;
  readonly status: CampaignObjectiveStatus;
  readonly progress: number;
  readonly target: number;
  readonly completedAtTick: number | null;
  readonly failedAtTick: number | null;
}

export interface CampaignDepotDelivery {
  readonly grantId: string;
  readonly remainingCredits: number;
  readonly remainingAlloy: number;
}

export interface CampaignRuntimeEventPayloadMap {
  'briefing.paused': { readonly reason: string };
  'briefing.resumed': { readonly pausedDurationMs: number; readonly reason: string };
  'discovery.recorded': {
    readonly discoveryId: string;
    readonly coord: SurveyGridCoord;
    readonly orderIndex: number;
    readonly witnessUnitId: number | null;
    readonly dialogueVersion: string | null;
  };
  'hold.started': { readonly holdId: string; readonly coord: SurveyGridCoord };
  'hold.paused': { readonly holdId: string; readonly progressMs: number; readonly targetMs: number };
  'hold.contested': { readonly holdId: string; readonly progressMs: number; readonly hostileCount: number };
  'hold.resumed': { readonly holdId: string; readonly progressMs: number; readonly targetMs: number };
  'hold.reverted': {
    readonly holdId: string;
    readonly previousStatus: CampaignHoldStatus;
    readonly progressMs: number;
    readonly revertCount: number;
  };
  'hold.completed': { readonly holdId: string; readonly coord: SurveyGridCoord; readonly completionCount: number };
  'timer.started': {
    readonly timerId: string;
    readonly durationMs: number;
    readonly triggerId: string | null;
  };
  'timer.warning': {
    readonly timerId: string;
    readonly thresholdSec: number;
    readonly remainingMs: number;
  };
  'timer.expired': {
    readonly timerId: string;
    readonly defeatOnExpire: boolean;
  };
  'timer.completed': { readonly timerId: string; readonly remainingMs: number };
  'timer.cancelled': { readonly timerId: string; readonly reason: string };
  'trigger.fired': {
    readonly triggerId: string;
    readonly priority: number;
    readonly fireCount: number;
  };
  'reward.blocked_duplicate': {
    readonly rewardId: string;
    readonly source: string;
  };
  'checkpoint.requested': {
    readonly checkpointId: string;
    readonly beforeIrreversibleEventId: string;
    readonly preservedFields: readonly CampaignCheckpointPreservedField[];
    readonly accepted: boolean;
    readonly reason?: string;
  };
  'outcome.resolved': {
    readonly outcome: 'victory' | 'defeat';
    readonly reason: string;
    readonly simultaneousContest: boolean;
    readonly tieBreakApplied: CampaignOutcomeTieBreak | null;
  };
}

export type CampaignRuntimeEventKind = keyof CampaignRuntimeEventPayloadMap;

export interface CampaignRuntimeEventEnvelope<K extends CampaignRuntimeEventKind = CampaignRuntimeEventKind> {
  readonly seq: number;
  readonly simTick: number;
  readonly simSec: number;
  readonly sceneClockSec: number;
  readonly kind: K;
  readonly payload: CampaignRuntimeEventPayloadMap[K];
}

export type CampaignRuntimeEvent = {
  [K in CampaignRuntimeEventKind]: CampaignRuntimeEventEnvelope<K>;
}[CampaignRuntimeEventKind];

export interface CampaignRuntimeStateSnapshot {
  readonly schemaVersion: typeof CAMPAIGN_RUNTIME_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly difficulty: CampaignDifficultyId;
  readonly seed: number;
  readonly rngState: number;
  readonly attemptNumber: number;
  readonly simTick: number;
  readonly simMs: number;
  readonly sceneMs: number;
  readonly briefingPaused: boolean;
  readonly briefingPausedMs: number;
  readonly briefingPauseCount: number;
  readonly phaseId: string;
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly discoveryOrder: readonly string[];
  readonly discoveries: Readonly<Record<string, CampaignDiscoveryState>>;
  readonly holds: Readonly<Record<string, CampaignHoldState>>;
  readonly timers: Readonly<Record<string, CampaignTimerState>>;
  readonly sideJobs: Readonly<Record<string, CampaignSideJobState>>;
  readonly objectives: Readonly<Record<string, CampaignObjectiveState>>;
  readonly triggerFireCounts: Readonly<Record<string, number>>;
  readonly committedIrreversibleEventIds: readonly string[];
  readonly paidRewardIds: readonly string[];
  readonly pendingDepotDeliveries: readonly CampaignDepotDelivery[];
  readonly roadState: Readonly<Record<string, string>>;
  readonly civilianStates: Readonly<Record<string, string>>;
  readonly attachedParcels: Readonly<Record<string, string | null>>;
  readonly publicKnowledgeIds: readonly string[];
  readonly dialogueLineVersions: Readonly<Record<string, string>>;
  readonly flags: Readonly<Record<string, boolean | string | number>>;
  readonly counters: Readonly<Record<string, number>>;
  readonly latestCheckpointId: string | null;
  readonly checkpoints: readonly CampaignCheckpointSnapshot[];
}

export interface CampaignCommandPayloadMap {
  'briefing.pause': { readonly paused: boolean; readonly reason?: string };
  'discovery.witness': {
    readonly discoveryId: string;
    readonly witnessUnitId?: number;
    readonly witnessLabel?: string;
    readonly stealthRevealed?: boolean;
  };
  'discovery.archive': {
    readonly archiveId: string;
    readonly title: string;
    readonly coord?: SurveyGridCoord;
  };
  'hold.presence': {
    readonly holdId: string;
    readonly friendlyCount: number;
    readonly hostileCount?: number;
  };
  'timer.start': { readonly timerId: string };
  'timer.cancel': { readonly timerId: string; readonly reason?: string };
  'trigger.fire': { readonly triggerId: string };
  'side_job.accept': { readonly sideJobId: string; readonly unitId?: number };
  'side_job.progress': {
    readonly sideJobId: string;
    readonly stepId: string;
    readonly summary: string;
    readonly delta?: number;
  };
  'side_job.abandon': { readonly sideJobId: string; readonly reason: CampaignSideJobAbandonReason };
  'side_job.abandon_unit': { readonly unitId: number; readonly reason: CampaignSideJobAbandonReason };
  'reward.grant': { readonly rewardId: string };
  'checkpoint.request': { readonly checkpointId: string };
  'retry.checkpoint': { readonly checkpointId?: string };
  'retry.clean_restart': { readonly clearPaidRewards?: boolean };
  'state.flag': { readonly flag: string; readonly value: boolean | string | number };
  'state.counter': { readonly counter: string; readonly value: number; readonly mode?: 'set' | 'add' };
  'state.parcel': { readonly holderId: string; readonly parcelId: string | null };
  'state.road': { readonly roadId: string; readonly state: string };
  'state.civilian': { readonly civilianId: string; readonly state: string };
  'irreversible.commit': { readonly eventId: string };
}

export type CampaignCommandKind = keyof CampaignCommandPayloadMap;

export interface CampaignCommandEntry<K extends CampaignCommandKind = CampaignCommandKind> {
  readonly seq: number;
  readonly simTick: number;
  readonly priority?: number;
  readonly kind: K;
  readonly payload: CampaignCommandPayloadMap[K];
}

export type CampaignCommand = {
  [K in CampaignCommandKind]: CampaignCommandEntry<K>;
}[CampaignCommandKind];

export interface CampaignCommandLog {
  readonly schemaVersion: typeof CAMPAIGN_COMMAND_LOG_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly difficulty: CampaignDifficultyId;
  readonly seed: number;
  readonly totalTicks: number;
  readonly initialPaidRewardIds?: readonly string[];
  readonly commands: readonly CampaignCommand[];
}

export interface CampaignReplayResult {
  readonly scenarioId: string;
  readonly seed: number;
  readonly difficulty: CampaignDifficultyId;
  readonly finalTick: number;
  readonly finalSceneClockSec: number;
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly stateHash: string;
  readonly state: CampaignRuntimeStateSnapshot;
  readonly eventLog: CampaignEventLog;
  readonly runtimeEvents: readonly CampaignRuntimeEvent[];
}

/** Structural simulation adapter so campaign runtime stays decoupled from Simulation internals. */
export interface CampaignSimTeamView {
  id: number;
  allianceTeam?: number;
  defeated?: boolean;
  surrendered?: boolean;
  isWaveDirector?: boolean;
  credits: number;
  alloy?: number;
  storageCap?: number;
  alloyStorageCap?: number;
}

export interface CampaignSimUnitView {
  isDecoy?: boolean;
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  isSalvager?: boolean;
  stealthed?: boolean;
}

export interface CampaignSimBuildingView {
  id: number;
  type: string;
  team: number;
  hp: number;
  x: number;
  z: number;
  buildProgress?: number;
}

export interface CampaignSimAdapter {
  tick: number;
  time: number;
  localTeam: number;
  playerTeam: number;
  gameOver: boolean;
  winner: number | null;
  winningTeam: number | null;
  winningAlliance: number | null;
  victoryReason: string | null;
  mutators: Record<string, unknown>;
  teams: CampaignSimTeamView[];
  units: CampaignSimUnitView[];
  buildings: CampaignSimBuildingView[];
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
  getTeamFog?: (team: number) => { isWorldVisible?: (wx: number, wz: number) => boolean } | null;
  fog?: { isWorldVisible?: (wx: number, wz: number) => boolean } | null;
  strategy?: { wonderVictory?: { active: boolean; team: number; alliance: number; buildingId: number | null } } | null;
  relics?: { ascendance?: { active?: boolean } | null } | null;
  worldMechanics?: { sacredVictory?: { active?: boolean } | null } | null;
  serializeState?: () => Record<string, unknown>;
  restoreState?: (snapshot: Record<string, unknown>) => boolean;
}

export interface CampaignMissionRuntimeExtensions extends CampaignScenarioRuntimeLayers {
  readonly objectiveOverrides?: Readonly<Record<string, Partial<CampaignRuntimeObjectiveDef>>>;
  readonly extraObjectives?: readonly CampaignRuntimeObjectiveDef[];
}

export function mapObjectiveSpecToRuntime(
  spec: CampaignObjectiveSpec,
  override?: Partial<CampaignRuntimeObjectiveDef>
): CampaignRuntimeObjectiveDef {
  return {
    id: spec.id,
    title: spec.title,
    priority: spec.priority,
    kind: spec.kind,
    targetCoords: spec.targetCoords,
    prerequisites: spec.prerequisites,
    irreversible: spec.irreversible,
    ...override,
  };
}
