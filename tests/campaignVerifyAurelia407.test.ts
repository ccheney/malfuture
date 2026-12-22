import { describe, expect, it } from 'vitest';
import {
  auditAureliaContinuityAndSpoilers,
  collectAureliaRouteTimingEvidence,
  compareAureliaDay11To12FinaleHandoff,
  runAureliaFullCampaignPlaythrough,
  verifyAureliaCampaign407,
  verifyAureliaFailureReplayResume,
  type AureliaCampaignPlaythroughReport,
} from '../src/game/campaign/verification/aureliaCampaign.js';

function expectPlaythroughInvariants(report: AureliaCampaignPlaythroughReport, expectVisitsCompleted: boolean): void {
  expect(report.errors, `${report.mode} errors: ${report.errors.join('; ')}`).toEqual([]);
  expect(report.passed).toBe(true);
  expect(report.initialProfileClean).toBe(true);
  expect(report.chapters).toHaveLength(9);
  expect(report.visits).toHaveLength(3);
  expect(report.otherCommandsIsolated).toBe(true);
  expect(report.postEndingRevisitUnchanged).toBe(true);
  expect(report.chapterProgressionAudit.passed).toBe(true);

  expect(report.persistence.serializedValid).toBe(true);
  expect(report.persistence.restoredLoadStatus).toBe('loaded');
  expect(report.persistence.restoredParity).toBe(true);
  expect(report.persistence.restoredHashMatch).toBe(true);
  expect(report.persistence.interruptedWriteRecoveredFromBackup).toBe(true);

  expect(report.finalProfile.completedMissionIds).toHaveLength(9);
  expect(report.finalProfile.unlockedMissionIds).toHaveLength(9);
  expect(report.finalProfile.endingUnlocked).toBe(true);
  expect(report.finalProfile.endingCompleted).toBe(true);
  expect(report.finalProfile.earnedPlans.maxYardTier).toBe(4);

  for (let i = 0; i < 9; i++) {
    const ch = report.chapters[i];
    expect(ch.index).toBe(i + 1);
    expect(ch.completedMissionCount).toBe(i + 1);
    expect(ch.unlockedMissionCount).toBe(Math.min(9, i + 2));
    expect(ch.earnedPlansMatchCanonical).toBe(true);
    expect(ch.hiddenFuturePlanLeaks).toEqual([]);
    expect(ch.replayChapter1Restricted).toBe(true);
    expect(ch.otherCommandsUntouched).toBe(true);
  }
  expect(report.chapters[0].newlyUnlockedHomeVisitId).toBe('aurelia-visit-1');
  expect(report.chapters[3].newlyUnlockedHomeVisitId).toBe('aurelia-visit-2');
  expect(report.chapters[6].newlyUnlockedHomeVisitId).toBe('aurelia-visit-3');
  expect(report.chapters[8].endingUnlocked).toBe(true);

  for (const visit of report.visits) {
    expect(visit.state).toBe(expectVisitsCompleted ? 'completed' : 'declined');
    expect(visit.archivedFromDecline).toBe(!expectVisitsCompleted);
    expect(visit.nextMissionResourceLeakClean).toBe(true);
    expect(visit.replayIsolated).toBe(true);
    expect(visit.favorsGrantedCount > 0).toBe(expectVisitsCompleted);
  }
}

describe('Aurelia Directorate Full-Campaign Verification (#407)', () => {
  const fullRun = runAureliaFullCampaignPlaythrough('full_discovery');
  const missedRun = runAureliaFullCampaignPlaythrough('missed_discoveries');

  it('verifies end-to-end progression, home visits, replay limits, isolation, and profile persistence for both full-discovery and missed-discovery runs', () => {
    expectPlaythroughInvariants(fullRun, true);
    expect(fullRun.finalProfile.paidSideJobRewardIds.length).toBeGreaterThanOrEqual(9);
    expect(fullRun.finalProfile.discoveries.length).toBeGreaterThanOrEqual(27);
    expect(fullRun.finalProfile.lastFreightCard?.optionId).toBe('aurelia-lift-pots');

    expectPlaythroughInvariants(missedRun, false);
    expect(missedRun.finalProfile.paidSideJobRewardIds).toHaveLength(0);
    expect(missedRun.finalProfile.discoveries).toHaveLength(0);
    expect(missedRun.finalProfile.lastFreightCard?.optionId).toBe('aurelia-lift-children');
  });

  it('audits all six Aurelia continuity threads plus knowledge-gate, archive visibility, and broadcast spoiler isolation', () => {
    const audit = auditAureliaContinuityAndSpoilers(fullRun, missedRun);
    expect(audit.errors, `Continuity/spoiler errors: ${audit.errors.join('; ')}`).toEqual([]);
    expect(audit.passed).toBe(true);
    expect(audit.threads.map((t) => t.threadId)).toEqual([
      'gate_photograph',
      'cold_store',
      'sweeper',
      'draw',
      'portrait',
      'inherited_voice',
    ]);
    for (const thread of audit.threads) {
      expect(thread.mandatoryTruthPreserved, `${thread.threadId} mandatory truth`).toBe(true);
      expect(thread.variantDivergenceVerified, `${thread.threadId} variant divergence`).toBe(true);
      expect(thread.passed, `${thread.threadId} overall`).toBe(true);
    }

    expect(audit.knowledgeGate.passed).toBe(true);
    expect(audit.knowledgeGate.unwitnessedCluesHidden).toBe(true);
    expect(audit.knowledgeGate.unwitnessedAudioBlocked).toBe(true);
    expect(audit.knowledgeGate.unwitnessedCaptionsBlocked).toBe(true);
    expect(audit.knowledgeGate.unwitnessedInspectorConcealed).toBe(true);
    expect(audit.knowledgeGate.witnessedRevealClean).toBe(true);
    expect(audit.knowledgeGate.day12RemoteSightBlocked).toBe(true);

    expect(audit.archiveStages).toHaveLength(6);
    for (const stage of audit.archiveStages) {
      expect(stage.passed, `Archive stage "${stage.stageLabel}"`).toBe(true);
      expect(stage.authorNoteLeakCount).toBe(0);
    }
    const replayCap = audit.archiveStages[5];
    expect(replayCap.replayMissionId).toBe('aurelia-01');
    expect(replayCap.effectiveDay).toBe(1);
    expect(replayCap.hiddenFutureEncounterCount).toBeGreaterThanOrEqual(4);

    expect(audit.broadcasts.passed).toBe(true);
    expect(audit.broadcasts.b3DelayedBeforeSpireStage3).toBe(true);
    expect(audit.broadcasts.b3ClearedAtSpireStage3).toBe(true);
    expect(audit.broadcasts.b3SweeperVisitedMatches).toBe(true);
    expect(audit.broadcasts.b3SweeperDeclinedMatches).toBe(true);
    expect(audit.broadcasts.duplicateOrderDispatchBlocked).toBe(true);
  });

  it('proves failure checkpoint save, earlier-mission replay isolation, and resume to mission completion', () => {
    const proof = verifyAureliaFailureReplayResume();
    expect(proof.errors, `Checkpoint/replay/resume errors: ${proof.errors.join('; ')}`).toEqual([]);
    expect(proof.passed).toBe(true);
    expect(proof.savedCheckpointVerified).toBe(true);
    expect(proof.failureOutcome).toBe('defeat');
    expect(proof.restartOffersCheckpointAndFresh).toBe(true);
    expect(proof.earlierReplayChapter4Restricted).toBe(true);
    expect(proof.laterProgressIntactAfterEarlierReplay).toBe(true);
    expect(proof.earlierStoryFlagsPreserved).toBe(true);
    expect(proof.earlierDuplicateRewardBlocked).toBe(true);
    expect(proof.savedCheckpointStillValidAfterReplay).toBe(true);
    expect(proof.resumedAttemptNumber).toBeGreaterThanOrEqual(2);
    expect(proof.duplicateRewardBlockedOnResume).toBe(true);
    expect(proof.resumedToVictory).toBe(true);
    expect(proof.unlocksMission09).toBe(true);
  });

  it('matches Day 11/12 Aurelia readiness and carryover against shared Fracture Stage and Last Lift fixtures', () => {
    const handoff = compareAureliaDay11To12FinaleHandoff(fullRun, missedRun);
    expect(handoff.errors, `Finale handoff errors: ${handoff.errors.join('; ')}`).toEqual([]);
    expect(handoff.passed).toBe(true);
    expect(handoff.contractAuditsPassed).toBe(true);

    expect(handoff.day11Readiness).toEqual({
      cradleSaved: true,
      bothSignaturesBroadcast: true,
      voiceNativeUnfiltered: true,
    });
    expect(handoff.day12RelayParity.receiveTime).toBe('04:46');
    expect(handoff.day12RelayParity.handoffTime).toBe('04:55');
    expect(handoff.day12RelayParity.carrierTypeMatchesFixture).toBe(true);
    expect(handoff.day12RelayParity.coreCountInvariant).toBe(1);
    expect(handoff.day12RelayParity.dropshipBypassRejected).toBe(true);
    expect(handoff.day12RelayParity.campaignSocketBonusesDisabled).toBe(true);
    expect(handoff.day12RelayParity.jointCallsign).toBe('ORBITAL DIRECTOR');

    expect(handoff.fractureStageProof.dispatchedOtherLegCount).toBe(4);
    expect(handoff.fractureStageProof.zeroRemoteSight).toBe(true);
    expect(handoff.fractureStageProof.explicitOrderRequired).toBe(true);
    expect(handoff.fractureStageProof.allSixStagesFired).toBe(true);
    expect(handoff.fractureStageProof.horizonTransitionExact).toBe(true);
    expect(handoff.fractureStageProof.threeNoteChimeSingleFire).toBe(true);
    expect(handoff.fractureStageProof.preDockingCheckpointInvalidated).toBe(true);

    expect(handoff.lastLiftFullDiscovery.roadName).toBe('The fleet road');
    expect(handoff.lastLiftFullDiscovery.gridCoord).toBe('E2');
    expect(handoff.lastLiftFullDiscovery.strictlyTwoAureliaOptions).toBe(true);
    expect(handoff.lastLiftFullDiscovery.otherRoadOptionRejected).toBe(true);
    expect(handoff.lastLiftFullDiscovery.galeGuestChairArrives).toBe(true);
    expect(handoff.lastLiftFullDiscovery.profileCarryoverLecternPlaque).toBe(true);
    expect(handoff.lastLiftFullDiscovery.resolvedHotelLodgersNameplate).toBe(true);
    expect(handoff.lastLiftFullDiscovery.reservationReversedBeforeBell).toBe(true);
    expect(handoff.lastLiftFullDiscovery.brokenWorldRevealed).toBe(true);
    expect(handoff.lastLiftFullDiscovery.epilogueStageOrderMatch).toBe(true);
    expect(handoff.lastLiftFullDiscovery.closingBeatKind).toBe('inquiry');
    expect(handoff.lastLiftFullDiscovery.returnedToMenuClean).toBe(true);

    expect(handoff.lastLiftMissedDiscoveries.galeGuestChairArrives).toBe(true);
    expect(handoff.lastLiftMissedDiscoveries.profileCarryoverLecternPlaque).toBe(false);
    expect(handoff.lastLiftMissedDiscoveries.resolvedHotelLodgersNameplate).toBe(false);
    expect(handoff.lastLiftMissedDiscoveries.declinedVisit3FallbackNoted).toBe(false);
    expect(handoff.lastLiftMissedDiscoveries.epilogueStageOrderMatch).toBe(true);
    expect(handoff.lastLiftMissedDiscoveries.closingBeatKind).toBe('inquiry');
  });

  it('collects deterministic route evidence and timing observations for both standard and minimum_surviving forces across all 9 missions', () => {
    const matrix = collectAureliaRouteTimingEvidence();
    expect(matrix).toHaveLength(9);

    for (let i = 0; i < matrix.length; i++) {
      const row = matrix[i];
      expect(row.missionId).toBe(`aurelia-0${i + 1}`);
      expect(row.passed, `${row.missionId} route/timing matrix failed`).toBe(true);
      expect(row.standard.outcome).toBe('victory');
      expect(row.minimumSurviving.outcome).toBe('victory');
      expect(row.standard.deterministicMatch).toBe(true);
      expect(row.minimumSurviving.deterministicMatch).toBe(true);
      expect(row.standard.allMandatoryReachable).toBe(true);
      expect(row.minimumSurviving.allMandatoryReachable).toBe(true);
      expect(row.standard.zeroPersistentWrites).toBe(true);
      expect(row.minimumSurviving.zeroPersistentWrites).toBe(true);
      expect(row.standard.zeroFuturePlanLeaks).toBe(true);
      expect(row.minimumSurviving.zeroFuturePlanLeaks).toBe(true);
      expect(row.minimumSurviving.startingUnits).toBe(1);
      expect(row.standard.startingUnits).toBeGreaterThanOrEqual(2);
    }
  });

  it('passes verifyAureliaCampaign407() end-to-end with zero errors', () => {
    const summary = verifyAureliaCampaign407();
    expect(summary.errors, `Aggregate #407 errors: ${summary.errors.join('; ')}`).toEqual([]);
    expect(summary.overallPassed).toBe(true);
    expect(summary.issueNumber).toBe(407);
    expect(summary.commandId).toBe('aurelia');
  });
});
