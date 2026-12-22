/**
 * Versioned, deterministic typed event contracts and publisher bus for MALFUTURE campaign scenarios.
 * Covers discovery, orders, scripted changes, completion, rewards, side jobs, checkpoints, retries,
 * and Core relay handoffs with stable IDs and schema versioning.
 */

import {
  CAMPAIGN_EVENT_SCHEMA_VERSION,
  type CampaignBroadcastId,
  type CampaignCheckpointPreservedField,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignEndingId,
  type CampaignHomeVisitId,
  type CampaignMissionId,
  type SurveyGridCoord,
} from './types.js';

export type CampaignEventCategory =
  | 'discovery'
  | 'order'
  | 'scripted'
  | 'completion'
  | 'reward'
  | 'side_job'
  | 'checkpoint'
  | 'retry';

export interface CampaignEventPayloadMap {
  'discovery.witnessed': {
    readonly discoveryId: string;
    readonly coord: SurveyGridCoord;
    readonly witnessUnitId?: number;
    readonly witnessLabel: string;
    readonly summary: string;
    readonly stealthRevealed?: boolean;
  };
  'discovery.archive_read': {
    readonly archiveId: string;
    readonly title: string;
    readonly coord?: SurveyGridCoord;
  };
  'discovery.landmark_surveyed': {
    readonly landmarkId: string;
    readonly coord: SurveyGridCoord;
    readonly revealedInBriefing: boolean;
  };
  'order.issued': {
    readonly orderId: string;
    readonly objectiveId?: string;
    readonly issuer: string;
    readonly summary: string;
    readonly coord?: SurveyGridCoord;
  };
  'order.broadcast_played': {
    readonly broadcastId: CampaignBroadcastId;
    readonly skipped: boolean;
    readonly briefingSummaryRetained: true;
  };
  'order.docking_committed': {
    readonly endingId: CampaignEndingId;
    readonly carrierUnitId?: number;
    readonly coreId: string;
  };
  'order.lift_selected': {
    readonly endingId: CampaignEndingId;
    readonly commandId: CampaignCommandId;
    readonly optionId: string;
    readonly roadName: string;
  };
  'scripted.phase_changed': {
    readonly phaseId: string;
    readonly previousPhaseId: string | null;
    readonly reason: string;
  };
  'scripted.route_changed': {
    readonly routeId: string;
    readonly coords: readonly SurveyGridCoord[];
    readonly state: 'opened' | 'closed' | 'diverted' | 'collapsed';
    readonly reason: string;
  };
  'scripted.hazard_triggered': {
    readonly hazardId: string;
    readonly coord: SurveyGridCoord;
    readonly active: boolean;
    readonly summary: string;
  };
  'scripted.relay_handoff': {
    readonly handoffOrder: 1 | 2 | 3 | 4 | 5 | 6;
    readonly fromCommandId: CampaignCommandId | 'site';
    readonly toCommandId: CampaignCommandId | 'joint';
    readonly carrierUnitType: string;
    readonly plateCoord: SurveyGridCoord;
    readonly coreRecovered: boolean;
  };
  'completion.objective_updated': {
    readonly objectiveId: string;
    readonly status: 'active' | 'completed' | 'failed' | 'superseded';
    readonly progress?: number;
    readonly target?: number;
  };
  'completion.mission_finished': {
    readonly missionId: CampaignMissionId | string;
    readonly outcome: 'victory' | 'defeat';
    readonly difficulty: CampaignDifficultyId;
    readonly reason?: string;
  };
  'completion.home_visit_resolved': {
    readonly homeVisitId: CampaignHomeVisitId;
    readonly outcome: 'completed' | 'declined';
    readonly archivedForReplay: boolean;
  };
  'completion.ending_finished': {
    readonly endingId: CampaignEndingId;
    readonly commandId: CampaignCommandId;
    readonly chosenLiftOptionId: string;
  };
  'reward.plan_unlocked': {
    readonly commandId: CampaignCommandId;
    readonly missionId: CampaignMissionId;
    readonly unlockedBuildings: readonly string[];
    readonly unlockedUnits: readonly string[];
    readonly unlockedResearch: readonly string[];
    readonly unlockedDoctrines: readonly string[];
    readonly unlockedDirectives: readonly string[];
  };
  'reward.field_grant_delivered': {
    readonly grantId: string;
    readonly credits: number;
    readonly alloy: number;
    readonly heldAtDepotOverflow: boolean;
    readonly prepaidStructure?: string;
  };
  'reward.side_job_paid': {
    readonly sideJobId: string;
    readonly rewardId: string;
    readonly rewardSummary: string;
    readonly oneTimePaid: true;
  };
  'side_job.available': {
    readonly sideJobId: string;
    readonly title: string;
    readonly acceptCoord: SurveyGridCoord;
  };
  'side_job.accepted': {
    readonly sideJobId: string;
    readonly unitId?: number;
    readonly acceptCoord: SurveyGridCoord;
  };
  'side_job.progressed': {
    readonly sideJobId: string;
    readonly stepId: string;
    readonly summary: string;
  };
  'side_job.abandoned': {
    readonly sideJobId: string;
    readonly reason: 'move_order' | 'returned_to_bay' | 'cancelled';
  };
  'side_job.completed': {
    readonly sideJobId: string;
    readonly rewardId: string;
    readonly rewardAlreadyPaid: boolean;
  };
  'checkpoint.saved': {
    readonly checkpointId: string;
    readonly beforeIrreversibleEventId: string;
    readonly preservedFields: readonly CampaignCheckpointPreservedField[];
    readonly paidFavorCount: number;
  };
  'retry.restored_checkpoint': {
    readonly checkpointId: string;
    readonly attemptNumber: number;
    readonly duplicatePayoutsBlocked: readonly string[];
  };
  'retry.clean_restart': {
    readonly attemptNumber: number;
    readonly clearedCheckpoints: boolean;
  };
}

export type CampaignEventKind = keyof CampaignEventPayloadMap;

const EVENT_KIND_TO_CATEGORY: Readonly<Record<CampaignEventKind, CampaignEventCategory>> = {
  'discovery.witnessed': 'discovery',
  'discovery.archive_read': 'discovery',
  'discovery.landmark_surveyed': 'discovery',
  'order.issued': 'order',
  'order.broadcast_played': 'order',
  'order.docking_committed': 'order',
  'order.lift_selected': 'order',
  'scripted.phase_changed': 'scripted',
  'scripted.route_changed': 'scripted',
  'scripted.hazard_triggered': 'scripted',
  'scripted.relay_handoff': 'scripted',
  'completion.objective_updated': 'completion',
  'completion.mission_finished': 'completion',
  'completion.home_visit_resolved': 'completion',
  'completion.ending_finished': 'completion',
  'reward.plan_unlocked': 'reward',
  'reward.field_grant_delivered': 'reward',
  'reward.side_job_paid': 'reward',
  'side_job.available': 'side_job',
  'side_job.accepted': 'side_job',
  'side_job.progressed': 'side_job',
  'side_job.abandoned': 'side_job',
  'side_job.completed': 'side_job',
  'checkpoint.saved': 'checkpoint',
  'retry.restored_checkpoint': 'retry',
  'retry.clean_restart': 'retry',
};

export const CAMPAIGN_EVENT_KINDS = Object.keys(EVENT_KIND_TO_CATEGORY) as readonly CampaignEventKind[];

export function getCampaignEventCategory(kind: CampaignEventKind): CampaignEventCategory {
  return EVENT_KIND_TO_CATEGORY[kind];
}

export interface CampaignEventTiming {
  readonly simTick: number;
  readonly simSec: number;
}

export interface CampaignEventEnvelope<K extends CampaignEventKind = CampaignEventKind> {
  readonly schemaVersion: typeof CAMPAIGN_EVENT_SCHEMA_VERSION;
  readonly id: string;
  readonly seq: number;
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly category: CampaignEventCategory;
  readonly kind: K;
  readonly simTick: number;
  readonly simSec: number;
  readonly payload: CampaignEventPayloadMap[K];
}

export type CampaignEvent = {
  [K in CampaignEventKind]: CampaignEventEnvelope<K>;
}[CampaignEventKind];

export interface CampaignEventLog {
  readonly schemaVersion: typeof CAMPAIGN_EVENT_SCHEMA_VERSION;
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly lastSeq: number;
  readonly events: readonly CampaignEvent[];
}

export interface CampaignEventBusContext {
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly initialSeq?: number;
}

export interface CampaignEventBus {
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  publish<K extends CampaignEventKind>(
    kind: K,
    payload: CampaignEventPayloadMap[K],
    timing: CampaignEventTiming
  ): CampaignEventEnvelope<K>;
  subscribe(listener: (event: CampaignEvent) => void): () => void;
  subscribeCategory(category: CampaignEventCategory, listener: (event: CampaignEvent) => void): () => void;
  subscribeKind<K extends CampaignEventKind>(kind: K, listener: (event: CampaignEventEnvelope<K>) => void): () => void;
  getHistory(): readonly CampaignEvent[];
  getSeq(): number;
  exportLog(): CampaignEventLog;
}

export function formatCampaignEventId(scenarioId: string, seq: number, kind: CampaignEventKind): string {
  return `${scenarioId}:${seq}:${kind}`;
}

export function createCampaignEvent<K extends CampaignEventKind>(params: {
  readonly scenarioId: string;
  readonly commandId: CampaignCommandId;
  readonly seq: number;
  readonly kind: K;
  readonly payload: CampaignEventPayloadMap[K];
  readonly timing: CampaignEventTiming;
}): CampaignEventEnvelope<K> {
  const { scenarioId, commandId, seq, kind, payload, timing } = params;
  return {
    schemaVersion: CAMPAIGN_EVENT_SCHEMA_VERSION,
    id: formatCampaignEventId(scenarioId, seq, kind),
    seq,
    scenarioId,
    commandId,
    category: EVENT_KIND_TO_CATEGORY[kind],
    kind,
    simTick: timing.simTick,
    simSec: timing.simSec,
    payload,
  };
}

export function isValidCampaignEventEnvelope(value: unknown): value is CampaignEvent {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CampaignEventEnvelope>;
  if (candidate.schemaVersion !== CAMPAIGN_EVENT_SCHEMA_VERSION) return false;
  if (typeof candidate.seq !== 'number' || !Number.isInteger(candidate.seq) || candidate.seq < 1) return false;
  if (typeof candidate.scenarioId !== 'string' || candidate.scenarioId.length === 0) return false;
  if (typeof candidate.commandId !== 'string' || candidate.commandId.length === 0) return false;
  if (typeof candidate.kind !== 'string' || !(candidate.kind in EVENT_KIND_TO_CATEGORY)) return false;
  const kind = candidate.kind as CampaignEventKind;
  if (candidate.category !== EVENT_KIND_TO_CATEGORY[kind]) return false;
  if (candidate.id !== formatCampaignEventId(candidate.scenarioId, candidate.seq, kind)) return false;
  if (typeof candidate.simTick !== 'number' || !Number.isInteger(candidate.simTick) || candidate.simTick < 0) {
    return false;
  }
  if (typeof candidate.simSec !== 'number' || !Number.isFinite(candidate.simSec) || candidate.simSec < 0) return false;
  return Boolean(candidate.payload && typeof candidate.payload === 'object');
}

export function createCampaignEventBus(context: CampaignEventBusContext): CampaignEventBus {
  let seq = context.initialSeq ?? 0;
  const history: CampaignEvent[] = [];
  const allListeners = new Set<(event: CampaignEvent) => void>();
  const categoryListeners = new Map<CampaignEventCategory, Set<(event: CampaignEvent) => void>>();
  const kindListeners = new Map<CampaignEventKind, Set<(event: CampaignEvent) => void>>();

  return {
    scenarioId: context.scenarioId,
    commandId: context.commandId,
    publish<K extends CampaignEventKind>(
      kind: K,
      payload: CampaignEventPayloadMap[K],
      timing: CampaignEventTiming
    ): CampaignEventEnvelope<K> {
      seq += 1;
      const event = createCampaignEvent({
        scenarioId: context.scenarioId,
        commandId: context.commandId,
        seq,
        kind,
        payload,
        timing,
      });
      const unionEvent = event as CampaignEvent;
      history.push(unionEvent);
      for (const listener of allListeners) listener(unionEvent);
      const byCategory = categoryListeners.get(event.category);
      if (byCategory) {
        for (const listener of byCategory) listener(unionEvent);
      }
      const byKind = kindListeners.get(kind);
      if (byKind) {
        for (const listener of byKind) listener(unionEvent);
      }
      return event;
    },
    subscribe(listener) {
      allListeners.add(listener);
      return () => {
        allListeners.delete(listener);
      };
    },
    subscribeCategory(category, listener) {
      let set = categoryListeners.get(category);
      if (!set) {
        set = new Set();
        categoryListeners.set(category, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    subscribeKind<K extends CampaignEventKind>(kind: K, listener: (event: CampaignEventEnvelope<K>) => void) {
      let set = kindListeners.get(kind);
      if (!set) {
        set = new Set();
        kindListeners.set(kind, set);
      }
      const wrapped = listener as (event: CampaignEvent) => void;
      set.add(wrapped);
      return () => {
        set.delete(wrapped);
      };
    },
    getHistory() {
      return [...history];
    },
    getSeq() {
      return seq;
    },
    exportLog() {
      return {
        schemaVersion: CAMPAIGN_EVENT_SCHEMA_VERSION,
        scenarioId: context.scenarioId,
        commandId: context.commandId,
        lastSeq: seq,
        events: [...history],
      };
    },
  };
}
