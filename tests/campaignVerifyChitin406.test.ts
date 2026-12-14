import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'vite-plus/test';
import { CHITIN_PRIVATE_MEMORIES, openLittleThingsHome } from '../src/game/campaign/content/chitin/index.js';
import { FRACTURE_THREE_NOTE_CHIME_CUE_ID } from '../src/game/campaign/finale/types.js';
import { createFreshCampaignProfileStore } from '../src/game/campaign/profiles.js';
import {
  benchmarkChitinForceTimingMatrix,
  runChitinCampaignPlaythrough,
  verifyChitinContinuityThreads,
  verifyChitinFailureReplayResumeAndHandoff,
  verifyChitinFullCampaign,
} from '../src/game/campaign/verification/chitinCampaign.js';
import { buildCampaignMenuViewModel } from '../src/ui/frontCampaign.js';

const ROOT = resolve(import.meta.dirname, '..');

describe('Issue #406 — Chitin Covenant Full Campaign Verification (9 Missions + 3 Visits)', () => {
  test('Acceptance Check 1: zero-history playthrough with all visits/favors AND without side favors verifies completion, earned plans, broadcasts, archive spoilers, and replay limits after every chapter 1..9', () => {
    const freshMenu = buildCampaignMenuViewModel(createFreshCampaignProfileStore('2026-12-01T06:00:00.000Z'), {
      selectedCommandId: 'chitin',
    });
    assert.equal(freshMenu.selectedCommand.commandId, 'chitin');
    assert.equal(freshMenu.selectedCommand.progressState, 'fresh');
    assert.equal(freshMenu.selectedCommand.completedMissions, 0);
    assert.equal(freshMenu.selectedCommand.primaryAction.launch.scenarioId, 'chitin-01');

    // Run 1A: All three visits and all mission side favors completed
    const fullRun = runChitinCampaignPlaythrough({
      mode: 'full_visits_and_favors',
      liftOptionId: 'chitin-lift-long-mother',
    });
    assert.equal(fullRun.ok, true, `Full Chitin run errors:\n${fullRun.errors.join('\n')}`);
    assert.equal(fullRun.startedWithZeroHistory, true);
    assert.equal(fullRun.standingCompletedMissions, 9);
    assert.equal(fullRun.chapters.length, 9);
    assert.equal(fullRun.visits.length, 3);
    assert.equal(fullRun.broadcasts.length, 4);
    assert.ok(
      fullRun.paidSideJobRewardsCount >= 9,
      'Expected all 9 mission side-job rewards plus home rewards recorded'
    );
    assert.ok(fullRun.standingHomeFavorsCount >= 8, 'Expected home favors recorded from all 3 visits');
    assert.equal(fullRun.persistenceRoundTripOk, true);
    assert.equal(fullRun.otherCommandsUntouched, true);

    assert.deepEqual(
      fullRun.broadcasts.map((b) => b.broadcastId),
      ['opening-film', 'broadcast-1-missing-note', 'broadcast-2-after-four', 'broadcast-3-public-hearing']
    );
    for (const b of fullRun.broadcasts) {
      assert.equal(b.horizonIntact, true);
      assert.equal(b.zeroEarlyThreeNoteChime, true);
      assert.equal(b.perspectiveChitin, true);
      assert.ok(b.transcriptLength > 100);
    }

    for (let i = 0; i < 9; i++) {
      const ch = fullRun.chapters[i];
      assert.equal(ch.chapterIndex, i + 1);
      assert.equal(ch.missionOutcome, 'victory');
      assert.equal(ch.bespokeScenarioVictory, true);
      assert.equal(ch.completedCount, i + 1);
      assert.equal(ch.unlockedCount, Math.min(9, i + 2));
      assert.equal(ch.endingUnlocked, i === 8);
      assert.equal(ch.standingPlansMatchHighestUnlocked, true);
      assert.equal(ch.historicalReplayLimitsVerified, true);
      assert.equal(ch.historicalHomeVisitLimitsVerified, true);
      assert.equal(ch.milestonePlanCheckOk, true);
      assert.deepEqual(ch.hiddenFuturePlansLeaked, []);
      assert.equal(ch.privacyAuditOk, true);
      assert.equal(ch.archiveGate.futureEntriesLeaked, 0);
      assert.equal(ch.archiveGate.authorNoteLeaks, 0);
      assert.ok(ch.archiveGate.blockedFutureIds.length >= 1);
    }

    assert.deepEqual(
      fullRun.visits.map((v) => [v.visitId, v.finalVisitState, v.elderLegInanimate, v.privacyAuditOk]),
      [
        ['chitin-visit-1', 'completed', true, true],
        ['chitin-visit-2', 'completed', true, true],
        ['chitin-visit-3', 'completed', true, true],
      ]
    );
    assert.equal(fullRun.finale.witnessedOtherLegsCount, 4);
    assert.equal(fullRun.finale.activeLegTime, '04:19');
    assert.equal(fullRun.finale.activeLegCarrier, 'Mantis Stalker');
    assert.equal(fullRun.finale.jointControlCallsign, 'SWARM ORACLE');
    assert.equal(fullRun.finale.jointControlDayOneWitness, 'tik');
    assert.equal(fullRun.finale.untimedWhiteLineHoldOk, true);
    assert.equal(fullRun.finale.nonDockingInteractionsPreservedWait, true);
    assert.equal(fullRun.finale.fractureSixStagesOrdered, true);
    assert.equal(fullRun.finale.threeNoteChimeCueId, FRACTURE_THREE_NOTE_CHIME_CUE_ID);
    assert.equal(fullRun.finale.finalHorizonState, 'fractured');
    assert.equal(fullRun.finale.roadName, 'The mine road');
    assert.equal(fullRun.finale.bothGroupsHeard, true);
    assert.equal(fullRun.finale.tikHiddenDuringAscent, true);
    assert.equal(fullRun.finale.epilogueClosingBeat, 'letter');
    assert.equal(fullRun.finale.returnedToMainMenu, true);
    assert.equal(fullRun.finale.postFractureLastLetterPrivateOk, true);
    assert.equal(fullRun.finale.postFractureChorusRefusedAllCount, CHITIN_PRIVATE_MEMORIES.length);
    assert.equal(fullRun.finale.postFracturePrivacyAuditOk, true);

    const completedMenu = buildCampaignMenuViewModel(fullRun.finalStore, { selectedCommandId: 'chitin' });
    assert.equal(completedMenu.selectedCommand.progressState, 'completed');
    assert.equal(completedMenu.selectedCommand.completedMissions, 9);
    assert.equal(completedMenu.selectedCommand.manifestSummary?.roadName, 'The mine road');
    assert.ok(completedMenu.selectedCommand.replayEntries.length >= 12);

    // Run 1B: Zero side favors and ALL three home visits declined -> 100% winnable with identical standing chapter plans
    const noFavorsRun = runChitinCampaignPlaythrough({
      mode: 'no_side_favors_visits_declined',
      liftOptionId: 'chitin-lift-nursery',
    });
    assert.equal(noFavorsRun.ok, true, `No-favors Chitin run errors:\n${noFavorsRun.errors.join('\n')}`);
    assert.equal(noFavorsRun.startedWithZeroHistory, true);
    assert.equal(noFavorsRun.standingCompletedMissions, 9);
    assert.equal(noFavorsRun.paidSideJobRewardsCount, 0);
    assert.equal(noFavorsRun.standingHomeFavorsCount, 0);
    assert.equal(noFavorsRun.persistenceRoundTripOk, true);
    assert.equal(noFavorsRun.otherCommandsUntouched, true);
    assert.deepEqual(
      noFavorsRun.visits.map((v) => [v.visitId, v.finalVisitState, v.archivedFromDecline, v.favorsCountAfterVisit]),
      [
        ['chitin-visit-1', 'declined', true, 0],
        ['chitin-visit-2', 'declined', true, 0],
        ['chitin-visit-3', 'declined', true, 0],
      ]
    );
    assert.deepEqual(
      noFavorsRun.finalStore.commands.chitin.earnedPlans,
      fullRun.finalStore.commands.chitin.earnedPlans,
      'Declining all home visits and side favors must still grant identical standing chapter plans (including Ch 5 & Ch 8 morphs)'
    );
    assert.equal(noFavorsRun.finale.chosenLiftOptionId, 'chitin-lift-nursery');
    assert.equal(noFavorsRun.finale.postFractureLastLetterPrivateOk, true);

    // Replaying a declined visit from archive post-ending preserves standing record untouched
    const standingBeforeArchive = noFavorsRun.finalStore.commands.chitin;
    const archiveVisit2 = openLittleThingsHome(noFavorsRun.finalStore, 'chitin-visit-2');
    assert.equal(archiveVisit2.session.mode, 'archive_replay');
    assert.equal(archiveVisit2.session.historicalChapterIndex, 4);
    archiveVisit2.startCarryTaste();
    archiveVisit2.gatherLaundryTaste('sour');
    archiveVisit2.gatherLaundryTaste('sweet');
    archiveVisit2.gatherLaundryTaste('salty');
    archiveVisit2.wrapTasteWithWeaverMite('sour');
    archiveVisit2.deliverTastesToCorkPostman();
    const archiveCommit = archiveVisit2.commitActiveVisit(noFavorsRun.finalStore, '2026-12-02T12:00:00.000Z');
    assert.equal(archiveCommit.wasArchiveReplay, true);
    assert.equal(archiveCommit.visitRecord?.state, 'declined');
    assert.equal(archiveCommit.visitRecord?.archiveEndingHeard, true);
    assert.deepEqual(archiveCommit.profile.earnedPlans, standingBeforeArchive.earnedPlans);
    assert.deepEqual(archiveCommit.profile.localStoryFlags, standingBeforeArchive.localStoryFlags);
    assert.deepEqual(archiveCommit.profile.lastFreightCard, standingBeforeArchive.lastFreightCard);
  });

  test('Acceptance Check 2: all five continuity threads pass both winning/discovered and missed-discovery variants', () => {
    const report = verifyChitinContinuityThreads();
    assert.equal(report.ok, true, `Continuity thread failures:\n${report.errors.join('\n')}`);
    assert.deepEqual(
      report.threads.map((t) => t.threadId),
      ['first_tracks', 'surviving_clutch_paint', 'private_sunrise', 'folded_foot', 'the_letter']
    );

    for (const thread of report.threads) {
      assert.equal(thread.ok, true, `${thread.threadId} failed: ${thread.errors.join(', ')}`);
      assert.ok(
        thread.variants.some((v) => v.kind === 'winning_discovered' && v.ok),
        `${thread.threadId} missing passing winning_discovered variant`
      );
      assert.ok(
        thread.variants.some((v) => v.kind === 'missed_discovery' && v.ok),
        `${thread.threadId} missing passing missed_discovery variant`
      );
    }

    const firstTracks = report.threads.find((t) => t.threadId === 'first_tracks')!;
    assert.equal(firstTracks.variants.length, 3, 'First tracks must cover moss-led, attacked, and unfound');
  });

  test('Acceptance Check 3: saved mid-campaign failure -> earlier chapter replay with historical limits -> resume current mission -> exact joint-command handoff comparison', () => {
    const rec = verifyChitinFailureReplayResumeAndHandoff();
    assert.equal(rec.ok, true, `Recovery/handoff failures:\n${rec.errors.join('\n')}`);
    assert.equal(rec.failedMissionId, 'chitin-08');
    assert.equal(rec.replayedEarlierMissionId, 'chitin-03');
    assert.ok(rec.checkpointSavedAtTick > 0);
    assert.equal(rec.failureRecorded, true);
    assert.equal(rec.restartOptionsIncludeCheckpointAndFresh, true);
    assert.equal(rec.earlierReplayHistoricalChapterIndex, 3);
    assert.equal(rec.earlierReplayRestrictedComparedToStanding, true);
    assert.equal(rec.earlierReplayStrippedLaterChitinPlans, true);
    assert.equal(rec.earlierReplayArchiveSpoilerCapped, true);
    assert.equal(rec.earlierReplayPreservedLaterCompletionsAndChoices, true);
    assert.equal(rec.earlierReplayBlockedDuplicateSideJobReward, true);
    assert.equal(rec.resumedMissionAttemptNumber, 2);
    assert.equal(rec.resumedMissionRestoredChapter8Roster, true);
    assert.equal(rec.resumedMissionVictoryRecorded, true);
    assert.equal(rec.unlockedMission09AfterResume, true);

    const h = rec.handoffComparison;
    assert.equal(h.ok, true, `Handoff comparison errors:\n${h.errors.join('\n')}`);
    assert.equal(h.coreIdMatches, true);
    assert.equal(h.coreSingletonCount, 1);
    assert.equal(h.incomingLeg0410Matches, true);
    assert.equal(h.activeLeg0419Matches, true);
    assert.equal(h.outgoingLeg0431Matches, true);
    assert.equal(h.otherFourLegsWitnessedOnlyNoRemoteSight, true);
    assert.equal(h.jointCommand0502Matches, true);
    assert.equal(h.chitin09HandoffLocalTime, '04:31');
    assert.equal(h.fixtureNextLegLocalTime, '04:31');
    assert.equal(h.chitin09ReceiverType, 'scout');
    assert.equal(h.fixtureNextLegCarrierType, 'scout');
    assert.equal(h.fixtureJointCallsign, 'SWARM ORACLE');
    assert.equal(h.fixtureJointDayOneWitness, 'tik');
    assert.equal(h.coalLiftDefeatVerified, true);
  });

  test('Acceptance Check 4: smallest surviving force vs prepared army timing matrix across chapters 1..9 & documented rehearsal evidence', () => {
    const matrix = benchmarkChitinForceTimingMatrix();
    assert.equal(matrix.ok, true, `Timing matrix errors:\n${matrix.errors.join('\n')}`);
    assert.equal(matrix.rows.length, 9);

    for (const row of matrix.rows) {
      assert.equal(row.minimumSurviving.outcome, 'victory');
      assert.equal(row.minimumSurviving.startingUnits, 1);
      assert.equal(row.minimumSurviving.mapValid, true);
      assert.equal(row.minimumSurviving.diagnosticErrors, 0);
      assert.equal(row.preparedArmy.outcome, 'victory');
      assert.ok(row.preparedArmy.startingUnits >= 5);
      assert.equal(row.preparedArmy.mapValid, true);
      assert.equal(row.preparedArmy.diagnosticErrors, 0);
      assert.equal(row.preparedArmy.sideJobRewardsGranted, 1);
      assert.equal(row.gentleOutcome, 'victory');
      assert.equal(row.hardOutcome, 'victory');
      assert.equal(row.deterministicRepeatMatch, true);
      assert.ok(row.proseTimingNote.length > 20);
    }

    // Master Issue #406 verifier passes cleanly end-to-end
    const fullVerification = verifyChitinFullCampaign();
    assert.equal(fullVerification.ok, true, `Master verifier errors:\n${fullVerification.errors.join('\n')}`);
    assert.equal(fullVerification.progressionAuditOk, true);

    // Rehearsal evidence document exists and documents all 9 chapters, 3 visits, 5 continuity threads, and handoff
    const docPath = resolve(ROOT, 'docs/campaign/rehearsals/chitin-campaign.md');
    assert.equal(existsSync(docPath), true, 'Expected docs/campaign/rehearsals/chitin-campaign.md');
    const doc = readFileSync(docPath, 'utf8');
    for (const expectedMarker of [
      'chitin-01',
      'chitin-09',
      'chitin-visit-1',
      'chitin-visit-2',
      'chitin-visit-3',
      'First tracks',
      'Surviving clutch paint',
      'The private sunrise',
      'The folded foot',
      'The letter',
      '04:19',
      '04:31',
      '05:02',
      'minimum_surviving',
      'prepared',
    ]) {
      assert.ok(doc.includes(expectedMarker), `Rehearsal report missing "${expectedMarker}"`);
    }
  });
});
