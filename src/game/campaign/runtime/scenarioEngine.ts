/**
 * Deterministic 20 Hz Campaign Scenario Runtime Engine (#329).
 *
 * Drives any-order discoveries, reversible holds, staged timers with difficulty scaling,
 * briefing/cutaway clock freeze, optional side-job accept/abandon, one-time reward guards,
 * checkpoint requests & retries, competing match-ending suppression, and deterministic
 * state serialization/hashing.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import {
  CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  type CampaignCheckpointSnapshot,
  type CampaignCheckpointSpec,
  type CampaignDifficultyId,
  type CampaignMissionDef,
  type CampaignScenarioContract,
  type SurveyGridCoord,
} from '../types.js';
import { createCampaignEventBus, type CampaignEventBus, type CampaignEventTiming } from '../events.js';
import {
  CAMPAIGN_RUNTIME_SCHEMA_VERSION,
  CAMPAIGN_SIM_DT,
  CAMPAIGN_SIM_STEP_MS,
  DEFAULT_CAMPAIGN_DIFFICULTY_PROFILES,
  mapObjectiveSpecToRuntime,
  type CampaignCommand,
  type CampaignCondition,
  type CampaignDepotDelivery,
  type CampaignDifficultyProfile,
  type CampaignDiscoveryDef,
  type CampaignDiscoveryState,
  type CampaignHoldDef,
  type CampaignHoldState,
  type CampaignHoldStatus,
  type CampaignMissionRuntimeExtensions,
  type CampaignObjectiveState,
  type CampaignObjectiveStatus,
  type CampaignOutcomeRuleDef,
  type CampaignOutcomeTieBreak,
  type CampaignRewardDef,
  type CampaignRuntimeEvent,
  type CampaignRuntimeEventEnvelope,
  type CampaignRuntimeEventKind,
  type CampaignRuntimeEventPayloadMap,
  type CampaignRuntimeObjectiveDef,
  type CampaignRuntimeStateSnapshot,
  type CampaignScenarioEngineOptions,
  type CampaignScenarioOutcome,
  type CampaignScenarioRuntimeDef,
  type CampaignScenarioRuntimeInput,
  type CampaignScriptedTriggerDef,
  type CampaignSideJobAbandonReason,
  type CampaignSideJobRuntimeDef,
  type CampaignSideJobState,
  type CampaignSimAdapter,
  type CampaignSimUnitView,
  type CampaignTimerDef,
  type CampaignTimerState,
  type CampaignTriggerAction,
  type CampaignWorldZone,
  type CompetingMatchEndingKind,
} from './types.js';

const MAX_RULE_PASSES_PER_TICK = 16;

interface IndexedTrigger {
  readonly def: CampaignScriptedTriggerDef;
  readonly declIndex: number;
  readonly priority: number;
}

interface IndexedOutcomeRule {
  readonly def: CampaignOutcomeRuleDef;
  readonly declIndex: number;
  readonly priority: number;
}

interface MutableDiscoveryState {
  id: string;
  discovered: boolean;
  discoveredAtTick: number | null;
  discoveredAtSceneSec: number | null;
  orderIndex: number | null;
  witnessUnitId: number | null;
  witnessLabel: string | null;
}

interface MutableHoldState {
  id: string;
  status: CampaignHoldStatus;
  progressMs: number;
  targetMs: number;
  friendlyCount: number;
  hostileCount: number;
  completionCount: number;
  revertCount: number;
  manualPresenceTick: number;
}

interface MutableTimerState {
  id: string;
  status: CampaignTimerState['status'];
  durationMs: number;
  elapsedMs: number;
  remainingMs: number;
  startedAtTick: number | null;
  expiredAtTick: number | null;
  firedWarningThresholdsSec: number[];
  pausedByBriefing: boolean;
}

interface MutableSideJobState {
  id: string;
  status: CampaignSideJobState['status'];
  assignedUnitId: number | null;
  progress: number;
  targetProgress: number;
  acceptCount: number;
  abandonCount: number;
  lastAbandonReason: CampaignSideJobAbandonReason | null;
  completionCount: number;
  rewardPaid: boolean;
}

interface MutableObjectiveState {
  id: string;
  priority: CampaignObjectiveState['priority'];
  status: CampaignObjectiveStatus;
  progress: number;
  target: number;
  completedAtTick: number | null;
  failedAtTick: number | null;
}

interface StoredCheckpointRecord {
  readonly snapshot: CampaignCheckpointSnapshot;
  readonly runtimeState: CampaignRuntimeStateSnapshot;
}

function msToSec(ms: number): number {
  return Math.round(ms) / 1000;
}

function secToMs(sec: number): number {
  return Math.max(0, Math.round(sec * 1000));
}

function dtToStepMs(dt: number): number {
  if (!Number.isFinite(dt) || dt <= 0) return CAMPAIGN_SIM_STEP_MS;
  if (Math.abs(dt - CAMPAIGN_SIM_DT) < 1e-9) return CAMPAIGN_SIM_STEP_MS;
  return Math.max(1, Math.round(dt * 1000));
}

function normalizeSeed(seed: number | undefined): number {
  const n = typeof seed === 'number' && Number.isFinite(seed) ? Math.trunc(seed) : 1337;
  return n >>> 0 || 1;
}

/** Pure Mulberry32 step returning [nextState, unitFloat]. */
function stepMulberry32(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [next, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}

/** Canonical deterministic JSON stringification with recursively sorted object keys. */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`).join(',')}}`;
}

/** Deterministic 64-bit hex FNV-1a digest (two independent 32-bit lanes, zero Node crypto). */
export function computeCanonicalHash(value: unknown): string {
  const text = typeof value === 'string' ? value : canonicalJsonStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ((code >>> 8) ^ (code & 0xff) ^ (i & 0xff)) & 0xff;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function sortCampaignCommands(commands: readonly CampaignCommand[]): CampaignCommand[] {
  return [...commands].sort((a, b) => {
    if (a.simTick !== b.simTick) return a.simTick - b.simTick;
    const pa = a.priority ?? 0;
    const pb = b.priority ?? 0;
    if (pa !== pb) return pa - pb;
    return a.seq - b.seq;
  });
}

function compareIndexedRules<
  T extends { readonly priority: number; readonly declIndex: number; readonly def: { readonly id: string } },
>(a: T, b: T): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.declIndex !== b.declIndex) return a.declIndex - b.declIndex;
  return a.def.id < b.def.id ? -1 : a.def.id > b.def.id ? 1 : 0;
}

function isRuntimeInput(
  input: CampaignScenarioRuntimeDef | CampaignScenarioRuntimeInput
): input is CampaignScenarioRuntimeInput {
  return 'definition' in input && Boolean(input.definition);
}

function isUnitEligibleForZone(unit: CampaignSimUnitView, zone: CampaignWorldZone): boolean {
  if (!unit || unit.isDecoy || unit.hp <= 0) return false;
  if (zone.excludeEconomyUnits && (unit.type === 'harvester' || unit.type === 'salvager' || unit.isSalvager)) {
    return false;
  }
  if (zone.unitTypes && zone.unitTypes.length > 0 && !zone.unitTypes.includes(unit.type)) {
    return false;
  }
  const dx = unit.x - zone.x;
  const dz = unit.z - zone.z;
  return dx * dx + dz * dz <= zone.radius * zone.radius;
}

function resolveRuntimeDefsFromSpec(
  base: {
    readonly id: string;
    readonly title: string;
    readonly commandId: CampaignScenarioRuntimeDef['commandId'];
    readonly objectives: readonly CampaignMissionDef['objectives'][number][];
    readonly sideJobs: readonly NonNullable<CampaignMissionDef['sideJob']>[];
    readonly checkpoints: readonly CampaignCheckpointSpec[];
  },
  extensions?: CampaignMissionRuntimeExtensions
): CampaignScenarioRuntimeDef {
  const objectives: CampaignRuntimeObjectiveDef[] = [
    ...base.objectives.map((spec) => mapObjectiveSpecToRuntime(spec, extensions?.objectiveOverrides?.[spec.id])),
    ...(extensions?.extraObjectives ?? []),
  ];
  const providedSideJobIds = new Set((extensions?.sideJobs ?? []).map((sj) => sj.spec.id));
  const defaultSideJobs: CampaignSideJobRuntimeDef[] = base.sideJobs
    .filter((sj) => !providedSideJobIds.has(sj.id))
    .map((spec) => ({
      spec,
      targetProgress: 1,
      reward: {
        id: spec.rewardId,
        summary: spec.rewardSummary,
        sideJobId: spec.id,
      },
      allowReacceptAfterAbandon: true,
    }));
  return {
    id: base.id,
    title: base.title,
    commandId: base.commandId,
    difficulty: extensions?.difficulty,
    playerTeam: extensions?.playerTeam,
    objectives,
    discoveries: extensions?.discoveries,
    holds: extensions?.holds,
    timers: extensions?.timers,
    sideJobs: [...defaultSideJobs, ...(extensions?.sideJobs ?? [])],
    rewards: extensions?.rewards,
    checkpoints: extensions?.checkpoints ?? base.checkpoints,
    triggers: extensions?.triggers,
    victoryRules: extensions?.victoryRules,
    defeatRules: extensions?.defeatRules,
    difficultyProfiles: extensions?.difficultyProfiles,
    endingRules: extensions?.endingRules ?? { replaceSkirmishEndings: true },
    initialState: extensions?.initialState,
  };
}

export function createRuntimeScenarioFromMission(
  mission: CampaignMissionDef,
  extensions?: CampaignMissionRuntimeExtensions
): CampaignScenarioRuntimeDef {
  return resolveRuntimeDefsFromSpec(
    {
      id: mission.id,
      title: mission.title,
      commandId: mission.commandId,
      objectives: mission.objectives,
      sideJobs: mission.sideJob ? [mission.sideJob] : [],
      checkpoints: mission.retry.checkpoints,
    },
    extensions
  );
}

export function createRuntimeScenarioFromContract(
  contract: CampaignScenarioContract,
  extensions?: CampaignMissionRuntimeExtensions
): CampaignScenarioRuntimeDef {
  return resolveRuntimeDefsFromSpec(
    {
      id: contract.id,
      title: contract.title,
      commandId: contract.commandId,
      objectives: contract.objectives,
      sideJobs: contract.sideJobs,
      checkpoints: contract.retry.checkpoints,
    },
    extensions
  );
}

export class CampaignScenarioEngine {
  readonly definition: CampaignScenarioRuntimeDef;
  readonly difficulty: CampaignDifficultyId;
  readonly difficultyProfile: CampaignDifficultyProfile;
  readonly seed: number;
  readonly playerTeam: number;
  readonly bus: CampaignEventBus;

  private readonly _discoveryDefs: readonly CampaignDiscoveryDef[];
  private readonly _discoveryById: Map<string, CampaignDiscoveryDef>;
  private readonly _holdDefs: readonly CampaignHoldDef[];
  private readonly _holdById: Map<string, CampaignHoldDef>;
  private readonly _timerDefs: readonly CampaignTimerDef[];
  private readonly _timerById: Map<string, CampaignTimerDef>;
  private readonly _sideJobDefs: readonly CampaignSideJobRuntimeDef[];
  private readonly _sideJobById: Map<string, CampaignSideJobRuntimeDef>;
  private readonly _objectiveDefs: readonly CampaignRuntimeObjectiveDef[];
  private readonly _objectiveById: Map<string, CampaignRuntimeObjectiveDef>;
  private readonly _rewardById: Map<string, CampaignRewardDef>;
  private readonly _checkpointById: Map<string, CampaignCheckpointSpec>;
  private readonly _sortedTriggers: readonly IndexedTrigger[];
  private readonly _triggerById: Map<string, IndexedTrigger>;
  private readonly _sortedVictoryRules: readonly IndexedOutcomeRule[];
  private readonly _sortedDefeatRules: readonly IndexedOutcomeRule[];

  private _rngState: number;
  private _attemptNumber: number;
  private _simTick: number;
  private _simMs: number;
  private _sceneMs: number;
  private _briefingPaused: boolean;
  private _briefingPausedMs: number;
  private _briefingPauseCount: number;
  private _briefingPauseStartSimMs: number;
  private _phaseId: string;
  private _outcome: CampaignScenarioOutcome;
  private _outcomeReason: string | null;

  private _discoveryOrder: string[];
  private _discoveries: Map<string, MutableDiscoveryState>;
  private _holds: Map<string, MutableHoldState>;
  private _timers: Map<string, MutableTimerState>;
  private _sideJobs: Map<string, MutableSideJobState>;
  private _objectives: Map<string, MutableObjectiveState>;
  private _triggerFireCounts: Map<string, number>;
  private _committedIrreversibleEventIds: Set<string>;
  private _paidRewardIds: Set<string>;
  private _pendingDepotDeliveries: CampaignDepotDelivery[];
  private _roadState: Record<string, string>;
  private _civilianStates: Record<string, string>;
  private _attachedParcels: Record<string, string | null>;
  private _publicKnowledgeIds: string[];
  private _dialogueLineVersions: Record<string, string>;
  private _flags: Record<string, boolean | string | number>;
  private _counters: Record<string, number>;

  private _checkpoints: Map<string, StoredCheckpointRecord>;
  private _checkpointSimSnapshots: Map<string, Record<string, unknown>>;
  private _checkpointOrder: string[];
  private _latestCheckpointId: string | null;

  private _runtimeEvents: CampaignRuntimeEvent[];
  private _runtimeEventSeq: number;
  private _runtimeListeners: Set<(event: CampaignRuntimeEvent) => void>;
  private _pendingCommands: CampaignCommand[];
  private _activeSim: CampaignSimAdapter | null;
  private _inCommandBatch: boolean;

  constructor(
    input: CampaignScenarioRuntimeDef | CampaignScenarioRuntimeInput,
    options?: CampaignScenarioEngineOptions
  ) {
    const resolvedDef = isRuntimeInput(input) ? input.definition : input;
    const resolvedOpts: CampaignScenarioEngineOptions = isRuntimeInput(input)
      ? { ...options, ...input.options }
      : (options ?? {});

    this.definition = resolvedDef;
    this.difficulty = resolvedOpts.difficulty ?? resolvedDef.difficulty ?? 'standard';
    const baseProfile = DEFAULT_CAMPAIGN_DIFFICULTY_PROFILES[this.difficulty];
    const overrideProfile = resolvedDef.difficultyProfiles?.[this.difficulty];
    this.difficultyProfile = {
      timerScale: overrideProfile?.timerScale ?? baseProfile.timerScale,
      holdScale: overrideProfile?.holdScale ?? baseProfile.holdScale,
      enemyPressureMult: overrideProfile?.enemyPressureMult ?? baseProfile.enemyPressureMult,
    };
    this.seed = normalizeSeed(resolvedOpts.seed);
    this.playerTeam = resolvedOpts.playerTeam ?? resolvedDef.playerTeam ?? 0;
    this.bus = createCampaignEventBus({
      scenarioId: resolvedDef.id,
      commandId: resolvedDef.commandId,
    });

    this._discoveryDefs = resolvedDef.discoveries ?? [];
    this._discoveryById = new Map(this._discoveryDefs.map((d) => [d.id, d]));
    this._holdDefs = resolvedDef.holds ?? [];
    this._holdById = new Map(this._holdDefs.map((h) => [h.id, h]));
    this._timerDefs = resolvedDef.timers ?? [];
    this._timerById = new Map(this._timerDefs.map((t) => [t.id, t]));
    this._sideJobDefs = resolvedDef.sideJobs ?? [];
    this._sideJobById = new Map(this._sideJobDefs.map((sj) => [sj.spec.id, sj]));
    this._objectiveDefs = resolvedDef.objectives;
    this._objectiveById = new Map(this._objectiveDefs.map((o) => [o.id, o]));

    this._rewardById = new Map();
    for (const r of resolvedDef.rewards ?? []) this._rewardById.set(r.id, r);
    for (const sj of this._sideJobDefs) {
      if (sj.reward && !this._rewardById.has(sj.reward.id)) {
        this._rewardById.set(sj.reward.id, sj.reward);
      } else if (!this._rewardById.has(sj.spec.rewardId)) {
        this._rewardById.set(sj.spec.rewardId, {
          id: sj.spec.rewardId,
          summary: sj.spec.rewardSummary,
          sideJobId: sj.spec.id,
        });
      }
    }

    this._checkpointById = new Map((resolvedDef.checkpoints ?? []).map((cp) => [cp.id, cp]));

    const indexedTriggers: IndexedTrigger[] = (resolvedDef.triggers ?? []).map((def, declIndex) => ({
      def,
      declIndex,
      priority: def.priority ?? 0,
    }));
    indexedTriggers.sort(compareIndexedRules);
    this._sortedTriggers = indexedTriggers;
    this._triggerById = new Map(indexedTriggers.map((t) => [t.def.id, t]));

    this._sortedVictoryRules = (resolvedDef.victoryRules ?? [])
      .map((def, declIndex) => ({ def, declIndex, priority: def.priority ?? 0 }))
      .sort(compareIndexedRules);
    this._sortedDefeatRules = (resolvedDef.defeatRules ?? [])
      .map((def, declIndex) => ({ def, declIndex, priority: def.priority ?? 0 }))
      .sort(compareIndexedRules);

    this._rngState = this.seed;
    this._attemptNumber = 1;
    this._simTick = 0;
    this._simMs = 0;
    this._sceneMs = 0;
    this._briefingPaused = false;
    this._briefingPausedMs = 0;
    this._briefingPauseCount = 0;
    this._briefingPauseStartSimMs = 0;
    this._phaseId = 'opening';
    this._outcome = 'running';
    this._outcomeReason = null;

    this._discoveryOrder = [];
    this._discoveries = new Map();
    this._holds = new Map();
    this._timers = new Map();
    this._sideJobs = new Map();
    this._objectives = new Map();
    this._triggerFireCounts = new Map();
    this._committedIrreversibleEventIds = new Set();
    this._paidRewardIds = new Set(resolvedOpts.initialPaidRewardIds ?? []);
    this._pendingDepotDeliveries = [];
    this._roadState = {};
    this._civilianStates = {};
    this._attachedParcels = {};
    this._publicKnowledgeIds = [];
    this._dialogueLineVersions = {};
    this._flags = {};
    this._counters = {};

    this._checkpoints = new Map();
    this._checkpointSimSnapshots = new Map();
    this._checkpointOrder = [];
    this._latestCheckpointId = null;

    this._runtimeEvents = [];
    this._runtimeEventSeq = 0;
    this._runtimeListeners = new Set();
    this._pendingCommands = [];
    this._activeSim = null;
    this._inCommandBatch = false;

    this._resetAttemptState();
  }

  get scenarioId(): string {
    return this.definition.id;
  }

  get simTick(): number {
    return this._simTick;
  }

  get simSec(): number {
    return msToSec(this._simMs);
  }

  get sceneClockSec(): number {
    return msToSec(this._sceneMs);
  }

  get briefingPaused(): boolean {
    return this._briefingPaused;
  }

  get outcome(): CampaignScenarioOutcome {
    return this._outcome;
  }

  get outcomeReason(): string | null {
    return this._outcomeReason;
  }

  get attemptNumber(): number {
    return this._attemptNumber;
  }

  nextRandom(): number {
    const [next, value] = stepMulberry32(this._rngState);
    this._rngState = next;
    return value;
  }

  subscribeRuntimeEvents(listener: (event: CampaignRuntimeEvent) => void): () => void {
    this._runtimeListeners.add(listener);
    return () => {
      this._runtimeListeners.delete(listener);
    };
  }

  getRuntimeEvents(): readonly CampaignRuntimeEvent[] {
    return [...this._runtimeEvents];
  }

  private _timing(): CampaignEventTiming {
    return { simTick: this._simTick, simSec: msToSec(this._simMs) };
  }

  private _emitRuntime<K extends CampaignRuntimeEventKind>(
    kind: K,
    payload: CampaignRuntimeEventPayloadMap[K]
  ): CampaignRuntimeEventEnvelope<K> {
    this._runtimeEventSeq += 1;
    const envelope: CampaignRuntimeEventEnvelope<K> = {
      seq: this._runtimeEventSeq,
      simTick: this._simTick,
      simSec: msToSec(this._simMs),
      sceneClockSec: msToSec(this._sceneMs),
      kind,
      payload,
    };
    const unionEvent = envelope as CampaignRuntimeEvent;
    this._runtimeEvents.push(unionEvent);
    for (const listener of this._runtimeListeners) {
      listener(unionEvent);
    }
    return envelope;
  }

  private _resolveTimerDurationMs(def: CampaignTimerDef): number {
    const explicit = def.difficultyDurationSec?.[this.difficulty];
    if (explicit !== undefined && Number.isFinite(explicit) && explicit > 0) {
      return Math.max(CAMPAIGN_SIM_STEP_MS, secToMs(explicit));
    }
    const mult =
      def.difficultyMultiplier?.[this.difficulty] ??
      (def.useDifficultyTimerScale === false ? 1.0 : this.difficultyProfile.timerScale);
    return Math.max(CAMPAIGN_SIM_STEP_MS, Math.round(def.durationSec * mult * 1000));
  }

  private _resolveHoldTargetMs(def: CampaignHoldDef): number {
    const scale =
      def.difficultyScale?.[this.difficulty] ??
      (def.useDifficultyHoldScale === true ? this.difficultyProfile.holdScale : 1.0);
    return Math.max(CAMPAIGN_SIM_STEP_MS, Math.round(def.durationSec * scale * 1000));
  }

  private _resetAttemptState(): void {
    const init = this.definition.initialState;
    this._rngState = this.seed;
    this._sceneMs = 0;
    this._briefingPaused = false;
    this._briefingPausedMs = 0;
    this._briefingPauseCount = 0;
    this._briefingPauseStartSimMs = this._simMs;
    this._phaseId = init?.phaseId ?? 'opening';
    this._outcome = 'running';
    this._outcomeReason = null;

    this._discoveryOrder = [];
    this._discoveries.clear();
    for (const def of this._discoveryDefs) {
      this._discoveries.set(def.id, {
        id: def.id,
        discovered: false,
        discoveredAtTick: null,
        discoveredAtSceneSec: null,
        orderIndex: null,
        witnessUnitId: null,
        witnessLabel: null,
      });
    }

    this._holds.clear();
    for (const def of this._holdDefs) {
      this._holds.set(def.id, {
        id: def.id,
        status: 'idle',
        progressMs: 0,
        targetMs: this._resolveHoldTargetMs(def),
        friendlyCount: 0,
        hostileCount: 0,
        completionCount: 0,
        revertCount: 0,
        manualPresenceTick: -1,
      });
    }

    this._timers.clear();
    for (const def of this._timerDefs) {
      const durationMs = this._resolveTimerDurationMs(def);
      this._timers.set(def.id, {
        id: def.id,
        status: 'dormant',
        durationMs,
        elapsedMs: 0,
        remainingMs: durationMs,
        startedAtTick: null,
        expiredAtTick: null,
        firedWarningThresholdsSec: [],
        pausedByBriefing: false,
      });
    }

    this._sideJobs.clear();
    for (const def of this._sideJobDefs) {
      this._sideJobs.set(def.spec.id, {
        id: def.spec.id,
        status: 'available',
        assignedUnitId: null,
        progress: 0,
        targetProgress: Math.max(1, def.targetProgress ?? 1),
        acceptCount: 0,
        abandonCount: 0,
        lastAbandonReason: null,
        completionCount: 0,
        rewardPaid: this._paidRewardIds.has(def.spec.rewardId),
      });
    }

    this._objectives.clear();
    for (const def of this._objectiveDefs) {
      const hasPrereqs = Boolean(def.prerequisites && def.prerequisites.length > 0);
      this._objectives.set(def.id, {
        id: def.id,
        priority: def.priority,
        status: hasPrereqs ? 'pending' : 'active',
        progress: 0,
        target: Math.max(1, def.target ?? 1),
        completedAtTick: null,
        failedAtTick: null,
      });
    }

    this._triggerFireCounts.clear();
    this._committedIrreversibleEventIds.clear();
    this._pendingDepotDeliveries = [];
    this._roadState = { ...(init?.roadState ?? {}) };
    this._civilianStates = { ...(init?.civilianStates ?? {}) };
    this._attachedParcels = { ...(init?.attachedParcels ?? {}) };
    this._publicKnowledgeIds = [...(init?.publicKnowledgeIds ?? [])];
    this._dialogueLineVersions = { ...(init?.dialogueLineVersions ?? {}) };
    this._flags = { ...(init?.flags ?? {}) };
    this._counters = { ...(init?.counters ?? {}) };
  }

  // -------------------------------------------------------------------------
  // Competing match-ending suppression & Simulation integration
  // -------------------------------------------------------------------------

  suppressesCompetingEnding(kind: CompetingMatchEndingKind): boolean {
    const rules = this.definition.endingRules;
    const replaceAll = rules?.replaceSkirmishEndings !== false;
    switch (kind) {
      case 'elimination':
        return rules?.suppressElimination ?? replaceAll;
      case 'wonder':
        return rules?.suppressWonderVictory ?? replaceAll;
      case 'relic':
        return rules?.suppressRelicVictory ?? replaceAll;
      case 'resonator':
        return rules?.suppressResonatorVictory ?? replaceAll;
    }
  }

  applySuppressionToMutators(mutators: Record<string, unknown>): void {
    if (this.suppressesCompetingEnding('wonder')) mutators.wonders = false;
    if (this.suppressesCompetingEnding('relic')) mutators.relicVictory = false;
    if (this.suppressesCompetingEnding('resonator')) mutators.sacredVictory = false;
  }

  enforceSuppressionOnSim(sim: CampaignSimAdapter): void {
    this._activeSim = sim;
    this.applySuppressionToMutators(sim.mutators);
    if (this.suppressesCompetingEnding('wonder') && sim.strategy?.wonderVictory?.active) {
      sim.strategy.wonderVictory.active = false;
    }
    if (this.suppressesCompetingEnding('relic') && sim.relics?.ascendance?.active) {
      sim.relics.ascendance.active = false;
    }
    if (this.suppressesCompetingEnding('resonator') && sim.worldMechanics?.sacredVictory?.active) {
      sim.worldMechanics.sacredVictory.active = false;
    }
  }

  applyOutcomeToSimulation(sim: CampaignSimAdapter): boolean {
    if (this._outcome === 'running') return false;
    sim.gameOver = true;
    const reason = this._outcomeReason ?? (this._outcome === 'victory' ? 'campaign_victory' : 'campaign_defeat');
    sim.victoryReason = reason;
    const lt = sim.localTeam ?? this.playerTeam;
    const teamCount = sim.teams.length || 2;
    if (this._outcome === 'victory') {
      const winTeam = this.playerTeam;
      const winObj = sim.teams[winTeam];
      sim.winningTeam = winTeam;
      sim.winningAlliance = winObj?.allianceTeam ?? winTeam + 1;
      sim.winner =
        lt >= 0 && (sim.isAllyTeam ? sim.isAllyTeam(lt, winTeam) : lt === winTeam)
          ? lt
          : teamCount === 2
            ? winTeam
            : sim.winningAlliance;
    } else {
      const hostile = sim.teams.find(
        (t) =>
          t && !t.isWaveDirector && (sim.isAllyTeam ? !sim.isAllyTeam(this.playerTeam, t.id) : t.id !== this.playerTeam)
      );
      if (hostile) {
        sim.winningTeam = hostile.id;
        sim.winningAlliance = hostile.allianceTeam ?? hostile.id + 1;
        sim.winner = teamCount === 2 ? hostile.id : sim.winningAlliance;
      } else {
        sim.winningTeam = -1;
        sim.winningAlliance = -1;
        sim.winner = -1;
      }
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Public control actions (usable directly or via deterministic command log)
  // -------------------------------------------------------------------------

  setBriefingPaused(paused: boolean, reason = 'briefing'): void {
    const next = Boolean(paused);
    if (next === this._briefingPaused) return;
    this._briefingPaused = next;
    if (next) {
      this._briefingPauseCount += 1;
      this._briefingPauseStartSimMs = this._simMs;
      for (const def of this._timerDefs) {
        const timer = this._timers.get(def.id);
        if (timer && timer.status === 'running') {
          timer.status = 'paused';
          timer.pausedByBriefing = true;
        }
      }
      this._emitRuntime('briefing.paused', { reason });
    } else {
      const pausedDurationMs = Math.max(0, this._simMs - this._briefingPauseStartSimMs);
      for (const def of this._timerDefs) {
        const timer = this._timers.get(def.id);
        if (timer && timer.status === 'paused' && timer.pausedByBriefing) {
          timer.status = 'running';
          timer.pausedByBriefing = false;
        }
      }
      this._emitRuntime('briefing.resumed', { pausedDurationMs, reason });
    }
  }

  private _maybeConverge(): void {
    if (!this._inCommandBatch) {
      this._convergeAndResolve(this._activeSim);
    }
  }

  private _clearSimOutcome(sim: CampaignSimAdapter | null | undefined): void {
    if (!sim) return;
    sim.gameOver = false;
    sim.winner = null;
    sim.winningTeam = null;
    sim.winningAlliance = null;
    sim.victoryReason = null;
  }

  private _applyGrantToTeam(
    team: CampaignSimAdapter['teams'][number],
    credits: number,
    alloy: number
  ): { readonly remCredits: number; readonly remAlloy: number } {
    let remCredits = credits;
    let remAlloy = alloy;
    if (remCredits > 0) {
      const cap = typeof team.storageCap === 'number' && team.storageCap > 0 ? team.storageCap : Infinity;
      const immediate = Math.min(remCredits, Math.max(0, cap - team.credits));
      team.credits += immediate;
      remCredits -= immediate;
    }
    if (remAlloy > 0) {
      const curAlloy = team.alloy ?? 0;
      const cap =
        typeof team.alloyStorageCap === 'number' && team.alloyStorageCap > 0 ? team.alloyStorageCap : Infinity;
      const immediate = Math.min(remAlloy, Math.max(0, cap - curAlloy));
      team.alloy = curAlloy + immediate;
      remAlloy -= immediate;
    }
    return { remCredits, remAlloy };
  }

  recordDiscovery(
    discoveryId: string,
    witness?: {
      readonly witnessUnitId?: number;
      readonly witnessLabel?: string;
      readonly stealthRevealed?: boolean;
    }
  ): boolean {
    const changed = this._recordDiscoveryInternal(discoveryId, witness);
    if (changed) this._maybeConverge();
    return changed;
  }

  readArchive(archiveId: string, title: string, coord?: SurveyGridCoord): boolean {
    const knowledgeKey = `archive:${archiveId}`;
    if (this._publicKnowledgeIds.includes(knowledgeKey)) return false;
    this._publicKnowledgeIds.push(knowledgeKey);
    this.bus.publish('discovery.archive_read', { archiveId, title, ...(coord ? { coord } : {}) }, this._timing());
    return true;
  }

  setHoldPresence(holdId: string, friendlyCount: number, hostileCount = 0): boolean {
    const hold = this._holds.get(holdId);
    if (!hold) return false;
    hold.friendlyCount = Math.max(0, Math.floor(friendlyCount));
    hold.hostileCount = Math.max(0, Math.floor(hostileCount));
    hold.manualPresenceTick = this._simTick;
    return true;
  }

  startTimer(timerId: string, triggerId: string | null = null): boolean {
    const started = this._startTimerInternal(timerId, triggerId);
    if (started) this._maybeConverge();
    return started;
  }

  cancelTimer(timerId: string, reason = 'cancelled'): boolean {
    const timer = this._timers.get(timerId);
    if (!timer || timer.status === 'expired' || timer.status === 'completed' || timer.status === 'cancelled') {
      return false;
    }
    timer.status = 'cancelled';
    timer.pausedByBriefing = false;
    this._emitRuntime('timer.cancelled', { timerId, reason });
    this._maybeConverge();
    return true;
  }

  fireTrigger(triggerId: string): boolean {
    const entry = this._triggerById.get(triggerId);
    if (!entry) return false;
    const fired = this._fireTriggerInternal(entry);
    if (fired) this._maybeConverge();
    return fired;
  }

  acceptSideJob(sideJobId: string, unitId?: number): boolean {
    const def = this._sideJobById.get(sideJobId);
    const state = this._sideJobs.get(sideJobId);
    if (!def || !state || state.status !== 'available') return false;
    state.status = 'active';
    state.assignedUnitId = unitId ?? null;
    state.acceptCount += 1;
    if (unitId !== undefined && def.parcelId) {
      this._attachedParcels[`unit_${unitId}`] = def.parcelId;
    }
    this.bus.publish(
      'side_job.accepted',
      {
        sideJobId,
        ...(unitId !== undefined ? { unitId } : {}),
        acceptCoord: def.spec.acceptCoord,
      },
      this._timing()
    );
    if (def.startTimerIdOnAccept) {
      this._startTimerInternal(def.startTimerIdOnAccept, `side_job.accepted:${sideJobId}`);
    }
    this._maybeConverge();
    return true;
  }

  progressSideJob(
    sideJobId: string,
    stepId: string,
    summary: string,
    delta = 1
  ): { readonly completed: boolean; readonly paidNow: boolean } {
    const def = this._sideJobById.get(sideJobId);
    const state = this._sideJobs.get(sideJobId);
    if (!def || !state || state.status !== 'active') {
      return { completed: false, paidNow: false };
    }
    const stepDelta = Math.max(1, Math.floor(delta));
    state.progress = Math.min(state.targetProgress, state.progress + stepDelta);
    this.bus.publish('side_job.progressed', { sideJobId, stepId, summary }, this._timing());
    if (state.progress < state.targetProgress) {
      this._maybeConverge();
      return { completed: false, paidNow: false };
    }
    return this._completeSideJobInternal(def, state);
  }

  private _releaseSideJobUnit(def: CampaignSideJobRuntimeDef, state: MutableSideJobState): void {
    if (state.assignedUnitId !== null && def.parcelId) {
      const holderKey = `unit_${state.assignedUnitId}`;
      if (this._attachedParcels[holderKey] === def.parcelId) {
        this._attachedParcels[holderKey] = null;
      }
    }
    state.assignedUnitId = null;
  }

  private _runCompletionHooks(triggerId?: string, checkpointId?: string): void {
    if (triggerId) {
      const trig = this._triggerById.get(triggerId);
      if (trig) this._fireTriggerInternal(trig);
    }
    if (checkpointId) {
      this.requestCheckpoint(checkpointId);
    }
  }

  abandonSideJob(sideJobId: string, reason: CampaignSideJobAbandonReason): boolean {
    const def = this._sideJobById.get(sideJobId);
    const state = this._sideJobs.get(sideJobId);
    if (!def || !state || state.status !== 'active') return false;
    this._releaseSideJobUnit(def, state);
    state.abandonCount += 1;
    state.lastAbandonReason = reason;
    state.status = def.allowReacceptAfterAbandon === false ? 'abandoned' : 'available';
    this.bus.publish('side_job.abandoned', { sideJobId, reason }, this._timing());
    this._maybeConverge();
    return true;
  }

  abandonSideJobsForUnit(unitId: number, reason: CampaignSideJobAbandonReason = 'move_order'): number {
    let count = 0;
    for (const def of this._sideJobDefs) {
      const state = this._sideJobs.get(def.spec.id);
      if (state && state.status === 'active' && state.assignedUnitId === unitId) {
        if (this.abandonSideJob(def.spec.id, reason)) count += 1;
      }
    }
    return count;
  }

  grantOneTimeReward(
    rewardId: string,
    source = 'direct'
  ): { readonly granted: boolean; readonly alreadyPaid: boolean; readonly rewardId: string } {
    if (this._paidRewardIds.has(rewardId)) {
      this._emitRuntime('reward.blocked_duplicate', { rewardId, source });
      return { granted: false, alreadyPaid: true, rewardId };
    }
    const def = this._rewardById.get(rewardId);
    this._paidRewardIds.add(rewardId);
    for (const sj of this._sideJobDefs) {
      if (sj.spec.rewardId === rewardId) {
        const sjState = this._sideJobs.get(sj.spec.id);
        if (sjState) sjState.rewardPaid = true;
      }
    }
    if (def?.storyFlags) {
      for (const [k, v] of Object.entries(def.storyFlags)) {
        this._flags[k] = v;
      }
    }
    if (def?.sideJobId) {
      this.bus.publish(
        'reward.side_job_paid',
        {
          sideJobId: def.sideJobId,
          rewardId,
          rewardSummary: def.summary,
          oneTimePaid: true,
        },
        this._timing()
      );
    }
    const credits = Math.max(0, def?.credits ?? 0);
    const alloy = Math.max(0, def?.alloy ?? 0);
    if (credits > 0 || alloy > 0 || def?.prepaidStructure) {
      const heldAtDepotOverflow = this._deliverFieldGrant(rewardId, credits, alloy);
      this.bus.publish(
        'reward.field_grant_delivered',
        {
          grantId: rewardId,
          credits,
          alloy,
          heldAtDepotOverflow,
          ...(def?.prepaidStructure ? { prepaidStructure: def.prepaidStructure } : {}),
        },
        this._timing()
      );
    }
    return { granted: true, alreadyPaid: false, rewardId };
  }

  requestCheckpoint(checkpointId: string, sim?: CampaignSimAdapter | null): CampaignCheckpointSnapshot | null {
    const spec: CampaignCheckpointSpec = this._checkpointById.get(checkpointId) ?? {
      id: checkpointId,
      label: checkpointId,
      beforeIrreversibleEventId: `${this.definition.id}:irreversible:${checkpointId}`,
      preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
      preventDuplicateFavorPayout: true,
    };

    if (this._committedIrreversibleEventIds.has(spec.beforeIrreversibleEventId)) {
      this._emitRuntime('checkpoint.requested', {
        checkpointId: spec.id,
        beforeIrreversibleEventId: spec.beforeIrreversibleEventId,
        preservedFields: spec.preservedFields,
        accepted: false,
        reason: 'irreversible_event_already_committed',
      });
      return null;
    }

    const remainingWindowsSec: Record<string, number> = {};
    for (const def of this._timerDefs) {
      const timer = this._timers.get(def.id);
      if (timer && (timer.status === 'running' || timer.status === 'paused')) {
        remainingWindowsSec[def.id] = msToSec(timer.remainingMs);
      }
    }

    const snapshot: CampaignCheckpointSnapshot = {
      schemaVersion: CAMPAIGN_SCENARIO_SCHEMA_VERSION,
      checkpointId: spec.id,
      scenarioId: this.definition.id,
      savedAtTick: this._simTick,
      savedAtSimSec: msToSec(this._simMs),
      roadState: { ...this._roadState },
      civilianStates: { ...this._civilianStates },
      attachedParcels: { ...this._attachedParcels },
      publicKnowledgeIds: [...this._publicKnowledgeIds],
      remainingWindowsSec,
      dialogueLineVersions: { ...this._dialogueLineVersions },
      paidFavorIds: [...this._paidRewardIds].sort(),
    };

    if (!this._checkpoints.has(spec.id)) {
      this._checkpointOrder.push(spec.id);
    }
    this._latestCheckpointId = spec.id;
    const captureSim = sim ?? this._activeSim;
    if (captureSim?.serializeState) {
      this._checkpointSimSnapshots.set(spec.id, captureSim.serializeState());
    }
    this._checkpoints.set(spec.id, {
      snapshot,
      runtimeState: this.serializeState(),
    });

    this._emitRuntime('checkpoint.requested', {
      checkpointId: spec.id,
      beforeIrreversibleEventId: spec.beforeIrreversibleEventId,
      preservedFields: spec.preservedFields,
      accepted: true,
    });
    this.bus.publish(
      'checkpoint.saved',
      {
        checkpointId: spec.id,
        beforeIrreversibleEventId: spec.beforeIrreversibleEventId,
        preservedFields: spec.preservedFields,
        paidFavorCount: this._paidRewardIds.size,
      },
      this._timing()
    );
    return snapshot;
  }

  commitIrreversibleEvent(eventId: string): boolean {
    if (this._committedIrreversibleEventIds.has(eventId)) return false;
    this._committedIrreversibleEventIds.add(eventId);
    return true;
  }

  retryFromCheckpoint(checkpointId?: string, sim?: CampaignSimAdapter | null): boolean {
    const targetId = checkpointId ?? this._latestCheckpointId;
    if (!targetId) return false;
    const record = this._checkpoints.get(targetId);
    if (!record) return false;

    const preservedPaid = new Set<string>([...this._paidRewardIds, ...record.snapshot.paidFavorIds]);
    const nextAttempt = this._attemptNumber + 1;
    const monotonicTick = this._simTick;
    const monotonicMs = this._simMs;
    const existingCheckpoints = new Map(this._checkpoints);
    const existingSimSnapshots = new Map(this._checkpointSimSnapshots);
    const existingOrder = [...this._checkpointOrder];
    const targetSim = sim ?? this._activeSim;

    const savedSimSnap = existingSimSnapshots.get(targetId);
    if (savedSimSnap && targetSim?.restoreState) {
      targetSim.restoreState(savedSimSnap);
    }

    this.restoreState(record.runtimeState);

    this._attemptNumber = nextAttempt;
    this._simTick = monotonicTick;
    this._simMs = monotonicMs;
    this._outcome = 'running';
    this._outcomeReason = null;
    this._checkpoints = existingCheckpoints;
    this._checkpointSimSnapshots = existingSimSnapshots;
    this._checkpointOrder = existingOrder;
    this._latestCheckpointId = targetId;
    this._paidRewardIds = preservedPaid;
    for (const def of this._sideJobDefs) {
      const sj = this._sideJobs.get(def.spec.id);
      if (sj) sj.rewardPaid = this._paidRewardIds.has(def.spec.rewardId);
    }

    this._clearSimOutcome(targetSim);

    this.bus.publish(
      'retry.restored_checkpoint',
      {
        checkpointId: targetId,
        attemptNumber: this._attemptNumber,
        duplicatePayoutsBlocked: [...this._paidRewardIds].sort(),
      },
      this._timing()
    );
    return true;
  }

  cleanRestart(options?: { readonly clearPaidRewards?: boolean }, sim?: CampaignSimAdapter | null): void {
    this._attemptNumber += 1;
    if (options?.clearPaidRewards) {
      this._paidRewardIds.clear();
    }
    this._checkpoints.clear();
    this._checkpointSimSnapshots.clear();
    this._checkpointOrder = [];
    this._latestCheckpointId = null;
    this._resetAttemptState();

    this._clearSimOutcome(sim ?? this._activeSim);

    this.bus.publish(
      'retry.clean_restart',
      {
        attemptNumber: this._attemptNumber,
        clearedCheckpoints: true,
      },
      this._timing()
    );
  }

  // Read a single public actor reference without constructing a full snapshot on every draw.
  getFlag(flag: string): boolean | string | number | undefined {
    return this._flags[flag];
  }

  setFlag(flag: string, value: boolean | string | number): void {
    this._flags[flag] = value;
  }

  setCounter(counter: string, value: number, mode: 'set' | 'add' = 'set'): void {
    const prev = this._counters[counter] ?? 0;
    this._counters[counter] = mode === 'add' ? prev + value : value;
  }

  setRoadState(roadId: string, state: string): void {
    this._roadState[roadId] = state;
  }

  setCivilianState(civilianId: string, state: string): void {
    this._civilianStates[civilianId] = state;
  }

  setAttachedParcel(holderId: string, parcelId: string | null): void {
    this._attachedParcels[holderId] = parcelId;
  }

  enqueueCommand(command: CampaignCommand): void {
    this._pendingCommands.push(command);
  }

  applyCommand(command: CampaignCommand): void {
    switch (command.kind) {
      case 'briefing.pause':
        this.setBriefingPaused(command.payload.paused, command.payload.reason);
        break;
      case 'discovery.witness':
        this._recordDiscoveryInternal(command.payload.discoveryId, command.payload);
        break;
      case 'discovery.archive':
        this.readArchive(command.payload.archiveId, command.payload.title, command.payload.coord);
        break;
      case 'hold.presence':
        this.setHoldPresence(command.payload.holdId, command.payload.friendlyCount, command.payload.hostileCount ?? 0);
        break;
      case 'timer.start':
        this._startTimerInternal(command.payload.timerId, 'command:timer.start');
        break;
      case 'timer.cancel': {
        const timer = this._timers.get(command.payload.timerId);
        if (timer && timer.status !== 'expired' && timer.status !== 'completed' && timer.status !== 'cancelled') {
          timer.status = 'cancelled';
          timer.pausedByBriefing = false;
          this._emitRuntime('timer.cancelled', {
            timerId: command.payload.timerId,
            reason: command.payload.reason ?? 'cancelled',
          });
        }
        break;
      }
      case 'trigger.fire': {
        const entry = this._triggerById.get(command.payload.triggerId);
        if (entry) this._fireTriggerInternal(entry);
        break;
      }
      case 'side_job.accept':
        this.acceptSideJob(command.payload.sideJobId, command.payload.unitId);
        break;
      case 'side_job.progress':
        this.progressSideJob(
          command.payload.sideJobId,
          command.payload.stepId,
          command.payload.summary,
          command.payload.delta ?? 1
        );
        break;
      case 'side_job.abandon':
        this.abandonSideJob(command.payload.sideJobId, command.payload.reason);
        break;
      case 'side_job.abandon_unit':
        this.abandonSideJobsForUnit(command.payload.unitId, command.payload.reason);
        break;
      case 'reward.grant':
        this.grantOneTimeReward(command.payload.rewardId, 'command:reward.grant');
        break;
      case 'checkpoint.request':
        this.requestCheckpoint(command.payload.checkpointId);
        break;
      case 'retry.checkpoint':
        this.retryFromCheckpoint(command.payload.checkpointId);
        break;
      case 'retry.clean_restart':
        this.cleanRestart({ clearPaidRewards: command.payload.clearPaidRewards });
        break;
      case 'state.flag':
        this._flags[command.payload.flag] = command.payload.value;
        break;
      case 'state.counter':
        this.setCounter(command.payload.counter, command.payload.value, command.payload.mode ?? 'set');
        break;
      case 'state.parcel':
        this._attachedParcels[command.payload.holderId] = command.payload.parcelId;
        break;
      case 'state.road':
        this._roadState[command.payload.roadId] = command.payload.state;
        break;
      case 'state.civilian':
        this._civilianStates[command.payload.civilianId] = command.payload.state;
        break;
      case 'irreversible.commit':
        this.commitIrreversibleEvent(command.payload.eventId);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Deterministic 20 Hz tick advancement
  // -------------------------------------------------------------------------

  evaluateTickZero(commands?: readonly CampaignCommand[]): void {
    const due = this._collectCommandsForTick(0, commands);
    this._inCommandBatch = true;
    try {
      for (const cmd of due) {
        this.applyCommand(cmd);
      }
    } finally {
      this._inCommandBatch = false;
    }
    this._convergeAndResolve(this._activeSim);
  }

  step(dt = CAMPAIGN_SIM_DT, commandsForTick?: readonly CampaignCommand[]): void {
    this._stepCore(dt, null, false, commandsForTick);
  }

  stepFromSimulation(sim: CampaignSimAdapter, dt = CAMPAIGN_SIM_DT, cutawayLocked = false): void {
    this._activeSim = sim;
    this._stepCore(dt, sim, cutawayLocked);
  }

  private _collectCommandsForTick(tick: number, extra?: readonly CampaignCommand[]): CampaignCommand[] {
    const due: CampaignCommand[] = [];
    if (this._pendingCommands.length > 0) {
      const remaining: CampaignCommand[] = [];
      for (const cmd of this._pendingCommands) {
        if (cmd.simTick <= tick) due.push(cmd);
        else remaining.push(cmd);
      }
      this._pendingCommands = remaining;
    }
    if (extra && extra.length > 0) {
      for (const cmd of extra) due.push(cmd);
    }
    return due.length > 1 ? sortCampaignCommands(due) : due;
  }

  private _stepCore(
    dt: number,
    sim: CampaignSimAdapter | null,
    cutawayLocked: boolean,
    commandsForTick?: readonly CampaignCommand[]
  ): void {
    const stepMs = dtToStepMs(dt);
    const nextTick = this._simTick + 1;
    const due = this._collectCommandsForTick(nextTick, commandsForTick);

    if (this._outcome !== 'running') {
      const hasRetryOrPause = due.some(
        (c) => c.kind === 'retry.checkpoint' || c.kind === 'retry.clean_restart' || c.kind === 'briefing.pause'
      );
      if (!hasRetryOrPause) return;
    }

    this._simTick = nextTick;
    this._simMs += stepMs;

    this._inCommandBatch = true;
    try {
      for (const cmd of due) {
        if (
          this._outcome !== 'running' &&
          cmd.kind !== 'retry.checkpoint' &&
          cmd.kind !== 'retry.clean_restart' &&
          cmd.kind !== 'briefing.pause'
        ) {
          continue;
        }
        this.applyCommand(cmd);
      }
    } finally {
      this._inCommandBatch = false;
    }

    if (this._outcome !== 'running') return;

    const effectivePaused = this._briefingPaused || cutawayLocked;

    // Phase 1: Simulation world sampling & depot overflow release
    if (sim && !effectivePaused) {
      this._releasePendingDepotDeliveries(sim);
      this._sampleSimulationWorld(sim);
    }

    // Phase 2: Clocks, holds, and staged timers (frozen during briefing/cutaway pause)
    if (effectivePaused) {
      this._briefingPausedMs += stepMs;
    } else {
      this._sceneMs += stepMs;
      this._stepHolds(stepMs, sim);
      this._stepTimers(stepMs);
    }

    // Phase 3 & 4: Converge rules & resolve victory/defeat
    this._convergeAndResolve(sim);
  }

  private _sampleSimulationWorld(sim: CampaignSimAdapter): void {
    const isAlly = (team: number): boolean =>
      sim.isAllyTeam ? sim.isAllyTeam(this.playerTeam, team) : team === this.playerTeam;
    const fog = sim.getTeamFog?.(this.playerTeam) ?? sim.fog ?? null;

    // Poll discovery zones in deterministic declaration order
    for (const def of this._discoveryDefs) {
      const st = this._discoveries.get(def.id);
      if (!st || st.discovered || !def.worldZone) continue;
      const zone = def.worldZone;
      if (zone.witnessMode === 'vision') {
        if (fog?.isWorldVisible?.(zone.x, zone.z)) {
          this._recordDiscoveryInternal(def.id, { witnessLabel: 'Allied Optics' });
        }
        continue;
      }
      let witness: CampaignSimUnitView | null = null;
      for (const u of sim.units) {
        if (!isAlly(u.team) || !isUnitEligibleForZone(u, zone)) continue;
        if (!witness || u.id < witness.id) witness = u;
      }
      if (witness) {
        this._recordDiscoveryInternal(def.id, { witnessUnitId: witness.id, witnessLabel: witness.type });
      }
    }

    // Poll hold zones in deterministic declaration order
    for (const def of this._holdDefs) {
      const hold = this._holds.get(def.id);
      if (!hold || !def.worldZone || hold.manualPresenceTick === this._simTick) continue;
      let friendly = 0;
      let hostile = 0;
      for (const u of sim.units) {
        if (!isUnitEligibleForZone(u, def.worldZone)) continue;
        if (isAlly(u.team)) friendly += 1;
        else hostile += 1;
      }
      hold.friendlyCount = friendly;
      hold.hostileCount = hostile;
    }
  }

  private _stepHolds(stepMs: number, sim: CampaignSimAdapter | null): void {
    for (const def of this._holdDefs) {
      const hold = this._holds.get(def.id);
      if (!hold) continue;
      if (hold.status === 'completed' && !def.revertAfterCompletion) continue;
      if (def.enabledWhen && !this._evaluateCondition(def.enabledWhen, sim)) continue;

      const minFriendly = Math.max(1, def.minFriendlyUnits ?? 1);
      const isContested = hold.hostileCount > 0;
      const isHeld = !isContested && hold.friendlyCount >= minFriendly;
      const prevStatus = hold.status;

      if (isHeld) {
        if (prevStatus === 'idle') {
          this._emitRuntime('hold.started', { holdId: def.id, coord: def.coord });
        } else if (prevStatus === 'paused' || prevStatus === 'contested' || prevStatus === 'reverted') {
          this._emitRuntime('hold.resumed', {
            holdId: def.id,
            progressMs: hold.progressMs,
            targetMs: hold.targetMs,
          });
        }
        hold.progressMs = Math.min(hold.targetMs, hold.progressMs + stepMs);
        if (hold.progressMs >= hold.targetMs) {
          if (prevStatus !== 'completed') {
            hold.status = 'completed';
            hold.completionCount += 1;
            this._emitRuntime('hold.completed', {
              holdId: def.id,
              coord: def.coord,
              completionCount: hold.completionCount,
            });
            if (def.objectiveId) this._syncHoldObjective(def.objectiveId, hold, true);
            this._runCompletionHooks(def.onCompleteTriggerId, def.requestCheckpointOnCompleteId);
          }
        } else {
          hold.status = 'holding';
          if (def.objectiveId) this._syncHoldObjective(def.objectiveId, hold, false);
        }
        continue;
      }

      const behavior = isContested ? (def.onContested ?? 'decay') : (def.onVacated ?? 'pause');
      const decayRate = Math.max(0.05, def.decayRatePerSec ?? 1.0);
      const prevProgress = hold.progressMs;
      let nextProgress = prevProgress;

      if (behavior === 'reset') {
        nextProgress = 0;
      } else if (behavior === 'decay') {
        nextProgress = Math.max(0, prevProgress - Math.round(stepMs * decayRate));
      }
      hold.progressMs = nextProgress;

      const droppedFromCompleted =
        prevStatus === 'completed' && Boolean(def.revertAfterCompletion) && nextProgress < hold.targetMs;
      const droppedProgress =
        (behavior === 'reset' && prevProgress > 0) || (behavior === 'decay' && prevProgress > 0 && nextProgress === 0);

      if (droppedFromCompleted || droppedProgress) {
        hold.status = 'reverted';
        hold.revertCount += 1;
        this._emitRuntime('hold.reverted', {
          holdId: def.id,
          previousStatus: prevStatus,
          progressMs: hold.progressMs,
          revertCount: hold.revertCount,
        });
        if (def.objectiveId) this._syncHoldObjective(def.objectiveId, hold, false);
      } else if (isContested) {
        if (prevStatus !== 'contested') {
          this._emitRuntime('hold.contested', {
            holdId: def.id,
            progressMs: hold.progressMs,
            hostileCount: hold.hostileCount,
          });
        }
        hold.status = 'contested';
        if (def.objectiveId) this._syncHoldObjective(def.objectiveId, hold, false);
      } else if (hold.progressMs > 0) {
        if (prevStatus !== 'paused') {
          this._emitRuntime('hold.paused', {
            holdId: def.id,
            progressMs: hold.progressMs,
            targetMs: hold.targetMs,
          });
        }
        hold.status = 'paused';
      } else {
        hold.status = 'idle';
      }
    }
  }

  private _syncHoldObjective(objectiveId: string, hold: MutableHoldState, completed: boolean): void {
    const obj = this._objectives.get(objectiveId);
    if (!obj || obj.status === 'failed' || obj.status === 'superseded') return;
    obj.progress = Math.round((hold.progressMs / Math.max(1, hold.targetMs)) * obj.target * 100) / 100;
    if (completed && obj.status !== 'completed') {
      obj.status = 'completed';
      obj.progress = obj.target;
      obj.completedAtTick = this._simTick;
      this.bus.publish(
        'completion.objective_updated',
        { objectiveId, status: 'completed', progress: obj.target, target: obj.target },
        this._timing()
      );
    } else if (!completed && obj.status === 'completed') {
      obj.status = 'active';
      obj.completedAtTick = null;
      this.bus.publish(
        'completion.objective_updated',
        { objectiveId, status: 'active', progress: obj.progress, target: obj.target },
        this._timing()
      );
    }
  }

  private _stepTimers(stepMs: number): void {
    for (const def of this._timerDefs) {
      const timer = this._timers.get(def.id);
      if (!timer || timer.status !== 'running') continue;

      timer.elapsedMs += stepMs;
      timer.remainingMs = Math.max(0, timer.durationMs - timer.elapsedMs);

      if (def.warningThresholdsSec && def.warningThresholdsSec.length > 0 && timer.remainingMs > 0) {
        const thresholds = [...def.warningThresholdsSec].sort((a, b) => b - a);
        for (const thresholdSec of thresholds) {
          const thresholdMs = secToMs(thresholdSec);
          if (timer.remainingMs <= thresholdMs && !timer.firedWarningThresholdsSec.includes(thresholdSec)) {
            timer.firedWarningThresholdsSec.push(thresholdSec);
            this._emitRuntime('timer.warning', {
              timerId: def.id,
              thresholdSec,
              remainingMs: timer.remainingMs,
            });
          }
        }
      }

      if (timer.remainingMs <= 0) {
        timer.status = 'expired';
        timer.expiredAtTick = this._simTick;
        this._emitRuntime('timer.expired', {
          timerId: def.id,
          defeatOnExpire: Boolean(def.defeatOnExpire),
        });
        if (def.onExpireTriggerId) {
          const trig = this._triggerById.get(def.onExpireTriggerId);
          if (trig) this._fireTriggerInternal(trig);
        }
      }
    }
  }

  private _convergeAndResolve(sim: CampaignSimAdapter | null): void {
    if (this._outcome !== 'running') return;

    for (let pass = 0; pass < MAX_RULE_PASSES_PER_TICK; pass++) {
      let changed = false;

      // 1. Timers startWhen / stopWhen in declaration order
      for (const def of this._timerDefs) {
        const timer = this._timers.get(def.id);
        if (!timer) continue;
        if (timer.status === 'dormant' && def.startWhen && this._evaluateCondition(def.startWhen, sim)) {
          if (this._startTimerInternal(def.id, 'condition:startWhen')) changed = true;
        } else if (
          (timer.status === 'running' || timer.status === 'paused') &&
          def.stopWhen &&
          this._evaluateCondition(def.stopWhen, sim)
        ) {
          timer.status = 'completed';
          timer.pausedByBriefing = false;
          this._emitRuntime('timer.completed', { timerId: def.id, remainingMs: timer.remainingMs });
          changed = true;
        }
      }

      // 2. Scripted triggers in deterministic priority -> declaration order -> id order
      for (const entry of this._sortedTriggers) {
        if (!entry.def.when) continue;
        if (entry.def.difficulties && !entry.def.difficulties.includes(this.difficulty)) continue;
        const firedCount = this._triggerFireCounts.get(entry.def.id) ?? 0;
        if (entry.def.once !== false && firedCount > 0) continue;
        if (this._evaluateCondition(entry.def.when, sim)) {
          if (this._fireTriggerInternal(entry)) changed = true;
        }
      }

      // 3. Objectives in declaration order
      for (const def of this._objectiveDefs) {
        const obj = this._objectives.get(def.id);
        if (!obj) continue;
        if (def.counterKey !== undefined) {
          obj.progress = this._counters[def.counterKey] ?? 0;
        }
        if (obj.status === 'pending') {
          const prereqsMet = (def.prerequisites ?? []).every(
            (pid) => this._objectives.get(pid)?.status === 'completed'
          );
          if (prereqsMet) {
            obj.status = 'active';
            this.bus.publish(
              'completion.objective_updated',
              { objectiveId: def.id, status: 'active', progress: obj.progress, target: obj.target },
              this._timing()
            );
            changed = true;
          }
        }
        if (obj.status === 'active') {
          if (def.failWhen && this._evaluateCondition(def.failWhen, sim)) {
            if (this._setObjectiveStatusInternal(def, obj, 'failed')) changed = true;
          } else if (
            (def.completeWhen && this._evaluateCondition(def.completeWhen, sim)) ||
            (def.holdId && this._holds.get(def.holdId)?.status === 'completed')
          ) {
            if (this._setObjectiveStatusInternal(def, obj, 'completed')) changed = true;
          }
        }
      }

      if (!changed) break;
    }

    this._resolveOutcome(sim);
  }

  private _resolveOutcome(sim: CampaignSimAdapter | null): void {
    if (this._outcome !== 'running') return;

    let victoryReason: string | null = null;
    if (this._sortedVictoryRules.length > 0) {
      for (const rule of this._sortedVictoryRules) {
        if (this._evaluateCondition(rule.def.when, sim)) {
          victoryReason = rule.def.reason;
          break;
        }
      }
    } else {
      const primaries = this._objectiveDefs.filter((o) => o.priority === 'primary');
      if (primaries.length > 0 && primaries.every((o) => this._objectives.get(o.id)?.status === 'completed')) {
        victoryReason = 'campaign_victory';
      }
    }

    let defeatReason: string | null = null;
    for (const rule of this._sortedDefeatRules) {
      if (this._evaluateCondition(rule.def.when, sim)) {
        defeatReason = rule.def.reason;
        break;
      }
    }
    if (!defeatReason) {
      for (const def of this._timerDefs) {
        const timer = this._timers.get(def.id);
        if (def.defeatOnExpire && timer?.status === 'expired') {
          defeatReason = def.expireDefeatReason ?? `timer_expired:${def.id}`;
          break;
        }
      }
    }
    if (!defeatReason) {
      for (const def of this._objectiveDefs) {
        const obj = this._objectives.get(def.id);
        const causesDefeat = def.failMissionOnFail ?? def.priority === 'primary';
        if (causesDefeat && obj?.status === 'failed') {
          defeatReason = def.failDefeatReason ?? `objective_failed:${def.id}`;
          break;
        }
      }
    }

    if (!victoryReason && !defeatReason) return;

    const simultaneousContest = Boolean(victoryReason && defeatReason);
    const tieBreak: CampaignOutcomeTieBreak = this.definition.endingRules?.simultaneousTieBreak ?? 'victory_wins';
    const finalOutcome: 'victory' | 'defeat' = simultaneousContest
      ? tieBreak === 'defeat_wins'
        ? 'defeat'
        : 'victory'
      : victoryReason
        ? 'victory'
        : 'defeat';
    const finalReason =
      finalOutcome === 'victory' ? (victoryReason ?? 'campaign_victory') : (defeatReason ?? 'campaign_defeat');

    this._outcome = finalOutcome;
    this._outcomeReason = finalReason;

    this._emitRuntime('outcome.resolved', {
      outcome: finalOutcome,
      reason: finalReason,
      simultaneousContest,
      tieBreakApplied: simultaneousContest ? tieBreak : null,
    });
    this.bus.publish(
      'completion.mission_finished',
      {
        missionId: this.definition.id,
        outcome: finalOutcome,
        difficulty: this.difficulty,
        reason: finalReason,
      },
      this._timing()
    );
  }

  // -------------------------------------------------------------------------
  // Internal transition helpers
  // -------------------------------------------------------------------------

  private _recordDiscoveryInternal(
    discoveryId: string,
    witness?: {
      readonly witnessUnitId?: number;
      readonly witnessLabel?: string;
      readonly stealthRevealed?: boolean;
    }
  ): boolean {
    const def = this._discoveryById.get(discoveryId);
    const state = this._discoveries.get(discoveryId);
    if (!def || !state || state.discovered) return false;
    if (def.stealthTarget && !witness?.stealthRevealed) return false;

    const orderIndex = this._discoveryOrder.length + 1;
    state.discovered = true;
    state.discoveredAtTick = this._simTick;
    state.discoveredAtSceneSec = msToSec(this._sceneMs);
    state.orderIndex = orderIndex;
    state.witnessUnitId = witness?.witnessUnitId ?? null;
    state.witnessLabel = witness?.witnessLabel ?? 'Search Party';
    this._discoveryOrder.push(discoveryId);

    const knowledgeId = def.knowledgeId ?? `discovery:${discoveryId}`;
    if (!this._publicKnowledgeIds.includes(knowledgeId)) {
      this._publicKnowledgeIds.push(knowledgeId);
    }

    let dialogueVersion: string | null = null;
    if (def.dialogueKey) {
      dialogueVersion = def.defaultLineVersion ?? 'discovered';
      if (def.lineVersionWhenPresent) {
        for (const [otherId, variant] of Object.entries(def.lineVersionWhenPresent)) {
          if (this._discoveries.get(otherId)?.discovered) {
            dialogueVersion = variant;
            break;
          }
        }
      }
      this._dialogueLineVersions[def.dialogueKey] = dialogueVersion;
    }

    this.bus.publish(
      'discovery.witnessed',
      {
        discoveryId,
        coord: def.coord,
        ...(witness?.witnessUnitId !== undefined ? { witnessUnitId: witness.witnessUnitId } : {}),
        witnessLabel: state.witnessLabel,
        summary: def.summary,
        ...(witness?.stealthRevealed !== undefined ? { stealthRevealed: witness.stealthRevealed } : {}),
      },
      this._timing()
    );
    this._emitRuntime('discovery.recorded', {
      discoveryId,
      coord: def.coord,
      orderIndex,
      witnessUnitId: state.witnessUnitId,
      dialogueVersion,
    });

    if (def.onDiscoverTriggerId) {
      const trig = this._triggerById.get(def.onDiscoverTriggerId);
      if (trig) this._fireTriggerInternal(trig);
    }
    if (def.requestCheckpointId) {
      this.requestCheckpoint(def.requestCheckpointId);
    }
    return true;
  }

  private _startTimerInternal(timerId: string, triggerId: string | null): boolean {
    const timer = this._timers.get(timerId);
    if (!timer || timer.status !== 'dormant') return false;
    timer.startedAtTick = this._simTick;
    if (this._briefingPaused) {
      timer.status = 'paused';
      timer.pausedByBriefing = true;
    } else {
      timer.status = 'running';
      timer.pausedByBriefing = false;
    }
    this._emitRuntime('timer.started', {
      timerId,
      durationMs: timer.durationMs,
      triggerId,
    });
    return true;
  }

  private _completeSideJobInternal(
    def: CampaignSideJobRuntimeDef,
    state: MutableSideJobState
  ): { readonly completed: boolean; readonly paidNow: boolean } {
    state.status = 'completed';
    state.completionCount += 1;
    this._releaseSideJobUnit(def, state);

    if (def.onCompleteRouteChange) {
      const rc = def.onCompleteRouteChange;
      this._roadState[rc.routeId] = rc.state;
      this.bus.publish('scripted.route_changed', rc, this._timing());
    }

    const rewardId = def.spec.rewardId;
    const alreadyPaid = this._paidRewardIds.has(rewardId);
    this.bus.publish(
      'side_job.completed',
      {
        sideJobId: def.spec.id,
        rewardId,
        rewardAlreadyPaid: alreadyPaid,
      },
      this._timing()
    );

    const rewardResult = this.grantOneTimeReward(rewardId, `side_job:${def.spec.id}`);
    state.rewardPaid = true;

    if (def.onCompleteTriggerId) {
      const trig = this._triggerById.get(def.onCompleteTriggerId);
      if (trig) this._fireTriggerInternal(trig);
    }
    this._maybeConverge();
    return { completed: true, paidNow: rewardResult.granted };
  }

  private _deliverFieldGrant(grantId: string, credits: number, alloy: number): boolean {
    const team = this._activeSim?.teams?.[this.playerTeam];
    if (!team) return false;
    const { remCredits, remAlloy } = this._applyGrantToTeam(team, credits, alloy);
    if (remCredits > 0 || remAlloy > 0) {
      this._pendingDepotDeliveries.push({ grantId, remainingCredits: remCredits, remainingAlloy: remAlloy });
      return true;
    }
    return false;
  }

  private _releasePendingDepotDeliveries(sim: CampaignSimAdapter): void {
    if (this._pendingDepotDeliveries.length === 0) return;
    const team = sim.teams[this.playerTeam];
    if (!team) return;

    const stillPending: CampaignDepotDelivery[] = [];
    for (const delivery of this._pendingDepotDeliveries) {
      const { remCredits, remAlloy } = this._applyGrantToTeam(team, delivery.remainingCredits, delivery.remainingAlloy);
      if (remCredits > 0 || remAlloy > 0) {
        stillPending.push({ grantId: delivery.grantId, remainingCredits: remCredits, remainingAlloy: remAlloy });
      }
    }
    this._pendingDepotDeliveries = stillPending;
  }

  private _fireTriggerInternal(entry: IndexedTrigger): boolean {
    const def = entry.def;
    if (def.difficulties && !def.difficulties.includes(this.difficulty)) return false;
    const prevCount = this._triggerFireCounts.get(def.id) ?? 0;
    if (def.once !== false && prevCount > 0) return false;

    const nextCount = prevCount + 1;
    this._triggerFireCounts.set(def.id, nextCount);
    this._emitRuntime('trigger.fired', {
      triggerId: def.id,
      priority: entry.priority,
      fireCount: nextCount,
    });

    // Start any staged timer bound to this named startTriggerId (in timer declaration order)
    for (const timerDef of this._timerDefs) {
      if (timerDef.startTriggerId === def.id) {
        this._startTimerInternal(timerDef.id, def.id);
      }
    }

    for (const action of def.actions) {
      this._executeTriggerAction(action, def.id);
    }
    return true;
  }

  private _executeTriggerAction(action: CampaignTriggerAction, sourceTriggerId: string): void {
    switch (action.kind) {
      case 'start_timer':
        this._startTimerInternal(action.timerId, sourceTriggerId);
        break;
      case 'cancel_timer': {
        const timer = this._timers.get(action.timerId);
        if (timer && timer.status !== 'expired' && timer.status !== 'completed' && timer.status !== 'cancelled') {
          timer.status = 'cancelled';
          timer.pausedByBriefing = false;
          this._emitRuntime('timer.cancelled', {
            timerId: action.timerId,
            reason: action.reason ?? sourceTriggerId,
          });
        }
        break;
      }
      case 'set_flag':
        this._flags[action.flag] = action.value;
        break;
      case 'increment_counter':
        this._counters[action.counter] = (this._counters[action.counter] ?? 0) + action.delta;
        break;
      case 'set_counter':
        this._counters[action.counter] = action.value;
        break;
      case 'set_phase': {
        const previousPhaseId = this._phaseId;
        this._phaseId = action.phaseId;
        this.bus.publish(
          'scripted.phase_changed',
          { phaseId: action.phaseId, previousPhaseId, reason: action.reason },
          this._timing()
        );
        break;
      }
      case 'change_route':
        this._roadState[action.routeId] = action.state;
        this.bus.publish(
          'scripted.route_changed',
          { routeId: action.routeId, coords: action.coords, state: action.state, reason: action.reason },
          this._timing()
        );
        break;
      case 'set_hazard':
        this.bus.publish(
          'scripted.hazard_triggered',
          { hazardId: action.hazardId, coord: action.coord, active: action.active, summary: action.summary },
          this._timing()
        );
        break;
      case 'set_civilian_state':
        this._civilianStates[action.civilianId] = action.state;
        break;
      case 'set_dialogue_line':
        this._dialogueLineVersions[action.key] = action.version;
        break;
      case 'issue_order':
        this.bus.publish(
          'order.issued',
          {
            orderId: action.orderId,
            ...(action.objectiveId ? { objectiveId: action.objectiveId } : {}),
            issuer: action.issuer,
            summary: action.summary,
            ...(action.coord ? { coord: action.coord } : {}),
          },
          this._timing()
        );
        break;
      case 'grant_reward':
        this.grantOneTimeReward(action.rewardId, `trigger:${sourceTriggerId}`);
        break;
      case 'request_checkpoint':
        this.requestCheckpoint(action.checkpointId);
        break;
      case 'commit_irreversible':
        this.commitIrreversibleEvent(action.eventId);
        break;
      case 'complete_objective': {
        const def = this._objectiveById.get(action.objectiveId);
        const obj = this._objectives.get(action.objectiveId);
        if (def && obj) this._setObjectiveStatusInternal(def, obj, 'completed');
        break;
      }
      case 'fail_objective': {
        const def = this._objectiveById.get(action.objectiveId);
        const obj = this._objectives.get(action.objectiveId);
        if (def && obj) this._setObjectiveStatusInternal(def, obj, 'failed');
        break;
      }
      case 'supersede_objective': {
        const def = this._objectiveById.get(action.objectiveId);
        const obj = this._objectives.get(action.objectiveId);
        if (def && obj) this._setObjectiveStatusInternal(def, obj, 'superseded');
        break;
      }
      case 'fire_trigger': {
        const next = this._triggerById.get(action.triggerId);
        if (next) this._fireTriggerInternal(next);
        break;
      }
    }
  }

  private _setObjectiveStatusInternal(
    def: CampaignRuntimeObjectiveDef,
    obj: MutableObjectiveState,
    status: 'completed' | 'failed' | 'superseded'
  ): boolean {
    if (obj.status === status) return false;
    obj.status = status;
    if (status === 'completed') {
      obj.progress = obj.target;
      obj.completedAtTick = this._simTick;
    } else if (status === 'failed') {
      obj.failedAtTick = this._simTick;
    }
    this.bus.publish(
      'completion.objective_updated',
      { objectiveId: def.id, status, progress: obj.progress, target: obj.target },
      this._timing()
    );
    if (status === 'completed') {
      this._runCompletionHooks(def.onCompleteTriggerId, def.requestCheckpointOnCompleteId);
      for (const cp of this.definition.checkpoints ?? []) {
        if (cp.triggerObjectiveId === def.id && !this._checkpoints.has(cp.id)) {
          this.requestCheckpoint(cp.id);
        }
      }
    }
    return true;
  }

  private _evaluateCondition(cond: CampaignCondition, sim: CampaignSimAdapter | null): boolean {
    switch (cond.kind) {
      case 'discovery':
        return Boolean(this._discoveries.get(cond.discoveryId)?.discovered);
      case 'discoveries_any': {
        const min = Math.max(1, cond.minCount ?? 1);
        let count = 0;
        for (const id of cond.discoveryIds) {
          if (this._discoveries.get(id)?.discovered) count += 1;
        }
        return count >= min;
      }
      case 'discoveries_all':
        return cond.discoveryIds.every((id) => Boolean(this._discoveries.get(id)?.discovered));
      case 'discovery_tag_count': {
        let count = 0;
        for (const def of this._discoveryDefs) {
          if (def.tags?.includes(cond.tag) && this._discoveries.get(def.id)?.discovered) {
            count += 1;
          }
        }
        return count >= cond.minCount;
      }
      case 'hold_completed':
        return this._holds.get(cond.holdId)?.status === 'completed';
      case 'hold_active': {
        const status = this._holds.get(cond.holdId)?.status;
        return status === 'holding' || status === 'completed';
      }
      case 'objective_status':
        return this._objectives.get(cond.objectiveId)?.status === cond.status;
      case 'timer_status':
        return this._timers.get(cond.timerId)?.status === cond.status;
      case 'trigger_fired':
        return (this._triggerFireCounts.get(cond.triggerId) ?? 0) > 0;
      case 'side_job_status':
        return this._sideJobs.get(cond.sideJobId)?.status === cond.status;
      case 'flag_equals':
        return this._flags[cond.flag] === cond.value;
      case 'counter_at_least':
        return (this._counters[cond.counter] ?? 0) >= cond.min;
      case 'counter_at_most':
        return (this._counters[cond.counter] ?? 0) <= cond.max;
      case 'sim_team_units_at_most':
        return sim ? this._countSimTeamUnits(sim, cond.team, cond.unitTypes) <= cond.max : false;
      case 'sim_team_units_at_least':
        return sim ? this._countSimTeamUnits(sim, cond.team, cond.unitTypes) >= cond.min : false;
      case 'sim_team_has_building':
        return sim ? this._simTeamHasBuilding(sim, cond.team, cond.buildingType, cond.completeOnly !== false) : false;
      case 'all':
        return cond.conditions.every((c) => this._evaluateCondition(c, sim));
      case 'any':
        return cond.conditions.some((c) => this._evaluateCondition(c, sim));
      case 'not':
        return !this._evaluateCondition(cond.condition, sim);
    }
  }

  private _countSimTeamUnits(sim: CampaignSimAdapter, team: number, unitTypes?: readonly string[]): number {
    let count = 0;
    for (const u of sim.units) {
      if (!u || u.isDecoy || u.hp <= 0 || u.team !== team) continue;
      if (unitTypes && unitTypes.length > 0 && !unitTypes.includes(u.type)) continue;
      count += 1;
    }
    return count;
  }

  private _simTeamHasBuilding(
    sim: CampaignSimAdapter,
    team: number,
    buildingType: string,
    completeOnly: boolean
  ): boolean {
    for (const b of sim.buildings) {
      if (!b || b.hp <= 0 || b.team !== team || b.type !== buildingType) continue;
      if (completeOnly && (b.buildProgress ?? 1) < 1) continue;
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // State queries, serialization, restoration, and deterministic hashing
  // -------------------------------------------------------------------------

  getState(): CampaignRuntimeStateSnapshot {
    return this.serializeState();
  }

  serializeState(): CampaignRuntimeStateSnapshot {
    const discoveries: Record<string, CampaignDiscoveryState> = {};
    for (const def of this._discoveryDefs) {
      const s = this._discoveries.get(def.id);
      if (s) discoveries[def.id] = { ...s };
    }

    const holds: Record<string, CampaignHoldState> = {};
    for (const def of this._holdDefs) {
      const h = this._holds.get(def.id);
      if (h) {
        holds[def.id] = {
          id: h.id,
          status: h.status,
          progressMs: h.progressMs,
          targetMs: h.targetMs,
          progressRatio: Math.round((h.progressMs / Math.max(1, h.targetMs)) * 10000) / 10000,
          friendlyCount: h.friendlyCount,
          hostileCount: h.hostileCount,
          completionCount: h.completionCount,
          revertCount: h.revertCount,
        };
      }
    }

    const timers: Record<string, CampaignTimerState> = {};
    for (const def of this._timerDefs) {
      const t = this._timers.get(def.id);
      if (t) {
        timers[def.id] = {
          id: t.id,
          status: t.status,
          durationMs: t.durationMs,
          elapsedMs: t.elapsedMs,
          remainingMs: t.remainingMs,
          remainingSec: msToSec(t.remainingMs),
          startedAtTick: t.startedAtTick,
          expiredAtTick: t.expiredAtTick,
          firedWarningThresholdsSec: [...t.firedWarningThresholdsSec],
        };
      }
    }

    const sideJobs: Record<string, CampaignSideJobState> = {};
    for (const def of this._sideJobDefs) {
      const sj = this._sideJobs.get(def.spec.id);
      if (sj) sideJobs[def.spec.id] = { ...sj };
    }

    const objectives: Record<string, CampaignObjectiveState> = {};
    for (const def of this._objectiveDefs) {
      const obj = this._objectives.get(def.id);
      if (obj) objectives[def.id] = { ...obj };
    }

    const triggerFireCounts: Record<string, number> = {};
    for (const entry of this._sortedTriggers) {
      const count = this._triggerFireCounts.get(entry.def.id) ?? 0;
      if (count > 0) triggerFireCounts[entry.def.id] = count;
    }

    const checkpoints: CampaignCheckpointSnapshot[] = [];
    for (const id of this._checkpointOrder) {
      const rec = this._checkpoints.get(id);
      if (rec) checkpoints.push({ ...rec.snapshot });
    }

    return {
      schemaVersion: CAMPAIGN_RUNTIME_SCHEMA_VERSION,
      scenarioId: this.definition.id,
      commandId: this.definition.commandId,
      difficulty: this.difficulty,
      seed: this.seed,
      rngState: this._rngState,
      attemptNumber: this._attemptNumber,
      simTick: this._simTick,
      simMs: this._simMs,
      sceneMs: this._sceneMs,
      briefingPaused: this._briefingPaused,
      briefingPausedMs: this._briefingPausedMs,
      briefingPauseCount: this._briefingPauseCount,
      phaseId: this._phaseId,
      outcome: this._outcome,
      outcomeReason: this._outcomeReason,
      discoveryOrder: [...this._discoveryOrder],
      discoveries,
      holds,
      timers,
      sideJobs,
      objectives,
      triggerFireCounts,
      committedIrreversibleEventIds: [...this._committedIrreversibleEventIds].sort(),
      paidRewardIds: [...this._paidRewardIds].sort(),
      pendingDepotDeliveries: this._pendingDepotDeliveries.map((d) => ({ ...d })),
      roadState: { ...this._roadState },
      civilianStates: { ...this._civilianStates },
      attachedParcels: { ...this._attachedParcels },
      publicKnowledgeIds: [...this._publicKnowledgeIds],
      dialogueLineVersions: { ...this._dialogueLineVersions },
      flags: { ...this._flags },
      counters: { ...this._counters },
      latestCheckpointId: this._latestCheckpointId,
      checkpoints,
    };
  }

  restoreState(snapshot: CampaignRuntimeStateSnapshot): boolean {
    if (!snapshot || snapshot.schemaVersion !== CAMPAIGN_RUNTIME_SCHEMA_VERSION) return false;
    if (snapshot.scenarioId !== this.definition.id) return false;

    this._rngState = snapshot.rngState >>> 0;
    this._attemptNumber = Math.max(1, snapshot.attemptNumber);
    this._simTick = Math.max(0, snapshot.simTick);
    this._simMs = Math.max(0, snapshot.simMs);
    this._sceneMs = Math.max(0, snapshot.sceneMs);
    this._briefingPaused = Boolean(snapshot.briefingPaused);
    this._briefingPausedMs = Math.max(0, snapshot.briefingPausedMs);
    this._briefingPauseCount = Math.max(0, snapshot.briefingPauseCount);
    this._briefingPauseStartSimMs = this._simMs;
    this._phaseId = snapshot.phaseId;
    this._outcome = snapshot.outcome;
    this._outcomeReason = snapshot.outcomeReason;

    this._discoveryOrder = [...snapshot.discoveryOrder];
    for (const def of this._discoveryDefs) {
      const saved = snapshot.discoveries[def.id];
      const cur = this._discoveries.get(def.id);
      if (saved && cur) Object.assign(cur, saved);
    }

    for (const def of this._holdDefs) {
      const saved = snapshot.holds[def.id];
      const cur = this._holds.get(def.id);
      if (saved && cur) {
        cur.status = saved.status;
        cur.progressMs = saved.progressMs;
        cur.targetMs = saved.targetMs;
        cur.friendlyCount = saved.friendlyCount;
        cur.hostileCount = saved.hostileCount;
        cur.completionCount = saved.completionCount;
        cur.revertCount = saved.revertCount;
        cur.manualPresenceTick = -1;
      }
    }

    for (const def of this._timerDefs) {
      const saved = snapshot.timers[def.id];
      const cur = this._timers.get(def.id);
      if (saved && cur) {
        cur.status = saved.status;
        cur.durationMs = saved.durationMs;
        cur.elapsedMs = saved.elapsedMs;
        cur.remainingMs = saved.remainingMs;
        cur.startedAtTick = saved.startedAtTick;
        cur.expiredAtTick = saved.expiredAtTick;
        cur.firedWarningThresholdsSec = [...saved.firedWarningThresholdsSec];
        cur.pausedByBriefing = this._briefingPaused && saved.status === 'paused';
      }
    }

    for (const def of this._sideJobDefs) {
      const saved = snapshot.sideJobs[def.spec.id];
      const cur = this._sideJobs.get(def.spec.id);
      if (saved && cur) Object.assign(cur, saved);
    }

    for (const def of this._objectiveDefs) {
      const saved = snapshot.objectives[def.id];
      const cur = this._objectives.get(def.id);
      if (saved && cur) Object.assign(cur, saved);
    }

    this._triggerFireCounts.clear();
    for (const [id, count] of Object.entries(snapshot.triggerFireCounts)) {
      if (count > 0) this._triggerFireCounts.set(id, count);
    }

    this._committedIrreversibleEventIds = new Set(snapshot.committedIrreversibleEventIds);
    this._paidRewardIds = new Set(snapshot.paidRewardIds);
    this._pendingDepotDeliveries = snapshot.pendingDepotDeliveries.map((d) => ({ ...d }));
    this._roadState = { ...snapshot.roadState };
    this._civilianStates = { ...snapshot.civilianStates };
    this._attachedParcels = { ...snapshot.attachedParcels };
    this._publicKnowledgeIds = [...snapshot.publicKnowledgeIds];
    this._dialogueLineVersions = { ...snapshot.dialogueLineVersions };
    this._flags = { ...snapshot.flags };
    this._counters = { ...snapshot.counters };
    this._latestCheckpointId = snapshot.latestCheckpointId;
    return true;
  }

  computeStateHash(): string {
    return computeCanonicalHash(this.serializeState());
  }
}
