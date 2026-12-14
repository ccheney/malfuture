/**
 * Four named, deterministic campaign rehearsal fixtures (#335):
 *  1. `sample-clean-win` — Glassbone 01 ("The long way round" on Narrow Street) clean victory
 *     with briefing pause separation, optional side job & one-time reward, and intact chapter 1 roster.
 *  2. `sample-deliberate-failure` — Aurelia 01 ("Welcome home" on Flooded Harbor) with
 *     `minimum_surviving` force on `hard` difficulty expiring a staged sluice timer -> clean defeat.
 *  3. `sample-retry` — Ironbloom 01 ("Six minutes past") reversing discovery order (Brother -> May),
 *     paying a one-time side-job reward, checkpointing before Gate 47, failing attempt 1, rolling
 *     back on checkpoint retry while blocking duplicate payout, and winning cleanly on attempt 2.
 *  4. `sample-blocked-path` — Glassbone 01 on `INACCESSIBLE_PICKUP_FIXTURE_SPEC` catching an
 *     inaccessible mandatory pickup, a courier drop onto an unwalkable seep tile, and a collapsed
 *     bridge dead end while keeping production unlock rules intact.
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import { getCampaignMission } from '../catalog.js';
import type { CampaignMissionId, CampaignSideJobSpec } from '../types.js';
import {
  FLOODED_HARBOR_CAMPAIGN_SPEC,
  INACCESSIBLE_PICKUP_FIXTURE_SPEC,
  NARROW_STREET_CAMPAIGN_SPEC,
} from '../../map/campaign/index.js';
import { runCampaignRehearsal, verifyRehearsalSampleExpectations } from './runner.js';
import type {
  CampaignRehearsalSampleFixture,
  CampaignRehearsalSampleId,
  CampaignRehearsalSampleVerification,
} from './types.js';

function missionSideJobOrThrow(missionId: CampaignMissionId): CampaignSideJobSpec {
  const mission = getCampaignMission(missionId);
  if (!mission?.sideJob) {
    throw new Error(`Expected mission "${missionId}" to declare a sideJob.`);
  }
  return mission.sideJob;
}

const GLASSBONE_01_SIDE_JOB = missionSideJobOrThrow('glassbone-01');
const IRONBLOOM_01_SIDE_JOB = missionSideJobOrThrow('ironbloom-01');

// =============================================================================
// 1. SAMPLE CLEAN WIN — Glassbone 01 ("The long way round") on Narrow Street
// =============================================================================
export const SAMPLE_CLEAN_WIN: CampaignRehearsalSampleFixture = {
  id: 'sample-clean-win',
  title: 'Narrow Street Clean Victory (Glassbone 01)',
  summary:
    'Standard detachment on Blackout Megaplex completes the optional wax-record side job for a one-time reward, pauses for briefing, saves checkpoint before night intake, and delivers the medicine packet cleanly with Chapter 1 production rules intact.',
  request: {
    id: 'sample-clean-win',
    label: 'Glassbone 01 · Clean Win Rehearsal',
    commandId: 'glassbone',
    missionId: 'glassbone-01',
    mapSpec: NARROW_STREET_CAMPAIGN_SPEC,
    seed: 33501,
    difficulty: 'standard',
    briefingSurveyedCoords: ['C5', 'C1'],
    forcePreset: {
      preset: 'standard',
      label: 'Delta-Bike + Alley Runner Detachment',
      credits: 0,
      alloy: 0,
      units: [
        {
          id: 101,
          type: 'scout',
          label: 'Yellow Delta-Bike',
          movementClass: 'wheeled',
          coord: 'C5',
          hp: 110,
          borrowed: true,
        },
        {
          id: 102,
          type: 'droid',
          label: 'Alley Messenger',
          movementClass: 'infantry',
          coord: 'C5',
          hp: 90,
          borrowed: true,
        },
      ],
    },
    runtimeExtensions: {
      objectiveOverrides: {
        'glassbone-01:bridge-street-eyes': {
          completeWhen: { kind: 'discovery', discoveryId: 'street-eye-relay' },
        },
        'glassbone-01:deliver-medicine': {
          completeWhen: {
            kind: 'all',
            conditions: [
              { kind: 'objective_status', objectiveId: 'glassbone-01:bridge-street-eyes', status: 'completed' },
              { kind: 'flag_equals', flag: 'medicine_delivered', value: true },
            ],
          },
        },
      },
      discoveries: [
        {
          id: 'street-eye-relay',
          coord: 'D4',
          title: 'Hinge Deck Street-Eye',
          summary: 'Street-eye beam links across the fallen avenue trench toward Saint Orra.',
          requestCheckpointId: 'glassbone-01:cp:deck-lit',
        },
        {
          id: 'night-intake-doors',
          coord: 'D1',
          title: 'Saint Orra Night Intake',
          summary: 'Plain revolving glass doors lit by five fading backup lamps.',
        },
      ],
      timers: [
        {
          id: 'backup-lamps',
          label: 'Five Saint Orra backup lamps',
          startTriggerId: 'lamps-countdown-start',
          stopWhen: { kind: 'flag_equals', flag: 'medicine_delivered', value: true },
          durationSec: 12,
          warningThresholdsSec: [6, 3],
          defeatOnExpire: true,
          expireDefeatReason: 'campaign_defeat:backup_lamps_faded',
          coord: 'D1',
        },
      ],
      sideJobs: [
        {
          spec: GLASSBONE_01_SIDE_JOB,
          targetProgress: 1,
          parcelId: 'unwarped_wax_record',
          reward: {
            id: GLASSBONE_01_SIDE_JOB.rewardId,
            summary: GLASSBONE_01_SIDE_JOB.rewardSummary,
            credits: 400,
            alloy: 80,
            storyFlags: { cassette_baths_record_unwarped: true },
            sideJobId: GLASSBONE_01_SIDE_JOB.id,
          },
          onCompleteRouteChange: {
            routeId: 'hinge-deck-latch',
            coords: ['D4', 'D3', 'D2'],
            state: 'opened',
            reason: 'Maintenance cart holds the hinge deck flat after unwarped record delivery.',
          },
        },
      ],
      triggers: [
        {
          id: 'lamps-countdown-start',
          when: { kind: 'discovery', discoveryId: 'street-eye-relay' },
          actions: [{ kind: 'set_phase', phaseId: 'lamp_run', reason: 'Street-eye relay active' }],
        },
        {
          id: 'packet-handed-over',
          actions: [
            { kind: 'commit_irreversible', eventId: 'glassbone-01:evt:blackout-lamp-timer' },
            { kind: 'set_flag', flag: 'medicine_delivered', value: true },
          ],
        },
      ],
    },
    steps: [
      // Audit Chapter 1 roster rules: borrowed scout, future tank, and restricted towrig must all be denied
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'scout' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'tank' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'towrig' } },
      // Pause battle clock for a 2-second briefing cutaway (ticks 4..44 => 2000ms pausedBriefingMs)
      { simTick: 4, kind: 'briefing.pause', payload: { paused: true, reason: 'dispatch_briefing' } },
      { simTick: 44, kind: 'briefing.pause', payload: { paused: false, reason: 'dispatch_briefing' } },
      // Bike 101 picks up mandatory medicine packet at B5; Messenger 102 takes optional wax record via Salt Alley
      { simTick: 46, kind: 'unit.move', payload: { unitId: 101, coord: 'B5' } },
      { simTick: 47, kind: 'parcel.pickup', payload: { parcelId: 'sealed-medicine-packet', unitId: 101 } },
      { simTick: 48, kind: 'unit.move', payload: { unitId: 102, coord: 'B5' } },
      { simTick: 49, kind: 'side_job.accept', payload: { sideJobId: GLASSBONE_01_SIDE_JOB.id, unitId: 102 } },
      { simTick: 54, kind: 'unit.move', payload: { unitId: 102, coord: 'E4' } },
      {
        simTick: 56,
        kind: 'side_job.progress',
        payload: {
          sideJobId: GLASSBONE_01_SIDE_JOB.id,
          stepId: 'deliver-unwarped-wax',
          summary: 'Delivered wax record dry via Salt Alley to the cassette baths.',
        },
      },
      // Bike 101 lights the street-eye relay at D4 (saves checkpoint) then completes delivery at D1
      {
        simTick: 60,
        kind: 'unit.move',
        payload: { unitId: 101, coord: 'D4', witnessDiscoveryId: 'street-eye-relay' },
      },
      {
        simTick: 72,
        kind: 'unit.move',
        payload: { unitId: 101, coord: 'D1', witnessDiscoveryId: 'night-intake-doors' },
      },
      { simTick: 74, kind: 'parcel.deliver', payload: { parcelId: 'sealed-medicine-packet', coord: 'D1' } },
      { simTick: 75, kind: 'trigger.fire', payload: { triggerId: 'packet-handed-over' } },
    ],
    totalTicks: 90,
  },
  expectations: {
    expectedOutcome: 'victory',
    expectErrors: false,
    requireChapterRosterIntact: true,
    minPausedBriefingMs: 2000,
  },
};

// =============================================================================
// 2. SAMPLE DELIBERATE FAILURE — Aurelia 01 ("Welcome home") Minimum Surviving Force
// =============================================================================
export const SAMPLE_DELIBERATE_FAILURE: CampaignRehearsalSampleFixture = {
  id: 'sample-deliberate-failure',
  title: 'Flooded Harbor Minimum-Force Defeat (Aurelia 01)',
  summary:
    'Single surviving Valkyrie Skimmer on Hard difficulty rescues Inspector Soma, arms the hard-scaled sluice tide timer, and deliberately misses the sea-gate window to verify a clean defeat report with intact Chapter 1 unlocks.',
  request: {
    id: 'sample-deliberate-failure',
    label: 'Aurelia 01 · Deliberate Failure Rehearsal',
    commandId: 'aurelia',
    missionId: 'aurelia-01',
    mapSpec: FLOODED_HARBOR_CAMPAIGN_SPEC,
    seed: 33502,
    difficulty: 'hard',
    forcePreset: 'minimum_surviving',
    briefingSurveyedCoords: ['B5', 'C1'],
    runtimeExtensions: {
      objectiveOverrides: {
        'aurelia-01:recover-shore-party': {
          completeWhen: { kind: 'discoveries_all', discoveryIds: ['soma-party', 'freight-transfer'] },
        },
        'aurelia-01:open-sea-gate': {
          completeWhen: { kind: 'discovery', discoveryId: 'sea-gate-sluice' },
          failWhen: { kind: 'timer_status', timerId: 'tide-sluice-window', status: 'expired' },
          failDefeatReason: 'campaign_defeat:sea_gate_tide_missed',
        },
      },
      discoveries: [
        {
          id: 'soma-party',
          coord: 'C4',
          title: 'Inspector Soma on Last Span',
          summary: 'Soma flags down the solo hover coupe before the broken harbor span.',
          onDiscoverTriggerId: 'harbor-tide-siren',
        },
        {
          id: 'freight-transfer',
          coord: 'A5',
          title: 'Freight Shed Transfer Bay',
          summary: 'Survey charts secured inside the freight shed bay.',
        },
        {
          id: 'sea-gate-sluice',
          coord: 'C1',
          title: 'Gate House Control Sluice',
          summary: 'Manual lock controls overlooking Number Nine cut.',
        },
      ],
      timers: [
        {
          id: 'tide-sluice-window',
          label: 'White-tide sluice closing window',
          startTriggerId: 'harbor-tide-siren',
          durationSec: 5, // Hard difficulty scales 5s * 0.8 => 4.0s (80 ticks)
          warningThresholdsSec: [2, 1],
          defeatOnExpire: true,
          expireDefeatReason: 'campaign_defeat:sea_gate_tide_missed',
          coord: 'C1',
        },
      ],
      triggers: [
        {
          id: 'harbor-tide-siren',
          actions: [{ kind: 'set_phase', phaseId: 'tide_rising', reason: 'Launch siren draws harbor raiders' }],
        },
      ],
    },
    steps: [
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'skimmer' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'building', itemId: 'sleeper' } },
      { simTick: 8, kind: 'unit.move', payload: { unitId: 101, coord: 'C4', witnessDiscoveryId: 'soma-party' } },
      { simTick: 10, kind: 'parcel.pickup', payload: { parcelId: 'shore-party-soma', unitId: 101 } },
      { simTick: 20, kind: 'unit.move', payload: { unitId: 101, coord: 'A5', witnessDiscoveryId: 'freight-transfer' } },
      { simTick: 22, kind: 'parcel.deliver', payload: { parcelId: 'shore-party-soma', coord: 'A5' } },
      // Deliberately remain off C1 while the 4.0s hard-scaled tide timer expires at tick 88
    ],
    totalTicks: 105,
  },
  expectations: {
    expectedOutcome: 'defeat',
    expectErrors: false,
    requireChapterRosterIntact: true,
  },
};

// =============================================================================
// 3. SAMPLE RETRY — Ironbloom 01 ("Six minutes past") Checkpoint + No Double Pay
// =============================================================================
export const SAMPLE_RETRY: CampaignRehearsalSampleFixture = {
  id: 'sample-retry',
  title: 'Sand Fan Checkpoint Retry & Reward Guard (Ironbloom 01)',
  summary:
    'Rehearses reverse discovery order (Brother -> May), pays the lunch side-job reward once, checkpoints before Gate 47, fails attempt 1 when the whistle expires, rolls back via retry.checkpoint, blocks duplicate reward payout, and wins cleanly on attempt 2.',
  request: {
    id: 'sample-retry',
    label: 'Ironbloom 01 · Checkpoint Retry Rehearsal',
    commandId: 'ironbloom',
    missionId: 'ironbloom-01',
    seed: 33503,
    difficulty: 'standard',
    forcePreset: 'standard',
    briefingSurveyedCoords: ['B1', 'C5'],
    runtimeExtensions: {
      objectiveOverrides: {
        'ironbloom-01:find-buses': {
          completeWhen: { kind: 'discoveries_all', discoveryIds: ['may-layby', 'brother-pit'] },
        },
        'ironbloom-01:clear-pit': {
          holdId: 'rim-repair-hold',
          completeWhen: { kind: 'hold_completed', holdId: 'rim-repair-hold' },
        },
        'ironbloom-01:return-buses': {
          completeWhen: {
            kind: 'all',
            conditions: [
              { kind: 'objective_status', objectiveId: 'ironbloom-01:clear-pit', status: 'completed' },
              { kind: 'trigger_fired', triggerId: 'gate-47-scale-crossed' },
            ],
          },
        },
      },
      discoveries: [
        {
          id: 'brother-pit',
          coord: 'D4',
          title: "Brother's Pit",
          summary: 'Found Brother up on jacks first; Tack waves the Strikers down.',
          dialogueKey: 'brother_line',
          defaultLineVersion: 'found_before_may',
          lineVersionWhenPresent: { 'may-layby': 'clip_already_carried' },
          requestCheckpointId: 'ironbloom-01:cp:first-driver',
        },
        {
          id: 'may-layby',
          coord: 'B3',
          title: "May's Lay-by",
          summary: 'May hands over the spring clip after hearing Brother is already located.',
          dialogueKey: 'may_line',
          defaultLineVersion: 'first_contact',
          lineVersionWhenPresent: { 'brother-pit': 'brother_already_located' },
        },
      ],
      holds: [
        {
          id: 'rim-repair-hold',
          label: 'Guard Tack hammering Brother rim',
          coord: 'D4',
          durationSec: 1.5,
          onVacated: 'pause',
          onContested: 'pause',
          objectiveId: 'ironbloom-01:clear-pit',
          enabledWhen: { kind: 'discovery', discoveryId: 'brother-pit' },
        },
      ],
      timers: [
        {
          id: 'shift-whistle',
          label: 'Gate 47 shift whistle',
          startTriggerId: 'arm-shift-whistle',
          stopWhen: { kind: 'trigger_fired', triggerId: 'gate-47-scale-crossed' },
          durationSec: 3,
          warningThresholdsSec: [1],
          defeatOnExpire: true,
          expireDefeatReason: 'campaign_defeat:shift_whistle_expired',
          coord: 'B1',
        },
      ],
      sideJobs: [
        {
          spec: IRONBLOOM_01_SIDE_JOB,
          targetProgress: 1,
          parcelId: 'dinner_tins',
          reward: {
            id: IRONBLOOM_01_SIDE_JOB.rewardId,
            summary: IRONBLOOM_01_SIDE_JOB.rewardSummary,
            credits: 500,
            alloy: 120,
            storyFlags: { laundry_gate_preopened: true },
            sideJobId: IRONBLOOM_01_SIDE_JOB.id,
          },
          onCompleteRouteChange: {
            routeId: 'B4-C4',
            coords: ['B4', 'C4'],
            state: 'opened',
            reason: 'Downhill gang lowered the clothesline shortcut.',
          },
        },
      ],
      triggers: [
        {
          id: 'arm-shift-whistle',
          actions: [{ kind: 'set_phase', phaseId: 'whistle_armed', reason: 'Shift Two whistle armed' }],
        },
        {
          id: 'gate-47-scale-crossed',
          actions: [
            { kind: 'commit_irreversible', eventId: 'ironbloom-01:evt:gate-47-crossing' },
            { kind: 'set_phase', phaseId: 'gate_weighed', reason: 'Ten tons even plus lunch' },
          ],
        },
      ],
      initialState: {
        roadState: { 'B4-C4': 'clothesline_blocked', B1: 'gate_open' },
        civilianStates: { may: 'waiting_layby', brother: 'on_jacks' },
      },
    },
    steps: [
      // Audit Chapter 1 Ironbloom production restrictions
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'scout' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'building', itemId: 'droidbay' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'building', itemId: 'aegis_dome' } },
      // Complete optional lunch side job BEFORE checkpoint -> one-time reward paid once
      { simTick: 4, kind: 'unit.move', payload: { unitId: 101, coord: 'B5' } },
      { simTick: 5, kind: 'side_job.accept', payload: { sideJobId: IRONBLOOM_01_SIDE_JOB.id, unitId: 101 } },
      { simTick: 8, kind: 'unit.move', payload: { unitId: 101, coord: 'B4' } },
      {
        simTick: 9,
        kind: 'side_job.progress',
        payload: {
          sideJobId: IRONBLOOM_01_SIDE_JOB.id,
          stepId: 'deliver-tins',
          summary: 'Delivered both steel dinner tins under the low awning.',
        },
      },
      // Reverse discovery order: find Brother at D4 first -> triggers checkpoint ironbloom-01:cp:first-driver
      { simTick: 12, kind: 'unit.move', payload: { unitId: 102, coord: 'D4', witnessDiscoveryId: 'brother-pit' } },
      // Attempt 1: mutate road/civilian state, arm whistle timer, and let it expire for a deliberate defeat
      { simTick: 16, kind: 'state.civilian', payload: { civilianId: 'brother', state: 'stalled_in_sand' } },
      { simTick: 18, kind: 'trigger.fire', payload: { triggerId: 'arm-shift-whistle' } },
      // Shift whistle (3s = 60 ticks) expires at tick 78 -> defeat!
      // Retry from checkpoint at tick 80: rolls back civilian/phase state while preserving paidRewardIds
      { simTick: 80, kind: 'retry.checkpoint', payload: { checkpointId: 'ironbloom-01:cp:first-driver' } },
      // Attempt to re-pay the lunch reward on Attempt 2 -> MUST be blocked as duplicate!
      { simTick: 82, kind: 'reward.grant', payload: { rewardId: IRONBLOOM_01_SIDE_JOB.rewardId } },
      // Attempt 2: find May at B3 (reverse-order dialogue variant), hold rim repair at D4, escort through Gate 47
      { simTick: 84, kind: 'unit.move', payload: { unitId: 104, coord: 'B3', witnessDiscoveryId: 'may-layby' } },
      { simTick: 86, kind: 'hold.presence', payload: { holdId: 'rim-repair-hold', friendlyCount: 2, hostileCount: 0 } },
      // 1.5s hold = 30 ticks -> finishes by tick 116
      { simTick: 118, kind: 'unit.move', payload: { unitId: 102, coord: 'B1' } },
      { simTick: 120, kind: 'trigger.fire', payload: { triggerId: 'gate-47-scale-crossed' } },
    ],
    totalTicks: 135,
  },
  expectations: {
    expectedOutcome: 'victory',
    expectErrors: false,
    requireChapterRosterIntact: true,
    minRetryCount: 1,
    minBlockedDuplicateRewards: 1,
  },
};

// =============================================================================
// 4. SAMPLE BLOCKED PATH — Missing Drops, Unwalkable Drop & Sealed Route Dead End
// =============================================================================
export const SAMPLE_BLOCKED_PATH: CampaignRehearsalSampleFixture = {
  id: 'sample-blocked-path',
  title: 'Blocked Path, Missing Drop & Sealed Route Diagnostics',
  summary:
    'Runs Glassbone 01 against INACCESSIBLE_PICKUP_FIXTURE_SPEC (sealed E1 pickup), destroys a courier over an unwalkable seep trench (B3), and collapses the hinge-deck bridge to cut off Night Intake (D1) — verifying actionable missing-drop and dead-end diagnostics with intact production rules.',
  request: {
    id: 'sample-blocked-path',
    label: 'Glassbone 01 · Blocked Path & Missing Drop Rehearsal',
    commandId: 'glassbone',
    missionId: 'glassbone-01',
    mapSpec: INACCESSIBLE_PICKUP_FIXTURE_SPEC,
    seed: 33504,
    difficulty: 'standard',
    forcePreset: 'standard',
    steps: [
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'scout' } },
      // Courier Bike 101 collects sealed-medicine-packet at B5, advances to B4, then dies dropping it in seep trench B3
      { simTick: 4, kind: 'unit.move', payload: { unitId: 101, coord: 'B5' } },
      { simTick: 6, kind: 'parcel.pickup', payload: { parcelId: 'sealed-medicine-packet', unitId: 101 } },
      { simTick: 8, kind: 'unit.move', payload: { unitId: 101, coord: 'B4' } },
      {
        simTick: 10,
        kind: 'unit.destroy',
        payload: { unitId: 101, reason: 'trench_collapse', dropCoord: 'B3' },
      },
      // Hinge deck bridge collapses before Bike 102 crosses, sealing mandatory wheeled route to D1 Night Intake
      {
        simTick: 14,
        kind: 'route.seal',
        payload: {
          routeId: 'hinge-deck-bridge',
          crossingIds: ['hinge-deck-north'],
          reason: 'Hinge deck north span snapped during storm, severing all vehicle access to Saint Orra.',
        },
      },
      // Attempting to move Bike 102 across the sealed bridge to D1 stays blocked on the south side
      { simTick: 18, kind: 'unit.move', payload: { unitId: 102, coord: 'D1' } },
    ],
    totalTicks: 30,
  },
  expectations: {
    expectedOutcome: 'running',
    expectErrors: true,
    requiredDiagnosticCodes: ['DROP_UNREACHABLE', 'DROP_ON_UNWALKABLE_TILE', 'SEALED_MANDATORY_ROUTE'],
    requireChapterRosterIntact: true,
  },
};

export const CAMPAIGN_REHEARSAL_SAMPLE_ORDER = [
  'sample-clean-win',
  'sample-deliberate-failure',
  'sample-retry',
  'sample-blocked-path',
] as const satisfies readonly CampaignRehearsalSampleId[];

export const CAMPAIGN_REHEARSAL_SAMPLES: Readonly<Record<CampaignRehearsalSampleId, CampaignRehearsalSampleFixture>> = {
  'sample-clean-win': SAMPLE_CLEAN_WIN,
  'sample-deliberate-failure': SAMPLE_DELIBERATE_FAILURE,
  'sample-retry': SAMPLE_RETRY,
  'sample-blocked-path': SAMPLE_BLOCKED_PATH,
};

export function isCampaignRehearsalSampleId(value: string): value is CampaignRehearsalSampleId {
  return Object.prototype.hasOwnProperty.call(CAMPAIGN_REHEARSAL_SAMPLES, value);
}

export function getCampaignRehearsalSample(
  id: CampaignRehearsalSampleId | string
): CampaignRehearsalSampleFixture | undefined {
  return isCampaignRehearsalSampleId(id) ? CAMPAIGN_REHEARSAL_SAMPLES[id] : undefined;
}

export function runCampaignRehearsalSample(id: CampaignRehearsalSampleId): CampaignRehearsalSampleVerification {
  const sample = CAMPAIGN_REHEARSAL_SAMPLES[id];
  const report = runCampaignRehearsal(sample.request);
  return verifyRehearsalSampleExpectations(sample, report);
}

export function runAllCampaignRehearsalSamples(): readonly CampaignRehearsalSampleVerification[] {
  return CAMPAIGN_REHEARSAL_SAMPLE_ORDER.map((id) => runCampaignRehearsalSample(id));
}
