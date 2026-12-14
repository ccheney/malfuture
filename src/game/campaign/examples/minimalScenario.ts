/**
 * Minimal deterministic example scenario proving the campaign contracts end-to-end:
 * - Validated `CampaignScenarioContract` (grounded in Ironbloom's opening sand-fan rehearsal)
 * - Side job lifecycle: accept -> abandon -> re-accept -> complete with one-time reward guard
 * - Checkpoint before an irreversible event + retry without duplicate favor payout + clean restart
 * - Publishes versioned typed events via `CampaignEventBus`
 */

import { IRONBLOOM_COMMAND } from '../commands/ironbloom.js';
import { createCampaignEventBus, type CampaignEventBus, type CampaignEventTiming } from '../events.js';
import {
  CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  DEFAULT_KNOWLEDGE_BOUNDARY,
  type CampaignCheckpointSnapshot,
  type CampaignCheckpointStateFields,
  type CampaignScenarioContract,
} from '../types.js';

export const MINIMAL_EXAMPLE_SCENARIO_ID = 'example-sand-fan-rehearsal' as const;
export const MINIMAL_SIDE_JOB_ID = 'example-sand-fan-rehearsal:side:lunch-tins' as const;
export const MINIMAL_SIDE_JOB_REWARD_ID = 'example-sand-fan-rehearsal:reward:repair-kit-shortcut' as const;
export const MINIMAL_CHECKPOINT_ID = 'example-sand-fan-rehearsal:cp:before-gate-commit' as const;
export const MINIMAL_IRREVERSIBLE_EVENT_ID = 'example-sand-fan-rehearsal:evt:gate-47-commit' as const;

export const MINIMAL_EXAMPLE_SCENARIO: CampaignScenarioContract = {
  schemaVersion: CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  id: MINIMAL_EXAMPLE_SCENARIO_ID,
  title: 'Sand fan rehearsal (minimal scenario)',
  commandId: 'ironbloom',
  sourceSheet: 'docs/campaign/operations/ironbloom/01.md',
  map: {
    ...IRONBLOOM_COMMAND.missions[0].map,
    districtTitle: 'The sand fan (rehearsal slice)',
  },
  economy: {
    basePreset: 'none',
    credits: 0,
    alloy: 0,
    depotOverflowDelivery: true,
    notes: 'Rehearsal detachment of three K-9 Strikers and one Cybertruck with no production.',
  },
  objectives: [
    {
      id: `${MINIMAL_EXAMPLE_SCENARIO_ID}:scout-may`,
      title: 'Reach May at the lay-by',
      priority: 'primary',
      kind: 'reach',
      targetCoords: ['B3'],
      requiresFriendlyWitness: true,
    },
    {
      id: `${MINIMAL_EXAMPLE_SCENARIO_ID}:commit-gate`,
      title: 'Escort both buses through Gate 47',
      priority: 'primary',
      kind: 'escort',
      targetCoords: ['B1'],
      prerequisites: [`${MINIMAL_EXAMPLE_SCENARIO_ID}:scout-may`],
      irreversible: true,
      requiresFriendlyWitness: true,
    },
  ],
  sideJobs: [
    {
      id: MINIMAL_SIDE_JOB_ID,
      title: 'Lunch for the downhill gang',
      acceptCoord: 'B5',
      returnCoord: 'B4',
      physicalRule:
        'Tiny Strikers fit under the soup-kitchen awning; delivering two tins lowers the B4–C4 clothesline.',
      canAbandonAnytime: true,
      waitsForDeliberateAction: true,
      rewardId: MINIMAL_SIDE_JOB_REWARD_ID,
      rewardSummary: 'One-time Nano-Repair Kit and open laundry shortcut',
      rewardPolicy: 'once_per_campaign',
      optional: true,
    },
  ],
  retry: {
    supportsCleanRestart: true,
    checkpoints: [
      {
        id: MINIMAL_CHECKPOINT_ID,
        label: 'First bus contacted before irreversible gate crossing',
        beforeIrreversibleEventId: MINIMAL_IRREVERSIBLE_EVENT_ID,
        triggerObjectiveId: `${MINIMAL_EXAMPLE_SCENARIO_ID}:scout-may`,
        preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
        preventDuplicateFavorPayout: true,
      },
    ],
    defeatConditions: ['All search units destroyed before crossing Gate 47'],
    recoveryNotes:
      'Retry restores right before Gate 47 commit without paying out the lunch favor twice; clean restart also offered.',
  },
  difficulty: {
    gentle: 'Beacon walker stays asleep at the pit',
    standard: 'Beacon walker activates when pit enters allied sight',
    hard: 'Beacon walker tracks loose wheel to bus wash',
    retainsAllTestimonyAndChoices: true,
  },
  knowledge: DEFAULT_KNOWLEDGE_BOUNDARY,
};

export type MinimalSideJobStatus = 'available' | 'active' | 'completed';
export type MinimalScenarioStatus = 'running' | 'victory' | 'defeat';

export interface MinimalScenarioRuntimeState extends CampaignCheckpointStateFields {
  readonly attemptNumber: number;
  readonly status: MinimalScenarioStatus;
  readonly scoutObjectiveDone: boolean;
  readonly irreversibleCommitted: boolean;
  readonly sideJobStatus: MinimalSideJobStatus;
  readonly paidRewardIds: readonly string[];
  readonly checkpoint: CampaignCheckpointSnapshot | null;
}

export interface MinimalScenarioSession {
  readonly scenario: CampaignScenarioContract;
  readonly bus: CampaignEventBus;
  getState(): MinimalScenarioRuntimeState;
  witnessLayby(unitId: number, timing: CampaignEventTiming): void;
  acceptSideJob(unitId: number, timing: CampaignEventTiming): void;
  abandonSideJob(reason: 'move_order' | 'returned_to_bay' | 'cancelled', timing: CampaignEventTiming): void;
  completeSideJob(timing: CampaignEventTiming): { readonly paidNow: boolean };
  saveCheckpointBeforeIrreversibleEvent(timing: CampaignEventTiming): CampaignCheckpointSnapshot;
  commitIrreversibleGateCrossing(timing: CampaignEventTiming): void;
  failAttempt(reason: string, timing: CampaignEventTiming): void;
  retryFromCheckpoint(timing: CampaignEventTiming): boolean;
  cleanRestart(timing: CampaignEventTiming): void;
}

export function createMinimalScenarioSession(options?: {
  readonly initialPaidRewardIds?: readonly string[];
}): MinimalScenarioSession {
  const bus = createCampaignEventBus({
    scenarioId: MINIMAL_EXAMPLE_SCENARIO.id,
    commandId: MINIMAL_EXAMPLE_SCENARIO.commandId,
  });

  // Campaign-scoped one-time favor payout ledger: retries never pay out the same favor twice.
  const paidRewardIds = new Set<string>(options?.initialPaidRewardIds ?? []);

  let attemptNumber = 1;
  let status: MinimalScenarioStatus = 'running';
  let scoutObjectiveDone = false;
  let irreversibleCommitted = false;
  let sideJobStatus: MinimalSideJobStatus = 'available';
  let roadState: Record<string, string> = { 'B4-C4': 'clothesline_blocked', B1: 'gate_open' };
  let civilianStates: Record<string, string> = { may: 'waiting_layby', brother: 'stranded_pit' };
  let attachedParcels: Record<string, string | null> = { striker_1: null };
  let publicKnowledgeIds: string[] = ['briefing:gate-47-clock'];
  let remainingWindowsSec: Record<string, number> = { shift_whistle: 180 };
  let dialogueLineVersions: Record<string, string> = { may_greeting: 'initial' };
  let checkpoint: CampaignCheckpointSnapshot | null = null;

  function snapshotState(): MinimalScenarioRuntimeState {
    return {
      attemptNumber,
      status,
      scoutObjectiveDone,
      irreversibleCommitted,
      sideJobStatus,
      paidRewardIds: [...paidRewardIds],
      roadState: { ...roadState },
      civilianStates: { ...civilianStates },
      attachedParcels: { ...attachedParcels },
      publicKnowledgeIds: [...publicKnowledgeIds],
      remainingWindowsSec: { ...remainingWindowsSec },
      dialogueLineVersions: { ...dialogueLineVersions },
      checkpoint,
    };
  }

  return {
    scenario: MINIMAL_EXAMPLE_SCENARIO,
    bus,
    getState: snapshotState,

    witnessLayby(unitId, timing) {
      if (scoutObjectiveDone) return;
      scoutObjectiveDone = true;
      civilianStates = { ...civilianStates, may: 'moving_to_parade_road' };
      publicKnowledgeIds = [...publicKnowledgeIds, 'witness:may-at-b3'];
      dialogueLineVersions = { ...dialogueLineVersions, may_greeting: 'waits_for_brother' };
      bus.publish(
        'discovery.witnessed',
        {
          discoveryId: 'witness:may-at-b3',
          coord: 'B3',
          witnessUnitId: unitId,
          witnessLabel: 'K-9 Striker',
          summary: 'May opens her doors at B3 and hands over the BROTHER spring clip.',
        },
        timing
      );
      bus.publish(
        'completion.objective_updated',
        { objectiveId: `${MINIMAL_EXAMPLE_SCENARIO_ID}:scout-may`, status: 'completed' },
        timing
      );
    },

    acceptSideJob(unitId, timing) {
      if (sideJobStatus !== 'available') return;
      sideJobStatus = 'active';
      attachedParcels = { ...attachedParcels, [`unit_${unitId}`]: 'dinner_tin' };
      bus.publish('side_job.accepted', { sideJobId: MINIMAL_SIDE_JOB_ID, unitId, acceptCoord: 'B5' }, timing);
    },

    abandonSideJob(reason, timing) {
      if (sideJobStatus !== 'active') return;
      sideJobStatus = 'available';
      attachedParcels = { striker_1: null };
      bus.publish('side_job.abandoned', { sideJobId: MINIMAL_SIDE_JOB_ID, reason }, timing);
    },

    completeSideJob(timing) {
      if (sideJobStatus !== 'active') return { paidNow: false };
      sideJobStatus = 'completed';
      attachedParcels = { striker_1: null };
      roadState = { ...roadState, 'B4-C4': 'shortcut_open' };

      const alreadyPaid = paidRewardIds.has(MINIMAL_SIDE_JOB_REWARD_ID);
      bus.publish(
        'scripted.route_changed',
        {
          routeId: 'B4-C4',
          coords: ['B4', 'C4'],
          state: 'opened',
          reason: 'Clothesline lowered after delivering two steel dinner tins.',
        },
        timing
      );
      bus.publish(
        'side_job.completed',
        {
          sideJobId: MINIMAL_SIDE_JOB_ID,
          rewardId: MINIMAL_SIDE_JOB_REWARD_ID,
          rewardAlreadyPaid: alreadyPaid,
        },
        timing
      );

      if (!alreadyPaid) {
        paidRewardIds.add(MINIMAL_SIDE_JOB_REWARD_ID);
        bus.publish(
          'reward.side_job_paid',
          {
            sideJobId: MINIMAL_SIDE_JOB_ID,
            rewardId: MINIMAL_SIDE_JOB_REWARD_ID,
            rewardSummary: 'One-time Nano-Repair Kit and open laundry shortcut',
            oneTimePaid: true,
          },
          timing
        );
        return { paidNow: true };
      }
      return { paidNow: false };
    },

    saveCheckpointBeforeIrreversibleEvent(timing) {
      checkpoint = {
        schemaVersion: CAMPAIGN_SCENARIO_SCHEMA_VERSION,
        checkpointId: MINIMAL_CHECKPOINT_ID,
        scenarioId: MINIMAL_EXAMPLE_SCENARIO_ID,
        savedAtTick: timing.simTick,
        savedAtSimSec: timing.simSec,
        roadState: { ...roadState },
        civilianStates: { ...civilianStates },
        attachedParcels: { ...attachedParcels },
        publicKnowledgeIds: [...publicKnowledgeIds],
        remainingWindowsSec: { ...remainingWindowsSec },
        dialogueLineVersions: { ...dialogueLineVersions },
        paidFavorIds: [...paidRewardIds],
      };
      bus.publish(
        'checkpoint.saved',
        {
          checkpointId: MINIMAL_CHECKPOINT_ID,
          beforeIrreversibleEventId: MINIMAL_IRREVERSIBLE_EVENT_ID,
          preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
          paidFavorCount: paidRewardIds.size,
        },
        timing
      );
      return checkpoint;
    },

    commitIrreversibleGateCrossing(timing) {
      if (!scoutObjectiveDone || status !== 'running') return;
      irreversibleCommitted = true;
      roadState = { ...roadState, B1: 'gate_weighed_closed' };
      status = 'victory';
      bus.publish(
        'order.issued',
        {
          orderId: `${MINIMAL_EXAMPLE_SCENARIO_ID}:order:cross-gate`,
          objectiveId: `${MINIMAL_EXAMPLE_SCENARIO_ID}:commit-gate`,
          issuer: 'Forge-Marshal',
          summary: 'Escort May and Brother over Gate 47 scale.',
          coord: 'B1',
        },
        timing
      );
      bus.publish(
        'completion.objective_updated',
        { objectiveId: `${MINIMAL_EXAMPLE_SCENARIO_ID}:commit-gate`, status: 'completed' },
        timing
      );
      bus.publish(
        'completion.mission_finished',
        { missionId: MINIMAL_EXAMPLE_SCENARIO_ID, outcome: 'victory', difficulty: 'standard' },
        timing
      );
    },

    failAttempt(reason, timing) {
      if (status !== 'running') return;
      status = 'defeat';
      bus.publish(
        'completion.mission_finished',
        { missionId: MINIMAL_EXAMPLE_SCENARIO_ID, outcome: 'defeat', difficulty: 'standard', reason },
        timing
      );
    },

    retryFromCheckpoint(timing) {
      if (!checkpoint) return false;
      attemptNumber += 1;
      status = 'running';
      irreversibleCommitted = false;
      roadState = { ...checkpoint.roadState };
      civilianStates = { ...checkpoint.civilianStates };
      attachedParcels = { ...checkpoint.attachedParcels };
      publicKnowledgeIds = [...checkpoint.publicKnowledgeIds];
      remainingWindowsSec = { ...checkpoint.remainingWindowsSec };
      dialogueLineVersions = { ...checkpoint.dialogueLineVersions };
      scoutObjectiveDone = checkpoint.publicKnowledgeIds.includes('witness:may-at-b3');
      // Restore side-job state to pre-checkpoint if it wasn't open yet, while preserving one-time paidRewardIds
      sideJobStatus = roadState['B4-C4'] === 'shortcut_open' ? 'completed' : 'available';
      for (const favorId of checkpoint.paidFavorIds) paidRewardIds.add(favorId);

      bus.publish(
        'retry.restored_checkpoint',
        {
          checkpointId: checkpoint.checkpointId,
          attemptNumber,
          duplicatePayoutsBlocked: [...paidRewardIds],
        },
        timing
      );
      return true;
    },

    cleanRestart(timing) {
      attemptNumber += 1;
      status = 'running';
      scoutObjectiveDone = false;
      irreversibleCommitted = false;
      sideJobStatus = 'available';
      roadState = { 'B4-C4': 'clothesline_blocked', B1: 'gate_open' };
      civilianStates = { may: 'waiting_layby', brother: 'stranded_pit' };
      attachedParcels = { striker_1: null };
      publicKnowledgeIds = ['briefing:gate-47-clock'];
      remainingWindowsSec = { shift_whistle: 180 };
      dialogueLineVersions = { may_greeting: 'initial' };
      checkpoint = null;

      bus.publish(
        'retry.clean_restart',
        {
          attemptNumber,
          clearedCheckpoints: true,
        },
        timing
      );
    },
  };
}
