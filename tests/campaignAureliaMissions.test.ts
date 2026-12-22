import { describe, expect, it } from 'vitest';
import { COMMISSION_CATALOG, SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_PROP_SPECS, type CampaignPropVariantId } from '../src/assets/campaign/props.js';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { resolveCampaignScoreTrack } from '../src/engine/campaign/scoreCatalog.js';
import { getCampaignSfxEntry } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import {
  AURELIA_MISSIONS,
  getAureliaMission,
  rehearseAurelia01HarborLanding,
  rehearseAurelia02NurseryGrid,
  rehearseAurelia03VitrixBasin,
  rehearseAurelia04HarborExchange,
  rehearseAurelia05PentadRiskPool,
  rehearseAurelia06TerraceMesa,
  rehearseAurelia07TheDraw,
  rehearseAurelia08GoingConcern,
  rehearseAurelia09ElevenSeconds,
  runAureliaDebriefCarryoverChain,
  verifyAllAureliaMissions,
  verifyAureliaChapterProgression,
} from '../src/game/campaign/content/aurelia/index.js';
import { buildAuthoredMissionMap } from '../src/game/campaign/content/missionKit.js';
import { SHARED_BATTLE_RECONCILIATIONS } from '../src/game/campaign/narrative/continuity.js';
import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN } from '../src/game/sim/airliftRules.js';

function verifyPackagedAudioCue(cueId: string): boolean {
  return (
    Boolean(getCampaignSfxEntry(cueId)) ||
    CAMPAIGN_AUDIO_CUE_MAP.has(cueId) ||
    CAMPAIGN_AUDIO_CUE_MAP.has(`sfx:${cueId}`) ||
    VOICE_LINE_BY_ID.has(cueId) ||
    Boolean(resolveCampaignScoreTrack(cueId))
  );
}

const EXPECTED_FOOTPRINTS: Readonly<Record<string, readonly [number, number]>> = {
  'aurelia-01': [75, 65],
  'aurelia-02': [80, 85],
  'aurelia-03': [120, 125],
  'aurelia-04': [125, 120],
  'aurelia-05': [145, 135],
  'aurelia-06': [165, 150],
  'aurelia-07': [150, 150],
  'aurelia-08': [145, 135],
  'aurelia-09': [150, 115],
};

describe('Aurelia Directorate Missions 01–09 (#383–#391)', () => {
  it('verifies all nine missions through buildAuthoredMissionMap and verifyAuthoredMissionMatrix with zero errors', () => {
    expect(AURELIA_MISSIONS).toHaveLength(9);
    const summaries = verifyAllAureliaMissions();
    expect(summaries).toHaveLength(9);

    for (let i = 0; i < summaries.length; i++) {
      const summary = summaries[i];
      const authored = AURELIA_MISSIONS[i];
      const expectedId = `aurelia-0${i + 1}`;
      expect(summary.missionId).toBe(expectedId);
      expect(summary.issueNumber).toBe(383 + i);
      expect(getAureliaMission(authored.missionId)).toBe(authored);

      expect(summary.errors, `${summary.missionId} matrix errors: ${summary.errors.join('; ')}`).toEqual([]);
      expect(summary.mapValid, `${summary.missionId} map layout invalid`).toBe(true);
      expect(summary.footprintMatchesSheet).toBe(true);
      expect(summary.all25CellsMapped).toBe(true);
      expect(summary.deterministicHashMatch).toBe(true);

      const { map } = buildAuthoredMissionMap(authored);
      const [w, h] = EXPECTED_FOOTPRINTS[expectedId];
      expect([map.campaign.playBounds.widthTiles, map.campaign.playBounds.heightTiles]).toEqual([w, h]);

      // Verify no-errand route skips side job cleanly without exposing future plans or writing persistent profiles
      expect(summary.noErrandRun.report.outcome).toBe('victory');
      expect(summary.noErrandRun.report.profileIsolation.persistentWrites).toBe(0);
      expect(summary.noErrandRun.hiddenFuturePlansLeaked).toEqual([]);

      // Verify loss & checkpoint retry never double-pays one-time side-job rewards
      expect(summary.lossAndRetryRun.report.outcome).toBe('victory');
      expect(summary.lossAndRetryRun.report.diagnostics.items.some((d) => d.code === 'DUPLICATE_REWARD_PAYOUT')).toBe(
        false
      );

      // Verify gentle, hard, and silent routes succeed cleanly
      expect(summary.gentleRun.report.outcome).toBe('victory');
      expect(summary.hardRun.report.outcome).toBe('victory');
      expect(summary.silentRun.silentCuesAudited).toBeGreaterThanOrEqual(3);
      expect(summary.silentRun.silentGaps).toEqual([]);
    }
  });

  it('references only packaged audio, voice, commission, and prop catalog IDs across all nine sheets', () => {
    const commissionIds = new Set(COMMISSION_CATALOG.map((c) => c.id));
    const auditBySheet = new Map(SHEET_ASSET_AUDITS.map((a) => [a.sheetId, a]));

    for (const mission of AURELIA_MISSIONS) {
      const sheetAudit = auditBySheet.get(mission.missionId);
      expect(sheetAudit, `Missing SHEET_ASSET_AUDITS entry for ${mission.missionId}`).toBeDefined();
      expect(sheetAudit?.footprintTiles).toEqual(EXPECTED_FOOTPRINTS[mission.missionId]);

      for (const cueId of mission.localProduction.audioCueIds) {
        expect(verifyPackagedAudioCue(cueId), `${mission.missionId} invalid audioCueId "${cueId}"`).toBe(true);
      }
      for (const cue of mission.silentCues) {
        expect(
          verifyPackagedAudioCue(cue.audioCueId),
          `${mission.missionId} invalid silent cue "${cue.audioCueId}"`
        ).toBe(true);
      }
      for (const artId of mission.localProduction.propsAndArt) {
        const validArt = commissionIds.has(artId) || Boolean(CAMPAIGN_PROP_SPECS[artId as CampaignPropVariantId]);
        expect(validArt, `${mission.missionId} invalid art/prop/commission ID "${artId}"`).toBe(true);
      }
    }
  });

  it('enforces the #333 Aurelia chapter progression and exception table across Chapters 1 through 9', () => {
    const audit = verifyAureliaChapterProgression();
    expect(audit.passed, `Failed chapter checks: ${JSON.stringify(audit.checks)}`).toBe(true);
    expect(audit.rosters).toHaveLength(9);
  });

  it('Mission 01 (#383 Welcome home): escorts Soma with 1 or 2 Coupes, recovers tipped cart, frames both flag photos, and preserves 05:17 photo', () => {
    const singleCoupe = rehearseAurelia01HarborLanding({ coupesUsed: 1, flagPhotoFraming: 'cropped-flag-only' });
    const wideBoth = rehearseAurelia01HarborLanding({ coupesUsed: 2, flagPhotoFraming: 'wide-shot-stevedore-tour' });

    expect(singleCoupe.run.report.outcome).toBe('victory');
    expect(singleCoupe.coupesUsed).toBe(1);
    expect(singleCoupe.tippedCartRecoveredBeforeGate).toBe(true);
    expect(singleCoupe.unionFloatingQuayShortcut).toBe(true);
    expect(singleCoupe.boardReceivesCroppedFlag).toBe(true);
    expect(singleCoupe.mandatory0517PhotoPreserved).toBe(true);

    expect(wideBoth.run.report.outcome).toBe('victory');
    expect(wideBoth.coldStoreLeadForMission04).toBe(true);
    expect(wideBoth.mandatory0517PhotoPreserved).toBe(true);
  });

  it('Mission 02 (#384 Cost of living): survives power cut recovering warmth before zero, tests umbrellas vs painters cart, and accepts Visit 1 carryover', () => {
    const shade = rehearseAurelia02NurseryGrid({
      shadeOutcome: 'umbrellas_opened',
      residualHeatSecondsRemaining: 1.5,
      historyFlags: { 'aurelia.hotel_blotter_held': true },
    });
    const scorch = rehearseAurelia02NurseryGrid({
      shadeOutcome: 'scorched_painters_cart',
      residualHeatSecondsRemaining: 3,
    });

    expect(shade.run.report.outcome).toBe('victory');
    expect(shade.umbrellasMaskArcade).toBe(true);
    expect(shade.warmthRecoveredBeforeZero).toBe(true);
    expect(shade.fountainTurnedOffForShieldMargin).toBe(true);
    expect(shade.homeVisit1BlotterRecognized).toBe(true);

    expect(scorch.run.report.outcome).toBe('victory');
    expect(scorch.paintersCartBlocksVisitorsPath).toBe(true);
  });

  it('Mission 03 (#385 The second column): fills 6 cells with scale-liner credit, tests early recall vs E4 finish & submerged driver, and reconciles Vitrix Basin with chitin-03', () => {
    const early = rehearseAurelia03VitrixBasin({
      recallMode: 'early_before_D4',
      submergedDriverMode: 'last_stop_farewell_card',
    });
    const late = rehearseAurelia03VitrixBasin({
      recallMode: 'finish_at_last_garden',
      submergedDriverMode: 'lift_early_deep_tank',
    });

    expect(early.run.report.outcome).toBe('victory');
    expect(early.cellsFilled).toBe(6);
    expect(early.scaleLinerCreditedOnDeparture).toBe(true);
    expect(early.lastGardenStanding).toBe(true);
    expect(early.chitinReconciliation.whiteClutchAlreadyLost).toBe(true);

    expect(late.run.report.outcome).toBe('victory');
    expect(late.lastGardenStanding).toBe(false);
    expect(SHARED_BATTLE_RECONCILIATIONS.some((r) => r.id === 'vitrix-basin')).toBe(true);
  });

  it('Mission 04 (#386 High water mark): boards real deed office at 4th stop with 90s print, routes cheeses or dog, honors M01 portrait, and reconciles Harbor Exchange with rustborn-04', () => {
    const fourthStop = rehearseAurelia04HarborExchange({
      stopBoarded: 4,
      cheesesRoutedCleanly: true,
      historyFlags: { 'aurelia.m1_flag_photo_framing': 'wide-shot-stevedore-tour' },
    });
    const dogRoute = rehearseAurelia04HarborExchange({
      stopBoarded: 3,
      cheesesRoutedCleanly: false,
      historyFlags: { 'aurelia.m1_flag_photo_framing': 'cropped-flag-only' },
    });

    expect(fourthStop.run.report.outcome).toBe('victory');
    expect(fourthStop.stopBoarded).toBe(4);
    expect(fourthStop.usablePrintSeconds).toBe(90);
    expect(fourthStop.landingPortraitGreetingDirect).toBe(true);
    expect(fourthStop.drainPhotoRetrieved).toBe(true);
    expect(fourthStop.rustbornReconciliation.auditorTakesPrinter).toBe(true);
    expect(fourthStop.rustbornReconciliation.sundayEscapesFreeSpan).toBe(true);
    expect(fourthStop.rustbornReconciliation.upperDeckImpactPressVsConcreteBelow).toBe(true);

    expect(dogRoute.run.report.outcome).toBe('victory');
    expect(dogRoute.blackDogClearedCrowd).toBe(true);
    expect(SHARED_BATTLE_RECONCILIATIONS.some((r) => r.id === 'harbor-exchange')).toBe(true);
  });

  it('Mission 05 (#387 Risk pool): composes live #341 Pentad multi-train rail services across difficulties with bench floor and hotel freight lift options', () => {
    const std = rehearseAurelia05PentadRiskPool({ difficulty: 'standard', conversionMethod: 'garden_bench_floor' });
    const hotelHard = rehearseAurelia05PentadRiskPool({
      difficulty: 'hard',
      conversionMethod: 'hotel_service_freight_lift',
      simulateFailedProjector: true,
    });
    const gentle = rehearseAurelia05PentadRiskPool({ difficulty: 'gentle' });

    for (const res of [std, hotelHard, gentle]) {
      expect(res.run.report.outcome).toBe('victory');
      expect(res.railConfigServiceCount).toBe(5);
      expect(res.railReport.passed).toBe(true);
      expect(res.railReport.allFiveServicesCleared).toBe(true);
      expect(res.railReport.diversionUsedOnCommuter).toBe(true);
      expect(res.railReport.secondDiversionRejected).toBe(true);
      expect(res.railReport.unlistedRejectedBeforeConversion).toBe(true);
      expect(res.railReport.unlistedDockedAfterConversion).toBe(true);
      expect(res.railReport.hotPlatformStandClearObserved).toBe(true);
      expect(res.railReport.audit.lostPassengers).toBe(0);
      expect(res.finalFamiliesBoarded).toBe(true);
      expect(res.orrisWideningHoursBilled).toBe(6);
    }
    expect(hotelHard.failedProjectorReroutedCleanly).toBe(true);
  });

  it('Mission 06 (#388 An independent survey): completes Starshield stack, 5 satellites, both catches, 3 clean squares, weather plate/calibration drum, and Sunday kitchen encounter', () => {
    const orbital = rehearseAurelia06TerraceMesa({ padCoord: 'C4', weatherPlateOutcome: 'unfogged_honeymoon_cloud' });
    const drum = rehearseAurelia06TerraceMesa({
      padCoord: 'B4',
      weatherPlateOutcome: 'fogged_silver_handbill',
      useCalibrationDrum: true,
    });

    expect(orbital.run.report.outcome).toBe('victory');
    expect(orbital.stackCost).toEqual({ credits: 2325, alloy: 415 });
    expect(orbital.satellitesLoaded).toBe(5);
    expect(orbital.flightDurationSec).toBe(23.5);
    expect(orbital.stagesCaught).toEqual(['Super Heavy', 'Starship']);
    expect(orbital.squaresVerified).toEqual(['C3', 'C1', 'A3']);
    expect(orbital.rustbornReconciliation.metSundayAtLunch).toBe(true);
    expect(orbital.rustbornReconciliation.juneRemembersConversationForMission07).toBe(true);

    expect(drum.run.report.outcome).toBe('victory');
    expect(drum.calibrationDrumUsed).toBe(true);
    expect(drum.calibrationDrumRevealsMovingEnemies).toBe(false);
    expect(SHARED_BATTLE_RECONCILIATIONS.some((r) => r.id === 'terrace-mesa')).toBe(true);
  });

  it('Mission 07 (#389 The draw): completes 3 Spire stages without Wonder victory, clears delayed Broadcast 3 at Stage 3, honors Visit 2 sweeper, and handles copper birds vs hand draw', () => {
    const balanced = rehearseAurelia07TheDraw({
      copperBirdOutcome: 'balanced_five_observers',
      visit2LimoDriven: true,
      survivingTraysAtVote: 1,
    });
    const handDraw = rehearseAurelia07TheDraw({
      copperBirdOutcome: 'june_hand_draw',
      visit2LimoDriven: false,
      survivingTraysAtVote: 1,
    });

    expect(balanced.run.report.outcome).toBe('victory');
    expect(balanced.spireStagesCompleted).toBe(3);
    expect(balanced.wonderVictoryCountdownDisabled).toBe(true);
    expect(balanced.broadcast3ClearedByStage3).toBe(true);
    expect(balanced.sweeperKnowsDirectorName).toBe(true);
    expect(balanced.survivingTraysAtVote).toBe(1);
    expect(balanced.blackoutMidWordSurvived).toBe(true);
    expect(balanced.paradeCarsReversedOnOrrisLoss).toBe(true);

    expect(handDraw.run.report.outcome).toBe('victory');
    expect(handDraw.broadcast3ClearedByStage3).toBe(true);
    expect(handDraw.sweeperKnowsDirectorName).toBe(false);
    expect(handDraw.orrisDrawsLosingBlankInBothTellings).toBe(true);
  });

  it('Mission 08 (#390 Going concern): captures offices in either order, honors airlift limits & grounded fallback, portrait choices, Orris receivers, and Director mid-breath voice shift', () => {
    const standard = rehearseAurelia08GoingConcern({
      captureOrder: 'fleet_then_record',
      groundedFleet: false,
      portraitOutcome: 'developed_maintenance_lift',
      coldStoreDrainPhotoFromM4: true,
    });
    const reverseGrounded = rehearseAurelia08GoingConcern({
      captureOrder: 'record_then_fleet',
      groundedFleet: true,
      portraitOutcome: 'ruined_halves_student_door',
      coldStoreDrainPhotoFromM4: false,
    });

    expect(standard.run.report.outcome).toBe('victory');
    expect(standard.airliftSeatsPerBarge).toBe(DROPSHIP_CAPACITY);
    expect(standard.airliftTurnaroundSec).toBe(DROPSHIP_COOLDOWN);
    expect(standard.pairedApronSpacingTiles).toBeLessThanOrEqual(24);
    expect(standard.orrisReceiversOnStandby).toBe(true);
    expect(standard.cancelledOnLastPull).toBe(true);
    expect(standard.juneUnspent).toBe(true);
    expect(standard.bothSignaturesBroadcast).toBe(true);
    expect(standard.coverUpStatementsReturnedBlank).toBe(true);
    expect(standard.directorVoiceTransition.shiftOccursMidBreath).toBe(true);

    // Verify all three voice-shift recordings exist in packaged voiceCatalog with canonical states
    const pre = VOICE_LINE_BY_ID.get(standard.directorVoiceTransition.beforeCueId);
    const mid = VOICE_LINE_BY_ID.get(standard.directorVoiceTransition.midBreathShiftCueId);
    const post = VOICE_LINE_BY_ID.get(standard.directorVoiceTransition.afterCueId);
    expect(pre?.directorVoiceState).toBe('borrowed_gale');
    expect(mid?.directorVoiceState).toBe('midbreath_shift');
    expect(post?.directorVoiceState).toBe('native_unfiltered');

    expect(reverseGrounded.run.report.outcome).toBe('victory');
    expect(reverseGrounded.groundedFleetFallbackUsed).toBe(true);
  });

  it('Mission 09 (#391 Eleven seconds of gold): composes live #349 CoreRelaySystem (04:46 Rustborn -> Valkyrie Skimmer -> water drop recovery -> 11s overlap -> 04:55 Ironbloom Striker) and lectern bird cues', () => {
    const quiet = rehearseAurelia09ElevenSeconds({
      hotelResponse: 'quiet_passage',
      simulateMissedSurgeAndWaterDrop: true,
    });
    const menuCalm = rehearseAurelia09ElevenSeconds({
      hotelResponse: 'raised_blinds_calmed_with_menu',
      simulateMissedSurgeAndWaterDrop: true,
    });

    for (const res of [quiet, menuCalm]) {
      expect(res.run.report.outcome).toBe('victory');
      expect(res.relayLegFromRustbornTime).toBe('04:46');
      expect(res.relayLegToIronbloomTime).toBe('04:55');
      expect(res.relayCustodyAfterReceive).toBe('aurelia');
      expect(res.relayCustodyAfterHandoff).toBe('ironbloom');
      expect(res.coreCountInvariant).toBe(1);
      expect(res.relayInvariants.ok).toBe(true);
      expect(res.dropshipBypassRejected).toBe(true);
      expect(res.missedFirstSurgeRecoveredOverWater).toBe(true);
      expect(res.waterRecoveryKind).toBe('water_bank_shore');
      expect(res.reserveSkimmerRecoveredCore).toBe(true);
      expect(res.overlapPanesCount).toBe(11);
      expect(res.projectorSeparationTiles).toBe(10);
      expect(res.playableWithoutClockDisplay).toBe(true);
      expect(res.lecternPlaqueRecovered).toBe(true);
      expect(res.birdWord).toBe('where');
      expect(res.silentBirdWingVisible).toBe(true);
      expect(res.gateGoldReflectionPaired).toBe(true);
      expect(res.campaignSocketBonuses.campaignSocketBonusesDisabled).toBe(true);
    }

    // Reproducible relay hash across identical runs
    const repeat = rehearseAurelia09ElevenSeconds({
      hotelResponse: 'quiet_passage',
      simulateMissedSurgeAndWaterDrop: true,
    });
    expect(quiet.relayStateHash).toBe(repeat.relayStateHash);
  });

  it('propagates debrief carryover across all nine missions and all three Aurelia home visits (Gale chair, blotter, sweeper, two lodgers)', () => {
    const full = runAureliaDebriefCarryoverChain({
      wideLandingPhoto: true,
      visit1SpillYolk: false,
      visit2DrivePersonally: true,
      visit3AcceptGaleNameplate: true,
    });
    expect(full.completedMissionCount).toBe(9);
    expect(full.mission01ColdStoreLeadActive).toBe(true);
    expect(full.mission04DrainPhotoCarriedToMission08).toBe(true);
    expect(full.mission06KitchenRememberedInMission07).toBe(true);
    expect(full.mission07SweeperClearedMicPath).toBe(true);
    expect(full.mission08DirectorVoiceNative).toBe(true);
    expect(full.mission09LecternBirdSaysWhere).toBe(true);
    expect(full.homeCarryForward.hotelChair.sewnFeltTag).toBe('GALE');
    expect(full.homeCarryForward.roomService.galeFootageMinutes).toBe(3);
    expect(full.homeCarryForward.lodgersArrangement.twoGoldShapesInDawnWindow).toBe(true);

    const alt = runAureliaDebriefCarryoverChain({
      wideLandingPhoto: false,
      visit1SpillYolk: true,
      visit2DrivePersonally: false,
      visit3AcceptGaleNameplate: false,
    });
    expect(alt.completedMissionCount).toBe(9);
    expect(alt.mission01ColdStoreLeadActive).toBe(false);
    expect(alt.homeCarryForward.roomService.hotelBlotterDuplicateSignature).toBe(true);
    expect(alt.mission07SweeperClearedMicPath).toBe(false);
    expect(alt.homeCarryForward.lodgersArrangement.separateLobbyChairShifts).toBe(true);
    expect(alt.homeCarryForward.lodgersArrangement.juneFoldedVisitorPassSmile).toBe(true);
  });
});
