/**
 * Deterministic Campaign Checkpoint Bundles, Save/Net State Round-Trip Helpers,
 * Last-Viable vs. Fresh-Restart Resolver, and Non-Destructive Corruption Recovery (#334).
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, i18n, RNG, or wall-clock calls.
 */

import { captureCampaignTerrain, type CampaignTerrain } from './deadWeight/terrain.js';
import { applyWarRoster } from './deadWeight/roster.js';
import { operationFor } from './deadWeight/book.js';
import { FIELD_REVISION, warScenario } from './deadWeight/scenario.js';
import { SAVE_VERSION } from '../sim/saveVersion.js';
import {
  CAMPAIGN_ENDING_ID,
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  type CampaignChapterPlans,
  type CampaignCheckpointSnapshot,
  type CampaignCheckpointSpec,
  type CampaignCommandId,
  type CampaignMissionIndex,
} from './types.js';
import { createCampaignEventBus, type CampaignEventBus, type CampaignEventLog } from './events.js';
import { LEGACY_FREIGHT_CARDS } from './legacyFreightCards.js';
import { dedupeStrings, isCampaignCommandId, isCampaignMissionIndex } from './profiles.js';
import type { CampaignKnowledgeWorld } from './knowledgeGate.js';
import {
  attachCampaignChapterRoster,
  clearCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
  getCampaignChapterRoster,
  resolveCampaignChapterRoster,
  type CampaignChapterRosterPolicy,
} from './chapterRoster.js';
import {
  CAMPAIGN_RUNTIME_SCHEMA_VERSION,
  type CampaignDiscoveryDef,
  type CampaignHoldDef,
  type CampaignRuntimeEvent,
  type CampaignRuntimeObjectiveDef,
  type CampaignRuntimeStateSnapshot,
  type CampaignScenarioRuntimeDef,
  type CampaignScriptedTriggerDef,
  type CampaignSideJobAbandonReason,
  type CampaignSideJobRuntimeDef,
  type CampaignSimAdapter,
  type CampaignTimerDef,
} from './runtime/types.js';
import { CampaignScenarioEngine, canonicalJsonStringify, computeCanonicalHash } from './runtime/scenarioEngine.js';

export const CAMPAIGN_CHECKPOINT_BUNDLE_FORMAT = 'malfuture-campaign-checkpoint' as const;
export const CAMPAIGN_CHECKPOINT_BUNDLE_VERSION = 1 as const;
export const CAMPAIGN_CHECKPOINT_STORE_FORMAT = 'malfuture-campaign-checkpoint-store' as const;
export const CAMPAIGN_CHECKPOINT_STORE_VERSION = 1 as const;
export const CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID = `${CAMPAIGN_ENDING_ID}:docked` as const;

export const CAMPAIGN_NET_COMMAND_LIST = Object.freeze([
  'campaign_field_order',
  'campaign_accept_side_job',
  'campaign_abandon_side_job',
  'campaign_retry_checkpoint',
  'campaign_restart_mission',
  'campaign_set_briefing_pause',
  'campaign_select_lift_choice',
] as const);

export type CampaignNetCommandName = (typeof CAMPAIGN_NET_COMMAND_LIST)[number];

export const CAMPAIGN_NET_COMMANDS: ReadonlySet<string> = new Set<string>(CAMPAIGN_NET_COMMAND_LIST);

const SAFE_CAMPAIGN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,95}$/;
const SAFE_BRIEFING_REASON_RE = /^[A-Za-z0-9][A-Za-z0-9 :_.-]{0,47}$/;
const VALID_SIDE_JOB_ABANDON_REASONS: ReadonlySet<CampaignSideJobAbandonReason> = new Set([
  'move_order',
  'returned_to_bay',
  'cancelled',
]);

export const ALL_VALID_CAMPAIGN_LIFT_OPTION_IDS: ReadonlySet<string> = new Set(
  Object.values(LEGACY_FREIGHT_CARDS).flatMap((road) => road.options.map((opt) => opt.id))
);

export function isSafeCampaignIdentifier(raw: unknown, maxLen = 96): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= maxLen && SAFE_CAMPAIGN_ID_RE.test(trimmed);
}

export function sanitizeCampaignBriefingReason(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return 'briefing';
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 48 || !SAFE_BRIEFING_REASON_RE.test(cleaned)) return null;
  return cleaned;
}

export function findCampaignLiftOption(
  commandId: CampaignCommandId,
  optionId: string
): { readonly roadName: string; readonly optionId: string; readonly label: string } | null {
  const road = LEGACY_FREIGHT_CARDS[commandId];
  if (!road) return null;
  const found = road.options.find((opt) => opt.id === optionId);
  if (!found) return null;
  return { roadName: road.roadName, optionId: found.id, label: found.label };
}

export function sanitizeCampaignCommandPayload(
  cmd: CampaignNetCommandName,
  raw: Record<string, unknown>
): { readonly ok: true; readonly payload: Record<string, unknown> } | { readonly ok: false; readonly reason: string } {
  switch (cmd) {
    case 'campaign_field_order': {
      const { order } = raw;
      if (
        typeof order !== 'string' ||
        !/^[a-z][a-z0-9-]{0,30}$/.test(order) ||
        order === 'constructor' ||
        order === 'prototype'
      ) {
        return { ok: false, reason: 'REJECTED' };
      }
      return { ok: true, payload: { order } };
    }
    case 'campaign_accept_side_job': {
      const rawId = raw.sideJobId;
      if (!isSafeCampaignIdentifier(rawId)) {
        return { ok: false, reason: 'UNKNOWN_TYPE' };
      }
      const sideJobId = rawId.trim();
      if (raw.unitId !== undefined && raw.unitId !== null) {
        if (typeof raw.unitId !== 'number' || !Number.isSafeInteger(raw.unitId) || raw.unitId < 0) {
          return { ok: false, reason: 'NOT_YOUR_UNIT' };
        }
        return { ok: true, payload: { sideJobId, unitId: raw.unitId } };
      }
      return { ok: true, payload: { sideJobId } };
    }
    case 'campaign_abandon_side_job': {
      const rawId = raw.sideJobId;
      if (!isSafeCampaignIdentifier(rawId)) {
        return { ok: false, reason: 'UNKNOWN_TYPE' };
      }
      const rawReason = raw.reason;
      let reason: CampaignSideJobAbandonReason = 'cancelled';
      if (rawReason !== undefined && rawReason !== null) {
        if (
          typeof rawReason !== 'string' ||
          !VALID_SIDE_JOB_ABANDON_REASONS.has(rawReason as CampaignSideJobAbandonReason)
        ) {
          return { ok: false, reason: 'REJECTED' };
        }
        reason = rawReason as CampaignSideJobAbandonReason;
      }
      return { ok: true, payload: { sideJobId: rawId.trim(), reason } };
    }
    case 'campaign_retry_checkpoint': {
      if (raw.checkpointId !== undefined && raw.checkpointId !== null && raw.checkpointId !== '') {
        if (!isSafeCampaignIdentifier(raw.checkpointId)) {
          return { ok: false, reason: 'REJECTED' };
        }
        return { ok: true, payload: { checkpointId: raw.checkpointId.trim() } };
      }
      return { ok: true, payload: {} };
    }
    case 'campaign_restart_mission': {
      // Never accept client flags such as clearPaidRewards over the wire.
      return { ok: true, payload: {} };
    }
    case 'campaign_set_briefing_pause': {
      if (typeof raw.paused !== 'boolean') {
        return { ok: false, reason: 'REJECTED' };
      }
      const reason = sanitizeCampaignBriefingReason(raw.reason);
      if (!reason) {
        return { ok: false, reason: 'REJECTED' };
      }
      return { ok: true, payload: { paused: raw.paused, reason } };
    }
    case 'campaign_select_lift_choice': {
      const rawOption = raw.optionId;
      if (typeof rawOption !== 'string') {
        return { ok: false, reason: 'UNKNOWN_TYPE' };
      }
      const optionId = rawOption.trim();
      if (!ALL_VALID_CAMPAIGN_LIFT_OPTION_IDS.has(optionId)) {
        return { ok: false, reason: 'UNKNOWN_TYPE' };
      }
      if (raw.commit !== undefined && typeof raw.commit !== 'boolean') {
        return { ok: false, reason: 'REJECTED' };
      }
      return {
        ok: true,
        payload: raw.commit !== undefined ? { optionId, commit: raw.commit } : { optionId },
      };
    }
  }
}

// ============================================================================
// Serialized Campaign Simulation Attachments (Save, Net Snapshot, Replay Hash)
// ============================================================================

export interface SerializedCampaignRuntimeCheckpointEntry {
  readonly snapshot: CampaignCheckpointSnapshot;
  readonly runtimeState: CampaignRuntimeStateSnapshot;
}

export interface SerializedCampaignChapterRoster {
  readonly key: string;
  readonly commandId: CampaignCommandId;
  readonly missionIndex: CampaignMissionIndex;
  readonly team?: number;
  readonly detachmentOnly: boolean;
  readonly plans: CampaignChapterPlans;
}

export interface SerializedCampaignSimState {
  readonly terrain?: CampaignTerrain;
  readonly schemaVersion: 1;
  readonly runtime?: CampaignRuntimeStateSnapshot;
  readonly runtimeCheckpoints?: readonly SerializedCampaignRuntimeCheckpointEntry[];
  readonly briefingPauseStartSimMs?: number;
  readonly eventLog?: CampaignEventLog;
  readonly runtimeEvents?: readonly CampaignRuntimeEvent[];
  readonly knowledge?: CampaignKnowledgeWorld;
  readonly chapterRoster?: SerializedCampaignChapterRoster;
}

export interface CampaignCheckpointSimLike {
  map?: unknown;
  tick?: number;
  time?: number;
  localTeam?: number;
  playerTeam?: number;
  gameOver?: boolean;
  winner?: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  victoryReason?: string | null;
  mutators?: Record<string, unknown>;
  teams?: Array<{
    id?: number;
    defeated?: boolean;
    surrendered?: boolean;
    credits?: number;
    alloy?: number;
    [key: string]: unknown;
  }>;
  units?: unknown[];
  buildings?: unknown[];
  campaignRuntime?:
    | CampaignScenarioEngine
    | {
        readonly scenarioId: string;
        readonly difficulty?: string;
        readonly briefingPaused?: boolean;
        readonly outcome?: 'running' | 'victory' | 'defeat';
        computeStateHash?: () => string;
        serializeState?: () => CampaignRuntimeStateSnapshot;
        restoreState?: (snap: CampaignRuntimeStateSnapshot) => boolean;
        getState?: () => unknown;
        enforceSuppressionOnSim?: (sim: CampaignSimAdapter) => void;
        bus?: CampaignEventBus;
        getRuntimeEvents?: () => readonly CampaignRuntimeEvent[];
        [key: string]: unknown;
      }
    | null;
  campaignKnowledge?: CampaignKnowledgeWorld | null;
  serializeState?: () => Record<string, unknown>;
  restoreState?: (snap: Record<string, unknown>) => boolean;
  [key: string]: unknown;
}

interface InternalEngineFields {
  _checkpoints?: Map<
    string,
    { readonly snapshot: CampaignCheckpointSnapshot; readonly runtimeState: CampaignRuntimeStateSnapshot }
  >;
  _checkpointOrder?: string[];
  _latestCheckpointId?: string | null;
  _briefingPauseStartSimMs?: number;
  _paidRewardIds?: Set<string>;
  _sideJobs?: Map<string, { rewardPaid: boolean }>;
  _attemptNumber?: number;
  _runtimeEvents?: CampaignRuntimeEvent[];
  _runtimeEventSeq?: number;
  _outcome?: 'running' | 'victory' | 'defeat';
  _outcomeReason?: string | null;
  bus?: CampaignEventBus;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createHydratedCampaignEventBus(savedLog: CampaignEventLog): CampaignEventBus {
  const priorEvents = savedLog.events.map((ev) => deepCloneJson(ev));
  const inner = createCampaignEventBus({
    scenarioId: savedLog.scenarioId,
    commandId: savedLog.commandId,
    initialSeq: savedLog.lastSeq,
  });
  return {
    scenarioId: inner.scenarioId,
    commandId: inner.commandId,
    publish: inner.publish,
    subscribe: inner.subscribe,
    subscribeCategory: inner.subscribeCategory,
    subscribeKind: inner.subscribeKind,
    getSeq: inner.getSeq,
    getHistory: () => [...priorEvents, ...inner.getHistory()],
    exportLog: () => ({
      schemaVersion: savedLog.schemaVersion,
      scenarioId: inner.scenarioId,
      commandId: inner.commandId,
      lastSeq: inner.getSeq(),
      events: [...priorEvents, ...inner.getHistory()],
    }),
  };
}

function extractInternalCheckpoints(
  engine: CampaignScenarioEngine
): readonly SerializedCampaignRuntimeCheckpointEntry[] {
  const internal = engine as unknown as InternalEngineFields;
  const order = Array.isArray(internal._checkpointOrder) ? internal._checkpointOrder : [];
  const map = internal._checkpoints instanceof Map ? internal._checkpoints : null;
  if (!map || order.length === 0) return [];
  const entries: SerializedCampaignRuntimeCheckpointEntry[] = [];
  for (let i = 0; i < order.length; i++) {
    const rec = map.get(order[i]);
    if (!rec) continue;
    entries.push({
      snapshot: deepCloneJson(rec.snapshot),
      runtimeState: deepCloneJson(rec.runtimeState),
    });
  }
  return entries;
}

function applyInternalCheckpoints(
  engine: CampaignScenarioEngine,
  snapshot: CampaignRuntimeStateSnapshot,
  entries: readonly SerializedCampaignRuntimeCheckpointEntry[] | undefined
): void {
  const internal = engine as unknown as InternalEngineFields;
  const nextMap = new Map<
    string,
    { readonly snapshot: CampaignCheckpointSnapshot; readonly runtimeState: CampaignRuntimeStateSnapshot }
  >();
  const nextOrder: string[] = [];

  if (Array.isArray(entries) && entries.length > 0) {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry?.snapshot?.checkpointId || !entry.runtimeState) continue;
      const id = entry.snapshot.checkpointId;
      if (!nextMap.has(id)) nextOrder.push(id);
      nextMap.set(id, {
        snapshot: deepCloneJson(entry.snapshot),
        runtimeState: deepCloneJson(entry.runtimeState),
      });
    }
  } else if (Array.isArray(snapshot.checkpoints) && snapshot.checkpoints.length > 0) {
    for (let i = 0; i < snapshot.checkpoints.length; i++) {
      const cp = snapshot.checkpoints[i];
      if (!cp?.checkpointId) continue;
      if (!nextMap.has(cp.checkpointId)) nextOrder.push(cp.checkpointId);
      nextMap.set(cp.checkpointId, {
        snapshot: deepCloneJson(cp),
        runtimeState: deepCloneJson(snapshot),
      });
    }
  }

  internal._checkpoints = nextMap;
  internal._checkpointOrder = nextOrder;
  internal._latestCheckpointId = snapshot.latestCheckpointId;
}

function buildMirrorScenarioDefFromSnapshot(snapshot: CampaignRuntimeStateSnapshot): CampaignScenarioRuntimeDef {
  const discoveries: CampaignDiscoveryDef[] = Object.keys(snapshot.discoveries ?? {}).map((id) => ({
    id,
    coord: 'A1',
    title: id,
    summary: '',
  }));
  const holds: CampaignHoldDef[] = Object.values(snapshot.holds ?? {}).map((h) => ({
    id: h.id,
    label: h.id,
    coord: 'A1',
    durationSec: Math.max(0.05, (h.targetMs || 1000) / 1000),
  }));
  const timers: CampaignTimerDef[] = Object.values(snapshot.timers ?? {}).map((t) => ({
    id: t.id,
    label: t.id,
    durationSec: Math.max(0.05, (t.durationMs || 1000) / 1000),
  }));
  const sideJobs: CampaignSideJobRuntimeDef[] = Object.values(snapshot.sideJobs ?? {}).map((sj) => ({
    spec: {
      id: sj.id,
      title: sj.id,
      acceptCoord: 'A1',
      physicalRule: '',
      canAbandonAnytime: true,
      waitsForDeliberateAction: true,
      rewardId: `${snapshot.scenarioId}:reward:${sj.id}`,
      rewardSummary: sj.id,
      rewardPolicy: 'once_per_campaign',
      optional: true,
    },
    targetProgress: Math.max(1, sj.targetProgress || 1),
  }));
  const objectives: CampaignRuntimeObjectiveDef[] = Object.values(snapshot.objectives ?? {}).map((obj) => ({
    id: obj.id,
    title: obj.id,
    priority: obj.priority,
    kind: 'reach',
    target: Math.max(1, obj.target || 1),
  }));
  const triggers: CampaignScriptedTriggerDef[] = Object.keys(snapshot.triggerFireCounts ?? {}).map((id) => ({
    id,
    actions: [],
  }));
  const checkpoints: CampaignCheckpointSpec[] = (snapshot.checkpoints ?? []).map((cp) => ({
    id: cp.checkpointId,
    label: cp.checkpointId,
    beforeIrreversibleEventId: `${snapshot.scenarioId}:irreversible:${cp.checkpointId}`,
    preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
    preventDuplicateFavorPayout: true,
  }));

  return {
    id: snapshot.scenarioId,
    title: snapshot.scenarioId,
    commandId: snapshot.commandId,
    difficulty: snapshot.difficulty,
    objectives,
    discoveries,
    holds,
    timers,
    sideJobs,
    triggers,
    checkpoints,
  };
}

function serializeChapterRoster(policy: CampaignChapterRosterPolicy): SerializedCampaignChapterRoster {
  return {
    key: policy.key,
    commandId: policy.commandId,
    missionIndex: policy.missionIndex,
    ...(policy.team !== undefined ? { team: policy.team } : {}),
    detachmentOnly: policy.detachmentOnly,
    plans: deepCloneJson(policy.plans),
  };
}

function deserializeChapterRoster(raw: unknown): CampaignChapterRosterPolicy | null {
  if (!isPlainRecord(raw)) return null;
  if (!isCampaignCommandId(raw.commandId) || !isCampaignMissionIndex(raw.missionIndex)) return null;
  const team = typeof raw.team === 'number' && Number.isInteger(raw.team) && raw.team >= 0 ? raw.team : undefined;
  const detachmentOnly = Boolean(raw.detachmentOnly);
  const opts = { ...(team !== undefined ? { team } : {}), detachmentOnly };
  if (isPlainRecord(raw.plans) && Array.isArray(raw.plans.buildings) && Array.isArray(raw.plans.units)) {
    return createCampaignChapterRosterFromPlans(
      raw.commandId,
      raw.missionIndex,
      deepCloneJson(raw.plans as unknown as CampaignChapterPlans),
      opts
    );
  }
  return resolveCampaignChapterRoster(raw.commandId, raw.missionIndex, opts);
}

export function mergeGuardedPaidRewardsIntoEngine(
  engine: CampaignScenarioEngine,
  extraPaidRewardIds: readonly string[] | undefined
): void {
  if (!extraPaidRewardIds || extraPaidRewardIds.length === 0) return;
  const internal = engine as unknown as InternalEngineFields;
  if (!(internal._paidRewardIds instanceof Set)) return;
  for (let i = 0; i < extraPaidRewardIds.length; i++) {
    const id = extraPaidRewardIds[i]?.trim();
    if (id) internal._paidRewardIds.add(id);
  }
  if (internal._sideJobs instanceof Map) {
    for (const def of engine.definition.sideJobs ?? []) {
      const sj = internal._sideJobs.get(def.spec.id);
      if (sj && internal._paidRewardIds.has(def.spec.rewardId)) {
        sj.rewardPaid = true;
      }
    }
  }
}

function readSimCampaignAttachments(sim: CampaignCheckpointSimLike | null | undefined): {
  readonly rt: NonNullable<CampaignCheckpointSimLike['campaignRuntime']> | null;
  readonly knowledge: CampaignKnowledgeWorld | null;
  readonly roster: CampaignChapterRosterPolicy | null;
} | null {
  if (!sim || typeof sim !== 'object') return null;
  const rt = sim.campaignRuntime ?? null;
  const knowledge = sim.campaignKnowledge ?? null;
  const roster = getCampaignChapterRoster(sim);
  return rt || knowledge || roster ? { rt, knowledge, roster } : null;
}

/**
 * Captures attached campaign runtime, knowledge ledger, and chapter roster state from a Simulation.
 * Returns `null` when no campaign state is attached so skirmish saves & net snapshots stay byte-identical.
 */
export function captureSimCampaignState(
  sim: CampaignCheckpointSimLike | null | undefined,
  options: { readonly includeLogs?: boolean } = {}
): SerializedCampaignSimState | null {
  const attached = readSimCampaignAttachments(sim);
  if (!attached) return null;
  const { rt, knowledge, roster } = attached;

  const includeLogs = options.includeLogs !== false;
  let runtime: CampaignRuntimeStateSnapshot | undefined;
  let runtimeCheckpoints: readonly SerializedCampaignRuntimeCheckpointEntry[] | undefined;
  let briefingPauseStartSimMs: number | undefined;
  let eventLog: CampaignEventLog | undefined;
  let runtimeEvents: readonly CampaignRuntimeEvent[] | undefined;

  if (rt && typeof rt.serializeState === 'function') {
    runtime = deepCloneJson(rt.serializeState());
    if (rt instanceof CampaignScenarioEngine) {
      const cps = extractInternalCheckpoints(rt);
      if (cps.length > 0) runtimeCheckpoints = cps;
      const internal = rt as unknown as InternalEngineFields;
      if (typeof internal._briefingPauseStartSimMs === 'number' && Number.isFinite(internal._briefingPauseStartSimMs)) {
        briefingPauseStartSimMs = internal._briefingPauseStartSimMs;
      }
      if (includeLogs) {
        eventLog = deepCloneJson(rt.bus.exportLog());
        runtimeEvents = deepCloneJson([...rt.getRuntimeEvents()]);
      }
    }
  }

  return {
    schemaVersion: 1,
    ...(runtime ? { runtime } : {}),
    ...(runtime?.flags['dw:revision'] === FIELD_REVISION ? { terrain: captureCampaignTerrain(sim?.map) } : {}),
    ...(runtimeCheckpoints && runtimeCheckpoints.length > 0 ? { runtimeCheckpoints } : {}),
    ...(briefingPauseStartSimMs !== undefined ? { briefingPauseStartSimMs } : {}),
    ...(eventLog ? { eventLog } : {}),
    ...(runtimeEvents ? { runtimeEvents } : {}),
    ...(knowledge ? { knowledge: deepCloneJson(knowledge) } : {}),
    ...(roster ? { chapterRoster: serializeChapterRoster(roster) } : {}),
  };
}

/**
 * Applies a serialized campaign state block back onto a Simulation instance (used by `restoreState`,
 * `applyNetSnapshot`, `restoreKeyframe`, and `restoreCampaignCheckpointBundle`).
 */
export function applySimCampaignState(
  sim: CampaignCheckpointSimLike | null | undefined,
  serialized: SerializedCampaignSimState | null | undefined,
  options: {
    readonly isNetClient?: boolean;
    readonly extraPaidRewardIds?: readonly string[];
    readonly preserveExistingLogs?: boolean;
  } = {}
): boolean {
  if (!sim || typeof sim !== 'object') return false;
  if (!serialized || typeof serialized !== 'object' || serialized.schemaVersion !== 1) return false;

  let appliedAny = false;

  if (serialized.runtime && serialized.runtime.schemaVersion === CAMPAIGN_RUNTIME_SCHEMA_VERSION) {
    const snap = serialized.runtime;
    let engine = sim.campaignRuntime instanceof CampaignScenarioEngine ? sim.campaignRuntime : null;
    if (
      !engine ||
      engine.scenarioId !== snap.scenarioId ||
      engine.getFlag('dw:revision') !== snap.flags['dw:revision']
    ) {
      const op = snap.flags['dw:revision'] === FIELD_REVISION ? operationFor(snap.scenarioId) : undefined;
      engine = new CampaignScenarioEngine(
        op ? warScenario(op, snap.difficulty, snap.flags) : buildMirrorScenarioDefFromSnapshot(snap),
        {
          seed: snap.seed,
          difficulty: snap.difficulty,
          initialPaidRewardIds: snap.paidRewardIds,
        }
      );
      sim.campaignRuntime = engine;
    }

    if (engine.restoreState(snap)) {
      applyInternalCheckpoints(engine, snap, serialized.runtimeCheckpoints);
      const internal = engine as unknown as InternalEngineFields;
      if (
        typeof serialized.briefingPauseStartSimMs === 'number' &&
        Number.isFinite(serialized.briefingPauseStartSimMs)
      ) {
        internal._briefingPauseStartSimMs = serialized.briefingPauseStartSimMs;
      }
      if (!options.preserveExistingLogs && !options.isNetClient) {
        if (serialized.eventLog && Array.isArray(serialized.eventLog.events)) {
          internal.bus = createHydratedCampaignEventBus(serialized.eventLog);
        }
        if (Array.isArray(serialized.runtimeEvents)) {
          const clonedEvents = deepCloneJson([...serialized.runtimeEvents]);
          internal._runtimeEvents = clonedEvents;
          internal._runtimeEventSeq = clonedEvents.reduce((max, ev) => Math.max(max, ev.seq || 0), 0);
        }
      }
      mergeGuardedPaidRewardsIntoEngine(engine, options.extraPaidRewardIds);
      if (sim.mutators && typeof sim.mutators === 'object') {
        engine.enforceSuppressionOnSim(sim as unknown as CampaignSimAdapter);
      }
      appliedAny = true;
    }
  }

  if (serialized.knowledge && isPlainRecord(serialized.knowledge)) {
    sim.campaignKnowledge = deepCloneJson(serialized.knowledge);
    appliedAny = true;
  }

  const war =
    serialized.runtime?.flags?.['dw:revision'] === FIELD_REVISION
      ? operationFor(serialized.runtime.scenarioId)
      : undefined;
  if (war) {
    applyWarRoster(sim, war);
    appliedAny = true;
  } else if (serialized.chapterRoster) {
    const policy = deserializeChapterRoster(serialized.chapterRoster);
    if (policy) {
      attachCampaignChapterRoster(sim, policy);
      appliedAny = true;
    }
  }

  return appliedAny;
}

/**
 * Computes a deterministic 64-bit hex digest over all campaign state attached to `sim`,
 * or `null` when no campaign runtime, knowledge ledger, or chapter roster is active
 * (preserving 100% bit-identical skirmish replay checkpoint hashes).
 */
export function computeSimCampaignHash(sim: CampaignCheckpointSimLike | null | undefined): string | null {
  const attached = readSimCampaignAttachments(sim);
  if (!attached) return null;
  const { rt, knowledge, roster } = attached;

  const runtimeHash = rt
    ? typeof rt.computeStateHash === 'function'
      ? rt.computeStateHash()
      : typeof rt.serializeState === 'function'
        ? computeCanonicalHash(rt.serializeState())
        : typeof rt.getState === 'function'
          ? computeCanonicalHash(rt.getState())
          : computeCanonicalHash({
              scenarioId: rt.scenarioId,
              outcome: rt.outcome,
              briefingPaused: rt.briefingPaused,
            })
    : null;

  const knowledgeHash = knowledge ? computeCanonicalHash(knowledge) : null;
  const rosterKey = roster ? roster.key : null;
  const rosterPlansHash = roster ? computeCanonicalHash(roster.plans) : null;

  return computeCanonicalHash({
    runtimeHash,
    knowledgeHash,
    rosterKey,
    rosterPlansHash,
  });
}

// ============================================================================
// Named Campaign Checkpoint Bundles & Store
// ============================================================================

export interface CampaignCheckpointBundlePayload {
  readonly missionId: string;
  readonly commandId: CampaignCommandId;
  readonly checkpointId: string;
  readonly objectiveId?: string;
  readonly label: string;
  readonly beforeIrreversibleEventId: string;
  readonly savedAtTick: number;
  readonly savedAtSimSec: number;
  readonly simState: Record<string, unknown>;
  readonly runtimeState: CampaignRuntimeStateSnapshot;
  readonly runtimeCheckpoints: readonly SerializedCampaignRuntimeCheckpointEntry[];
  readonly briefingPauseStartSimMs: number;
  readonly eventLog: CampaignEventLog;
  readonly runtimeEvents: readonly CampaignRuntimeEvent[];
  readonly knowledgeWorld: CampaignKnowledgeWorld | null;
  readonly chapterRosterKey: string | null;
  readonly chapterRoster: SerializedCampaignChapterRoster | null;
  readonly paidRewardIds: readonly string[];
  readonly runtimeStateHash: string;
  readonly simCheckpointHash?: string;
}

export interface CampaignCheckpointBundle {
  readonly format: typeof CAMPAIGN_CHECKPOINT_BUNDLE_FORMAT;
  readonly schemaVersion: typeof CAMPAIGN_CHECKPOINT_BUNDLE_VERSION;
  readonly missionId: string;
  readonly commandId: CampaignCommandId;
  readonly checkpointId: string;
  readonly savedAtTick: number;
  readonly checksum: string;
  readonly payload: CampaignCheckpointBundlePayload;
}

export interface CaptureCampaignCheckpointParams {
  readonly checkpointId: string;
  readonly label?: string;
  readonly objectiveId?: string;
  readonly beforeIrreversibleEventId?: string;
  readonly simCheckpointHash?: string;
  /** When true, calls `campaignRuntime.requestCheckpoint(checkpointId)` before capturing. Default `false` (pure read). */
  readonly requestEngineCheckpoint?: boolean;
}

/**
 * Captures a checksummed `CampaignCheckpointBundle` from a running campaign `Simulation`.
 * Pure & non-mutating by default so saving a checkpoint mid-run never perturbs direct play.
 */
export function captureCampaignCheckpointBundle(
  sim: CampaignCheckpointSimLike,
  params: CaptureCampaignCheckpointParams
): CampaignCheckpointBundle {
  const rt = sim.campaignRuntime;
  if (!(rt instanceof CampaignScenarioEngine)) {
    throw new Error('Cannot capture campaign checkpoint bundle: simulation has no CampaignScenarioEngine.');
  }
  if (typeof sim.serializeState !== 'function') {
    throw new Error('Cannot capture campaign checkpoint bundle: simulation is missing serializeState().');
  }
  if (!isSafeCampaignIdentifier(params.checkpointId)) {
    throw new Error(`Invalid campaign checkpointId "${String(params.checkpointId)}".`);
  }
  const checkpointId = params.checkpointId.trim();

  if (params.requestEngineCheckpoint) {
    rt.requestCheckpoint(checkpointId);
  }

  const runtimeState = deepCloneJson(rt.serializeState());
  const runtimeCheckpoints = extractInternalCheckpoints(rt);
  const internal = rt as unknown as InternalEngineFields;
  const briefingPauseStartSimMs =
    typeof internal._briefingPauseStartSimMs === 'number' && Number.isFinite(internal._briefingPauseStartSimMs)
      ? internal._briefingPauseStartSimMs
      : runtimeState.simMs;
  const eventLog = deepCloneJson(rt.bus.exportLog());
  const runtimeEvents = deepCloneJson([...rt.getRuntimeEvents()]);
  const simState = deepCloneJson(sim.serializeState());
  const knowledgeWorld = sim.campaignKnowledge ? deepCloneJson(sim.campaignKnowledge) : null;
  const roster = getCampaignChapterRoster(sim);
  const chapterRoster = roster ? serializeChapterRoster(roster) : null;
  const spec = (rt.definition.checkpoints ?? []).find((cp) => cp.id === checkpointId);
  const beforeIrreversibleEventId =
    params.beforeIrreversibleEventId ??
    spec?.beforeIrreversibleEventId ??
    `${runtimeState.scenarioId}:irreversible:${checkpointId}`;

  const payload: CampaignCheckpointBundlePayload = {
    missionId: runtimeState.scenarioId,
    commandId: runtimeState.commandId,
    checkpointId,
    ...(params.objectiveId
      ? { objectiveId: params.objectiveId }
      : spec?.triggerObjectiveId
        ? { objectiveId: spec.triggerObjectiveId }
        : {}),
    label: params.label ?? spec?.label ?? checkpointId,
    beforeIrreversibleEventId,
    savedAtTick: typeof sim.tick === 'number' && Number.isFinite(sim.tick) ? sim.tick : runtimeState.simTick,
    savedAtSimSec:
      typeof sim.time === 'number' && Number.isFinite(sim.time)
        ? Math.round(sim.time * 1000) / 1000
        : runtimeState.simMs / 1000,
    simState,
    runtimeState,
    runtimeCheckpoints,
    briefingPauseStartSimMs,
    eventLog,
    runtimeEvents,
    knowledgeWorld,
    chapterRosterKey: roster?.key ?? null,
    chapterRoster,
    paidRewardIds: [...runtimeState.paidRewardIds].sort(),
    runtimeStateHash: computeCanonicalHash(runtimeState),
    ...(params.simCheckpointHash ? { simCheckpointHash: params.simCheckpointHash } : {}),
  };

  return {
    format: CAMPAIGN_CHECKPOINT_BUNDLE_FORMAT,
    schemaVersion: CAMPAIGN_CHECKPOINT_BUNDLE_VERSION,
    missionId: payload.missionId,
    commandId: payload.commandId,
    checkpointId: payload.checkpointId,
    savedAtTick: payload.savedAtTick,
    checksum: computeCanonicalHash(payload),
    payload,
  };
}

export function serializeCampaignCheckpointBundle(bundle: CampaignCheckpointBundle): string {
  return canonicalJsonStringify(bundle);
}

export type CampaignCheckpointValidationErrorCode =
  | 'MALFORMED_JSON'
  | 'INVALID_FORMAT'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'TRUNCATED_PAYLOAD'
  | 'CHECKSUM_MISMATCH'
  | 'MISSION_ID_MISMATCH'
  | 'SIM_SNAPSHOT_INVALID'
  | 'IRREVERSIBLE_ALREADY_COMMITTED';

export type CampaignCheckpointVerifyResult =
  | { readonly ok: true; readonly bundle: CampaignCheckpointBundle }
  | {
      readonly ok: false;
      readonly code: CampaignCheckpointValidationErrorCode;
      readonly message: string;
      readonly rawPayload: string;
    };

function stringifyRawPayload(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  try {
    return canonicalJsonStringify(raw);
  } catch {
    return String(raw);
  }
}

/**
 * Pure, non-throwing verification of a raw JSON string or object `CampaignCheckpointBundle`.
 * Checks JSON syntax, format, schema version, structural completeness, mission ID, runtime hash,
 * and top-level deterministic checksum.
 */
export function verifyCampaignCheckpointBundle(
  raw: unknown,
  expectedMissionId?: string
): CampaignCheckpointVerifyResult {
  const rawPayload = stringifyRawPayload(raw);
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) {
      return {
        ok: false,
        code: 'MALFORMED_JSON',
        message: 'Checkpoint payload is empty.',
        rawPayload,
      };
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {
        ok: false,
        code: 'MALFORMED_JSON',
        message: 'Checkpoint payload is not valid JSON (truncated or corrupted).',
        rawPayload,
      };
    }
  }

  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Checkpoint bundle root must be a JSON object.',
      rawPayload,
    };
  }

  if (parsed.format !== CAMPAIGN_CHECKPOINT_BUNDLE_FORMAT) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: `Unexpected checkpoint bundle format "${String(parsed.format)}".`,
      rawPayload,
    };
  }

  if (parsed.schemaVersion !== CAMPAIGN_CHECKPOINT_BUNDLE_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `Unsupported checkpoint schemaVersion "${String(parsed.schemaVersion)}".`,
      rawPayload,
    };
  }

  const payload = parsed.payload;
  if (
    !isPlainRecord(payload) ||
    typeof parsed.checksum !== 'string' ||
    typeof parsed.missionId !== 'string' ||
    typeof parsed.checkpointId !== 'string' ||
    typeof payload.missionId !== 'string' ||
    !payload.missionId.trim() ||
    !isCampaignCommandId(payload.commandId) ||
    typeof payload.checkpointId !== 'string' ||
    !payload.checkpointId.trim() ||
    typeof payload.beforeIrreversibleEventId !== 'string' ||
    !payload.beforeIrreversibleEventId.trim() ||
    typeof payload.savedAtTick !== 'number' ||
    !Number.isInteger(payload.savedAtTick) ||
    payload.savedAtTick < 0 ||
    typeof payload.runtimeStateHash !== 'string' ||
    !isPlainRecord(payload.simState) ||
    !isPlainRecord(payload.runtimeState)
  ) {
    return {
      ok: false,
      code: 'TRUNCATED_PAYLOAD',
      message: 'Checkpoint bundle is missing required payload fields.',
      rawPayload,
    };
  }

  if (
    payload.simState.v !== SAVE_VERSION ||
    typeof payload.simState.mapgenVersion !== 'number' ||
    !Number.isFinite(payload.simState.mapgenVersion) ||
    !Array.isArray(payload.simState.teams)
  ) {
    return {
      ok: false,
      code: 'SIM_SNAPSHOT_INVALID',
      message: 'Checkpoint simulation snapshot is incomplete or invalid.',
      rawPayload,
    };
  }

  if (
    payload.runtimeState.schemaVersion !== CAMPAIGN_RUNTIME_SCHEMA_VERSION ||
    typeof payload.runtimeState.scenarioId !== 'string' ||
    payload.runtimeState.scenarioId !== payload.missionId
  ) {
    return {
      ok: false,
      code: 'TRUNCATED_PAYLOAD',
      message: 'Checkpoint runtime snapshot is invalid or inconsistent with missionId.',
      rawPayload,
    };
  }

  if (
    parsed.missionId !== payload.missionId ||
    parsed.commandId !== payload.commandId ||
    parsed.checkpointId !== payload.checkpointId
  ) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      message: 'Checkpoint envelope metadata does not match inner payload.',
      rawPayload,
    };
  }

  if (expectedMissionId && payload.missionId !== expectedMissionId) {
    return {
      ok: false,
      code: 'MISSION_ID_MISMATCH',
      message: `Checkpoint mission "${payload.missionId}" does not match expected mission "${expectedMissionId}".`,
      rawPayload,
    };
  }

  const expectedChecksum = computeCanonicalHash(payload);
  if (parsed.checksum !== expectedChecksum) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      message: 'Checkpoint payload failed deterministic checksum verification.',
      rawPayload,
    };
  }

  const expectedRuntimeHash = computeCanonicalHash(payload.runtimeState);
  if (payload.runtimeStateHash !== expectedRuntimeHash) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      message: 'Checkpoint runtimeState failed canonical state-hash verification.',
      rawPayload,
    };
  }

  return { ok: true, bundle: deepCloneJson(parsed as unknown as CampaignCheckpointBundle) };
}

export interface RestoreCampaignCheckpointOptions {
  readonly expectedMissionId?: string;
  readonly extraPaidRewardIds?: readonly string[];
  /** When true, marks this restore as a player retry (increments attemptNumber and emits retry event). Default `false` (exact resume). */
  readonly isRetry?: boolean;
}

export type RestoreCampaignCheckpointResult =
  | {
      readonly ok: true;
      readonly bundle: CampaignCheckpointBundle;
      readonly blockedDuplicateRewardIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: CampaignCheckpointValidationErrorCode;
      readonly message: string;
      readonly rawPayload: string;
    };

/**
 * Restores a verified `CampaignCheckpointBundle` into `sim` (simulation entities, cargo, fog,
 * campaign runtime, timers, side-jobs, knowledge ledger, and chapter roster policy).
 * Never mutates `sim` if the bundle is invalid or corrupt.
 */
export function restoreCampaignCheckpointBundle(
  sim: CampaignCheckpointSimLike,
  bundleOrRaw: CampaignCheckpointBundle | string | unknown,
  options: RestoreCampaignCheckpointOptions = {}
): RestoreCampaignCheckpointResult {
  const verified = verifyCampaignCheckpointBundle(bundleOrRaw, options.expectedMissionId);
  if (!verified.ok) return verified;

  if (typeof sim.restoreState !== 'function') {
    return {
      ok: false,
      code: 'SIM_SNAPSHOT_INVALID',
      message: 'Target simulation does not implement restoreState().',
      rawPayload: serializeCampaignCheckpointBundle(verified.bundle),
    };
  }

  const { bundle } = verified;
  const p = bundle.payload;

  const existingPaidIds =
    sim.campaignRuntime instanceof CampaignScenarioEngine ? sim.campaignRuntime.getState().paidRewardIds : [];
  const combinedPaid = dedupeStrings([
    ...p.paidRewardIds,
    ...(options.isRetry ? existingPaidIds : []),
    ...(options.extraPaidRewardIds ?? []),
  ]);

  const prevAttempt = sim.campaignRuntime instanceof CampaignScenarioEngine ? sim.campaignRuntime.attemptNumber : 1;

  sim.restoreState(deepCloneJson(p.simState));

  applySimCampaignState(
    sim,
    {
      schemaVersion: 1,
      runtime: p.runtimeState,
      runtimeCheckpoints: p.runtimeCheckpoints,
      briefingPauseStartSimMs: p.briefingPauseStartSimMs,
      eventLog: p.eventLog,
      runtimeEvents: p.runtimeEvents,
      ...(p.knowledgeWorld ? { knowledge: p.knowledgeWorld } : {}),
      ...(p.chapterRoster ? { chapterRoster: p.chapterRoster } : {}),
    },
    { extraPaidRewardIds: combinedPaid }
  );

  if (!p.knowledgeWorld && sim.campaignKnowledge !== undefined) {
    sim.campaignKnowledge = null;
  }
  if (!p.chapterRoster) {
    clearCampaignChapterRoster(sim);
  }

  if (options.isRetry && sim.campaignRuntime instanceof CampaignScenarioEngine) {
    const internal = sim.campaignRuntime as unknown as InternalEngineFields;
    const nextAttempt = Math.max(prevAttempt, p.runtimeState.attemptNumber) + 1;
    internal._attemptNumber = nextAttempt;
    internal._outcome = 'running';
    internal._outcomeReason = null;
    sim.gameOver = false;
    sim.winner = null;
    sim.winningTeam = null;
    sim.winningAlliance = null;
    sim.victoryReason = null;
    const playerTeam = sim.teams?.[sim.campaignRuntime.playerTeam];
    if (playerTeam) {
      playerTeam.defeated = false;
      playerTeam.surrendered = false;
    }
    sim.campaignRuntime.bus.publish(
      'retry.restored_checkpoint',
      {
        checkpointId: p.checkpointId,
        attemptNumber: nextAttempt,
        duplicatePayoutsBlocked: [...combinedPaid].sort(),
      },
      { simTick: p.savedAtTick, simSec: p.savedAtSimSec }
    );
  }

  return {
    ok: true,
    bundle,
    blockedDuplicateRewardIds: [...combinedPaid].sort(),
  };
}

/**
 * Restarts a campaign mission cleanly from its initial tick-0 scenario snapshot while keeping
 * one-time paid campaign rewards guarded unless `clearPaidRewards: true` is explicitly passed.
 */
export function restartCampaignMissionFresh(
  sim: CampaignCheckpointSimLike,
  freshInitialSimState: Record<string, unknown>,
  options: {
    readonly preservedPaidRewardIds?: readonly string[];
    readonly clearPaidRewards?: boolean;
  } = {}
): boolean {
  if (typeof sim.restoreState !== 'function') return false;
  const existingRt = sim.campaignRuntime instanceof CampaignScenarioEngine ? sim.campaignRuntime : null;
  const prevPaid = options.clearPaidRewards ? [] : existingRt ? existingRt.getState().paidRewardIds : [];
  const guardedPaid = options.clearPaidRewards
    ? []
    : dedupeStrings([...prevPaid, ...(options.preservedPaidRewardIds ?? [])]);
  const nextAttempt = existingRt ? existingRt.attemptNumber + 1 : 1;

  sim.restoreState(deepCloneJson(freshInitialSimState));
  sim.gameOver = false;
  sim.winner = null;
  sim.winningTeam = null;
  sim.winningAlliance = null;
  sim.victoryReason = null;

  if (sim.campaignRuntime instanceof CampaignScenarioEngine) {
    const internal = sim.campaignRuntime as unknown as InternalEngineFields;
    if (options.clearPaidRewards && internal._paidRewardIds instanceof Set) {
      internal._paidRewardIds.clear();
    } else {
      mergeGuardedPaidRewardsIntoEngine(sim.campaignRuntime, guardedPaid);
    }
    internal._attemptNumber = nextAttempt;
    internal._checkpoints = new Map();
    internal._checkpointOrder = [];
    internal._latestCheckpointId = null;
    const playerTeam = sim.teams?.[sim.campaignRuntime.playerTeam];
    if (playerTeam) {
      playerTeam.defeated = false;
      playerTeam.surrendered = false;
    }
    sim.campaignRuntime.bus.publish(
      'retry.clean_restart',
      {
        attemptNumber: nextAttempt,
        clearedCheckpoints: true,
      },
      { simTick: sim.tick ?? 0, simSec: sim.time ?? 0 }
    );
  }

  return true;
}

// ============================================================================
// Multi-Slot Store, Last-Viable vs. Fresh Restart & Non-Destructive Recovery
// ============================================================================

export type CampaignCheckpointSlotEntry = string | CampaignCheckpointBundle;

export interface CampaignCheckpointBundleStore {
  readonly format: typeof CAMPAIGN_CHECKPOINT_STORE_FORMAT;
  readonly schemaVersion: typeof CAMPAIGN_CHECKPOINT_STORE_VERSION;
  readonly slots: Readonly<Record<string, readonly CampaignCheckpointSlotEntry[]>>;
  readonly quarantine: Readonly<Record<string, readonly string[]>>;
  readonly committedIrreversibleEventsByMission: Readonly<Record<string, readonly string[]>>;
  readonly paidRewardIdsByCommand: Readonly<Record<string, readonly string[]>>;
}

export type CampaignRestartChoice = 'last_viable_checkpoint' | 'fresh_mission_restart';

export interface CampaignCheckpointDiagnostic {
  readonly code: CampaignCheckpointValidationErrorCode;
  readonly message: string;
  readonly slotIndex?: number;
  readonly checkpointId?: string;
}

export interface CampaignRestartResolution {
  readonly missionId: string;
  readonly status: 'ok' | 'corrupt' | 'missing';
  readonly options: readonly CampaignRestartChoice[];
  readonly fallbackOptions: readonly CampaignRestartChoice[];
  readonly recommendedChoice: CampaignRestartChoice;
  readonly lastViableCheckpoint: CampaignCheckpointBundle | null;
  readonly viableCheckpoints: readonly CampaignCheckpointBundle[];
  readonly quarantinedPayload: string | null;
  readonly quarantinedPayloads: readonly string[];
  readonly diagnostics: readonly CampaignCheckpointDiagnostic[];
  readonly guardedPaidRewardIds: readonly string[];
}

export function createCampaignCheckpointStore(
  initial: Partial<CampaignCheckpointBundleStore> = {}
): CampaignCheckpointBundleStore {
  return {
    format: CAMPAIGN_CHECKPOINT_STORE_FORMAT,
    schemaVersion: CAMPAIGN_CHECKPOINT_STORE_VERSION,
    slots: initial.slots ? { ...initial.slots } : {},
    quarantine: initial.quarantine ? { ...initial.quarantine } : {},
    committedIrreversibleEventsByMission: initial.committedIrreversibleEventsByMission
      ? { ...initial.committedIrreversibleEventsByMission }
      : {},
    paidRewardIdsByCommand: initial.paidRewardIdsByCommand ? { ...initial.paidRewardIdsByCommand } : {},
  };
}

export function saveCampaignCheckpointToStore(
  store: CampaignCheckpointBundleStore,
  bundle: CampaignCheckpointBundle,
  options: { readonly maxPerMission?: number; readonly serialize?: boolean } = {}
): CampaignCheckpointBundleStore {
  const maxEntries = Math.max(1, Math.floor(options.maxPerMission ?? 8));
  const entry: CampaignCheckpointSlotEntry = options.serialize
    ? serializeCampaignCheckpointBundle(bundle)
    : deepCloneJson(bundle);
  const existing = store.slots[bundle.missionId] ?? [];
  const nextList = [...existing, entry].slice(-maxEntries);
  const prevPaid = store.paidRewardIdsByCommand[bundle.commandId] ?? [];
  const nextPaid = dedupeStrings([...prevPaid, ...bundle.payload.paidRewardIds])
    .slice()
    .sort();

  return {
    ...store,
    slots: {
      ...store.slots,
      [bundle.missionId]: nextList,
    },
    paidRewardIdsByCommand: {
      ...store.paidRewardIdsByCommand,
      [bundle.commandId]: nextPaid,
    },
  };
}

export function recordCommittedIrreversibleEvent(
  store: CampaignCheckpointBundleStore,
  missionId: string,
  eventId: string
): CampaignCheckpointBundleStore {
  const cleanMission = missionId.trim();
  const cleanEvent = eventId.trim();
  if (!cleanMission || !cleanEvent) return store;
  const prev = store.committedIrreversibleEventsByMission[cleanMission] ?? [];
  if (prev.includes(cleanEvent)) return store;
  return {
    ...store,
    committedIrreversibleEventsByMission: {
      ...store.committedIrreversibleEventsByMission,
      [cleanMission]: [...prev, cleanEvent],
    },
  };
}

export function recordPaidCampaignRewards(
  store: CampaignCheckpointBundleStore,
  commandId: CampaignCommandId,
  rewardIds: readonly string[]
): CampaignCheckpointBundleStore {
  if (!isCampaignCommandId(commandId) || rewardIds.length === 0) return store;
  const prev = store.paidRewardIdsByCommand[commandId] ?? [];
  const next = dedupeStrings([...prev, ...rewardIds])
    .slice()
    .sort();
  return {
    ...store,
    paidRewardIdsByCommand: {
      ...store.paidRewardIdsByCommand,
      [commandId]: next,
    },
  };
}

export function isCheckpointViableForMission(
  bundle: CampaignCheckpointBundle,
  missionId: string,
  committedIrreversibleEvents: readonly string[] = []
): boolean {
  if (bundle.missionId !== missionId || bundle.payload.runtimeState.scenarioId !== missionId) {
    return false;
  }
  if (committedIrreversibleEvents.includes(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID)) {
    return false;
  }
  if (bundle.payload.runtimeState.committedIrreversibleEventIds.includes(bundle.payload.beforeIrreversibleEventId)) {
    return false;
  }
  if (bundle.payload.runtimeState.committedIrreversibleEventIds.includes(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID)) {
    return false;
  }
  return true;
}

function inferCommandFromMissionId(missionId: string): CampaignCommandId | null {
  const dashIdx = missionId.indexOf('-');
  if (dashIdx <= 0) return null;
  const candidate = missionId.slice(0, dashIdx);
  return isCampaignCommandId(candidate) ? candidate : null;
}

function makeFallbackRestartResolution(params: {
  readonly missionId: string;
  readonly status: 'missing' | 'corrupt';
  readonly quarantinedPayload?: string | null;
  readonly diagnostics?: readonly CampaignCheckpointDiagnostic[];
  readonly guardedPaidRewardIds?: readonly string[];
}): CampaignRestartResolution {
  const quarantinedPayload = params.quarantinedPayload ?? null;
  return {
    missionId: params.missionId,
    status: params.status,
    options: ['fresh_mission_restart'],
    fallbackOptions: ['fresh_mission_restart'],
    recommendedChoice: 'fresh_mission_restart',
    lastViableCheckpoint: null,
    viableCheckpoints: [],
    quarantinedPayload,
    quarantinedPayloads: quarantinedPayload ? [quarantinedPayload] : [],
    diagnostics: params.diagnostics ?? [],
    guardedPaidRewardIds: dedupeStrings(params.guardedPaidRewardIds ?? [])
      .slice()
      .sort(),
  };
}

/**
 * Pure, non-throwing, non-destructive restart-option resolver for a mission.
 * Never mutates `bundleStore` or overwrites any other mission/command checkpoint slot.
 */
export function resolveRestartOptions(
  bundleStore: CampaignCheckpointBundleStore | string | null | undefined,
  missionId: string,
  options: {
    readonly committedIrreversibleEvents?: readonly string[];
    readonly extraPaidRewardIds?: readonly string[];
  } = {}
): CampaignRestartResolution {
  const cleanMissionId = typeof missionId === 'string' ? missionId.trim() : '';
  const inferredCommand = inferCommandFromMissionId(cleanMissionId);
  const extraPaid = options.extraPaidRewardIds ?? [];

  if (bundleStore === null || bundleStore === undefined) {
    return makeFallbackRestartResolution({
      missionId: cleanMissionId,
      status: 'missing',
      guardedPaidRewardIds: extraPaid,
    });
  }

  let storeObj: unknown = bundleStore;
  if (typeof bundleStore === 'string') {
    if (!bundleStore.trim()) {
      return makeFallbackRestartResolution({
        missionId: cleanMissionId,
        status: 'missing',
        guardedPaidRewardIds: extraPaid,
      });
    }
    try {
      storeObj = JSON.parse(bundleStore);
    } catch {
      return makeFallbackRestartResolution({
        missionId: cleanMissionId,
        status: 'corrupt',
        quarantinedPayload: bundleStore,
        diagnostics: [{ code: 'MALFORMED_JSON', message: 'Checkpoint store is not valid JSON.' }],
        guardedPaidRewardIds: extraPaid,
      });
    }
  }

  if (
    !isPlainRecord(storeObj) ||
    storeObj.format !== CAMPAIGN_CHECKPOINT_STORE_FORMAT ||
    storeObj.schemaVersion !== CAMPAIGN_CHECKPOINT_STORE_VERSION ||
    !isPlainRecord(storeObj.slots)
  ) {
    return makeFallbackRestartResolution({
      missionId: cleanMissionId,
      status: 'corrupt',
      quarantinedPayload: stringifyRawPayload(bundleStore),
      diagnostics: [{ code: 'INVALID_FORMAT', message: 'Checkpoint store failed envelope format validation.' }],
      guardedPaidRewardIds: extraPaid,
    });
  }

  const typedStore = storeObj as unknown as CampaignCheckpointBundleStore;
  const rawSlot = typedStore.slots[cleanMissionId];
  const committedEvents = dedupeStrings([
    ...(typedStore.committedIrreversibleEventsByMission?.[cleanMissionId] ?? []),
    ...(options.committedIrreversibleEvents ?? []),
  ]);
  const storePaidForCommand = inferredCommand ? (typedStore.paidRewardIdsByCommand?.[inferredCommand] ?? []) : [];
  const basePaid = [...storePaidForCommand, ...extraPaid];

  if (rawSlot === undefined || rawSlot === null) {
    return makeFallbackRestartResolution({
      missionId: cleanMissionId,
      status: 'missing',
      guardedPaidRewardIds: basePaid,
    });
  }

  const entries: unknown[] = Array.isArray(rawSlot) ? rawSlot : [rawSlot];
  if (entries.length === 0) {
    return makeFallbackRestartResolution({
      missionId: cleanMissionId,
      status: 'missing',
      guardedPaidRewardIds: basePaid,
    });
  }

  const viableCheckpoints: CampaignCheckpointBundle[] = [];
  const quarantinedPayloads: string[] = [];
  const diagnostics: CampaignCheckpointDiagnostic[] = [];
  const paidPool: string[] = [...storePaidForCommand, ...(options.extraPaidRewardIds ?? [])];

  for (let i = 0; i < entries.length; i++) {
    const res = verifyCampaignCheckpointBundle(entries[i], cleanMissionId);
    if (!res.ok) {
      quarantinedPayloads.push(res.rawPayload);
      diagnostics.push({
        code: res.code,
        message: res.message,
        slotIndex: i,
      });
      continue;
    }
    for (const rewardId of res.bundle.payload.paidRewardIds) {
      paidPool.push(rewardId);
    }
    const cmdPaid = typedStore.paidRewardIdsByCommand?.[res.bundle.commandId] ?? [];
    for (const rewardId of cmdPaid) {
      paidPool.push(rewardId);
    }
    if (!isCheckpointViableForMission(res.bundle, cleanMissionId, committedEvents)) {
      diagnostics.push({
        code: 'IRREVERSIBLE_ALREADY_COMMITTED',
        message: `Checkpoint "${res.bundle.checkpointId}" is no longer viable after an irreversible event.`,
        slotIndex: i,
        checkpointId: res.bundle.checkpointId,
      });
      continue;
    }
    viableCheckpoints.push(res.bundle);
  }

  const lastViableCheckpoint = viableCheckpoints.length > 0 ? viableCheckpoints[viableCheckpoints.length - 1] : null;
  const choiceList: readonly CampaignRestartChoice[] = lastViableCheckpoint
    ? ['last_viable_checkpoint', 'fresh_mission_restart']
    : ['fresh_mission_restart'];
  const status: 'ok' | 'corrupt' | 'missing' =
    quarantinedPayloads.length > 0 ? 'corrupt' : lastViableCheckpoint ? 'ok' : 'missing';

  return {
    missionId: cleanMissionId,
    status,
    options: choiceList,
    fallbackOptions: choiceList,
    recommendedChoice: lastViableCheckpoint ? 'last_viable_checkpoint' : 'fresh_mission_restart',
    lastViableCheckpoint,
    viableCheckpoints,
    quarantinedPayload: quarantinedPayloads.length > 0 ? quarantinedPayloads[quarantinedPayloads.length - 1] : null,
    quarantinedPayloads,
    diagnostics,
    guardedPaidRewardIds: dedupeStrings(paidPool).slice().sort(),
  };
}

/**
 * Non-destructively quarantines corrupt entries for `missionId` into `store.quarantine[missionId]`
 * while preserving every valid entry and leaving EVERY other mission/command slot completely untouched.
 */
export function quarantineCorruptCheckpointSlot(
  store: CampaignCheckpointBundleStore,
  missionId: string
): { readonly store: CampaignCheckpointBundleStore; readonly quarantinedCount: number } {
  const existing = store.slots[missionId];
  if (!Array.isArray(existing) || existing.length === 0) {
    return { store, quarantinedCount: 0 };
  }
  const kept: CampaignCheckpointSlotEntry[] = [];
  const newlyQuarantined: string[] = [];
  for (let i = 0; i < existing.length; i++) {
    const res = verifyCampaignCheckpointBundle(existing[i], missionId);
    if (res.ok) kept.push(existing[i]);
    else newlyQuarantined.push(res.rawPayload);
  }
  if (newlyQuarantined.length === 0) {
    return { store, quarantinedCount: 0 };
  }
  const prevQuarantine = store.quarantine[missionId] ?? [];
  return {
    store: {
      ...store,
      slots: {
        ...store.slots,
        [missionId]: kept,
      },
      quarantine: {
        ...store.quarantine,
        [missionId]: [...prevQuarantine, ...newlyQuarantined],
      },
    },
    quarantinedCount: newlyQuarantined.length,
  };
}
