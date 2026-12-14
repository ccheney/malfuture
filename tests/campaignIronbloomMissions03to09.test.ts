import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { CAMPAIGN_PROP_IDS } from '../src/assets/campaign/props.js';
import { SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_AUDIO_CUE_MAP, CAMPAIGN_AUDIO_SCENE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { QUARRY_WHISTLE_COMPARISON } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { IRONBLOOM_COMMAND } from '../src/game/campaign/commands/ironbloom.js';
import {
  IRONBLOOM_03_MISSION,
  IRONBLOOM_04_MISSION,
  IRONBLOOM_05_MISSION,
  IRONBLOOM_06_MISSION,
  IRONBLOOM_07_MISSION,
  IRONBLOOM_08_MISSION,
  IRONBLOOM_09_MISSION,
  IRONBLOOM_MISSIONS_03_TO_09,
  getIronbloomMission03To09,
  simulateIronbloom03Bridgehead,
  simulateIronbloom04Picket,
  simulateIronbloom05RollingMill,
  simulateIronbloom06SlagDelta,
  simulateIronbloom07Recall,
  simulateIronbloom08WalkTheLine,
  simulateIronbloom09GatesWork,
  verifyIronbloomMissions03To09,
} from '../src/game/campaign/content/ironbloom/missions03to09.js';
import { getWalkableHomeSpec } from '../src/game/campaign/homes/homeSystem.js';
import { SURVEY_GRID_COORDS } from '../src/game/campaign/types.js';

const EXPECTED_FOOTPRINTS: Readonly<Record<string, readonly [number, number]>> = {
  'ironbloom-03': [110, 90],
  'ironbloom-04': [115, 120],
  'ironbloom-05': [130, 140],
  'ironbloom-06': [145, 115],
  'ironbloom-07': [155, 145],
  'ironbloom-08': [170, 110],
  'ironbloom-09': [135, 150],
};

describe('Ironbloom Syndicate Missions 03–09 (#358–#364)', () => {
  test('full verifyAuthoredMissionMatrix passes for all seven Ironbloom missions with zero errors', () => {
    assert.equal(IRONBLOOM_MISSIONS_03_TO_09.length, 7);
    const suite = verifyIronbloomMissions03To09();
    assert.deepEqual(
      suite.summaries.flatMap((s) => s.errors),
      [],
      'Expected zero matrix verification errors across Ironbloom 03–09'
    );
    assert.equal(suite.passed, true);
    assert.equal(suite.totalErrors, 0);

    for (const summary of suite.summaries) {
      const authored = getIronbloomMission03To09(summary.missionId);
      assert.ok(authored, `Missing authored spec for ${summary.missionId}`);
      const catalogMission = IRONBLOOM_COMMAND.missions.find((m) => m.id === summary.missionId);
      assert.ok(catalogMission, `Missing catalog mission for ${summary.missionId}`);
      const [expW, expH] = EXPECTED_FOOTPRINTS[summary.missionId];
      assert.equal(catalogMission.map.footprint.widthTiles, expW);
      assert.equal(catalogMission.map.footprint.heightTiles, expH);

      assert.equal(summary.mapValid, true, `${summary.missionId} map layout must be valid`);
      assert.equal(summary.footprintMatchesSheet, true);
      assert.equal(summary.all25CellsMapped, true);
      assert.equal(summary.deterministicHashMatch, true);
      assert.equal(SURVEY_GRID_COORDS.length, 25);

      // Standard, no-errand, all branches, loss+retry, gentle, hard, and silent routes all win cleanly.
      assert.equal(summary.standardWin.report.outcome, 'victory');
      assert.equal(summary.noErrandRun.report.outcome, 'victory');
      assert.equal(summary.noErrandRun.hiddenFuturePlansLeaked.length, 0);
      assert.equal(summary.noErrandRun.report.chapterRoster.intact, true);
      assert.ok(summary.branchRuns.length >= 3, `${summary.missionId} should verify >= 3 authored branches`);
      assert.equal(summary.lossAndRetryRun.report.outcome, 'victory');
      assert.ok(summary.lossAndRetryRun.report.checkpoints.retryCount >= 1);
      assert.equal(summary.lossAndRetryRun.report.rewards.doublePayoutViolations, 0);
      assert.equal(summary.gentleRun.report.outcome, 'victory');
      assert.equal(summary.hardRun.report.outcome, 'victory');
      assert.equal(summary.silentRun.silentCuesAudited >= 4, true);
      assert.deepEqual(summary.silentRun.silentGaps, []);
    }

    assert.equal(suite.sharedBattleKeys['ironbloom-03'], 'acid-bridgehead');
    assert.equal(suite.sharedBattleKeys['ironbloom-04'], 'maglev-ringline');
    assert.equal(suite.sharedBattleKeys['ironbloom-06'], 'slag-delta');
    assert.equal(suite.sharedBattleKeys['ironbloom-07'], 'pentad');
  });

  test('all referenced audio cues, voice takes, and campaign props resolve in packaged catalogs', () => {
    const propSet = new Set<string>(CAMPAIGN_PROP_IDS);
    for (const mission of IRONBLOOM_MISSIONS_03_TO_09) {
      const audioScene = CAMPAIGN_AUDIO_SCENE_MAP.get(mission.missionId);
      assert.ok(audioScene, `Expected packaged audio scene for ${mission.missionId}`);
      for (const sceneCueId of audioScene.cueIds) {
        assert.ok(
          mission.localProduction.audioCueIds.includes(sceneCueId),
          `${mission.missionId} missing required scene audio cue ${sceneCueId}`
        );
      }
      for (const cueId of [...mission.localProduction.audioCueIds, ...mission.silentCues.map((c) => c.audioCueId)]) {
        const exists = CAMPAIGN_AUDIO_CUE_MAP.has(cueId) || VOICE_LINE_BY_ID.has(cueId);
        assert.ok(exists, `${mission.missionId} references unknown audio cue "${cueId}"`);
      }

      const sheetAudit = SHEET_ASSET_AUDITS.find((a) => a.sheetId === mission.missionId);
      assert.ok(sheetAudit, `Expected asset audit for ${mission.missionId}`);
      for (const onHandId of sheetAudit.onHandIds) {
        assert.ok(
          mission.localProduction.propsAndArt.includes(onHandId),
          `${mission.missionId} missing on-hand asset "${onHandId}" from SHEET_ASSET_AUDITS`
        );
      }
      const campaignProps = mission.localProduction.propsAndArt.filter((id) => id.startsWith('campaign_'));
      assert.ok(campaignProps.length >= 2, `${mission.missionId} should integrate packaged campaign_* street props`);
      for (const p of campaignProps) {
        assert.ok(propSet.has(p), `${mission.missionId} references unknown campaign prop "${p}"`);
      }
    }
  });

  test('#358 Ironbloom 03 (Time and a half): bridge standing vs float collapse, 90s office rescue, piano solo & far shift', () => {
    const standingBast = simulateIronbloom03Bridgehead({
      collapseCartBridge: false,
      clearOfficeApronSec: 30,
      officeElapsedSec: 65,
      pianoAttempt: 'first_try_save',
      includeFarShiftPerspective: true,
    });
    assert.equal(standingBast.passed, true);
    assert.equal(standingBast.crossingMode, 'bridge_standing');
    assert.equal(standingBast.effectiveSpeedMultiplier, 1.0);
    assert.equal(standingBast.weighOfficeSaved, true);
    assert.equal(standingBast.ledgerSource, 'bast_ledger');
    assert.equal(standingBast.picketServiceElevatorUnlocked, true);
    assert.equal(standingBast.pianoOutcome, 'saved');
    assert.equal(standingBast.nomadMagnetLoanGranted, true);
    assert.equal(standingBast.plankChordAudibleSolo, true);
    assert.equal(standingBast.farShiftEchoAudible, true);
    assert.equal(standingBast.dues83YearsShown, true);

    // Missed first bar drops Alloy purse, second try saves piano.
    const secondTryPiano = simulateIronbloom03Bridgehead({
      pianoAttempt: 'miss_then_second_save',
      includeFarShiftPerspective: false,
    });
    assert.equal(secondTryPiano.passed, true);
    assert.equal(secondTryPiano.alloyPurseDropped, true);
    assert.equal(secondTryPiano.pianoOutcome, 'saved');
    assert.equal(secondTryPiano.plankChordAudibleSolo, true);

    // Simultaneous bridge collapse + office loss on Hard (quarter-speed float + bill collector + Tack's pay slip).
    const simultaneousLossHard = simulateIronbloom03Bridgehead({
      difficulty: 'hard',
      collapseCartBridge: true,
      disableCartMidCrossing: true,
      clearOfficeApronSec: 12,
      officeElapsedSec: 95,
      pianoAttempt: 'missed_office_lost',
      includeFarShiftPerspective: true,
      chaseOffBillCollector: true,
    });
    assert.equal(simultaneousLossHard.passed, true);
    assert.equal(simultaneousLossHard.crossingMode, 'winding_house_float');
    assert.equal(simultaneousLossHard.effectiveSpeedMultiplier, 0.25);
    assert.equal(simultaneousLossHard.bridgeCollapsedWithWarning, true);
    assert.equal(simultaneousLossHard.replacementTractorRecoveredMold, true);
    assert.equal(simultaneousLossHard.moldBurned, false);
    assert.equal(simultaneousLossHard.billCollectorBlockedFloat, true);
    assert.equal(simultaneousLossHard.billCollectorCleared, true);
    assert.equal(simultaneousLossHard.weighOfficeSaved, false);
    assert.equal(simultaneousLossHard.bastEvacuatedSafely, true);
    assert.equal(simultaneousLossHard.ledgerSource, 'tack_pay_slip');
    assert.equal(simultaneousLossHard.picketServiceElevatorUnlocked, false);
    assert.equal(simultaneousLossHard.pianoOutcome, 'in_acid');
    assert.equal(simultaneousLossHard.strandedOffshoreUnits, 0);

    // Deterministic replay check.
    assert.equal(
      simulateIronbloom03Bridgehead({ collapseCartBridge: true }).stateHash,
      simulateIronbloom03Bridgehead({ collapseCartBridge: true }).stateHash
    );
  });

  test('#359 Ironbloom 04 (Picket): office vs platform distinction, same-frame last marker, model-rail carbon, Pell exchange', () => {
    const fullCarbon = simulateIronbloom04Picket({
      bastSurvivedM03: true,
      pianoSavedM03: true,
      carbonRoute: 'complete_with_mat_holder',
      fightingContinuesAtExchange: true,
    });
    assert.equal(fullCarbon.passed, true);
    assert.equal(fullCarbon.sharedBattleKey, 'maglev-ringline');
    assert.equal(fullCarbon.serviceElevatorShortcutOpen, true);
    assert.equal(fullCarbon.officeCaptureDistinctFromPlatformControl, true);
    assert.equal(fullCarbon.westDeskLampLit, true);
    assert.equal(fullCarbon.bondDeskLampLit, true);
    assert.equal(fullCarbon.westPlatformPainted, true);
    assert.equal(fullCarbon.bondPlatformPainted, true);
    assert.equal(fullCarbon.carbonReadModelRailwayClue, true);
    assert.equal(fullCarbon.assignsWordCircled, true);
    assert.equal(fullCarbon.collectorDistractionSent, true);
    assert.equal(fullCarbon.trainFriendlyFireImmune, true);
    assert.equal(fullCarbon.trainClearedCircuit, true);
    assert.equal(fullCarbon.neutralCouriersSafe, true);
    assert.equal(fullCarbon.pellBaggageConveyorExchangeComplete, true);
    assert.equal(fullCarbon.tannoyVariant, 'red_pedal_piano');
    assert.equal(fullCarbon.strikerSeatedInWestGap, true);
    assert.equal(fullCarbon.railcarAirliftRejected, true);

    const sameFrameFlip = simulateIronbloom04Picket({
      bastSurvivedM03: false,
      pianoSavedM03: false,
      flipPlatformOnLastMarkerFrame: true,
      losePlatformMidLap: true,
      carbonRoute: 'leave_early',
    });
    assert.equal(sameFrameFlip.passed, true);
    assert.equal(sameFrameFlip.serviceElevatorShortcutOpen, false);
    assert.equal(sameFrameFlip.lastMarkerSameFrameFlipCredited, true);
    assert.equal(sameFrameFlip.midLapLossRestartedQualifyingLap, true);
    assert.equal(sameFrameFlip.juniorCollectorBlushed, true);
    assert.equal(sameFrameFlip.tannoyVariant, 'fishing_accident_denied');
  });

  test('#360 Ironbloom 05 (The rolling mill): doctrines, upper/stair routes, power reclaim, ballot orders, low deck restore, Home Visit 2', () => {
    // Verify Home Visit 2 storyFlags match accepted carryover keys on Ironbloom 05.
    const ibHome = getWalkableHomeSpec('ironbloom');
    const visit2Flags = Object.keys(ibHome.outings[1].choices[0].storyFlags);
    for (const flag of visit2Flags) {
      assert.ok(
        IRONBLOOM_05_MISSION.carryover.acceptedHistoryFlags.includes(flag),
        `Ironbloom 05 must accept Home Visit 2 carryover flag "${flag}"`
      );
    }

    const spearheadUpper = simulateIronbloom05RollingMill({
      doctrine: 'ironbloom_armored_spearhead',
      approachRoute: 'upper_high_road_ramp',
      reclaimPowerHouseAfterLoss: true,
      ballotOrder: 'clean_then_rattling',
      homeV2ProxyMarkKnown: true,
      homeV2IbisRecruited: true,
    });
    assert.equal(spearheadUpper.passed, true);
    assert.equal(spearheadUpper.chapter5DoctrinesValid, true);
    assert.equal(spearheadUpper.powerHouseReclaimedIntact, true);
    assert.equal(spearheadUpper.whistleTailCutCleanlyOnHalt, true);
    assert.equal(spearheadUpper.workersDuckedSafelyIntoStairwell, true);
    assert.equal(spearheadUpper.slabWarningLeadSec, 6);
    assert.equal(spearheadUpper.slabIntervalSec, 25);
    assert.equal(spearheadUpper.ballotCounterweightGateOpened, true);
    assert.equal(spearheadUpper.homeV2ProxyStrokeOnBoothForm, true);
    assert.equal(spearheadUpper.homeV2OrangeStairArrowPresent, true);

    const bastionRattlingFirst = simulateIronbloom05RollingMill({
      difficulty: 'hard',
      doctrine: 'ironbloom_bastion',
      approachRoute: 'employee_orange_stair',
      ballotOrder: 'rattling_first',
      homeV2IbisRecruited: false,
    });
    assert.equal(bastionRattlingFirst.passed, true);
    assert.equal(bastionRattlingFirst.ballotPowerHouseGuardDiverted, true);
    assert.equal(bastionRattlingFirst.hardClinicRallyActive, true);
    assert.equal(bastionRattlingFirst.homeV2OrangeStairArrowPresent, false);

    // Double-carry shutter + fire warden AND expired low deck restored from either end with 1 worker left.
    const singleWorkerEastRestore = simulateIronbloom05RollingMill({
      difficulty: 'gentle',
      doctrine: 'none',
      ballotOrder: 'double_carry_shutter',
      expireLowDeckBehindLastWorker: true,
      restoreLowDeckFromSide: 'east',
    });
    const singleWorkerWestRestore = simulateIronbloom05RollingMill({
      doctrine: 'none',
      expireLowDeckBehindLastWorker: true,
      restoreLowDeckFromSide: 'west',
    });
    assert.equal(singleWorkerEastRestore.passed, true);
    assert.equal(singleWorkerEastRestore.ballotDoubleCarryShutterTriggered, true);
    assert.equal(singleWorkerEastRestore.fireWardenTookSpareBallot, true);
    assert.equal(singleWorkerEastRestore.lowDeckExpiredAndRestoredFromEitherEnd, true);
    assert.equal(singleWorkerEastRestore.survivingWorkersAtPunch, 1);
    assert.equal(singleWorkerEastRestore.gentleCafeEmergencySpiderAvailable, true);
    assert.equal(singleWorkerWestRestore.passed, true);
    assert.equal(singleWorkerWestRestore.lowDeckExpiredAndRestoredFromEitherEnd, true);
  });

  test('#361 Ironbloom 06 (The weight of a ship): shared whistles, single cutter + backup phone, two-half mud reply & Tik blue mark', () => {
    const singleWagonPhone = simulateIronbloom06SlagDelta({
      difficulty: 'hard',
      loseOneCutterWagon: true,
      cableSeveredUseBackupPhone: true,
      raisePontoonFlag: true,
      replyMode: 'both_halves_through_mud',
      runFullWeightRetest: true,
    });
    assert.equal(singleWagonPhone.passed, true);
    assert.equal(singleWagonPhone.sharedBattleKey, 'slag-delta');
    assert.equal(singleWagonPhone.secondSubsidenceSyncKey, 'slag-delta:second-subsidence-whistle');
    // Match exact whistle IDs against packaged QUARRY_WHISTLE_COMPARISON in sfxCatalog.ts.
    assert.deepEqual(singleWagonPhone.matchedWhistleIds, [
      QUARRY_WHISTLE_COMPARISON.northHook.id,
      QUARRY_WHISTLE_COMPARISON.southUnderwater.id,
      QUARRY_WHISTLE_COMPARISON.chitinSwitchboard.id,
    ]);
    assert.equal(singleWagonPhone.waterlineRecedeSteps, 3);
    assert.equal(singleWagonPhone.survivingCutterWagons, 1);
    assert.equal(singleWagonPhone.cableBrokenRedLampShown, true);
    assert.equal(singleWagonPhone.backupPontoonPhoneWorkedUnvisited, true);
    assert.equal(singleWagonPhone.easternStingersWithdrewOnFlag, true);
    assert.equal(singleWagonPhone.replyHalvesIntact, true);
    assert.equal(singleWagonPhone.replyMessage, 'take the weight off');
    assert.equal(singleWagonPhone.whiteFootedMantisGuideActive, true);
    assert.equal(singleWagonPhone.scalesSeparatedIndependently, true);
    assert.equal(singleWagonPhone.battleMusicSwappedToCoastMic, true);
    assert.equal(singleWagonPhone.tikBlueSquareReturnedViaRemoteArm, true);
    assert.equal(singleWagonPhone.tackOnBlockVolunteered40Lifts, true);
    assert.equal(singleWagonPhone.southCameraShrimpClearOnRetest, true);
    assert.equal(singleWagonPhone.hardCrusherFlankedExploredHorn, true);
  });

  test('#362 Ironbloom 07 (A show of hands): bus/ramp/airlift or grounded overland quorum, interrupted count + manual tally, all 3 instruments', () => {
    const airliftManualTally = simulateIronbloom07Recall({
      difficulty: 'gentle',
      cranesRoute: 'airlift_mule',
      interruptPowerCutMidCount: true,
      baseBlackedOutDuringCount: true,
      useManualTallySheet: true,
      instrument: 'xylophone',
    });
    assert.equal(airliftManualTally.passed, true);
    assert.equal(airliftManualTally.sharedBattleKey, 'pentad');
    assert.equal(airliftManualTally.foundryMule4OperatorsAllowed, true);
    assert.equal(airliftManualTally.busVehicleAirliftRejected, true);
    assert.equal(airliftManualTally.delegatePassengersConserved, true);
    assert.equal(airliftManualTally.civilianCasualties, 0);
    assert.equal(airliftManualTally.batteryDurationSec, 100);
    assert.equal(airliftManualTally.countPausedOnPowerCut, true);
    assert.equal(airliftManualTally.manualTallyFinishedDarkHall, true);
    assert.equal(airliftManualTally.survivedBlackedOutBase, true);
    assert.equal(airliftManualTally.xylophoneOpenedPicket, true);
    assert.equal(airliftManualTally.newChairElected, true);
    assert.equal(airliftManualTally.homeV3InvitationCarried, true);

    const kettlesGrounded = simulateIronbloom07Recall({
      cranesRoute: 'overland_b2_grounded_airfield',
      instrument: 'kettles',
    });
    assert.equal(kettlesGrounded.passed, true);
    assert.equal(kettlesGrounded.wonWithoutWorkingAirfield, true);
    assert.equal(kettlesGrounded.kettlesDrewOffPatrol, true);

    const drumProcession = simulateIronbloom07Recall({
      instrument: 'big_drum',
      closeHallDuringDrumProcession: true,
    });
    assert.equal(drumProcession.passed, true);
    assert.equal(drumProcession.drumProcessionInstantQuorum, true);
    assert.equal(drumProcession.drumProcessionHallClosureSafe, true);

    const guardDrumRecovery = simulateIronbloom07Recall({ instrument: 'drum_stolen_by_guard' });
    assert.equal(guardDrumRecovery.passed, true);
    assert.equal(guardDrumRecovery.drumRecoveredFromBoardRoomGarage, true);
    assert.equal(guardDrumRecovery.secretaryFuneralMarchDoubleSpeed, true);
  });

  test('#363 Ironbloom 08 (Walk the line): heavy vs low detour, 1 cutter, cone test, Home Visit 3 band recall, both Venn cab outcomes', () => {
    // Verify Home Visit 3 storyFlags match accepted carryover keys on Ironbloom 08.
    const ibHome = getWalkableHomeSpec('ironbloom');
    const visit3Flags = Object.keys(ibHome.outings[2].choices[0].storyFlags);
    for (const flag of visit3Flags) {
      assert.ok(
        IRONBLOOM_08_MISSION.carryover.acceptedHistoryFlags.includes(flag),
        `Ironbloom 08 must accept Home Visit 3 carryover flag "${flag}"`
      );
    }

    const heavyVennIntact = simulateIronbloom08WalkTheLine({
      forceRoute: 'heavy_juggernaut',
      survivingCutters: 2,
      coneTestOutcome: 'passed',
      vennCabOutcome: 'captured_intact',
      homeV3BandPhraseRecorded: true,
    });
    assert.equal(heavyVennIntact.passed, true);
    assert.equal(heavyVennIntact.lockRodsShearedCount, 3);
    assert.equal(heavyVennIntact.recoveryTugCustodyGranted, true);
    assert.equal(heavyVennIntact.greatDoorsPercussionCue, 'ironbloom-08:great-doors-recorded-phrase');
    assert.equal(heavyVennIntact.greatDoorsAudioCueId, 'comm:score:ironbloom-band-loop');
    assert.equal(heavyVennIntact.vennOpenSpeakerCueId, 'voice:venn:ib08-open-speaker');
    assert.equal(heavyVennIntact.vennCabFollowupCueId, 'voice:venn:ib08-cab-thin');
    assert.equal(heavyVennIntact.vennAliveCarryover, true);
    assert.equal(heavyVennIntact.carryoverIntoGateAndLastLift.gateScaleMethod, 'venn_manual_phrase');
    assert.equal(heavyVennIntact.carryoverIntoGateAndLastLift.lastLiftWeightReader, 'venn_whisper');

    const smallDetourVennDestroyed = simulateIronbloom08WalkTheLine({
      forceRoute: 'small_crew_low_detour',
      upperBridgeAlreadyBroken: true,
      survivingCutters: 1,
      coneTestOutcome: 'three_misses',
      vennCabOutcome: 'destroyed',
      homeV3BandPhraseRecorded: false,
    });
    assert.equal(smallDetourVennDestroyed.passed, true);
    assert.equal(smallDetourVennDestroyed.upperBridgeBrokenLowDetourUsed, true);
    assert.equal(smallDetourVennDestroyed.survivingCuttersCount, 1);
    assert.equal(smallDetourVennDestroyed.instructorMaintenanceRouteOpened, true);
    assert.equal(smallDetourVennDestroyed.greatDoorsPercussionCue, 'ironbloom-08:great-doors-steel-knocking');
    assert.equal(smallDetourVennDestroyed.vennCabFollowupCueId, null);
    assert.equal(smallDetourVennDestroyed.vennAliveCarryover, false);
    assert.equal(smallDetourVennDestroyed.biscuitTinRecoveredCarryover, true);
    assert.equal(smallDetourVennDestroyed.carryoverIntoGateAndLastLift.gateScaleMethod, 'biscuit_tin_horse_photo');
    assert.equal(
      smallDetourVennDestroyed.carryoverIntoGateAndLastLift.lastLiftWeightReader,
      'green_driving_instructor'
    );
  });

  test('#364 Ironbloom 09 (A gate’s work): released hinge, turret drop, #349 CoreRelay both-side recovery, scale puzzle, Apricot Street, 05:02 stop', () => {
    const withVenn = simulateIronbloom09GatesWork({
      scaleResolution: 'with_venn',
      releaseLeftHingeAndReset: true,
      testPedalCancelBeforeCommit: true,
      dropAndRecoverSouthSide: true,
      dropAndRecoverNorthSide: true,
    });
    assert.equal(withVenn.passed, true);
    assert.equal(withVenn.leafHeldUntilPierLit, true);
    assert.equal(withVenn.leftHingeReleasedAndResetByAssemblyWorkers, true);
    assert.equal(withVenn.pedalCancelBeforeFirstBoltWorked, true);
    assert.equal(withVenn.mountedTurretsBeforeLower, 4);
    assert.equal(withVenn.mountedTurretsAfterLower, 0);
    assert.equal(withVenn.leafLoweredWalkableFlatReverse, true);
    assert.equal(withVenn.coreCountSingleton, 1);
    assert.equal(withVenn.carrierSpeedReducedProperly, true);
    assert.equal(withVenn.allTransportBypassesRejected, true);
    assert.equal(withVenn.southSideDropRecovered, true);
    assert.equal(withVenn.northSideDropRecovered, true);
    assert.equal(withVenn.workersAdmittedByName, true);
    assert.equal(withVenn.apricotStreetPlatePreserved, true);
    assert.equal(withVenn.apricotStreetHasMissionMarker, false);
    assert.equal(withVenn.jointControlGrantedAt0502, true);
    assert.equal(withVenn.stoppedAtWhiteLineWithoutAutoDock, true);
    assert.equal(withVenn.campaignSocketBonusesDisabled, true);
    assert.equal(withVenn.relayInvariantsOk, true);

    // Without Venn -> biscuit tin horse photo resolves manual count; mobile kitchen sends 6 workers to plinths.
    const withoutVennTin = simulateIronbloom09GatesWork({ scaleResolution: 'without_venn_biscuit_tin' });
    assert.equal(withoutVennTin.passed, true);
    assert.equal(withoutVennTin.workersAdmittedByName, true);
    assert.equal(withoutVennTin.biscuitTinHorsePhotoUsed, true);

    const kitchenTrick = simulateIronbloom09GatesWork({
      difficulty: 'hard',
      scaleResolution: 'mobile_kitchen_trick',
    });
    assert.equal(kitchenTrick.passed, true);
    assert.equal(kitchenTrick.mobileKitchenSixWorkersAtPlinths, true);
    assert.equal(kitchenTrick.hardExtraUnderGateSeizureTeam, true);

    // Defeat conditions: both hinges lost before lowering OR enemy extracts Bell through Credit arch A4.
    const bothHingesLost = simulateIronbloom09GatesWork({ loseBothHingesBeforeLower: true });
    assert.equal(bothHingesLost.bothHingesLostTriggeredDefeat, true);

    const enemyArchExit = simulateIronbloom09GatesWork({ letEnemyExitCreditArch: true });
    assert.equal(enemyArchExit.passed, true);
    assert.equal(enemyArchExit.enemyExitCreditArchDefeatObserved, true);
  });

  test('cross-mission Ironbloom 03 -> 09 carryover flag chain connects cleanly without orphan contracts', () => {
    assert.ok('ironbloom.bast_service_elevator_e4' in IRONBLOOM_03_MISSION.carryover.emittedFlags);
    assert.ok(IRONBLOOM_04_MISSION.carryover.acceptedHistoryFlags.includes('ironbloom.bast_service_elevator_e4'));
    assert.ok('ironbloom.contractor_vote_lost_by_one' in IRONBLOOM_05_MISSION.carryover.emittedFlags);
    assert.ok(IRONBLOOM_06_MISSION.carryover.acceptedHistoryFlags.includes('ironbloom.contractor_vote_lost_by_one'));
    assert.ok('ironbloom.slag_delta_scales_independent' in IRONBLOOM_06_MISSION.carryover.emittedFlags);
    assert.ok(IRONBLOOM_07_MISSION.carryover.acceptedHistoryFlags.includes('ironbloom.slag_delta_scales_independent'));
    assert.ok('ironbloom.venn_recalled' in IRONBLOOM_07_MISSION.carryover.emittedFlags);
    assert.ok(IRONBLOOM_08_MISSION.carryover.acceptedHistoryFlags.includes('ironbloom.venn_recalled'));
    assert.ok('ironbloom.venn_alive' in IRONBLOOM_08_MISSION.carryover.emittedFlags);
    assert.ok(IRONBLOOM_09_MISSION.carryover.acceptedHistoryFlags.includes('ironbloom.venn_alive'));
    assert.ok(IRONBLOOM_09_MISSION.carryover.emittedFlags['ironbloom.ready_for_last_lift_402'] === true);
  });
});
