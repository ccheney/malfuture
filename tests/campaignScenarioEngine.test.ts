import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  getCampaignMission,
  isValidCampaignEventEnvelope,
  type CampaignDifficultyId,
} from '../src/game/campaign/index.js';
import {
  CAMPAIGN_SIM_DT,
  CampaignCommandLogRecorder,
  CampaignScenarioEngine,
  canonicalJsonStringify,
  createCampaignCommandLog,
  createRuntimeScenarioFromMission,
  parseCampaignCommandLog,
  replayCampaignCommandLog,
  serializeCampaignCommandLog,
  verifyDeterministicReplay,
  type CampaignScenarioRuntimeDef,
} from '../src/game/campaign/runtime/index.js';
import { Simulation } from '../src/game/simulation.js';

function stepTicks(engine: CampaignScenarioEngine, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    engine.step(CAMPAIGN_SIM_DT);
  }
}

function buildIronbloom01Scenario(): CampaignScenarioRuntimeDef {
  const mission = getCampaignMission('ironbloom-01');
  assert.ok(mission, 'Expected ironbloom-01 mission in campaign catalog');
  return createRuntimeScenarioFromMission(mission, {
    objectiveOverrides: {
      'ironbloom-01:find-buses': {
        completeWhen: { kind: 'discoveries_all', discoveryIds: ['may', 'brother'] },
      },
      'ironbloom-01:clear-pit': {
        holdId: 'tack-rim-hammer',
        completeWhen: { kind: 'hold_completed', holdId: 'tack-rim-hammer' },
      },
      'ironbloom-01:return-buses': {
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'objective_status', objectiveId: 'ironbloom-01:clear-pit', status: 'completed' },
            { kind: 'trigger_fired', triggerId: 'gate-47-weighed' },
          ],
        },
      },
    },
    discoveries: [
      {
        id: 'may',
        coord: 'B3',
        title: "May's lay-by",
        summary: 'May opens her doors and hands over the BROTHER spring clip.',
        tags: ['shift-bus'],
        dialogueKey: 'may_greeting',
        defaultLineVersion: 'gives_brother_clip',
        lineVersionWhenPresent: { brother: 'brother_already_found' },
        requestCheckpointId: 'ironbloom-01:cp:first-driver',
      },
      {
        id: 'brother',
        coord: 'D4',
        title: "Brother's pit",
        summary: 'Brother is lifted on jacks by scrap cutters at D4.',
        tags: ['shift-bus'],
        dialogueKey: 'brother_greeting',
        defaultLineVersion: 'clip_already_beside_him',
        lineVersionWhenPresent: { may: 'has_clip_from_may' },
        requestCheckpointId: 'ironbloom-01:cp:first-driver',
      },
      {
        id: 'hidden-beacon-walker',
        coord: 'E4',
        title: 'Stolen beacon walker',
        summary: 'A third scrap machine with a stolen red beacon.',
        stealthTarget: true,
      },
    ],
    holds: [
      {
        id: 'tack-rim-hammer',
        label: 'Stand beside Brother while Tack hammers the rim',
        coord: 'D4',
        durationSec: 8,
        onVacated: 'pause',
        onContested: 'pause',
        objectiveId: 'ironbloom-01:clear-pit',
        enabledWhen: { kind: 'discovery', discoveryId: 'brother' },
      },
    ],
    timers: [
      {
        id: 'shift-whistle',
        label: 'Shift Number Two whistle',
        startTriggerId: 'whistle-warning-armed',
        durationSec: 10,
        warningThresholdsSec: [5, 2],
        onExpireTriggerId: 'whistle-expired',
        defeatOnExpire: true,
        expireDefeatReason: 'campaign_defeat:shift_window_missed',
        coord: 'B1',
      },
      {
        id: 'lunch-steam-window',
        label: 'Hot dinner tins window',
        durationSec: 30,
        useDifficultyTimerScale: false,
        coord: 'B5',
      },
    ],
    sideJobs: [
      {
        spec: mission.sideJob!,
        targetProgress: 2,
        startTimerIdOnAccept: 'lunch-steam-window',
        parcelId: 'steel_dinner_tin',
        reward: {
          id: mission.sideJob!.rewardId,
          summary: mission.sideJob!.rewardSummary,
          credits: 600,
          alloy: 150,
          storyFlags: { laundry_gate_preopened: true },
          sideJobId: mission.sideJob!.id,
        },
        onCompleteRouteChange: {
          routeId: 'B4-C4',
          coords: ['B4', 'C4'],
          state: 'opened',
          reason: 'Clothesline lowered after delivering two steel dinner tins.',
        },
        allowReacceptAfterAbandon: true,
      },
    ],
    triggers: [
      {
        id: 'whistle-warning-armed',
        actions: [{ kind: 'set_phase', phaseId: 'whistle_armed', reason: 'Shift whistle clock armed' }],
      },
      {
        id: 'whistle-expired',
        actions: [{ kind: 'set_flag', flag: 'whistle_blew', value: true }],
      },
      {
        id: 'gate-47-weighed',
        actions: [
          { kind: 'commit_irreversible', eventId: 'ironbloom-01:evt:gate-47-crossing' },
          { kind: 'set_phase', phaseId: 'gate_weighed', reason: 'Ten tons even plus lunch' },
        ],
      },
    ],
    defeatRules: [
      {
        id: 'search-party-lost',
        reason: 'campaign_defeat:search_party_lost',
        when: { kind: 'counter_at_most', counter: 'search_party_alive', max: 0 },
      },
    ],
    initialState: {
      phaseId: 'sand_fan_opening',
      roadState: { 'B4-C4': 'clothesline_blocked', B1: 'gate_open' },
      civilianStates: { may: 'waiting_layby', brother: 'on_jacks' },
      attachedParcels: {},
      publicKnowledgeIds: ['briefing:gate-47-clock'],
      dialogueLineVersions: { may_greeting: 'initial', brother_greeting: 'initial' },
      counters: { search_party_alive: 4 },
    },
  });
}

function buildGlassbone05HoldScenario(
  tieBreak: 'victory_wins' | 'defeat_wins' = 'victory_wins'
): CampaignScenarioRuntimeDef {
  const mission = getCampaignMission('glassbone-05');
  assert.ok(mission, 'Expected glassbone-05 mission in campaign catalog');
  return createRuntimeScenarioFromMission(mission, {
    endingRules: { replaceSkirmishEndings: true, simultaneousTieBreak: tieBreak },
    objectiveOverrides: {
      'glassbone-05:isolate-branches': {
        prerequisites: [],
        holdId: 'violet-disconnect',
      },
    },
    discoveries: [
      {
        id: 'violet-pair',
        coord: 'B2',
        title: 'Violet courtesy cars',
        summary: 'Located Violet pair.',
        tags: ['branch'],
      },
      { id: 'gold-pair', coord: 'D2', title: 'Gold courtesy cars', summary: 'Located Gold pair.', tags: ['branch'] },
    ],
    holds: [
      {
        id: 'violet-disconnect',
        label: 'Hold Violet branch switch',
        coord: 'B2',
        durationSec: 4,
        onVacated: 'pause',
        onContested: 'decay',
        decayRatePerSec: 2,
        revertAfterCompletion: true,
        objectiveId: 'glassbone-05:isolate-branches',
      },
    ],
    timers: [
      {
        id: 'curtain-drop',
        label: 'Cabaret curtain drop',
        startTriggerId: 'arm-curtain',
        durationSec: 6,
        warningThresholdsSec: [4, 2],
        defeatOnExpire: true,
        expireDefeatReason: 'campaign_defeat:curtain_closed',
      },
    ],
    triggers: [
      {
        id: 'arm-curtain',
        priority: 10,
        actions: [{ kind: 'set_flag', flag: 'curtain_armed', value: true }],
      },
      {
        id: 'late-tie-alpha',
        priority: 2,
        when: { kind: 'discoveries_all', discoveryIds: ['violet-pair', 'gold-pair'] },
        actions: [{ kind: 'increment_counter', counter: 'tie_order', delta: 10 }],
      },
      {
        id: 'late-tie-beta',
        priority: 1,
        when: { kind: 'discoveries_all', discoveryIds: ['violet-pair', 'gold-pair'] },
        actions: [{ kind: 'increment_counter', counter: 'tie_order', delta: 1 }],
      },
    ],
    victoryRules: [
      {
        id: 'experiment-complete',
        reason: 'campaign_victory:branches_separated',
        when: { kind: 'hold_completed', holdId: 'violet-disconnect' },
      },
    ],
    defeatRules: [
      {
        id: 'couriers-lost',
        reason: 'campaign_defeat:couriers_lost',
        when: { kind: 'flag_equals', flag: 'both_cars_destroyed', value: true },
      },
    ],
    initialState: {
      counters: { tie_order: 0 },
    },
  });
}

test('any-order discoveries work forward and reversed with alternate dialogue lines, stealth guard, and automatic checkpoint', () => {
  const scenario = buildIronbloom01Scenario();

  // Forward order: May (B3) then Brother (D4)
  const forward = new CampaignScenarioEngine(scenario, { seed: 101 });
  assert.equal(forward.recordDiscovery('hidden-beacon-walker', { witnessUnitId: 1 }), false, 'Stealth requires reveal');
  assert.equal(
    forward.recordDiscovery('hidden-beacon-walker', { witnessUnitId: 1, stealthRevealed: true }),
    true,
    'Stealth discovery succeeds once revealed'
  );
  assert.equal(forward.recordDiscovery('may', { witnessUnitId: 1, witnessLabel: 'K-9 Striker' }), true);
  assert.equal(forward.recordDiscovery('may', { witnessUnitId: 1 }), false, 'Duplicate discovery is idempotent');
  assert.equal(forward.getState().dialogueLineVersions.may_greeting, 'gives_brother_clip');
  assert.equal(forward.getState().latestCheckpointId, 'ironbloom-01:cp:first-driver');

  assert.equal(forward.recordDiscovery('brother', { witnessUnitId: 2, witnessLabel: 'Cybertruck' }), true);
  assert.equal(forward.getState().dialogueLineVersions.brother_greeting, 'has_clip_from_may');
  assert.deepEqual(forward.getState().discoveryOrder, ['hidden-beacon-walker', 'may', 'brother']);
  assert.equal(forward.getState().objectives['ironbloom-01:find-buses'].status, 'completed');
  assert.equal(forward.getState().objectives['ironbloom-01:clear-pit'].status, 'active');

  // Reversed order: Brother (D4) BEFORE May (B3)
  const reversed = new CampaignScenarioEngine(scenario, { seed: 101 });
  assert.equal(reversed.recordDiscovery('brother', { witnessUnitId: 2, witnessLabel: 'Cybertruck' }), true);
  assert.equal(reversed.getState().dialogueLineVersions.brother_greeting, 'clip_already_beside_him');
  assert.equal(reversed.getState().latestCheckpointId, 'ironbloom-01:cp:first-driver');
  assert.equal(reversed.recordDiscovery('may', { witnessUnitId: 1, witnessLabel: 'K-9 Striker' }), true);
  assert.equal(reversed.getState().dialogueLineVersions.may_greeting, 'brother_already_found');
  assert.deepEqual(reversed.getState().discoveryOrder, ['brother', 'may']);
  assert.equal(reversed.getState().objectives['ironbloom-01:find-buses'].status, 'completed');

  const witnessedEvents = reversed.bus.getHistory().filter((e) => e.kind === 'discovery.witnessed');
  assert.equal(witnessedEvents.length, 2);
  assert.ok(reversed.bus.getHistory().every((e) => isValidCampaignEventEnvelope(e)));
});

test('reversible holds support pause/resume, contested decay & post-completion revert, and latch protection', () => {
  // 1. Ironbloom 01 Tack rim-hammering hold: pause on vacate, resume, latch on completion
  const ibEngine = new CampaignScenarioEngine(buildIronbloom01Scenario(), { seed: 202 });
  ibEngine.recordDiscovery('brother', { witnessUnitId: 1 });
  ibEngine.setHoldPresence('tack-rim-hammer', 1, 0);
  stepTicks(ibEngine, 60); // 3.0s
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].progressMs, 3000);
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].status, 'holding');

  // Move away -> pauses without losing progress
  ibEngine.setHoldPresence('tack-rim-hammer', 0, 0);
  stepTicks(ibEngine, 40); // 2.0s vacant
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].progressMs, 3000);
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].status, 'paused');

  // Return for remaining 5.0s -> completes
  ibEngine.setHoldPresence('tack-rim-hammer', 1, 0);
  stepTicks(ibEngine, 100);
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].status, 'completed');
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].completionCount, 1);

  // Leave and contest AFTER latched completion -> must NOT corrupt completion state
  ibEngine.setHoldPresence('tack-rim-hammer', 0, 2);
  stepTicks(ibEngine, 40);
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].status, 'completed');
  assert.equal(ibEngine.getState().holds['tack-rim-hammer'].progressMs, 8000);

  // 2. Glassbone 05 reversible hold with decay & revertAfterCompletion
  const gbDef = buildGlassbone05HoldScenario();
  // Remove auto-victory so we can observe post-completion revert cleanly
  const gbRevertDef: CampaignScenarioRuntimeDef = {
    ...gbDef,
    victoryRules: [
      { id: 'manual-win', reason: 'campaign_victory:manual', when: { kind: 'flag_equals', flag: 'done', value: true } },
    ],
  };
  const gb = new CampaignScenarioEngine(gbRevertDef, { seed: 203 });
  gb.setHoldPresence('violet-disconnect', 2, 0);
  stepTicks(gb, 80); // 4.0s -> completed
  assert.equal(gb.getState().holds['violet-disconnect'].status, 'completed');
  assert.equal(gb.getState().objectives['glassbone-05:isolate-branches'].status, 'completed');

  // Hostile contests -> decays at 2x speed and reverts completion cleanly
  gb.setHoldPresence('violet-disconnect', 1, 1);
  stepTicks(gb, 20); // 1.0s * 2x decay = -2000ms -> 2000ms
  assert.equal(gb.getState().holds['violet-disconnect'].progressMs, 2000);
  assert.equal(gb.getState().holds['violet-disconnect'].revertCount, 1);
  assert.equal(gb.getState().objectives['glassbone-05:isolate-branches'].status, 'active');

  // Clear hostiles & hold 2.0s more -> resumes and completes a second time
  gb.setHoldPresence('violet-disconnect', 2, 0);
  stepTicks(gb, 40);
  assert.equal(gb.getState().holds['violet-disconnect'].status, 'completed');
  assert.equal(gb.getState().holds['violet-disconnect'].completionCount, 2);
  assert.equal(gb.getState().objectives['glassbone-05:isolate-branches'].status, 'completed');
});

test('staged timers remain dormant until named trigger, scale by difficulty, emit warnings & expiry, and freeze during briefings', () => {
  const scenario = buildIronbloom01Scenario();

  const expectedDurations: ReadonlyArray<readonly [CampaignDifficultyId, number, number]> = [
    ['gentle', 12500, 250],
    ['standard', 10000, 200],
    ['hard', 8000, 160],
  ];

  for (const [difficulty, expectedMs, expectedTicks] of expectedDurations) {
    const engine = new CampaignScenarioEngine(scenario, { seed: 303, difficulty });
    // Dormant before named trigger: 100 ticks must NOT decrement timer
    stepTicks(engine, 100);
    assert.equal(engine.getState().timers['shift-whistle'].status, 'dormant');
    assert.equal(engine.getState().timers['shift-whistle'].remainingMs, expectedMs);

    // Fire named trigger -> starts timer
    assert.equal(engine.fireTrigger('whistle-warning-armed'), true);
    assert.equal(engine.getState().timers['shift-whistle'].status, 'running');

    // Step until 1 tick before expiry -> must NOT be expired yet
    stepTicks(engine, expectedTicks - 1);
    assert.equal(engine.getState().timers['shift-whistle'].status, 'running');
    assert.deepEqual(engine.getState().timers['shift-whistle'].firedWarningThresholdsSec, [5, 2]);
    assert.equal(engine.outcome, 'running');

    // Exact expiry tick -> expires, fires onExpireTriggerId, triggers defeat
    stepTicks(engine, 1);
    assert.equal(engine.getState().timers['shift-whistle'].status, 'expired');
    assert.equal(engine.getState().flags.whistle_blew, true);
    assert.equal(engine.outcome, 'defeat');
    assert.equal(engine.outcomeReason, 'campaign_defeat:shift_window_missed');
  }

  // Briefing pause freezes scene clock, staged timers, and holds completely
  const pausedEngine = new CampaignScenarioEngine(scenario, { seed: 304, difficulty: 'standard' });
  pausedEngine.recordDiscovery('brother', { witnessUnitId: 1 });
  pausedEngine.setHoldPresence('tack-rim-hammer', 1, 0);
  pausedEngine.fireTrigger('whistle-warning-armed');
  stepTicks(pausedEngine, 40); // 2.0s elapsed
  assert.equal(pausedEngine.sceneClockSec, 2);
  assert.equal(pausedEngine.getState().timers['shift-whistle'].remainingMs, 8000);
  assert.equal(pausedEngine.getState().holds['tack-rim-hammer'].progressMs, 2000);

  pausedEngine.setBriefingPaused(true, 'venn-radio');
  stepTicks(pausedEngine, 200); // 10.0s spent in briefing — zero scene time consumed!
  assert.equal(pausedEngine.briefingPaused, true);
  assert.equal(pausedEngine.sceneClockSec, 2);
  assert.equal(pausedEngine.getState().timers['shift-whistle'].status, 'paused');
  assert.equal(pausedEngine.getState().timers['shift-whistle'].remainingMs, 8000);
  assert.equal(pausedEngine.getState().holds['tack-rim-hammer'].progressMs, 2000);
  assert.equal(pausedEngine.outcome, 'running');

  pausedEngine.setBriefingPaused(false, 'venn-radio');
  assert.equal(pausedEngine.getState().timers['shift-whistle'].status, 'running');
  stepTicks(pausedEngine, 160); // Exact remaining 8.0s -> expires late in simTick (tick 400) at sceneClockSec 10.0!
  assert.equal(pausedEngine.simTick, 400);
  assert.equal(pausedEngine.sceneClockSec, 10);
  assert.equal(pausedEngine.outcome, 'defeat');
});

test('optional side-job accept/abandon never traps units or blocks main victory, and one-time rewards never double-pay across checkpoint retries', () => {
  const scenario = buildIronbloom01Scenario();
  const sideJobId = 'ironbloom-01:side:lunch-downhill-gang';
  const rewardId = 'ironbloom-01:reward:laundry-shortcut-and-kit';

  // 1. Main mission victory succeeds even when side job was abandoned and never completed
  const skipSideEngine = new CampaignScenarioEngine(scenario, { seed: 404 });
  assert.equal(skipSideEngine.getState().timers['lunch-steam-window'].status, 'dormant');
  assert.equal(skipSideEngine.acceptSideJob(sideJobId, 7), true);
  assert.equal(
    skipSideEngine.getState().timers['lunch-steam-window'].status,
    'running',
    'Side-job clock starts on deliberate accept'
  );
  assert.equal(skipSideEngine.getState().attachedParcels.unit_7, 'steel_dinner_tin');

  // Ordinary move order abandons side job cleanly without trapping unit 7
  assert.equal(skipSideEngine.abandonSideJobsForUnit(7, 'move_order'), 1);
  assert.equal(skipSideEngine.getState().sideJobs[sideJobId].status, 'available');
  assert.equal(skipSideEngine.getState().sideJobs[sideJobId].assignedUnitId, null);
  assert.equal(skipSideEngine.getState().attachedParcels.unit_7, null);

  skipSideEngine.recordDiscovery('may', { witnessUnitId: 1 });
  skipSideEngine.recordDiscovery('brother', { witnessUnitId: 2 });
  skipSideEngine.setHoldPresence('tack-rim-hammer', 1, 0);
  stepTicks(skipSideEngine, 160);
  skipSideEngine.fireTrigger('gate-47-weighed');
  assert.equal(skipSideEngine.outcome, 'victory');

  // 2. Checkpoint before irreversible commit + one-time reward guard across retry & clean restart
  const retryEngine = new CampaignScenarioEngine(scenario, { seed: 405 });
  retryEngine.recordDiscovery('may', { witnessUnitId: 1 });
  assert.equal(retryEngine.getState().latestCheckpointId, 'ironbloom-01:cp:first-driver');

  // Complete side job AFTER checkpoint -> pays one-time reward once
  retryEngine.acceptSideJob(sideJobId, 8);
  assert.equal(retryEngine.progressSideJob(sideJobId, 'tin-1', 'Delivered first tin to laundry').completed, false);
  const firstFinish = retryEngine.progressSideJob(sideJobId, 'tin-2', 'Delivered second tin to lunch court');
  assert.equal(firstFinish.completed, true);
  assert.equal(firstFinish.paidNow, true);
  assert.equal(retryEngine.getState().roadState['B4-C4'], 'opened');
  assert.deepEqual(retryEngine.getState().paidRewardIds, [rewardId]);

  // Fail attempt -> retry from checkpoint
  retryEngine.setCounter('search_party_alive', 0);
  stepTicks(retryEngine, 1);
  assert.equal(retryEngine.outcome, 'defeat');

  assert.equal(retryEngine.retryFromCheckpoint(), true);
  assert.equal(retryEngine.attemptNumber, 2);
  assert.equal(retryEngine.outcome, 'running');
  assert.equal(retryEngine.getState().roadState['B4-C4'], 'clothesline_blocked', 'Road state restored to checkpoint');
  assert.equal(retryEngine.getState().sideJobs[sideJobId].status, 'available');
  assert.deepEqual(retryEngine.getState().paidRewardIds, [rewardId], 'One-time reward ledger preserved across retry');

  // Redoing side job opens local shortcut again but NEVER double-pays the reward
  retryEngine.acceptSideJob(sideJobId, 9);
  const retryFinish = retryEngine.progressSideJob(sideJobId, 'tins-both', 'Delivered both tins on retry', 2);
  assert.equal(retryFinish.completed, true);
  assert.equal(retryFinish.paidNow, false);
  assert.equal(retryEngine.getState().roadState['B4-C4'], 'opened');

  const paidEvents = retryEngine.bus.getHistory().filter((e) => e.kind === 'reward.side_job_paid');
  assert.equal(paidEvents.length, 1, 'One-time reward must never emit a second payout');
  assert.ok(
    retryEngine.getRuntimeEvents().some((e) => e.kind === 'reward.blocked_duplicate' && e.payload.rewardId === rewardId)
  );

  // Committing irreversible event blocks overwriting pre-event checkpoint
  retryEngine.commitIrreversibleEvent('ironbloom-01:evt:gate-47-crossing');
  assert.equal(retryEngine.requestCheckpoint('ironbloom-01:cp:first-driver'), null);

  // Clean restart clears checkpoints & resets mission state while preserving paid campaign favors
  retryEngine.cleanRestart();
  assert.equal(retryEngine.attemptNumber, 3);
  assert.equal(retryEngine.getState().latestCheckpointId, null);
  assert.deepEqual(retryEngine.getState().paidRewardIds, [rewardId]);
  assert.equal(retryEngine.grantOneTimeReward(rewardId).granted, false);
});

test('Simulation integration suppresses competing elimination, Wonder, Relic, and Resonator endings while keeping skirmish untouched', () => {
  const simScenario: CampaignScenarioRuntimeDef = {
    id: 'sim-integration-sheet',
    title: 'Sim Integration Rehearsal',
    commandId: 'ironbloom',
    endingRules: { replaceSkirmishEndings: true },
    objectives: [
      {
        id: 'reach-and-hold',
        title: 'Discover site and hold for 1 second',
        priority: 'primary',
        kind: 'capture',
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'discovery', discoveryId: 'gate-sensor' },
            { kind: 'hold_completed', holdId: 'gate-pad' },
          ],
        },
      },
    ],
    discoveries: [
      {
        id: 'gate-sensor',
        coord: 'B1',
        title: 'Gate sensor',
        summary: 'Unit reached gate sensor.',
        worldZone: { x: 40, z: 40, radius: 12, witnessMode: 'proximity' },
      },
    ],
    holds: [
      {
        id: 'gate-pad',
        label: 'Hold gate scale',
        coord: 'B1',
        durationSec: 1,
        onVacated: 'pause',
        onContested: 'decay',
        worldZone: { x: 40, z: 40, radius: 12 },
      },
    ],
    rewards: [
      {
        id: 'depot-grant-overflow',
        summary: 'Overflow depot grant',
        credits: 2000,
      },
    ],
    victoryRules: [
      {
        id: 'gate-secured',
        reason: 'campaign_victory:gate_47_weighed',
        when: { kind: 'objective_status', objectiveId: 'reach-and-hold', status: 'completed' },
      },
    ],
  };

  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 77,
    enableAI: false,
    campaignScenario: { definition: simScenario, options: { difficulty: 'standard' } },
  });
  const rt = sim.campaignRuntime!;
  assert.ok(rt, 'Expected campaignRuntime on Simulation');
  assert.equal(rt.suppressesCompetingEnding('elimination'), true);
  assert.equal(rt.suppressesCompetingEnding('wonder'), true);
  assert.equal(rt.suppressesCompetingEnding('relic'), true);
  assert.equal(rt.suppressesCompetingEnding('resonator'), true);

  // 1. Elimination suppression: wipe ALL team 1 entities -> match MUST NOT end!
  for (const b of sim.buildings) {
    if (b.team === 1) b.hp = 0;
  }
  for (const u of sim.units) {
    if (u.team === 1) u.hp = 0;
  }
  for (let i = 0; i < 10; i++) sim.step(CAMPAIGN_SIM_DT);
  assert.equal(sim.gameOver, false, 'Elimination must be suppressed when campaign sheet replaces skirmish endings');

  // 2. Wonder victory suppression (both advanceWonder refusal and forced active countdown deactivation)
  if (sim.strategy?.wonderVictory) {
    sim.strategy.wonderVictory.active = true;
    sim.strategy.wonderVictory.team = 0;
    sim.strategy.wonderVictory.alliance = 1;
    sim.strategy.wonderVictory.timeLeft = 0.01;
  }
  assert.equal(sim.strategy.advanceWonder?.(0, 99999), false);

  // 3. Relic Ascendance & Resonator victory suppression (even if forced active)
  if (sim.relics?.ascendance) {
    sim.relics.ascendance.active = true;
    sim.relics.ascendance.timeLeft = 0.01;
  }
  if (sim.worldMechanics?.sacredVictory) {
    sim.worldMechanics.sacredVictory.active = true;
    sim.worldMechanics.sacredVictory.timeLeft = 0.01;
  }
  for (let i = 0; i < 10; i++) sim.step(CAMPAIGN_SIM_DT);
  assert.equal(sim.gameOver, false, 'Wonder, Relic, and Resonator victories must be suppressed');
  assert.equal(sim.strategy?.wonderVictory?.active, false);
  assert.equal(sim.relics?.ascendance?.active, false);
  assert.equal(sim.worldMechanics?.sacredVictory?.active, false);

  // 4. Depot overflow grant: never silently lose credits above storageCap
  const t0 = sim.teams[0];
  t0.storageCap = 5000;
  t0.credits = 4500;
  assert.equal(rt.grantOneTimeReward('depot-grant-overflow').granted, true);
  assert.equal(t0.credits, 5000, 'Immediate fill stops at storageCap');
  assert.equal(rt.getState().pendingDepotDeliveries[0]?.remainingCredits, 1500, 'Overflow held at depot');
  t0.credits = 3000;
  sim.step(CAMPAIGN_SIM_DT);
  assert.equal(t0.credits, 4500, 'Held depot overflow releases once storage space opens');
  assert.equal(rt.getState().pendingDepotDeliveries.length, 0);

  // 5. World-zone discovery + 1s hold completes campaign scenario and resolves Simulation cleanly
  const friendlyUnit = sim.units.find((u) => u.team === 0 && u.hp > 0);
  assert.ok(friendlyUnit, 'Expected at least one friendly unit');
  friendlyUnit.x = 40;
  friendlyUnit.z = 40;
  friendlyUnit.moveGoal = null;
  friendlyUnit.path = [];
  for (let i = 0; i < 25; i++) sim.step(CAMPAIGN_SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'campaign_victory:gate_47_weighed');
  assert.equal(sim.winner, 0);

  // 6. Standard skirmish without campaignScenario behaves identically to before
  const skirmish = new Simulation({ mapId: 'rustbasin', seed: 77, enableAI: false });
  assert.equal(skirmish.campaignRuntime, null);
  for (const b of skirmish.buildings) {
    if (b.team === 1) b.hp = 0;
  }
  for (const u of skirmish.units) {
    if (u.team === 1) u.hp = 0;
  }
  skirmish.step(CAMPAIGN_SIM_DT);
  assert.equal(skirmish.gameOver, true, 'Standard skirmish elimination remains intact');
  assert.equal(skirmish.winner, 0);
});

test('seeded command-log replay deterministically reproduces late, reversed, and simultaneous events with byte-identical logs and state hashes', () => {
  const scenario = buildGlassbone05HoldScenario('victory_wins');
  const recorder = new CampaignCommandLogRecorder({
    scenarioId: scenario.id,
    difficulty: 'standard',
    seed: 9001,
  });

  // Start staged 6.0s (120-tick) timer on tick 1, then pause briefing for 60 ticks (21..80) -> LATE expiry on exact tick 180!
  recorder.record(1, 'trigger.fire', { triggerId: 'arm-curtain' });
  recorder.record(21, 'briefing.pause', { paused: true, reason: 'index-phone-call' });
  recorder.record(81, 'briefing.pause', { paused: false, reason: 'index-phone-call' });

  // Reversed-order discoveries on the SAME tick (gold-pair seq before violet-pair) -> triggers must fire in priority order (beta prio 1 -> alpha prio 2)
  recorder.record(90, 'discovery.witness', { discoveryId: 'gold-pair', witnessUnitId: 4 }, 0);
  recorder.record(90, 'discovery.witness', { discoveryId: 'violet-pair', witnessUnitId: 3 }, 0);

  // Start 4.0s (80-tick) hold on tick 101 -> completes on exact tick 180, simultaneously colliding with the LATE timer expiry!
  recorder.record(101, 'hold.presence', { holdId: 'violet-disconnect', friendlyCount: 2, hostileCount: 0 });

  const log = recorder.exportLog(200);
  const verification = verifyDeterministicReplay(scenario, log, { reverseInputOrderOnRunB: true });
  assert.equal(verification.deterministic, true, verification.diffs.join('\n'));
  assert.equal(verification.runA.stateHash, verification.runB.stateHash);
  assert.equal(canonicalJsonStringify(verification.runA.eventLog), canonicalJsonStringify(verification.runB.eventLog));
  assert.equal(
    canonicalJsonStringify(verification.runA.runtimeEvents),
    canonicalJsonStringify(verification.runB.runtimeEvents)
  );

  // Confirm late timing: briefing froze 60 ticks (3.0s), so at tick 180 scene clock is 6.0s (120 active ticks)
  assert.equal(verification.runA.finalTick, 180);
  assert.equal(verification.runA.finalSceneClockSec, 6);
  assert.equal(verification.runA.state.timers['curtain-drop'].status, 'expired');
  assert.equal(verification.runA.state.timers['curtain-drop'].expiredAtTick, 180);
  assert.deepEqual(verification.runA.state.discoveryOrder, ['gold-pair', 'violet-pair']);

  // Confirm deterministic trigger priority tie-breaking on tick 90 (beta prio 1 fired before alpha prio 2)
  const tick90Triggers = verification.runA.runtimeEvents.flatMap((e) =>
    e.simTick === 90 && e.kind === 'trigger.fired' ? [e.payload.triggerId] : []
  );
  assert.deepEqual(tick90Triggers, ['late-tie-beta', 'late-tie-alpha']);

  // Confirm simultaneous tick-180 hold victory + late timer defeat tie-break ('victory_wins')
  assert.equal(verification.runA.outcome, 'victory');
  const outcomeEv = verification.runA.runtimeEvents.find((e) => e.kind === 'outcome.resolved');
  assert.ok(outcomeEv && outcomeEv.kind === 'outcome.resolved');
  assert.equal(outcomeEv.payload.simultaneousContest, true);
  assert.equal(outcomeEv.payload.tieBreakApplied, 'victory_wins');

  // Flipping tie-break rule to 'defeat_wins' deterministically resolves the exact same command log to late timer defeat
  const defeatTieScenario = buildGlassbone05HoldScenario('defeat_wins');
  const defeatRun = replayCampaignCommandLog(defeatTieScenario, log);
  assert.equal(defeatRun.outcome, 'defeat');
  assert.equal(defeatRun.outcomeReason, 'campaign_defeat:curtain_closed');

  // Round-trip command log serialization & engine state serialize/restore parity
  const roundTrippedLog = parseCampaignCommandLog(serializeCampaignCommandLog(log));
  const roundTrippedRun = replayCampaignCommandLog(scenario, roundTrippedLog);
  assert.equal(roundTrippedRun.stateHash, verification.runA.stateHash);

  const partialLog = createCampaignCommandLog({
    scenarioId: scenario.id,
    difficulty: 'standard',
    seed: 9001,
    totalTicks: 120,
    commands: log.commands.filter((c) => c.simTick <= 120),
  });
  const midRun = replayCampaignCommandLog(scenario, partialLog);
  const resumed = new CampaignScenarioEngine(scenario, { seed: 9001, difficulty: 'standard' });
  assert.equal(resumed.restoreState(midRun.state), true);
  assert.equal(resumed.computeStateHash(), midRun.stateHash);

  // Command-log replay across checkpoint failure -> retry -> win preserves one-time reward guard deterministically
  const ibScenario = buildIronbloom01Scenario();
  const retryLog = createCampaignCommandLog({
    scenarioId: ibScenario.id,
    difficulty: 'standard',
    seed: 551,
    totalTicks: 220,
    commands: [
      { simTick: 5, kind: 'discovery.witness', payload: { discoveryId: 'brother', witnessUnitId: 2 } },
      {
        simTick: 10,
        kind: 'side_job.accept',
        payload: { sideJobId: 'ironbloom-01:side:lunch-downhill-gang', unitId: 1 },
      },
      {
        simTick: 15,
        kind: 'side_job.progress',
        payload: {
          sideJobId: 'ironbloom-01:side:lunch-downhill-gang',
          stepId: 'tins',
          summary: 'Delivered tins',
          delta: 2,
        },
      },
      { simTick: 20, kind: 'state.counter', payload: { counter: 'search_party_alive', value: 0 } },
      { simTick: 25, kind: 'retry.checkpoint', payload: {} },
      {
        simTick: 30,
        kind: 'side_job.accept',
        payload: { sideJobId: 'ironbloom-01:side:lunch-downhill-gang', unitId: 1 },
      },
      {
        simTick: 35,
        kind: 'side_job.progress',
        payload: {
          sideJobId: 'ironbloom-01:side:lunch-downhill-gang',
          stepId: 'tins-retry',
          summary: 'Redelivered tins',
          delta: 2,
        },
      },
      { simTick: 40, kind: 'discovery.witness', payload: { discoveryId: 'may', witnessUnitId: 1 } },
      { simTick: 45, kind: 'hold.presence', payload: { holdId: 'tack-rim-hammer', friendlyCount: 1 } },
      { simTick: 210, kind: 'trigger.fire', payload: { triggerId: 'gate-47-weighed' } },
    ],
  });
  const retryVerify = verifyDeterministicReplay(ibScenario, retryLog, { reverseInputOrderOnRunB: true });
  assert.equal(retryVerify.deterministic, true, retryVerify.diffs.join('\n'));
  assert.equal(retryVerify.runA.outcome, 'victory');
  assert.equal(retryVerify.runA.state.attemptNumber, 2);
  assert.equal(retryVerify.runA.eventLog.events.filter((e) => e.kind === 'reward.side_job_paid').length, 1);
});
