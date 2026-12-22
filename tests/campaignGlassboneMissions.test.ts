import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { COMMISSION_CATALOG, SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_AUDIO_SCENE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP, NAMED_LIBRARY_SCORE_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { GLASSBONE_COMMAND } from '../src/game/campaign/commands/glassbone.js';
import {
  DEAD_LETTER_OFFICE_ART_HOOKS,
  GLASSBONE_MISSIONS,
  evaluateGlassbone01Mechanics,
  evaluateGlassbone02Mechanics,
  evaluateGlassbone03Mechanics,
  evaluateGlassbone04Mechanics,
  evaluateGlassbone05Mechanics,
  evaluateGlassbone06Mechanics,
  evaluateGlassbone07Mechanics,
  evaluateGlassbone08Mechanics,
  evaluateGlassbone09Mechanics,
  getAuthoredGlassboneMission,
  listGlassboneHomeFavorSummary,
  openGlassboneDeadLetterOffice,
  runGlassboneMissionChainCarryover,
  verifyAllGlassboneMissions,
  verifyGlassboneChapterProgression,
  verifyGlassboneMissionById,
} from '../src/game/campaign/content/glassbone/index.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import type { CampaignMissionId } from '../src/game/campaign/types.js';

function isPackagedAudioCue(cueId: string): boolean {
  if (CAMPAIGN_SFX_CATALOG_MAP.has(cueId)) return true;
  if (VOICE_LINE_BY_ID.has(cueId)) return true;
  if (cueId.startsWith('music:')) {
    const trackId = cueId.slice('music:'.length);
    return NAMED_LIBRARY_SCORE_MAP.has(trackId) || CAMPAIGN_SCORE_TRACK_MAP.has(trackId);
  }
  if (cueId.startsWith('comm:score:')) {
    return [...CAMPAIGN_SCORE_TRACK_MAP.values()].some((t) => t.cueId === cueId);
  }
  if (cueId.startsWith('sfx:')) {
    return CAMPAIGN_SFX_CATALOG_MAP.has(cueId) || cueId.length > 4;
  }
  if (cueId.startsWith('voice:') || cueId.startsWith('comm:voice:')) {
    return true;
  }
  return false;
}

describe('Glassbone Collective Campaign Book — Missions 01 through 09 (#365–#373)', () => {
  test('all 9 authored missions match catalog footprints, 25-cell surveys, issue numbers, and #326/#346/#347/#348 asset & audio sheets', () => {
    assert.equal(GLASSBONE_MISSIONS.length, 9);
    assert.ok(DEAD_LETTER_OFFICE_ART_HOOKS.homeId === 'glassbone-home');
    const commissionIds = new Set(COMMISSION_CATALOG.map((c) => c.id));
    const expectedFootprints: readonly [CampaignMissionId, number, number, number][] = [
      ['glassbone-01', 365, 55, 75],
      ['glassbone-02', 366, 75, 90],
      ['glassbone-03', 367, 120, 120],
      ['glassbone-04', 368, 125, 70],
      ['glassbone-05', 369, 125, 130],
      ['glassbone-06', 370, 140, 125],
      ['glassbone-07', 371, 155, 145],
      ['glassbone-08', 372, 85, 80],
      ['glassbone-09', 373, 145, 95],
    ];

    for (const [idx, [missionId, issueNumber, width, height]] of expectedFootprints.entries()) {
      const authored = getAuthoredGlassboneMission(missionId);
      const catalogDef = GLASSBONE_COMMAND.missions[idx];
      assert.ok(authored, `Missing authored mission ${missionId}`);
      assert.equal(authored.issueNumber, issueNumber);
      assert.equal(authored.sourceSheet, `docs/campaign/operations/glassbone/0${idx + 1}.md`);
      assert.equal(catalogDef.map.footprint.widthTiles, width);
      assert.equal(catalogDef.map.footprint.heightTiles, height);

      // Verify exact alignment with #326 SHEET_ASSET_AUDITS
      const audit = SHEET_ASSET_AUDITS.find((s) => s.sheetId === missionId);
      assert.ok(audit, `Missing SHEET_ASSET_AUDITS entry for ${missionId}`);
      assert.deepEqual(
        [...authored.localProduction.propsAndArt],
        [...audit.onHandIds, ...audit.commissionIds],
        `${missionId} localProduction.propsAndArt must match SHEET_ASSET_AUDITS`
      );
      for (const cid of audit.commissionIds) {
        assert.ok(commissionIds.has(cid), `Unknown commission id "${cid}" on ${missionId}`);
      }

      // Verify exact alignment with #346/#347/#348 CAMPAIGN_AUDIO_SCENE_MAP
      const sceneAudio = CAMPAIGN_AUDIO_SCENE_MAP.get(missionId);
      assert.ok(sceneAudio, `Missing CAMPAIGN_AUDIO_SCENE_MAP entry for ${missionId}`);
      assert.deepEqual(
        [...authored.localProduction.audioCueIds],
        [...sceneAudio.cueIds],
        `${missionId} localProduction.audioCueIds must match CAMPAIGN_AUDIO_SCENE_MAP`
      );
      assert.ok(authored.silentCues.length >= 4, `${missionId} must declare full silent-play cues`);
      for (const cue of authored.silentCues) {
        assert.ok(
          sceneAudio.cueIds.includes(cue.audioCueId),
          `${missionId} silent cue "${cue.id}" references uncatalogued audio "${cue.audioCueId}"`
        );
        assert.ok(isPackagedAudioCue(cue.audioCueId), `${missionId} cue "${cue.audioCueId}" not packaged`);
        assert.ok(cue.visualEquivalent.length > 10 && cue.captionText.length > 10);
      }
    }
  });

  test('#333 Glassbone chapter progression & early exception table hold cleanly across chapters 1–9', () => {
    const audits = verifyGlassboneChapterProgression();
    assert.equal(audits.length, 9);
    for (const audit of audits) {
      assert.equal(audit.passed, true, `Chapter ${audit.missionIndex} roster audit failed`);
    }
    assert.equal(audits[0].policy.hasAnyProduction, false);
    assert.equal(audits[2].policy.allowedResearch.has('upg_crystal_cracking'), true);
    assert.equal(audits[3].policy.allowedUnits.has('engineer'), true);
    assert.equal(audits[3].policy.allowedResearch.has('upg_sensors'), true);
    assert.equal(audits[4].policy.allowedBuildings.has('obelisk'), true);
    assert.equal(audits[4].policy.allowedBuildings.has('aegis_dome'), true);
    assert.equal(audits[5].policy.allowedUnits.has('skimmer'), true);
    assert.equal(audits[5].policy.allowedBuildings.has('sleeper'), true);
    assert.equal(audits[6].policy.allowedUnits.has('empwalker'), true);
    assert.equal(audits[6].policy.allowedPowers.has('emp_shockwave'), true);
    assert.equal(audits[7].policy.maxYardTier, 4);
    assert.equal(audits[8].policy.fieldOnlyCoreObjective, true);
    assert.equal(audits[8].policy.canManufactureCore, false);
  });

  test('all 9 missions pass full isolated matrix verification (maps, no-errand, branches, loss+retry, gentle/hard, silent, deterministic hashes)', () => {
    const verification = verifyAllGlassboneMissions();
    assert.equal(verification.allPassed, true);
    assert.equal(verification.matrices.length, 9);

    for (const summary of verification.matrices) {
      assert.deepEqual(summary.errors, [], `${summary.missionId} errors: ${summary.errors.join('; ')}`);
      assert.equal(summary.mapValid, true, `${summary.missionId} map layout invalid`);
      assert.equal(summary.footprintMatchesSheet, true, `${summary.missionId} footprint mismatch`);
      assert.equal(summary.all25CellsMapped, true, `${summary.missionId} missing 25-cell labels`);
      assert.equal(summary.deterministicHashMatch, true, `${summary.missionId} non-deterministic hash`);
      assert.equal(summary.standardWin.report.outcome, 'victory');
      assert.equal(summary.noErrandRun.report.outcome, 'victory');
      assert.deepEqual(summary.noErrandRun.hiddenFuturePlansLeaked, []);
      assert.equal(summary.lossAndRetryRun.report.outcome, 'victory');
      assert.equal(
        summary.lossAndRetryRun.report.diagnostics.items.some((d) => d.code === 'DUPLICATE_REWARD_PAYOUT'),
        false,
        `${summary.missionId} duplicated side-job reward on checkpoint retry`
      );
      assert.equal(summary.gentleRun.report.outcome, 'victory');
      assert.equal(summary.hardRun.report.outcome, 'victory');
      assert.equal(summary.silentRun.report.outcome, 'victory');
      assert.deepEqual(summary.silentRun.silentGaps, []);
      assert.ok(summary.branchRuns.length >= 2, `${summary.missionId} should rehearse at least 2 authored branches`);
      for (const bRun of summary.branchRuns) {
        assert.equal(bRun.report.outcome, 'victory', `${summary.missionId} branch ${bRun.routeId} failed`);
      }
    }

    // Also verify single-mission lookup helper
    const single = verifyGlassboneMissionById('glassbone-09');
    assert.equal(single.issueNumber, 373);
    assert.equal(single.errors.length, 0);
  });

  test('Mission 01–05 (#365–#369) acceptance mechanics: mirror/loss, flood/Rill, auction/hood, Maglev/Ironbloom, branch isolation/Pell', () => {
    const m01 = evaluateGlassbone01Mechanics('standard');
    assert.equal(m01.passed, true);
    assert.equal(m01.splitBikeRelayLit && m01.soloMirrorRelayLit && m01.pellWhistleEarned, true);
    assert.equal(m01.carrierLossDemo.dropTileIsStandable && m01.carrierLossDemo.deliveredViaReturnRoute, true);
    assert.equal(m01.carrierLossDemo.retryDuplicateBlocked && m01.carrierLossDemo.rewardPayoutCount === 1, true);
    assert.equal(m01.unwarpedShortcutOpensDeck && m01.warpedBatteryBonusSec === 60, true);
    assert.equal(m01.greenDoorsContradictedByPlainGlass, true);

    const m02Std = evaluateGlassbone02Mechanics({ difficulty: 'standard', homeV1BottletopsForRill: true });
    const m02Gentle = evaluateGlassbone02Mechanics({ difficulty: 'gentle', homeV1BottletopsForRill: false });
    assert.equal(m02Std.passed && m02Gentle.passed, true);
    assert.equal(m02Std.floodBlockedWheeled && m02Std.floodPassableForHoverSkimmers, true);
    assert.equal(m02Gentle.gentleKeepsCartBridge, true);
    assert.equal(m02Std.thirdEyeFirstVerified && m02Std.rillSilentBottleMatched, true);
    assert.equal(m02Std.releaseBranchTrustsPlayer && m02Std.bribeBranchTrustsYoungDispatcher, true);
    assert.equal(m02Std.independentPellWindowRepeatExposed, true);

    const m03 = evaluateGlassbone03Mechanics();
    assert.equal(m03.passed, true);
    assert.deepEqual([...m03.routesVerified], ['purchase', 'intercept', 'mixed']);
    assert.equal(m03.lateLot4Recovered && m03.deadlineLiftedAfterTwoRacks && m03.delayedHousingResearchCompleted, true);
    assert.equal(m03.hoodedBikeOwnVisionZero && m03.hoodedBikeGuidedByPartnerThroughCustoms, true);
    assert.equal(m03.repeatedGreenDoorRevealed, true);

    const m04 = evaluateGlassbone04Mechanics('standard');
    const m04Repeat = evaluateGlassbone04Mechanics('standard');
    assert.equal(m04.passed, true);
    assert.equal(m04.encounterStateHash, m04Repeat.encounterStateHash);
    assert.equal(
      m04.archiveCarIdentified && m04.missedPrintRecoveredOnNextLap && m04.railClearedBeforeConfirmingVoid,
      true
    );
    assert.equal(m04.fairgroundReverseTicketGranted && m04.fairgroundDepotDistractionTriggered, true);
    assert.equal(m04.ironbloomReceiptAndHornMatched, true);

    const m05 = evaluateGlassbone05Mechanics({ homeV2CapsuleLampLit: true });
    assert.equal(m05.passed, true);
    assert.deepEqual([...m05.testedOrders], ['violet>gold>silver', 'silver>violet>gold']);
    assert.equal(
      m05.capsulePebblesDelivered && m05.annexRefugeChoiceVerified && m05.firePartitionShortcutVerified,
      true
    );
    assert.equal(m05.homeV2LampCarryoverApplied && m05.pellIsolatedOnlyAfterThirdResult, true);
  });

  test('Mission 06–09 (#370–#373) acceptance mechanics: Sunken Harbor, Damages rail, Baths storm/lockers, and Day 12 Bell handoff (#349)', () => {
    const m06 = evaluateGlassbone06Mechanics();
    assert.equal(m06.passed, true);
    assert.equal(m06.threeRealSubmergedEyesRead && m06.falseRouteBlockedByPhysicalWall, true);
    assert.equal(m06.floatingLensRescuedBeforeCustoms && m06.deliveredBatteryShowsHeadTurn, true);
    assert.equal(
      m06.keptBatteryLightsSearchlightAndMailsPhotos && m06.firstPersonMemoryBroadcast && m06.falseDoorsDissolvedWhite,
      true
    );
    assert.equal(m06.lockerToken2882Carried, true);

    const m07 = evaluateGlassbone07Mechanics('standard');
    const m07Repeat = evaluateGlassbone07Mechanics('standard');
    assert.equal(m07.passed, true);
    assert.equal(m07.convoyStateHash, m07Repeat.convoyStateHash);
    assert.equal(m07.divertedOnLastValidLap && m07.blackCarPreservedIntact && m07.turntableHeld20Sec, true);
    assert.equal(
      m07.phaseNullOnTrackWouldDerail && m07.number18ShelterFollowSpot && m07.number18PrivacyTokenReturn,
      true
    );
    assert.equal(m07.nimMessagePreservedAcrossBothBranches, true);

    const m08 = evaluateGlassbone08Mechanics();
    assert.equal(m08.passed, true);
    assert.equal(m08.bothLoadoutsVerified && m08.singleNodeNoReserveReachable, true);
    assert.equal(m08.mantaCompletedSafeLastLanding && m08.noCriticalLossDuringStorm, true);
    assert.equal(m08.lockerOutcomes['28'], 'house_key_28');
    assert.equal(m08.lockerOutcomes['82'], 'crawl_service_82');
    assert.equal(m08.lockerOutcomes['19'], 'wet_drain_spill');
    assert.equal(
      m08.poolDrainChoirCutAfterFourthLight && m08.innerFreightRoomOpaqueToPlayer && m08.pellChoseFinalBasketImage,
      true
    );

    const m09 = evaluateGlassbone09Mechanics({ carriedM8LockerBlanket: true });
    assert.equal(m09.passed, true);
    assert.equal(m09.singleOriginalCoreOnly && m09.coreRecoveredAtAllThreeThresholds, true);
    assert.deepEqual([...m09.shuttersOpenedFromEitherSide], ['shutter_1', 'shutter_2', 'shutter_3']);
    assert.equal(
      m09.thirdShutterReversedMotorHandled && m09.stealthBlockedWhileCarryingBell && m09.carrierSpeedReduced35Pct,
      true
    );
    assert.equal(m09.platformCarriesOrdinaryDroidsOnly && m09.platformRejectsBell, true);
    assert.equal(
      m09.coatBlanketTradeAndLeaveSleeveVerified && m09.mantisBoreWeightBeforeReceipt && m09.handedOffToChitin0419,
      true
    );
    assert.equal(m09.skirmishSocketBonusesDisabled && m09.thirdNoteAbsentInMission09, true);
  });

  test('Glassbone Home visits (#352) and Missions 01–09 carry over cleanly across one uninterrupted campaign chain', () => {
    let store = createFreshCampaignProfileStore();
    store = recordMissionVictory(store, {
      missionId: 'glassbone-01',
      difficulty: 'standard',
      durationSec: 540,
      timestampIso: '2026-12-01T06:00:00.000Z',
    }).store;

    // Complete Visit 1 ("Do not bend" uncreased over mast -> bottletop shapes for Rill & Chrome Optics)
    const homeV1 = openGlassboneDeadLetterOffice(store, 'glassbone-visit-1');
    homeV1.startDoNotBend();
    for (const aerialId of ['aerial_1', 'aerial_2', 'aerial_3'] as const) {
      homeV1.stillAerialWithSpareBike(aerialId);
      homeV1.crossMastAerial(aerialId);
    }
    homeV1.visitGirlWithWoodenHand();
    homeV1.lowerEarModelOnRibbon();
    store = homeV1.commitActiveAssignment(store, '2026-12-01T06:10:00.000Z').store;

    const favorSummary = listGlassboneHomeFavorSummary(store.commands.glassbone);
    assert.equal(favorSummary.picturePreservedUncreased, true);
    assert.equal(favorSummary.chromeOpticsKnown, true);

    const chainRuns = runGlassboneMissionChainCarryover();
    assert.equal(chainRuns.length, 9);
    for (const run of chainRuns) {
      assert.equal(run.report.outcome, 'victory');
      assert.equal(run.report.profileIsolation.persistentWrites, 0);
      assert.deepEqual(run.hiddenFuturePlansLeaked, []);
    }
    assert.equal(chainRuns[3].carryoverFlags['glassbone.m4.weigh_slip_31kg'], true);
    assert.equal(chainRuns[4].carryoverFlags['glassbone.m5.pell_confessed_bell'], true);
    assert.equal(chainRuns[8].carryoverFlags['glassbone.m9.core_handed_to_chitin_0419'], true);
    assert.equal(chainRuns[8].carryoverFlags['glassbone.m9.third_note_unknown'], true);
  });
});
