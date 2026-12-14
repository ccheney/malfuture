import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  CAMPAIGN_CATALOG,
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  buildChapterPlansForMission,
  getAllCampaignHomeVisits,
  getAllCampaignMissions,
  isValidCampaignEventEnvelope,
  type CampaignDifficultyId,
} from '../src/game/campaign/index.js';
import {
  createFreshCampaignProfileStore,
  resolveHomeVisitHistoricalChapterIndex,
} from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_REHEARSAL_SAMPLE_ORDER,
  CAMPAIGN_REHEARSAL_SAMPLES,
  buildCompactRehearsalJsonSummary,
  formatRehearsalReportText,
  runAllCampaignRehearsalSamples,
  runCampaignRehearsal,
  runCampaignRehearsalSample,
  type CampaignRehearsalDiagnosticCode,
  type CampaignRehearsalReport,
} from '../src/game/campaign/rehearsal/index.js';
import { NARROW_STREET_CAMPAIGN_SPEC } from '../src/game/map/campaign/index.js';

function assertOrderedValidEvents(report: CampaignRehearsalReport): void {
  let prevTick = 0;
  for (let i = 0; i < report.orderedEventLog.length; i++) {
    const ev = report.orderedEventLog[i];
    assert.equal(isValidCampaignEventEnvelope(ev), true, `Event #${i} (${ev.id}) must be a valid versioned envelope`);
    assert.equal(ev.seq, i + 1, `Event sequence must be strictly 1..N (got ${ev.seq} at index ${i})`);
    assert.ok(ev.simTick >= prevTick, `Event ticks must be monotonic (${ev.simTick} < ${prevTick})`);
    prevTick = ev.simTick;
  }
}

function diagnosticCodes(report: CampaignRehearsalReport): Set<CampaignRehearsalDiagnosticCode> {
  return new Set(report.diagnostics.items.map((d) => d.code));
}

function createDeepWriteTrap<T extends object>(target: T, onWrite: (prop: string) => void): T {
  const wrap = (obj: unknown): unknown => {
    if (!obj || typeof obj !== 'object') return obj;
    return new Proxy(obj as Record<string, unknown>, {
      get(t, prop, receiver) {
        return wrap(Reflect.get(t, prop, receiver));
      },
      set(_t, prop) {
        onWrite(`set:${String(prop)}`);
        throw new Error(`Forbidden profile mutation: set ${String(prop)}`);
      },
      deleteProperty(_t, prop) {
        onWrite(`delete:${String(prop)}`);
        throw new Error(`Forbidden profile mutation: delete ${String(prop)}`);
      },
      defineProperty(_t, prop) {
        onWrite(`define:${String(prop)}`);
        throw new Error(`Forbidden profile mutation: define ${String(prop)}`);
      },
    });
  };
  return wrap(target) as T;
}

test('four named rehearsal samples pass expectations and are byte-identical across repeat runs', () => {
  const runA = runAllCampaignRehearsalSamples();
  const runB = runAllCampaignRehearsalSamples();
  assert.equal(runA.length, 4, 'Expected exactly 4 named rehearsal samples');
  assert.deepEqual(
    runA.map((v) => v.sampleId),
    [...CAMPAIGN_REHEARSAL_SAMPLE_ORDER]
  );

  for (let i = 0; i < runA.length; i++) {
    const a = runA[i];
    const b = runB[i];
    assert.equal(a.passed, true, `Sample "${a.sampleId}" failed: ${a.failures.join('; ')}`);
    assert.equal(a.report.reportHash, b.report.reportHash, `Sample "${a.sampleId}" reportHash must be deterministic`);
    assert.equal(a.report.stateHash, b.report.stateHash, `Sample "${a.sampleId}" stateHash must be deterministic`);
    assert.equal(a.report.chapterRoster.intact, true, `Sample "${a.sampleId}" must keep chapter roster intact`);
    assert.equal(a.report.profileIsolation.persistentWrites, 0);
    assert.equal(a.report.profileIsolation.storageTouched, false);
    assertOrderedValidEvents(a.report);
  }

  // Verify sample-clean-win specifics
  const cleanWin = runA[0].report;
  assert.equal(cleanWin.outcome, 'victory');
  assert.equal(cleanWin.pausedBriefingMs, 2000, 'Briefing pause must be tracked separately from elapsed battle time');
  assert.ok(cleanWin.elapsedBattleTimeMs > 0, 'Battle time must advance outside briefing pause');
  assert.equal(cleanWin.rewards.granted.length, 1);
  assert.equal(cleanWin.rewards.blockedDuplicates.length, 0);
  assert.equal(cleanWin.rewards.doublePayoutViolations, 0);
  assert.deepEqual(
    cleanWin.chapterRoster.productionRequests.map((r) => r.reason),
    ['denied_borrowed_field_unit_only', 'denied_future_chapter_plan', 'denied_faction_restriction']
  );

  // Verify sample-deliberate-failure specifics
  const failure = runA[1].report;
  assert.equal(failure.outcome, 'defeat');
  assert.equal(failure.difficulty, 'hard');
  assert.equal(failure.forceSummary.preset, 'minimum_surviving');
  assert.equal(failure.state.timers['tide-sluice-window']?.durationMs, 4000, 'Hard difficulty scales 5s timer to 4s');
  assert.equal(failure.diagnostics.errorCount, 0);

  // Verify sample-retry specifics (rollback + no duplicate payout + reverse discovery dialogue)
  const retry = runA[2].report;
  assert.equal(retry.outcome, 'victory');
  assert.equal(retry.checkpoints.savedCount, 1);
  assert.equal(retry.checkpoints.retryCount, 1);
  assert.equal(retry.checkpoints.finalAttemptNumber, 2);
  assert.equal(retry.rewards.granted.length, 1, 'One-time side-job reward must only be paid once across retry');
  assert.equal(retry.rewards.blockedDuplicates.length, 1, 'Duplicate reward grant on attempt 2 must be blocked');
  assert.equal(retry.rewards.doublePayoutViolations, 0);
  assert.equal(
    retry.state.civilianStates.brother,
    'on_jacks',
    'Retry must roll back post-checkpoint civilian mutations'
  );
  assert.deepEqual(retry.state.discoveryOrder, ['brother-pit', 'may-layby']);
  assert.equal(retry.state.dialogueLineVersions.may_line, 'brother_already_located');

  // Verify sample-blocked-path specifics
  const blocked = runA[3].report;
  assert.equal(blocked.outcome, 'running');
  assert.equal(blocked.diagnostics.hasErrors, true);
  assert.ok(blocked.diagnostics.missingDropCount >= 2);
  assert.ok(blocked.diagnostics.deadEndCount >= 1);
  const blockedCodes = diagnosticCodes(blocked);
  assert.ok(blockedCodes.has('DROP_UNREACHABLE'));
  assert.ok(blockedCodes.has('DROP_ON_UNWALKABLE_TILE'));
  assert.ok(blockedCodes.has('SEALED_MANDATORY_ROUTE'));
  const bike102 = blocked.forceSummary.units.find((u) => u.id === 102);
  assert.equal(bike102?.finalCoord, 'C5', 'Blocked move across collapsed bridge must not teleport unit');
});

test('launches every surveyed chapter (45 missions, 15 home visits, 5 endings) cleanly without earlier story completion', () => {
  const allMissions = getAllCampaignMissions(CAMPAIGN_CATALOG);
  assert.equal(allMissions.length, 45);

  for (const mission of allMissions) {
    const report = runCampaignRehearsal({
      commandId: mission.commandId,
      missionId: mission.id,
      seed: 1000 + mission.index,
      difficulty: 'standard',
      forcePreset: 'standard',
      totalTicks: 4,
    });
    assert.equal(
      report.diagnostics.errorCount,
      0,
      `Mission ${mission.id} had unexpected errors: ${report.diagnostics.items.map((d) => d.message).join(' | ')}`
    );
    assert.equal(report.mapValidation.valid, true, `Mission ${mission.id} map validation failed`);
    assert.ok(
      report.reachableObjectives.filter((r) => r.mandatory).every((r) => r.reachable),
      `Mission ${mission.id} must have all mandatory objectives reachable`
    );
    assert.deepEqual(
      report.chapterRoster.allowedPlans,
      buildChapterPlansForMission(mission.commandId, mission.index),
      `Mission ${mission.id} chapter plans must match canonical progression`
    );
    assert.equal(report.chapterRoster.intact, true);
    assert.equal(report.profileIsolation.persistentWrites, 0);
  }

  const allVisits = getAllCampaignHomeVisits(CAMPAIGN_CATALOG);
  assert.equal(allVisits.length, 15);
  for (const visit of allVisits) {
    const { chapterIndex } = resolveHomeVisitHistoricalChapterIndex(visit.id, CAMPAIGN_CATALOG);
    const report = runCampaignRehearsal({
      commandId: visit.commandId,
      homeVisitId: visit.id,
      seed: 2000 + visit.visitIndex,
      totalTicks: 4,
    });
    assert.equal(report.targetKind, 'home_visit');
    assert.equal(report.chapterIndex, chapterIndex);
    assert.equal(report.diagnostics.errorCount, 0, `Home visit ${visit.id} had unexpected errors`);
    assert.equal(report.chapterRoster.intact, true);
  }

  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const report = runCampaignRehearsal({
      commandId,
      endingId: CAMPAIGN_ENDING_ID,
      seed: 3000,
      totalTicks: 4,
    });
    assert.equal(report.targetKind, 'ending');
    assert.equal(report.chapterIndex, 9);
    assert.equal(report.diagnostics.errorCount, 0, `Ending for ${commandId} had unexpected errors`);
    assert.equal(report.chapterRoster.intact, true);
  }
});

test('never writes into player profiles or touches persistent storage (Proxy + localStorage trap)', () => {
  const store = createFreshCampaignProfileStore('2026-01-01T00:00:00.000Z');
  const beforeJson = JSON.stringify(store);
  const writes: string[] = [];
  const trappedStore = createDeepWriteTrap(store, (prop) => writes.push(prop));

  const storageHits: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const prevLocalStorage = g.localStorage;
  g.localStorage = new Proxy(
    {},
    {
      get(_t, prop) {
        storageHits.push(String(prop));
        throw new Error(`Forbidden localStorage access: ${String(prop)}`);
      },
    }
  );

  try {
    for (const sampleId of CAMPAIGN_REHEARSAL_SAMPLE_ORDER) {
      const report = runCampaignRehearsal(CAMPAIGN_REHEARSAL_SAMPLES[sampleId].request, {
        readOnlyProfileStore: trappedStore,
      });
      assert.equal(report.profileIsolation.isolated, true);
      assert.equal(report.profileIsolation.persistentWrites, 0);
      assert.equal(report.profileIsolation.storageTouched, false);
    }

    const lateChapter = runCampaignRehearsal(
      {
        commandId: 'rustborn',
        missionId: 'rustborn-08',
        difficulty: 'hard',
        forcePreset: 'minimum_surviving',
        seed: 808,
        historyFlags: { surviving_tractors: 1, kitchen_encounter_seen: true },
        priorOutcomes: {
          completedMissionIds: ['rustborn-01', 'rustborn-07'],
          homeVisitChoices: { 'rustborn-visit-2': 'spare-axle' },
          paidRewardIds: ['rustborn-01:reward:toll-bypass'],
          witnessedDiscoveryIds: ['terrace-clean-square'],
        },
        steps: [{ simTick: 2, kind: 'reward.grant', payload: { rewardId: 'rustborn-01:reward:toll-bypass' } }],
        totalTicks: 10,
      },
      { readOnlyProfileStore: trappedStore }
    );

    assert.equal(lateChapter.profileIsolation.historyInjected, true);
    assert.equal(lateChapter.state.flags.surviving_tractors, 1);
    assert.equal(lateChapter.state.flags['home_visit:rustborn-visit-2'], 'spare-axle');
    assert.ok(lateChapter.state.publicKnowledgeIds.includes('discovery:terrace-clean-square'));
    assert.equal(
      lateChapter.rewards.blockedDuplicates.length,
      1,
      'Prior paid reward from injected history must stay blocked'
    );
  } finally {
    if (prevLocalStorage === undefined) delete g.localStorage;
    else g.localStorage = prevLocalStorage;
  }

  assert.deepEqual(writes, [], 'Rehearsal runner must perform zero writes to CampaignProfileStore');
  assert.deepEqual(storageHits, [], 'Rehearsal runner must never access localStorage');
  assert.equal(JSON.stringify(store), beforeJson, 'Profile store contents must remain byte-identical');
});

test('tracks explored vs visible vs remembered cells, scans, and witness/stealth gating', () => {
  const report = runCampaignRehearsal({
    commandId: 'glassbone',
    missionId: 'glassbone-01',
    mapSpec: NARROW_STREET_CAMPAIGN_SPEC,
    seed: 777,
    briefingSurveyedCoords: ['C1'],
    runtimeExtensions: {
      discoveries: [
        { id: 'visible-relay', coord: 'D4', title: 'Visible Relay', summary: 'Seen by bike.' },
        {
          id: 'cloaked-marshal',
          coord: 'D4',
          title: 'Cloaked Marshal',
          summary: 'Requires stealth reveal.',
          stealthTarget: true,
        },
      ],
    },
    steps: [
      { simTick: 2, kind: 'visibility.scan', payload: { coord: 'B2', radiusTiles: 4, label: 'Briefing radar scan' } },
      { simTick: 4, kind: 'unit.move', payload: { unitId: 101, coord: 'D4', witnessDiscoveryId: 'visible-relay' } },
      // Attempting stealth discovery without stealthRevealed must be blocked
      { simTick: 6, kind: 'discovery.witness', payload: { discoveryId: 'cloaked-marshal', witnessUnitId: 101 } },
      // Revealing stealth allows the discovery cleanly
      {
        simTick: 8,
        kind: 'discovery.witness',
        payload: { discoveryId: 'cloaked-marshal', witnessUnitId: 101, stealthRevealed: true },
      },
      // Move away from D4 -> D4 becomes remembered-only while D1 becomes currently visible
      { simTick: 12, kind: 'unit.move', payload: { unitId: 101, coord: 'D1' } },
    ],
    totalTicks: 18,
  });

  const vis = report.visibilitySummary;
  assert.ok(vis.exploredCells.includes('C1'), 'Briefing-surveyed coord C1 must be explored');
  assert.ok(vis.rememberedOnlyCells.includes('C1'), 'Unvisited briefing coord C1 must be remembered-only');
  assert.ok(vis.exploredCells.includes('B2'), 'Scanned cell B2 must enter explored memory');
  assert.ok(vis.currentlyVisibleCells.includes('D1'), 'Occupied cell D1 must be currently visible');
  assert.ok(vis.rememberedOnlyCells.includes('D4'), 'Vacated cell D4 must become remembered-only');
  assert.ok(vis.unexploredCells.length > 0, 'Unvisited corners must stay unexplored');
  assert.equal(vis.scansPerformed, 1);
  assert.equal(vis.blockedStealthAttempts.length, 1);
  assert.equal(vis.blockedStealthAttempts[0].discoveryId, 'cloaked-marshal');

  const relayRec = vis.witnessGatedDiscoveries.find((d) => d.discoveryId === 'visible-relay');
  assert.equal(relayRec?.discovered, true);
  assert.equal(relayRec?.witnessVerified, true);
  assert.equal(relayRec?.cellVisibleAtDiscovery, true);
  const stealthRec = vis.witnessGatedDiscoveries.find((d) => d.discoveryId === 'cloaked-marshal');
  assert.equal(stealthRec?.discovered, true);
  assert.equal(stealthRec?.stealthTarget, true);
});

test('separates elapsed battle time from briefing pause time and scales timers by difficulty', () => {
  const runForDifficulty = (difficulty: CampaignDifficultyId): CampaignRehearsalReport =>
    runCampaignRehearsal({
      commandId: 'ironbloom',
      missionId: 'ironbloom-01',
      difficulty,
      seed: 909,
      runtimeExtensions: {
        timers: [{ id: 'staged-clock', label: 'Staged clock', durationSec: 10, startTriggerId: 'go' }],
        triggers: [{ id: 'go', actions: [{ kind: 'set_phase', phaseId: 'timed', reason: 'Clock started' }] }],
      },
      steps: [
        { simTick: 2, kind: 'trigger.fire', payload: { triggerId: 'go' } },
        { simTick: 10, kind: 'briefing.pause', payload: { paused: true, reason: 'cutaway' } },
        { simTick: 30, kind: 'briefing.pause', payload: { paused: false, reason: 'cutaway' } },
      ],
      totalTicks: 50,
    });

  const gentle = runForDifficulty('gentle');
  const standard = runForDifficulty('standard');
  const hard = runForDifficulty('hard');

  assert.equal(standard.pausedBriefingMs, 1000, '20 paused ticks at 20 Hz must equal 1000ms');
  assert.equal(
    standard.elapsedBattleTimeMs,
    1500,
    '50 total ticks minus 20 paused ticks must equal 1500ms battle time'
  );
  assert.equal(standard.totalSimTimeMs, 2500);
  assert.ok(
    gentle.state.timers['staged-clock'].durationMs > standard.state.timers['staged-clock'].durationMs &&
      standard.state.timers['staged-clock'].durationMs > hard.state.timers['staged-clock'].durationMs,
    'Gentle > standard > hard timer scaling must hold'
  );
});

test('catches missing drops, ineligible carriers, broken/cyclic prerequisites, and unwinnable minimum forces', () => {
  // 1. Absent mandatory pickup + destroyed mandatory pickup + air unit carrying Singularity Core
  const dropReport = runCampaignRehearsal({
    commandId: 'ironbloom',
    missionId: 'ironbloom-09',
    seed: 444,
    forcePreset: {
      preset: 'custom',
      units: [
        { id: 201, type: 'dropship', label: 'Illegal Air Lifter', movementClass: 'air', coord: 'C5', hp: 150 },
        { id: 202, type: 'droid', label: 'K-9 Striker', movementClass: 'infantry', coord: 'C5', hp: 120 },
      ],
    },
    parcels: [
      { id: 'absent-freight', name: 'Missing Relay Box', coord: 'B5', mandatory: true, absent: true },
      { id: 'destroyed-freight', name: 'Fragile Ticket Roll', coord: 'D5', mandatory: true },
      { id: 'the-bell-core', name: 'Singularity Core', coord: 'E5', mandatory: true, isCore: true, requiresRoad: true },
    ],
    steps: [
      { simTick: 2, kind: 'parcel.pickup', payload: { parcelId: 'the-bell-core', unitId: 201 } },
      { simTick: 4, kind: 'parcel.destroy', payload: { parcelId: 'destroyed-freight', reason: 'burned_in_pit' } },
    ],
    totalTicks: 10,
  });
  const dropCodes = diagnosticCodes(dropReport);
  assert.ok(dropCodes.has('MISSING_MANDATORY_DROP'), 'Must catch absent and destroyed mandatory drops');
  assert.ok(dropCodes.has('DROP_CARRIER_INELIGIBLE'), 'Must catch air unit attempting to carry Core/road parcel');

  // 2. Broken/cyclic prerequisites + failed prerequisite dead-ending a primary objective + total wipeout
  const deadEndReport = runCampaignRehearsal({
    commandId: 'ironbloom',
    scenario: {
      id: 'dead-end-probe',
      title: 'Dead End Probe',
      commandId: 'ironbloom',
      objectives: [
        {
          id: 'obj-a',
          title: 'Step A',
          priority: 'primary',
          kind: 'reach',
          targetCoords: ['B2'],
          prerequisites: ['obj-b'],
        },
        {
          id: 'obj-b',
          title: 'Step B',
          priority: 'primary',
          kind: 'reach',
          targetCoords: ['C2'],
          prerequisites: ['obj-a'],
        },
        {
          id: 'obj-orphan',
          title: 'Orphan',
          priority: 'primary',
          kind: 'reach',
          targetCoords: ['D2'],
          prerequisites: ['missing-obj'],
        },
        {
          id: 'obj-gate',
          title: 'Gate',
          priority: 'optional',
          kind: 'reach',
          targetCoords: ['B3'],
          failMissionOnFail: false,
        },
        {
          id: 'obj-after-gate',
          title: 'After Gate',
          priority: 'primary',
          kind: 'reach',
          targetCoords: ['B1'],
          prerequisites: ['obj-gate'],
        },
      ],
      triggers: [{ id: 'fail-gate', actions: [{ kind: 'fail_objective', objectiveId: 'obj-gate' }] }],
    },
    forcePreset: {
      preset: 'minimum_surviving',
      units: [{ id: 1, type: 'droid', movementClass: 'infantry', coord: 'C5', hp: 50 }],
    },
    steps: [
      { simTick: 2, kind: 'trigger.fire', payload: { triggerId: 'fail-gate' } },
      { simTick: 4, kind: 'unit.destroy', payload: { unitId: 1, reason: 'wiped_out' } },
    ],
    totalTicks: 10,
  });
  const deadCodes = diagnosticCodes(deadEndReport);
  assert.ok(deadCodes.has('PREREQUISITE_CYCLE'));
  assert.ok(deadCodes.has('BROKEN_OBJECTIVE_PREREQUISITE'));
  assert.ok(deadCodes.has('UNRECOVERABLE_OBJECTIVE'));

  // 3. Unwinnable minimum surviving force (hold requires 3 units with only 1 survivor and no base)
  const minForceReport = runCampaignRehearsal({
    commandId: 'ironbloom',
    missionId: 'ironbloom-01',
    forcePreset: 'minimum_surviving',
    runtimeExtensions: {
      holds: [
        { id: 'three-plate-hold', label: 'Three-plate switch', coord: 'C3', durationSec: 2, minFriendlyUnits: 3 },
      ],
    },
    totalTicks: 8,
  });
  assert.ok(
    diagnosticCodes(minForceReport).has('UNWINNABLE_MINIMUM_FORCE'),
    'Must flag hold requiring more units than minimum surviving force without production'
  );
});

test('enforces chapter production unlock rules and flags unearned, borrowed, or restricted leaks', () => {
  // Valid Chapter 3 Ironbloom production audit: tank & turret allowed, gunship (ch7) & sleeper (restricted) denied
  const ch3 = runCampaignRehearsal({
    commandId: 'ironbloom',
    missionId: 'ironbloom-03',
    seed: 303,
    steps: [
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'tank' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'building', itemId: 'turret' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'unit', itemId: 'gunship' } },
      { simTick: 2, kind: 'production.request', payload: { category: 'building', itemId: 'sleeper' } },
    ],
    totalTicks: 6,
  });
  assert.equal(ch3.chapterRoster.intact, true);
  assert.deepEqual(
    ch3.chapterRoster.productionRequests.map((r) => [r.itemId, r.allowed, r.reason]),
    [
      ['tank', true, 'allowed_in_chapter_plans'],
      ['turret', true, 'allowed_in_chapter_plans'],
      ['gunship', false, 'denied_future_chapter_plan'],
      ['sleeper', false, 'denied_faction_restriction'],
    ]
  );

  // Tampered proposedChapterPlans on Chapter 1 must flag borrowed unit leak, future plan leak, and faction leak
  const leaked = runCampaignRehearsal({
    commandId: 'glassbone',
    missionId: 'glassbone-01',
    proposedChapterPlans: {
      maxYardTier: 2,
      units: ['scout', 'tank'],
      buildings: ['factory'],
      research: ['upg_wall_t3'],
    },
    totalTicks: 4,
  });
  assert.equal(leaked.chapterRoster.intact, false);
  const leakCodes = diagnosticCodes(leaked);
  assert.ok(leakCodes.has('BORROWED_UNIT_UNLOCK_LEAK'));
  assert.ok(leakCodes.has('UNEARNED_PLAN_LEAKED'));
  assert.ok(leakCodes.has('FACTION_RESTRICTION_VIOLATION'));
});

test('formatRehearsalReportText and buildCompactRehearsalJsonSummary produce clean output', () => {
  const { report } = runCampaignRehearsalSample('sample-clean-win');
  const text = formatRehearsalReportText(report);
  assert.ok(text.includes('sample-clean-win'));
  assert.ok(text.includes('VICTORY'));
  assert.ok(text.includes('Chapter Roster: INTACT'));
  assert.ok(text.includes('persistentWrites=0'));
  assert.equal(/undefined|NaN/.test(text), false, 'Formatted text must not contain undefined or NaN');

  const compact = buildCompactRehearsalJsonSummary(report);
  assert.equal(compact.outcome, 'victory');
  assert.equal(compact.chapterRosterIntact, true);
  assert.equal(compact.profilePersistentWrites, 0);
  assert.equal(compact.reportHash, report.reportHash);
});
