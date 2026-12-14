import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'vite-plus/test';
import {
  compareGlassboneHandoffWithJointCommand,
  rehearseGlassboneForceTimings,
  runGlassboneCampaignPlaythrough,
  verifyGlassboneContinuityThreads,
  verifyGlassboneFailureReplayAndResume,
  verifyGlassboneFullCampaign,
} from '../src/game/campaign/verification/glassboneCampaign.js';
import { createFreshCampaignProfileStore } from '../src/game/campaign/profiles.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';

const ROOT = resolve(import.meta.dirname, '..');

describe('Glassbone Collective Full Campaign Verification (#405)', () => {
  test('Acceptance 1: zero-history full 9-mission + 3-visit run and no-side-favors run preserve completion, standing plans, replay limits, broadcasts, archive spoiler gates, and command desk state', () => {
    const full = runGlassboneCampaignPlaythrough('full_visits_and_favors');
    const noFavors = runGlassboneCampaignPlaythrough('no_side_favors');

    assert.equal(full.allPassed, true, `Full playthrough errors: ${full.errors.join('; ')}`);
    assert.equal(noFavors.allPassed, true, `No-favors playthrough errors: ${noFavors.errors.join('; ')}`);
    assert.equal(full.startedFromZeroHistory && noFavors.startedFromZeroHistory, true);
    assert.equal(full.otherCommandsUntouched && noFavors.otherCommandsUntouched, true);

    const expectedBroadcasts = [
      'opening-film',
      'broadcast-1-missing-note',
      'broadcast-2-after-four',
      'broadcast-3-public-hearing',
    ];
    assert.deepEqual([...full.broadcastOrderPlayed], expectedBroadcasts);
    assert.deepEqual([...noFavors.broadcastOrderPlayed], expectedBroadcasts);

    assert.equal(full.chapters.length, 9);
    assert.equal(noFavors.chapters.length, 9);
    for (let i = 0; i < 9; i++) {
      const fCh = full.chapters[i];
      const nCh = noFavors.chapters[i];
      assert.equal(fCh.passed, true, `Full chapter ${fCh.missionIndex} failed`);
      assert.equal(nCh.passed, true, `No-favors chapter ${nCh.missionIndex} failed`);
      assert.equal(fCh.completedCountAfter, i + 1);
      assert.equal(nCh.completedCountAfter, i + 1);
      assert.equal(fCh.standingPlanHash, nCh.standingPlanHash, `Standing plans diverged at chapter ${i + 1}`);
      assert.equal(fCh.historicalMissionLimitsIntact && nCh.historicalMissionLimitsIntact, true);
      assert.equal(fCh.historicalVisitLimitsIntact && nCh.historicalVisitLimitsIntact, true);
      assert.equal(fCh.archiveFutureSpoilerBlocked && nCh.archiveFutureSpoilerBlocked, true);
      assert.deepEqual(fCh.futurePlansLeaked, []);
      assert.deepEqual(nCh.futurePlansLeaked, []);
    }

    assert.deepEqual(
      full.homeVisits.map((v) => [v.visitId, v.recordedState, v.historicalChapterIndex]),
      [
        ['glassbone-visit-1', 'completed', 1],
        ['glassbone-visit-2', 'completed', 4],
        ['glassbone-visit-3', 'completed', 7],
      ]
    );
    assert.deepEqual(
      noFavors.homeVisits.map((v) => [v.visitId, v.recordedState, v.archivedFromDecline]),
      [
        ['glassbone-visit-1', 'declined', true],
        ['glassbone-visit-2', 'declined', true],
        ['glassbone-visit-3', 'declined', true],
      ]
    );
    assert.equal(full.paidSideJobRewardIds.filter((id) => id.startsWith('glassbone-0')).length, 9);
    assert.equal(full.paidSideJobRewardIds.filter((id) => id.endsWith(':favor')).length, 3);
    assert.equal(full.paidSideJobRewardIds.length, 19);
    assert.deepEqual([...noFavors.paidSideJobRewardIds], []);
    assert.equal(full.postM5PellChairAtPlatformEnd && noFavors.postM5PellChairAtPlatformEnd, true);
    assert.equal(full.postEndingSouthLaneState, 'brown_dog_in_rain');
    assert.equal(noFavors.postEndingSouthLaneState, 'blank_apron');
    assert.equal(full.postEndingMusicCueId, 'comm:score:glassbone-piano-lesson');
    assert.equal(full.archivePreFractureBlocksPostFracture && full.archiveEarlyReplayHidesFuture, true);
    assert.equal(full.archivePostFractureUnlocked && noFavors.declinedVisitRevisitPreservedRecord, true);

    // Verify front-end Command Desk view-model parity for fresh, full-completed, and no-favors-completed stores
    const freshMenu = buildCampaignMenuViewModel(createFreshCampaignProfileStore(), { selectedCommandId: 'glassbone' });
    assert.equal(freshMenu.selectedCommand.progressState, 'fresh');
    assert.equal(freshMenu.selectedCommand.currentChapterIndex, 1);

    const fullMenu = buildCampaignMenuViewModel(full.finalStore, { selectedCommandId: 'glassbone' });
    assert.equal(fullMenu.selectedCommand.progressState, 'completed');
    assert.equal(fullMenu.selectedCommand.completedMissions, 9);
    assert.equal(fullMenu.selectedCommand.replayEntries.length, 13); // 9 chapters + 3 archived visits + Final Lift
    assert.equal(fullMenu.selectedCommand.manifestSummary?.roadName, 'The signal road');
    assert.equal(fullMenu.selectedCommand.manifestSummary?.optionLabel, 'Take the racks');

    const noFavorsMenu = buildCampaignMenuViewModel(noFavors.finalStore, { selectedCommandId: 'glassbone' });
    assert.equal(noFavorsMenu.selectedCommand.progressState, 'completed');
    assert.equal(noFavorsMenu.selectedCommand.manifestSummary?.optionLabel, 'Take the charts');
    assert.equal(
      noFavorsMenu.selectedCommand.replayEntries.filter((e) => e.archivedFromDecline).length,
      3,
      'All three declined Glassbone home visits must appear as archived revisits'
    );
  });

  test('Acceptance 2: all five Glassbone continuity threads pass both winning/discovered and missed-discovery variants', () => {
    const threads = verifyGlassboneContinuityThreads();
    assert.deepEqual(
      threads.map((t) => t.threadId),
      ['medicine_signature', 'rill', 'false_street', 'pell', 'price_of_the_lesson']
    );

    for (const thread of threads) {
      assert.equal(
        thread.winningPassed,
        true,
        `Thread "${thread.threadId}" winning checks failed: ${JSON.stringify(thread.winningChecks)}`
      );
      assert.equal(
        thread.missedDiscoveryPassed,
        true,
        `Thread "${thread.threadId}" missed-discovery checks failed: ${JSON.stringify(thread.missedDiscoveryChecks)}`
      );
      assert.equal(thread.passed, true);
    }
  });

  test('Acceptance 3: mid-campaign saved failure, historical earlier-chapter replay, current-mission resume, and #402 final handoff parity all match cleanly', () => {
    const recovery = verifyGlassboneFailureReplayAndResume();
    assert.equal(recovery.passed, true, `Failure-replay-resume audit failed: ${JSON.stringify(recovery)}`);
    assert.equal(recovery.failureMissionId, 'glassbone-07');
    assert.equal(recovery.replayedMissionId, 'glassbone-02');
    assert.equal(recovery.savedCheckpointId, 'glassbone-07:cp:three-signals-set');
    assert.equal(recovery.failureRecordedAsDefeat && recovery.activeRunMarkedInterrupted, true);
    assert.equal(recovery.restartOffersCheckpointAndFresh, true);
    assert.equal(recovery.replayHistoricalChapterIndex, 2);
    assert.equal(recovery.replayRestrictedComparedToStanding, true);
    assert.equal(recovery.replayMaxYardTier, 1);
    assert.equal(recovery.replayArchiveEffectiveDay, 2);
    assert.ok(recovery.replayArchiveHiddenFutureCount > 0);
    assert.equal(recovery.replayDuplicateRewardBlocked, true);
    assert.deepEqual(
      [...recovery.laterMissionsPreserved],
      ['glassbone-01', 'glassbone-02', 'glassbone-03', 'glassbone-04', 'glassbone-05', 'glassbone-06']
    );
    assert.equal(recovery.standingPlansPreservedAtChapter7 && recovery.earlierHomeChoicesPreserved, true);
    assert.equal(recovery.existingStoryFlagsPreserved && recovery.activeRunCheckpointPreservedAfterReplay, true);
    assert.equal(recovery.checkpointRestoreSucceeded && recovery.resumedAttemptNumber === 2, true);
    assert.equal(recovery.resumedChapterRosterIndex, 7);
    assert.equal(recovery.resumedMissionFinishedVictory && recovery.campaignFinishedThroughM9, true);

    // Command Desk surfaces the interrupted checkpoint resume option cleanly before resume
    const interruptedMenu = buildCampaignMenuViewModel(recovery.interruptedStoreSnapshot, {
      selectedCommandId: 'glassbone',
    });
    assert.equal(interruptedMenu.selectedCommand.progressState, 'interrupted');
    assert.equal(interruptedMenu.selectedCommand.primaryAction.launch.mode, 'resume_checkpoint');
    assert.equal(interruptedMenu.selectedCommand.primaryAction.cleanRestartLaunch?.mode, 'clean_restart_chapter');

    // Compare Glassbone 09 handoff output directly against #402 FractureStageController
    const handoff = compareGlassboneHandoffWithJointCommand();
    assert.deepEqual([...handoff.mismatches], [], `Handoff mismatches: ${handoff.mismatches.join(', ')}`);
    assert.equal(handoff.passed, true);
    assert.equal(
      handoff.liftTimestampMatches && handoff.handoffTimestampMatches && handoff.jointControlTimestampMatches,
      true
    );
    assert.equal(handoff.outgoingCarrierMatches && handoff.incomingReceiverMatches, true);
    assert.equal(handoff.chronologicalOtherLegsMatch && handoff.allOtherDispatchesZeroRemoteSight, true);
    assert.equal(handoff.pellDayOneWitnessMatches && handoff.callsignMatches && handoff.signalRoadMatches, true);
    assert.equal(handoff.thirdNoteAbsentInM9 && handoff.thirdNoteUnlockedOnlyInFracture, true);
    assert.equal(handoff.horizonProgressionIntactRisingFractured && handoff.nonDockingInteractionsHeldNearSide, true);
    assert.equal(handoff.explicitDockCompletedAllSixStages, true);
  });

  test('Acceptance 4: smallest surviving force and prepared army timings pass across chapters 1–9 with deterministic hashes and documented rehearsal evidence', () => {
    const timings = rehearseGlassboneForceTimings();
    assert.equal(timings.length, 9);

    for (const row of timings) {
      assert.equal(row.passed, true, `Force timing audit failed on ${row.missionId}`);
      assert.equal(row.smallestSurviving.outcome, 'victory');
      assert.equal(row.preparedArmy.outcome, 'victory');
      assert.equal(row.smallestSurviving.diagnosticsErrorCount, 0);
      assert.equal(row.preparedArmy.diagnosticsErrorCount, 0);
      assert.equal(row.smallestSurviving.deterministicRepeatMatch && row.preparedArmy.deterministicRepeatMatch, true);
      assert.ok(row.smallestSurviving.unitCount <= row.preparedArmy.unitCount);
      assert.ok(row.smallestSurviving.elapsedBattleTimeSec > row.preparedArmy.elapsedBattleTimeSec);
      assert.equal(row.proseAdjustmentNeeded, false);
    }

    // Unified entrypoint repeatability check
    const fullAudit = verifyGlassboneFullCampaign();
    assert.equal(fullAudit.allPassed, true);
    assert.equal(fullAudit.standingPlansIdenticalAcrossModes, true);
    assert.ok(fullAudit.summaryHash.length === 16);

    // Rehearsal report exists and covers every mission, visit, continuity thread, and force preset
    const reportMd = readFileSync(resolve(ROOT, 'docs/campaign/rehearsals/glassbone-campaign.md'), 'utf8');
    for (let idx = 1; idx <= 9; idx++) {
      assert.ok(reportMd.includes(`glassbone-0${idx}`), `Rehearsal report missing glassbone-0${idx}`);
      assert.ok(reportMd.includes(`../operations/glassbone/0${idx}.md`), `Missing mission sheet link 0${idx}.md`);
    }
    for (const keyPhrase of [
      'glassbone-visit-1',
      'glassbone-visit-2',
      'glassbone-visit-3',
      'The medicine signature',
      'Rill',
      'The false street',
      'Pell',
      'The price of the lesson',
      '04:10',
      '04:19',
      '05:02',
      'minimum_surviving',
      'prepared army',
    ]) {
      assert.ok(reportMd.toLowerCase().includes(keyPhrase.toLowerCase()), `Rehearsal report missing "${keyPhrase}"`);
    }
  });
});
