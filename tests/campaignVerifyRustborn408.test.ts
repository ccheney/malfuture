import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

import { buildAuthoredMissionMap } from '../src/game/campaign/content/missionKit.js';
import { RUSTBORN_HOME_MAP_SPEC, RUSTBORN_MISSIONS } from '../src/game/campaign/content/rustborn/index.js';
import {
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  LAST_LIFT_EPILOGUE_STAGE_ORDER,
} from '../src/game/campaign/finale/index.js';
import { loadCampaignMap } from '../src/game/map/campaign/loader.js';
import { validateCampaignMapLayout } from '../src/game/map/campaign/validator.js';
import {
  RUSTBORN_BROADCAST_SEQUENCE,
  RUSTBORN_CHAPTER_IDS,
  RUSTBORN_VISIT_IDS,
  auditRustbornContinuityThreads,
  benchmarkRustbornForceEnvelope,
  runRustbornCampaignRun,
  verifyRustbornFullCampaign408,
  verifyRustbornRecoveryAndJointHandoff,
} from '../src/game/campaign/verification/rustbornCampaign.js';

describe('Issue #408 — Rustborn Nomads Full Campaign Verification (9 Missions + 3 Visits)', () => {
  it('validates all nine authored Rustborn chapter maps and the 65x45 Rolling Garage home map', () => {
    expect(RUSTBORN_CHAPTER_IDS).toHaveLength(9);
    expect(RUSTBORN_VISIT_IDS).toEqual(['rustborn-visit-1', 'rustborn-visit-2', 'rustborn-visit-3']);
    expect(RUSTBORN_BROADCAST_SEQUENCE).toEqual([
      'opening-film',
      'broadcast-1-missing-note',
      'broadcast-2-after-four',
      'broadcast-3-public-hearing',
    ]);

    expect(RUSTBORN_MISSIONS).toHaveLength(9);
    for (let idx = 0; idx < RUSTBORN_MISSIONS.length; idx++) {
      const authored = RUSTBORN_MISSIONS[idx];
      expect(authored.missionId).toBe(RUSTBORN_CHAPTER_IDS[idx]);
      const built = buildAuthoredMissionMap(authored);
      expect(built.validation.valid).toBe(true);
    }

    const homeValidation = validateCampaignMapLayout(loadCampaignMap(RUSTBORN_HOME_MAP_SPEC));
    expect(homeValidation.valid).toBe(true);
    expect(RUSTBORN_HOME_MAP_SPEC.footprint).toEqual({ widthTiles: 65, heightTiles: 45 });
  });

  it('plays chapters 1-9 and all 3 Rolling Garage visits from empty history across full-favor, declined, and alternate routes', () => {
    const fullRun = runRustbornCampaignRun({ variant: 'full_favors_and_visits' });
    const declinedRun = runRustbornCampaignRun({ variant: 'no_favors_visits_declined' });

    expect(fullRun.passed).toBe(true);
    expect(fullRun.errors).toEqual([]);
    expect(fullRun.zeroHistoryVerified).toBe(true);
    expect(fullRun.chapterProgressionAuditPassed).toBe(true);
    expect(fullRun.siblingCommandsUntouched).toBe(true);
    expect(fullRun.gateAudits).toHaveLength(12);
    expect(fullRun.broadcasts).toHaveLength(4);
    expect(fullRun.archiveAudits).toHaveLength(9);
    expect(fullRun.earlyReplayArchiveSafe).toBe(true);
    expect(fullRun.persistenceRoundTrips).toHaveLength(2);
    expect(fullRun.finalProfile.completedMissionIds).toEqual([...RUSTBORN_CHAPTER_IDS]);
    expect(fullRun.finalProfile.paidSideJobRewardIds).toHaveLength(20);
    expect(fullRun.finalProfile.archiveItemIds).toHaveLength(20);
    expect(fullRun.finaleDelivery.carriedStreetName).toBe('NO END');
    expect(fullRun.finaleDelivery.carriedTractorCount).toBe(5);
    expect(fullRun.finaleDelivery.schoolBellCount).toBe(5);
    expect(fullRun.finaleDelivery.liftOptionId).toBe('rustborn-lift-kitchen');
    expect(fullRun.finaleDelivery.returnedToMenuCleanly).toBe(true);
    expect(fullRun.postEndingRevisit.recordPreservedUnchanged).toBe(true);
    expect(fullRun.postEndingRevisit.stopSnapshot.odometerReading).toBe('000000');
    expect(fullRun.postEndingRevisit.stopSnapshot.frontDoorKnockAfter84Years).toBe(true);

    expect(declinedRun.passed).toBe(true);
    expect(declinedRun.errors).toEqual([]);
    expect(declinedRun.zeroHistoryVerified).toBe(true);
    expect(declinedRun.siblingCommandsUntouched).toBe(true);
    expect(declinedRun.gateAudits).toHaveLength(12);
    expect(declinedRun.finalProfile.completedMissionIds).toEqual([...RUSTBORN_CHAPTER_IDS]);
    expect(declinedRun.finalProfile.paidSideJobRewardIds).toEqual([]);
    expect(declinedRun.finalProfile.archiveItemIds).toEqual([]);
    expect(declinedRun.finalProfile.homeVisitStates).toEqual({
      'rustborn-visit-1': 'declined',
      'rustborn-visit-2': 'declined',
      'rustborn-visit-3': 'declined',
    });
    expect(declinedRun.finaleDelivery.carriedStreetName).toBe('Route 04');
    expect(declinedRun.finaleDelivery.carriedTractorCount).toBe(1);
    expect(declinedRun.finaleDelivery.schoolBellCount).toBe(0);
    expect(declinedRun.finaleDelivery.liftOptionId).toBe('rustborn-lift-school');
    expect(declinedRun.finaleDelivery.returnedToMenuCleanly).toBe(true);

    // Standing earned plans after Ch 9 must be identical with or without optional favors/visits.
    expect(declinedRun.finalProfile.earnedPlans).toEqual(fullRun.finalProfile.earnedPlans);

    // Verify alternate custom street ('END INN'), 9 surviving tractors, and secondary visit options end-to-end.
    const altRun = runRustbornCampaignRun({
      variant: 'full_favors_and_visits',
      streetName: 'END INN',
      survivingTractors: 9,
      liftChoice: 'rustborn-lift-kitchen',
      visit1Teeth: 3,
      visit2Photo: 'blurred_spin_salon',
      visit3Method: 'pullout-wrong-signature',
    });
    expect(altRun.passed).toBe(true);
    expect(altRun.finaleDelivery.carriedStreetName).toBe('END INN');
    expect(altRun.finaleDelivery.carriedTractorCount).toBe(9);
    expect(altRun.finaleDelivery.schoolBellCount).toBe(9);
  });

  it('audits all six Rustborn continuity threads (winning & missed variants) plus knowledgeGate spoiler boundaries', () => {
    const audit = auditRustbornContinuityThreads();
    expect(audit.passed).toBe(true);
    expect(audit.threads).toHaveLength(6);

    const byId = new Map(audit.threads.map((t) => [t.threadId, t]));
    for (const id of ['receipt', 'sale_coin', 'garden', 'street_name', 'axle', 'surviving_tractor_count'] as const) {
      const thread = byId.get(id);
      expect(thread?.passed).toBe(true);
      expect(thread?.discoveredVariantOk).toBe(true);
      expect(thread?.missedVariantOk).toBe(true);
    }

    // Exact continuity evidence checks across all six Rustborn threads
    expect(audit.evidence.receipt.m1RubbingDiscovered).toBe(true);
    expect(audit.evidence.receipt.m1SoloRigStillRubbed).toBe(true);
    expect(audit.evidence.receipt.m3IntactScaleFraudProved).toBe(true);
    expect(audit.evidence.receipt.m3RiverLossStillExcludedMold).toBe(true);
    expect(audit.evidence.receipt.m4EarlyDeedTail).toBe(true);
    expect(audit.evidence.receipt.m4DeferredDeedTail).toBe(true);
    expect(audit.evidence.receipt.lastLiftDiskWeightKg).toBe(31);

    expect(audit.evidence.saleCoin.m1RelishOutcome).toBe('diner_tip');
    expect(audit.evidence.saleCoin.m4SavedCoinCarried).toBe(true);
    expect(audit.evidence.saleCoin.m4SpentAtFishBooth).toBe(true);
    expect(audit.evidence.saleCoin.m4DeferredCoinLearnedLater).toBe(true);
    expect(audit.evidence.saleCoin.v3BookkeeperCoinProved).toBe(true);
    expect(audit.evidence.saleCoin.v3DeclinedNoCoinFavor).toBe(true);

    expect(audit.evidence.garden.v2GardenFenceSlowdown).toBe(true);
    expect(audit.evidence.garden.v2BlurredSpinSalonCritic).toBe(true);
    expect(audit.evidence.garden.v2DeclinedCoilBark).toBe('voice:coil:optional-missed-visit-bark');
    expect(audit.evidence.garden.m5PreparedGardenRevealed).toBe(true);
    expect(audit.evidence.garden.m5SoloLandTrainGardenRevealed).toBe(true);
    expect(audit.evidence.garden.kitchenSoilVessel).toBe('baking tray');
    expect(audit.evidence.garden.schoolSoilVessel).toBe('hubcap and return truck');

    expect(audit.evidence.streetName.noEndResolved).toBe('NO END');
    expect(audit.evidence.streetName.endInnResolved).toBe('END INN');
    expect(audit.evidence.streetName.defaultRoute04Resolved).toBe('Route 04');
    expect(audit.evidence.streetName.lastLiftNoEndAddress).toBe('NO END');
    expect(audit.evidence.streetName.lastLiftRoute04Address).toBe('Route 04');

    expect(audit.evidence.axle.m1GearboxKnocksActive).toBe(true);
    expect(audit.evidence.axle.postM1QuoteCredits).toBe(420);
    expect(audit.evidence.axle.postM4QuoteCredits).toBe(295);
    expect(audit.evidence.axle.coilPresentBeforeV3Departure).toBe(true);
    expect(audit.evidence.axle.coilMissingAfterCompletedV3).toBe(true);
    expect(audit.evidence.axle.coilMissingAfterDeclinedV3).toBe(true);
    expect(audit.evidence.axle.m8MakerPlateRevealed).toBe(true);
    expect(audit.evidence.axle.postEndingAxleSheetRolledEmpty).toBe(true);

    expect(audit.evidence.survivingTractorCount).toEqual({
      oneTractorWindowSec: 90,
      oneTractorLastLiftBells: 1,
      fiveTractorWindowSec: 114,
      fiveTractorLastLiftBells: 5,
      nineTractorWindowSec: 138,
      nineTractorLastLiftBells: 9,
    });

    // Zero premature spoiler leaks via knowledgeGate.ts
    expect(audit.knowledgeGate.passed).toBe(true);
    expect(audit.knowledgeGate.hiddenBeforeSightInHud).toBe(true);
    expect(audit.knowledgeGate.hiddenBeforeSightInAudioAndCaptions).toBe(true);
    expect(audit.knowledgeGate.hiddenBeforeSightInInspector).toBe(true);
    expect(audit.knowledgeGate.scanYieldsShapeOnlyWithoutReadingSecrets).toBe(true);
    expect(audit.knowledgeGate.rememberedWeighOfficeFrozenWhenUnseen).toBe(true);
    expect(audit.knowledgeGate.witnessedAfterLiveSightWithQualifyingUnit).toBe(true);
    expect(audit.knowledgeGate.silentCaptionParityMatchesAudio).toBe(true);
    expect(audit.knowledgeGate.zeroWorldMutationDuringProjections).toBe(true);
  });

  it('verifies saved failure recovery, earlier-mission replay isolation, resume, and Rustborn 09 vs joint-command handoff parity', () => {
    const report = verifyRustbornRecoveryAndJointHandoff();
    expect(report.passed).toBe(true);

    const rec = report.checkpointReplayRecovery;
    expect(rec.passed).toBe(true);
    expect(rec.failedMissionId).toBe('rustborn-07');
    expect(rec.replayedMissionId).toBe('rustborn-03');
    expect(rec.serializedEnvelopeRecoveredInterrupted).toBe(true);
    expect(rec.serializedCheckpointVerified).toBe(true);
    expect(rec.replayHistoricalCh3LimitsEnforced).toBe(true);
    expect(rec.replayExcludedLaterPlans).toBe(true);
    expect(rec.replayBlockedDuplicateReward).toBe(true);
    expect(rec.laterProgressAndStoryFlagsPreserved).toBe(true);
    expect(rec.standingCh7PlansPreserved).toBe(true);
    expect(rec.resumedFromLastViableCheckpoint).toBe(true);
    expect(rec.resumedMissionCompletedAndUnlockedM8AndVisit3).toBe(true);

    const handoff = report.jointHandoffParity;
    expect(handoff.passed).toBe(true);
    expect(handoff.m9OneTractorWetInterceptPassed).toBe(true);
    expect(handoff.m9NineTractorLighthousePassed).toBe(true);
    expect(handoff.m9CollectorExitDefeatVerified).toBe(true);
    expect(handoff.leg2Chitin0419ToLeg3Rustborn0431Exact).toBe(true);
    expect(handoff.leg3Rustborn0431ToLeg4Aurelia0446Exact).toBe(true);
    expect(handoff.leg6Joint0502StrikerExact).toBe(true);
    expect(handoff.witnessedOtherFourLegsZeroRemoteSight).toBe(true);
    expect(handoff.singletonCoreAndSpeedParity).toBe(true);
    expect(handoff.transportAirliftSalvagerBypassesRejected).toBe(true);
    expect(handoff.gateCallSelectsJointStrikerForRustborn).toBe(true);
    expect(handoff.dayOneCallsign).toBe('SCRAPJACK');
    expect(handoff.dayOneWitnessId).toBe('aunt-coil');
    expect(handoff.telephoneFramingMatchesProse).toBe(true);
    expect(handoff.schoolRoadLayout55x50Valid).toBe(true);
    expect(handoff.whiteLineHoldAndExplicitFractureComplete).toBe(true);
    expect(handoff.lastLiftIndependentCompletionWithoutOtherFactions).toBe(true);
    expect(handoff.threeNoteChimeCueId).toBe(FRACTURE_THREE_NOTE_CHIME_CUE_ID);
  });

  it('produces deterministic minimum-surviving vs prepared-army route evidence and matches the rehearsal doc', () => {
    const envelope = benchmarkRustbornForceEnvelope();
    expect(envelope.passed).toBe(true);
    expect(envelope.allDeclinedRouteWinnable).toBe(true);
    expect(envelope.chapters).toHaveLength(9);
    expect(envelope.homeVisits).toHaveLength(3);
    expect(envelope.totalMinimumSurvivingSec).toBeGreaterThan(envelope.totalPreparedArmySec);

    for (const pair of envelope.chapters) {
      expect(pair.bothPassed).toBe(true);
      expect(pair.minimumSurviving.startingUnits).toBe(1);
      expect(pair.minimumSurviving.diagnosticErrors).toBe(0);
      expect(pair.minimumSurviving.rosterIntact).toBe(true);
      expect(pair.preparedArmy.startingUnits).toBeGreaterThanOrEqual(2);
      expect(pair.preparedArmy.diagnosticErrors).toBe(0);
      expect(pair.preparedArmy.rosterIntact).toBe(true);
      expect(pair.minimumSurviving.battleDurationSec).toBeGreaterThan(pair.preparedArmy.battleDurationSec);
    }

    for (const visit of envelope.homeVisits) {
      expect(visit.completedVictory).toBe(true);
      expect(visit.declinedClean).toBe(true);
      expect(visit.completedBattleSec).toBeGreaterThan(0);
    }

    const firstMaster = verifyRustbornFullCampaign408();
    const secondMaster = verifyRustbornFullCampaign408();
    expect(firstMaster.passed).toBe(true);
    expect(firstMaster.standingPlansMatchAcrossVariants).toBe(true);
    expect(firstMaster.stateHash).toBe(secondMaster.stateHash);
    expect(firstMaster.fullFavorsRun.finaleDelivery.fractureStagesFired).toEqual([...FRACTURE_SEQUENCE_STAGE_ORDER]);
    expect(firstMaster.fullFavorsRun.finaleDelivery.epilogueStagesFired).toEqual([...LAST_LIFT_EPILOGUE_STAGE_ORDER]);

    // Verify rehearsal report exists and reflects the exact deterministic evidence & linked prose sheets.
    const reportPath = resolve(process.cwd(), 'docs/campaign/rehearsals/rustborn-campaign.md');
    const reportMd = readFileSync(reportPath, 'utf8');
    expect(reportMd).toContain(firstMaster.stateHash);
    expect(reportMd).toContain(firstMaster.continuityAudit.stateHash);
    expect(reportMd).toContain(firstMaster.recoveryAndHandoff.stateHash);
    expect(reportMd).toContain(firstMaster.forceEnvelope.stateHash);
    expect(reportMd).toContain('../operations/rustborn/home.md');
    expect(reportMd).toContain('../operations/last-lift.md');
    for (let ch = 1; ch <= 9; ch++) {
      expect(reportMd).toContain(`../operations/rustborn/0${ch}.md`);
    }
    expect(reportMd).toContain('A. COIL. ONLY ONE MADE');
    expect(reportMd).toContain('NO END');
    expect(reportMd).toContain('Route 04');
    expect(reportMd).toContain('04:31');
    expect(reportMd).toContain('04:46');
  });
});
