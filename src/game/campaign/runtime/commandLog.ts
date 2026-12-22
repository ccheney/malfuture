/**
 * Seeded deterministic command-log recorder and replay verifier for MALFUTURE campaign scenarios (#329).
 *
 * Reproduces late events (after briefing pauses or delayed arrivals), reversed-order discoveries/triggers,
 * and simultaneous same-tick events with deterministic canonical ordering and byte-identical replay hashes.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine, ui, or i18n imports.
 */

import type { CampaignDifficultyId } from '../types.js';
import {
  CAMPAIGN_COMMAND_LOG_SCHEMA_VERSION,
  CAMPAIGN_SIM_DT,
  type CampaignCommand,
  type CampaignCommandEntry,
  type CampaignCommandKind,
  type CampaignCommandLog,
  type CampaignCommandPayloadMap,
  type CampaignReplayResult,
  type CampaignScenarioRuntimeDef,
} from './types.js';
import { CampaignScenarioEngine, canonicalJsonStringify, sortCampaignCommands } from './scenarioEngine.js';

export interface CampaignCommandDraft<K extends CampaignCommandKind = CampaignCommandKind> {
  readonly simTick: number;
  readonly priority?: number;
  readonly kind: K;
  readonly payload: CampaignCommandPayloadMap[K];
}

export type AnyCampaignCommandDraft = {
  [K in CampaignCommandKind]: CampaignCommandDraft<K>;
}[CampaignCommandKind];

export class CampaignCommandLogRecorder {
  readonly scenarioId: string;
  readonly difficulty: CampaignDifficultyId;
  readonly seed: number;
  private readonly _initialPaidRewardIds: readonly string[];
  private readonly _commands: CampaignCommand[];
  private _seq: number;
  private _maxTick: number;

  constructor(params: {
    readonly scenarioId: string;
    readonly difficulty?: CampaignDifficultyId;
    readonly seed?: number;
    readonly initialPaidRewardIds?: readonly string[];
  }) {
    this.scenarioId = params.scenarioId;
    this.difficulty = params.difficulty ?? 'standard';
    this.seed =
      typeof params.seed === 'number' && Number.isFinite(params.seed) ? Math.trunc(params.seed) >>> 0 || 1 : 1337;
    this._initialPaidRewardIds = params.initialPaidRewardIds ? [...params.initialPaidRewardIds] : [];
    this._commands = [];
    this._seq = 0;
    this._maxTick = 0;
  }

  record<K extends CampaignCommandKind>(
    simTick: number,
    kind: K,
    payload: CampaignCommandPayloadMap[K],
    priority = 0
  ): CampaignCommandEntry<K> {
    const clampedTick = Math.max(0, Math.floor(simTick));
    this._seq += 1;
    if (clampedTick > this._maxTick) this._maxTick = clampedTick;
    const entry: CampaignCommandEntry<K> = {
      seq: this._seq,
      simTick: clampedTick,
      ...(priority !== 0 ? { priority } : {}),
      kind,
      payload,
    };
    this._commands.push(entry as CampaignCommand);
    return entry;
  }

  exportLog(totalTicks?: number): CampaignCommandLog {
    const resolvedTotal = Math.max(this._maxTick, Math.max(0, Math.floor(totalTicks ?? this._maxTick)));
    return {
      schemaVersion: CAMPAIGN_COMMAND_LOG_SCHEMA_VERSION,
      scenarioId: this.scenarioId,
      difficulty: this.difficulty,
      seed: this.seed,
      totalTicks: resolvedTotal,
      ...(this._initialPaidRewardIds.length > 0 ? { initialPaidRewardIds: [...this._initialPaidRewardIds] } : {}),
      commands: sortCampaignCommands(this._commands),
    };
  }
}

export function createCampaignCommandLog(params: {
  readonly scenarioId: string;
  readonly difficulty?: CampaignDifficultyId;
  readonly seed?: number;
  readonly totalTicks?: number;
  readonly initialPaidRewardIds?: readonly string[];
  readonly commands: readonly AnyCampaignCommandDraft[];
}): CampaignCommandLog {
  const recorder = new CampaignCommandLogRecorder({
    scenarioId: params.scenarioId,
    difficulty: params.difficulty,
    seed: params.seed,
    initialPaidRewardIds: params.initialPaidRewardIds,
  });
  for (const draft of params.commands) {
    recorder.record(draft.simTick, draft.kind, draft.payload as never, draft.priority ?? 0);
  }
  return recorder.exportLog(params.totalTicks);
}

export function isValidCampaignCommandLog(value: unknown): value is CampaignCommandLog {
  if (!value || typeof value !== 'object') return false;
  const log = value as Partial<CampaignCommandLog>;
  if (log.schemaVersion !== CAMPAIGN_COMMAND_LOG_SCHEMA_VERSION) return false;
  if (typeof log.scenarioId !== 'string' || log.scenarioId.length === 0) return false;
  if (log.difficulty !== 'gentle' && log.difficulty !== 'standard' && log.difficulty !== 'hard') return false;
  if (typeof log.seed !== 'number' || !Number.isInteger(log.seed) || log.seed < 0) return false;
  if (typeof log.totalTicks !== 'number' || !Number.isInteger(log.totalTicks) || log.totalTicks < 0) return false;
  if (!Array.isArray(log.commands)) return false;
  for (const cmd of log.commands) {
    if (!cmd || typeof cmd !== 'object') return false;
    const entry = cmd as Partial<CampaignCommand>;
    if (typeof entry.seq !== 'number' || !Number.isInteger(entry.seq) || entry.seq < 1) return false;
    if (typeof entry.simTick !== 'number' || !Number.isInteger(entry.simTick) || entry.simTick < 0) return false;
    if (typeof entry.kind !== 'string' || entry.kind.length === 0) return false;
    if (!entry.payload || typeof entry.payload !== 'object') return false;
  }
  return true;
}

export function serializeCampaignCommandLog(log: CampaignCommandLog): string {
  return canonicalJsonStringify(log);
}

export function parseCampaignCommandLog(raw: string): CampaignCommandLog {
  const parsed: unknown = JSON.parse(raw);
  if (!isValidCampaignCommandLog(parsed)) {
    throw new Error('Invalid campaign command log payload');
  }
  return parsed;
}

export function replayCampaignCommandLog(
  definition: CampaignScenarioRuntimeDef,
  log: CampaignCommandLog
): CampaignReplayResult {
  if (log.scenarioId !== definition.id) {
    throw new Error(`Command log scenarioId "${log.scenarioId}" does not match definition "${definition.id}"`);
  }

  const engine = new CampaignScenarioEngine(definition, {
    seed: log.seed,
    difficulty: log.difficulty,
    initialPaidRewardIds: log.initialPaidRewardIds,
  });

  const sorted = sortCampaignCommands(log.commands);
  const byTick = new Map<number, CampaignCommand[]>();
  for (const cmd of sorted) {
    let bucket = byTick.get(cmd.simTick);
    if (!bucket) {
      bucket = [];
      byTick.set(cmd.simTick, bucket);
    }
    bucket.push(cmd);
  }

  const tickZeroCommands = byTick.get(0);
  if (tickZeroCommands && tickZeroCommands.length > 0) {
    engine.evaluateTickZero(tickZeroCommands);
  }

  for (let tick = 1; tick <= log.totalTicks; tick++) {
    engine.step(CAMPAIGN_SIM_DT, byTick.get(tick));
  }

  const state = engine.serializeState();
  return {
    scenarioId: definition.id,
    seed: engine.seed,
    difficulty: engine.difficulty,
    finalTick: engine.simTick,
    finalSceneClockSec: engine.sceneClockSec,
    outcome: engine.outcome,
    outcomeReason: engine.outcomeReason,
    stateHash: engine.computeStateHash(),
    state,
    eventLog: engine.bus.exportLog(),
    runtimeEvents: engine.getRuntimeEvents(),
  };
}

export interface CampaignReplayVerification {
  readonly deterministic: boolean;
  readonly runA: CampaignReplayResult;
  readonly runB: CampaignReplayResult;
  readonly diffs: readonly string[];
}

export function verifyDeterministicReplay(
  definition: CampaignScenarioRuntimeDef,
  log: CampaignCommandLog,
  options?: { readonly reverseInputOrderOnRunB?: boolean }
): CampaignReplayVerification {
  const runA = replayCampaignCommandLog(definition, log);
  const logB: CampaignCommandLog = options?.reverseInputOrderOnRunB
    ? { ...log, commands: [...log.commands].reverse() }
    : log;
  const runB = replayCampaignCommandLog(definition, logB);

  const diffs: string[] = [];
  if (runA.stateHash !== runB.stateHash) {
    diffs.push(`stateHash mismatch: ${runA.stateHash} !== ${runB.stateHash}`);
  }
  if (canonicalJsonStringify(runA.state) !== canonicalJsonStringify(runB.state)) {
    diffs.push('serialized state snapshot mismatch');
  }
  if (canonicalJsonStringify(runA.eventLog) !== canonicalJsonStringify(runB.eventLog)) {
    diffs.push('campaign eventLog mismatch');
  }
  if (canonicalJsonStringify(runA.runtimeEvents) !== canonicalJsonStringify(runB.runtimeEvents)) {
    diffs.push('runtimeEvents log mismatch');
  }

  return {
    deterministic: diffs.length === 0,
    runA,
    runB,
    diffs,
  };
}
