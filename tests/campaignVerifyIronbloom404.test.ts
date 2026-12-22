import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'vite-plus/test';
import {
  IRONBLOOM_02_TWELVE_MISSING_NAMES,
  IRONBLOOM_CAMPAIGN_BEAT_ORDER,
  IRONBLOOM_CAMPAIGN_MISSION_IDS,
  IRONBLOOM_CAMPAIGN_VISIT_IDS,
  getIronbloomChapterMapSpec,
} from '../src/game/campaign/content/ironbloom/index.js';
import { FRACTURE_SEQUENCE_STAGE_ORDER, FRACTURE_THREE_NOTE_CHIME_CUE_ID } from '../src/game/campaign/finale/index.js';
import {
  runIronbloomFullCampaignPlaythrough,
  verifyIronbloomContinuityThreads,
  verifyIronbloomFailureReplayResumeAndHandoff,
  verifyIronbloomForceRoutesAndTimings,
  verifyIronbloomFullCampaign404,
} from '../src/game/campaign/verification/ironbloomCampaign.js';
import { loadCampaignMap, validateCampaignMapLayout } from '../src/game/map/campaign/index.js';

const ROOT = resolve(import.meta.dirname, '..');

describe('Ironbloom Full Campaign Verification (#404)', () => {
  test('barrel unites all nine Ironbloom missions, three home visits, and valid 25-cell authored map specs', () => {
    assert.equal(IRONBLOOM_CAMPAIGN_MISSION_IDS.length, 9);
    assert.equal(IRONBLOOM_CAMPAIGN_VISIT_IDS.length, 3);
    assert.equal(IRONBLOOM_CAMPAIGN_BEAT_ORDER.length, 12);

    for (const missionId of IRONBLOOM_CAMPAIGN_MISSION_IDS) {
      const mapSpec = getIronbloomChapterMapSpec(missionId);
      const map = loadCampaignMap(mapSpec, { seed: mapSpec.seed, strict: false });
      const check = validateCampaignMapLayout(map);
      assert.equal(
        check.valid,
        true,
        `${missionId} map layout invalid: ${check.issues.map((i) => i.message).join('; ')}`
      );
    }
  });

  test('Acceptance Check 1: plays Chapters 1–9 + 3 Time Office visits from zero history (all favors AND no side favors) verifying completion, plans, broadcasts, archive spoiler isolation, and replay limits after each chapter', () => {
    const full = runIronbloomFullCampaignPlaythrough({ mode: 'all_visits_and_favors' });
    assert.deepEqual(full.errors, []);
    assert.equal(full.passed, true);
    assert.equal(full.startedFromZeroHistory, true);
    assert.equal(full.siblingCommandsUntouched, true);
    assert.equal(full.earlyReplayArchiveSpoilerSafe, true);
    assert.equal(full.chapterAudits.length, 9);
    assert.equal(full.broadcasts.length, 4);
    assert.deepEqual(
      full.broadcasts.map((b) => b.broadcastId),
      ['opening-film', 'broadcast-1-missing-note', 'broadcast-2-after-four', 'broadcast-3-public-hearing']
    );
    assert.ok(
      full.broadcasts.every(
        (b) =>
          b.completed &&
          b.horizonIntact &&
          b.briefingRecorded &&
          (b.broadcastId !== 'broadcast-3-public-hearing' || b.voteDelivered)
      )
    );
    assert.ok(full.archiveChecks.every((a) => a.hiddenFutureItemsVerified && a.zeroAuthorNoteLeaks));
    // Day 11 archive thread connects Sella -> Brass & Child -> Day 11 south-yard plate
    const day11Archive = full.archiveChecks.find((a) => a.chapterIndex === 8);
    assert.ok(day11Archive && day11Archive.oldCranesHandStepCount >= 6);

    for (const audit of full.chapterAudits) {
      assert.equal(audit.completionIdsMatch, true, `Ch ${audit.chapterIndex} completion mismatch`);
      assert.equal(audit.unlockedIdsMatch, true, `Ch ${audit.chapterIndex} unlock mismatch`);
      assert.equal(audit.standingPlansMatchExpected, true, `Ch ${audit.chapterIndex} standing plans mismatch`);
      assert.equal(audit.visitUnlockStatesMatch, true, `Ch ${audit.chapterIndex} visit state mismatch`);
      assert.equal(
        audit.allHistoricalReplayLimitsExact,
        true,
        `Ch ${audit.chapterIndex} mission replay limits mismatch`
      );
      assert.equal(
        audit.homeVisitHistoricalLimitsExact,
        true,
        `Ch ${audit.chapterIndex} home visit replay limits mismatch`
      );
      assert.equal(audit.zeroFuturePlanHudLeaks, true, `Ch ${audit.chapterIndex} future plan HUD leak`);
      assert.equal(audit.endingUnlocked, audit.chapterIndex === 9);
    }

    assert.equal(full.finalProfile.completedMissionIds.length, 9);
    assert.equal(full.finalProfile.endingCompleted, true);
    assert.equal(full.finalProfile.lastFreightCard?.optionId, 'ironbloom-lift-dies');
    assert.equal(full.finalProfile.homeVisitStates['ironbloom-visit-1'], 'completed');
    assert.equal(full.finalProfile.homeVisitStates['ironbloom-visit-2'], 'completed');
    assert.equal(full.finalProfile.homeVisitStates['ironbloom-visit-3'], 'completed');
    assert.equal(full.fractureHandoff.selectionPreserved, true);
    assert.equal(full.fractureHandoff.whiteLineHeldWithoutAutoDock, true);
    assert.equal(full.fractureHandoff.horizonState, 'fractured');
    assert.equal(full.fractureHandoff.threeNoteChimeSounded, true);
    assert.equal(full.postEndingRevisit.brassPlateText, 'Apricot Street');

    // No-side-favors / all-visits-declined playthrough from fresh empty profile
    const bare = runIronbloomFullCampaignPlaythrough({ mode: 'no_side_favors_visits_declined' });
    assert.deepEqual(bare.errors, []);
    assert.equal(bare.passed, true);
    assert.equal(bare.startedFromZeroHistory, true);
    assert.equal(bare.siblingCommandsUntouched, true);
    assert.equal(bare.finalProfile.completedMissionIds.length, 9);
    assert.equal(bare.finalProfile.paidSideJobRewardIds.length, 0);
    assert.equal(bare.finalProfile.archiveItemIds.length, 0);
    assert.equal(bare.finalProfile.homeVisitStates['ironbloom-visit-1'], 'declined');
    assert.equal(bare.finalProfile.homeVisitStates['ironbloom-visit-2'], 'declined');
    assert.equal(bare.finalProfile.homeVisitStates['ironbloom-visit-3'], 'declined');
    assert.equal(bare.declinedArchiveReplayUnchanged, true);
    assert.deepEqual(bare.finalProfile.earnedPlans, full.finalProfile.earnedPlans);
  });

  test('Acceptance Check 2: verifies winning AND missed-discovery continuity for dues records, the piano, Venn, the gate, and the names on the first hull', () => {
    const matrix = verifyIronbloomContinuityThreads();
    assert.equal(matrix.passed, true);
    assert.deepEqual(
      matrix.threads.map((t) => t.threadId),
      ['dues_records', 'the_piano', 'venn', 'the_gate', 'names_on_first_hull']
    );
    for (const thread of matrix.threads) {
      assert.equal(thread.winningVariantPassed, true, `${thread.threadId} winning variant failed`);
      assert.equal(thread.missedDiscoveryVariantPassed, true, `${thread.threadId} missed-discovery variant failed`);
      assert.equal(thread.passed, true);
    }

    // Spot-check key narrative invariants across all five threads
    assert.equal(matrix.details.duesRecords.winningM03.ledgerSource, 'bast_ledger');
    assert.equal(matrix.details.duesRecords.missedM03.ledgerSource, 'tack_pay_slip');
    assert.equal(matrix.details.duesRecords.missedM03.dues83YearsShown, true);
    assert.equal(matrix.details.duesRecords.winningM04.serviceElevatorShortcutOpen, true);
    assert.equal(matrix.details.duesRecords.missedM04.serviceElevatorShortcutOpen, false);

    assert.equal(matrix.details.thePiano.soloAndFarShiftM03.farShiftEchoAudible, true);
    assert.equal(matrix.details.thePiano.savedTannoyM04.tannoyVariant, 'red_pedal_piano');
    assert.equal(matrix.details.thePiano.droppedInAcidM03.pianoOutcome, 'in_acid');
    assert.equal(matrix.details.thePiano.droppedTannoyM04.tannoyVariant, 'fishing_accident_denied');

    assert.equal(matrix.details.venn.recallKeyM07.vennRemovedWithWestGateMasterKey, true);
    assert.equal(matrix.details.venn.intactM08.vennCabFollowupCueId, 'voice:venn:ib08-cab-thin');
    assert.equal(matrix.details.venn.destroyedM08.vennCabFollowupCueId, null);
    assert.equal(matrix.details.venn.destroyedM08.biscuitTinRecoveredCarryover, true);
    assert.equal(matrix.details.venn.withVennM09.workersAdmittedByName, true);
    assert.equal(matrix.details.venn.biscuitTinM09.biscuitTinHorsePhotoUsed, true);
    assert.equal(matrix.details.venn.mobileKitchenM09.mobileKitchenSixWorkersAtPlinths, true);

    assert.equal(
      matrix.details.theGate.recordedDoorsM08.greatDoorsPercussionCue,
      'ironbloom-08:great-doors-recorded-phrase'
    );
    assert.equal(
      matrix.details.theGate.knockingDoorsM08.greatDoorsPercussionCue,
      'ironbloom-08:great-doors-steel-knocking'
    );
    assert.equal(matrix.details.theGate.loweredLeafM09.mountedTurretsBeforeLower, 4);
    assert.equal(matrix.details.theGate.loweredLeafM09.mountedTurretsAfterLower, 0);
    assert.equal(matrix.details.theGate.postEpiloguePlate, 'Apricot Street');
    assert.equal(matrix.details.theGate.preEpiloguePlate, null);

    assert.equal(matrix.details.namesOnFirstHull.twelveNamesCount, IRONBLOOM_02_TWELVE_MISSING_NAMES.length);
    assert.equal(matrix.details.namesOnFirstHull.missedErrandM02.debriefCarryover.twelveMissingNamesRevealed, true);
    assert.equal(matrix.details.namesOnFirstHull.bearingVolunteerM06.tackOnBlockVolunteered40Lifts, true);
  });

  test('Acceptance Check 3: loads a saved mid-campaign failure, replays an earlier mission with historical limits, resumes current mission, and compares 05:02 handoff to #402 joint command fixture', () => {
    const report = verifyIronbloomFailureReplayResumeAndHandoff();
    assert.equal(report.passed, true);

    const fr = report.failureReplayResume;
    assert.equal(fr.passed, true);
    assert.equal(fr.savedFailureRecorded, true);
    assert.equal(fr.interruptedRunMarked, true);
    assert.equal(fr.replayUsedHistoricalCh2Limits, true);
    assert.equal(fr.replayRejectedCh3Plans, true);
    assert.equal(fr.replayBlockedDuplicateReward, true);
    assert.equal(fr.laterMissionsAndVisitsUntouched, true);
    assert.equal(fr.standingCh6PlansUntouched, true);
    assert.equal(fr.storyFlagsPreservedAfterReplay, true);
    assert.equal(fr.restartResolvedLastViableCheckpoint, true);
    assert.equal(fr.checkpointRestoredAndCompleted, true);
    assert.equal(fr.resumedMissionUnlockedNextChapter, true);

    const jc = report.jointHandoffComparison;
    assert.equal(jc.passed, true);
    assert.equal(jc.ironbloom09WithVennPassed, true);
    assert.equal(jc.ironbloom09WithoutVennPassed, true);
    assert.equal(jc.leg5Matches0455Striker, true);
    assert.equal(jc.leg6Matches0502JointStriker, true);
    assert.equal(jc.witnessedOtherFourLegsExact, true);
    assert.equal(jc.ironbloomSelectionPreserved, true);
    assert.equal(jc.otherCommandSelectionReplacedToStriker, true);
    assert.equal(jc.whiteLineNoAutoDockParity, true);
    assert.equal(jc.coreSingletonAndSpeedParity, true);
    assert.equal(jc.jointYardLayout55x50Valid, true);
    assert.equal(jc.explicitDockCompletedAllSixStages, true);
    assert.equal(jc.threeNoteChimeCueId, FRACTURE_THREE_NOTE_CHIME_CUE_ID);
    assert.equal(jc.dayOneCallsign, 'FORGE-MARSHAL');
    assert.equal(jc.dayOneWitnessId, 'tack');
    assert.equal(FRACTURE_SEQUENCE_STAGE_ORDER.length, 6);
  });

  test('Acceptance Check 4: verifies smallest surviving force vs prepared army routes & timings across Chapters 1–9, master determinism, and rehearsal report documentation', () => {
    const forceReport = verifyIronbloomForceRoutesAndTimings();
    assert.equal(forceReport.passed, true);
    assert.equal(forceReport.chapters.length, 9);
    assert.ok(forceReport.totalMinimumSurvivingBattleSec > forceReport.totalPreparedArmyBattleSec);

    for (const ch of forceReport.chapters) {
      assert.equal(ch.bothWonCleanly, true, `${ch.missionId} failed force comparison`);
      assert.equal(ch.minimumSurviving.startingUnits, 1, `${ch.missionId} minimum_surviving must start with 1 unit`);
      assert.ok(
        ch.preparedArmy.startingUnits > ch.minimumSurviving.startingUnits,
        `${ch.missionId} prepared army must field more units than minimum_surviving`
      );
      assert.equal(ch.minimumSurviving.diagnosticErrors, 0);
      assert.equal(ch.preparedArmy.diagnosticErrors, 0);
      assert.ok(ch.minimumSurviving.elapsedBattleTimeSec > ch.preparedArmy.elapsedBattleTimeSec);
    }

    // Master Issue #404 suite determinism check
    const suiteA = verifyIronbloomFullCampaign404();
    const suiteB = verifyIronbloomFullCampaign404();
    assert.equal(suiteA.passed, true);
    assert.equal(suiteA.standingPlansIdenticalAcrossModes, true);
    assert.equal(suiteA.stateHash, suiteB.stateHash, 'Full #404 verification suite must be byte-deterministic');

    // Rehearsal report exists and links all 9 mission prose sheets + home visit sheet
    const doc = readFileSync(resolve(ROOT, 'docs/campaign/rehearsals/ironbloom-campaign.md'), 'utf8');
    for (let i = 1; i <= 9; i++) {
      const slug = `0${i}.md`;
      assert.ok(doc.includes(`operations/ironbloom/${slug}`), `Rehearsal doc missing link to ${slug}`);
    }
    assert.ok(doc.includes('operations/ironbloom/home.md'), 'Rehearsal doc missing link to home.md');
    assert.ok(doc.includes('minimum_surviving'), 'Rehearsal doc must report minimum_surviving metrics');
    assert.ok(doc.includes('standard'), 'Rehearsal doc must report prepared army (standard) metrics');
  });
});
