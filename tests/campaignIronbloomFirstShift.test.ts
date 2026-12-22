import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { FACTION_SILHOUETTE_KITS, REUSABLE_CITY_KITS } from '../src/assets/campaign/inventory.js';
import { resolveCampaignScoreTrack } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  runIsolatedMissionFieldRehearsal,
  validateIsolatedMissionPackage,
} from '../src/game/campaign/authoring/index.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import { SURVEY_GRID_COORDS, makeMissionId, type CampaignMissionIndex } from '../src/game/campaign/types.js';
import { loadCampaignMap, validateCampaignMapLayout } from '../src/game/map/campaign/index.js';
import {
  IRONBLOOM_01_AUTHORING_PACKAGE,
  IRONBLOOM_01_DISCOVERIES,
  IRONBLOOM_01_ISOLATED_NO_ERRAND_TRACE,
  IRONBLOOM_01_MAP_SPEC,
  IRONBLOOM_01_PRODUCTION_REFS,
  IRONBLOOM_01_SEEDED_ROUTES,
  IRONBLOOM_02_AUTHORING_PACKAGE,
  IRONBLOOM_02_DISCOVERIES,
  IRONBLOOM_02_ISOLATED_NO_ERRAND_TRACE,
  IRONBLOOM_02_MAP_SPEC,
  IRONBLOOM_02_PRODUCTION_REFS,
  IRONBLOOM_02_SEEDED_ROUTES,
  IRONBLOOM_02_TWELVE_MISSING_NAMES,
  IRONBLOOM_HAT_STITCHED_NOTE,
  IRONBLOOM_HOME_ENVIRONMENTAL_STATES,
  IRONBLOOM_HOME_FIXED_LANDMARKS,
  IRONBLOOM_HOME_MAP_SPEC,
  IRONBLOOM_HOME_PRODUCTION_HOOKS,
  resolveIronbloomHomeCarryover,
  revisitIronbloomPostEndingHome,
  runIronbloom01Scenario,
  runIronbloom02Scenario,
  runIronbloomFirstShiftDeployment,
  runIronbloomHomeVisit1,
  runIronbloomHomeVisit2,
  runIronbloomHomeVisit3,
} from '../src/game/campaign/content/ironbloom/firstShiftIndex.js';

function completeIronbloomMissions(
  initial: CampaignProfileStore,
  fromIdx: CampaignMissionIndex,
  toIdx: CampaignMissionIndex
): CampaignProfileStore {
  let store = initial;
  for (let m = fromIdx; m <= toIdx; m++) {
    const idx = m as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId('ironbloom', idx),
      difficulty: 'standard',
      durationSec: 400 + idx * 40,
      timestampIso: `2026-10-12T0${idx}:00:00.000Z`,
    }).store;
  }
  return store;
}

describe('Ironbloom home — The time office (#351)', () => {
  test('validates 48x44 25-cell authored map, fixed landmark stability across all 4 environmental phases, local art hooks, and packaged audio/caption parity', () => {
    const map = loadCampaignMap(IRONBLOOM_HOME_MAP_SPEC, { seed: 35101, strict: true });
    const check = validateCampaignMapLayout(map);
    assert.equal(check.valid, true, `Home map issues: ${check.issues.map((i) => i.message).join('; ')}`);
    assert.deepEqual(
      { w: map.campaign.playBounds.widthTiles, h: map.campaign.playBounds.heightTiles },
      { w: 48, h: 44 }
    );
    assert.equal(map.campaign.namedLocations.length, SURVEY_GRID_COORDS.length);

    // Fixed landmarks (high hopper stool, blue time rack, freight lift) stay anchored across all 4 states
    const phases = Object.values(IRONBLOOM_HOME_ENVIRONMENTAL_STATES);
    assert.equal(phases.length, 4);
    for (const phase of phases) {
      assert.equal(phase.activeLandmarkCoords.highHopperStool, 'C3');
      assert.equal(phase.activeLandmarkCoords.blueTimeRack, 'B2');
      assert.equal(phase.activeLandmarkCoords.freightLift, 'C1');
      assert.ok(phase.ambientSilentCaptions.length >= 3);
      assert.ok(resolveCampaignScoreTrack(phase.ambientScoreTrackId), `Missing score ${phase.ambientScoreTrackId}`);
      for (const sfx of phase.ambientSfxCueIds) {
        assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(sfx), `Missing packaged SFX ${sfx}`);
      }
    }
    assert.equal(IRONBLOOM_HOME_FIXED_LANDMARKS.length, 5);
    assert.equal(IRONBLOOM_HOME_ENVIRONMENTAL_STATES.post_fracture.hutLegsStanding, 2);
    assert.equal(IRONBLOOM_HOME_ENVIRONMENTAL_STATES.post_fracture.viewScratchVisible, true);
    assert.equal(IRONBLOOM_HOME_ENVIRONMENTAL_STATES.post_fracture.fruitTreePlateText, 'Apricot Street');

    // Verify local art hooks & packaged audio catalog bindings
    const verifiedSkins = new Set(REUSABLE_CITY_KITS.flatMap((k) => k.verifiedIds));
    for (const skin of IRONBLOOM_HOME_PRODUCTION_HOOKS.onHandDistrictSkins) {
      assert.ok(verifiedSkins.has(skin), `Unknown district skin ${skin}`);
      assert.ok(FACTION_SILHOUETTE_KITS.ironbloom.homeDistrictSkinIds.includes(skin));
    }
    for (const track of IRONBLOOM_HOME_PRODUCTION_HOOKS.scoreTrackIds) {
      assert.ok(resolveCampaignScoreTrack(track), `Missing home score track ${track}`);
    }
    for (const sfx of IRONBLOOM_HOME_PRODUCTION_HOOKS.packagedSfxCueIds) {
      assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(sfx), `Missing home SFX cue ${sfx}`);
    }
    for (const voice of IRONBLOOM_HOME_PRODUCTION_HOOKS.packagedVoiceCueIds) {
      assert.ok(VOICE_LINE_BY_ID.has(voice), `Missing home voice cue ${voice}`);
    }
    assert.ok(Object.keys(IRONBLOOM_HOME_PRODUCTION_HOOKS.silentCaptionEquivalents).length >= 7);
  });

  test('stages all three assignments in order after M1, M4, and M7 with complete, alternate, and missed-favor branches plus carryover recall', () => {
    let store = createFreshCampaignProfileStore('2026-10-12T05:00:00.000Z');
    store = completeIronbloomMissions(store, 1, 1);

    // Visit 1: all 3 hat choices + ash-moth approach + stitched Em note
    const v1Clerk = runIronbloomHomeVisit1(store, { approach: 'leave_lane_open', outcome: 'return-to-clerk' });
    assert.equal(v1Clerk.declined, false);
    assert.equal(v1Clerk.invariantsOk, true);
    assert.equal(v1Clerk.carryover.chosenHatForMission02, 'folded_newspaper');
    assert.equal(v1Clerk.carryover.copperEngineSaved, true);
    assert.ok(v1Clerk.silentCaptions.some((c) => c.includes(IRONBLOOM_HAT_STITCHED_NOTE)));

    const v1Press = runIronbloomHomeVisit1(store, { approach: 'block_lane_follow_moths', outcome: 'press-hook' });
    assert.equal(v1Press.carryover.chosenHatForMission02, 'duty_felt_hat');
    assert.equal(v1Press.carryover.bootInvoicePending, true);
    assert.ok(v1Press.physicalBeatsCompleted.includes('follow-moths-to-kiln-no-time-penalty'));

    const v1Singer = runIronbloomHomeVisit1(store, { approach: 'leave_lane_open', outcome: 'canteen-singer' });
    assert.equal(v1Singer.carryover.chosenHatForMission02, 'canteen_ribbon_hat');
    assert.equal(v1Singer.carryover.copperEngineSaved, true);

    const v1Declined = runIronbloomHomeVisit1(store, { outcome: 'decline' });
    assert.equal(v1Declined.declined, true);
    assert.equal(v1Declined.carryover.chosenHatForMission02, 'none');

    // Continue primary record with v1Clerk -> M2..M4 -> Visit 2 ("Open the window")
    store = completeIronbloomMissions(v1Clerk.store, 2, 4);
    const v2Ibis = runIronbloomHomeVisit2(store, { outcome: 'recruit-ibis-orange-stair' });
    assert.equal(v2Ibis.invariantsOk, true);
    assert.equal(v2Ibis.carryover.proxyClueAvailableForMission05, true);
    assert.equal(v2Ibis.carryover.ibisOrangeStairArrowAvailable, true);
    assert.equal(v2Ibis.carryover.catBrassDishRecovered, true);
    assert.ok(v2Ibis.physicalBeatsCompleted.includes('push-hopper-chair-low-bar-over-grate'));

    const v2SkipIbis = runIronbloomHomeVisit2(store, { outcome: 'skip-ibis' });
    assert.equal(v2SkipIbis.carryover.proxyClueAvailableForMission05, true);
    assert.equal(v2SkipIbis.carryover.ibisOrangeStairArrowAvailable, false);

    const v2Declined = runIronbloomHomeVisit2(store, { outcome: 'decline' });
    assert.equal(v2Declined.declined, true);
    assert.equal(v2Declined.carryover.proxyClueAvailableForMission05, false);

    // Continue with v2Ibis -> M5..M7 -> Visit 3 ("Band practice")
    store = completeIronbloomMissions(v2Ibis.store, 5, 7);
    const customPhrase = ['tack_kettle', 'kiln_shutter', 'clock_punch', 'venn_throat_clear'] as const;
    const v3Full = runIronbloomHomeVisit3(store, {
      arrangement: customPhrase,
      startShutterEarlyForVennMimic: true,
      outcome: 'complete-3-station-loop-and-invite',
    });
    assert.equal(v3Full.invariantsOk, true);
    assert.equal(v3Full.carryover.factoryDoorsRecallForMission08.mode, 'recorded_phrase');
    assert.deepEqual(v3Full.carryover.factoryDoorsRecallForMission08.arrangementPattern, customPhrase);
    assert.equal(v3Full.carryover.factoryDoorsRecallForMission08.lodgingVoterPresent, true);
    assert.equal(v3Full.carryover.factoryDoorsRecallForMission08.audioCueId, 'ironbloom-band-loop');

    const v3Halfway = runIronbloomHomeVisit3(store, { outcome: 'unadorned-knocking' });
    assert.equal(v3Halfway.carryover.factoryDoorsRecallForMission08.mode, 'thirty_knocking_on_steel');
    assert.equal(
      v3Halfway.carryover.factoryDoorsRecallForMission08.missedPracticeVoiceCueId,
      'voice:tack:optional-weld-bark'
    );

    const v3Declined = runIronbloomHomeVisit3(store, { outcome: 'decline' });
    assert.equal(v3Declined.declined, true);
    assert.equal(v3Declined.carryover.factoryDoorsRecallForMission08.mode, 'thirty_knocking_on_steel');
  });

  test('revisits after ending ("When the room is empty" / Apricot Street) and replays a declined job without rewriting the campaign record', () => {
    let store = createFreshCampaignProfileStore('2026-10-12T06:00:00.000Z');
    store = completeIronbloomMissions(store, 1, 1);
    store = runIronbloomHomeVisit1(store, { outcome: 'decline' }).store; // Decline Visit 1!
    store = completeIronbloomMissions(store, 2, 4);
    store = runIronbloomHomeVisit2(store, { outcome: 'recruit-ibis-orange-stair' }).store;
    store = completeIronbloomMissions(store, 5, 7);
    store = runIronbloomHomeVisit3(store, { outcome: 'complete-3-station-loop-and-invite' }).store;
    store = completeIronbloomMissions(store, 8, 9);
    store = recordLastFreightCard(store, {
      commandId: 'ironbloom',
      optionId: CAMPAIGN_CATALOG.ending.roadChoices.ironbloom.options[0].id,
      timestampIso: '2026-10-12T17:00:00.000Z',
    }).store;

    const beforeEpilogue = revisitIronbloomPostEndingHome(store, { epiloguePlayed: false });
    assert.equal(beforeEpilogue.mode, 'post_fracture_idle');
    assert.equal(beforeEpilogue.brassPlateText, null);
    assert.equal(beforeEpilogue.environment.hutLegsStanding, 2);

    const replayDeclined = revisitIronbloomPostEndingHome(store, {
      epiloguePlayed: true,
      replayDeclinedVisitId: 'ironbloom-visit-1',
      replayChoiceId: 'press-hook',
    });
    assert.equal(replayDeclined.brassPlateText, 'Apricot Street');
    assert.equal(replayDeclined.replayPerformed, true);
    assert.equal(replayDeclined.campaignRecordUnchanged, true);
    assert.equal(replayDeclined.invariantsOk, true);
    // Campaign record still reflects original declined Visit 1 (no hat retrofitted!)
    assert.equal(resolveIronbloomHomeCarryover(replayDeclined.store.commands.ironbloom).chosenHatForMission02, 'none');
    assert.equal(
      replayDeclined.store.commands.ironbloom.homeVisitRecords['ironbloom-visit-1'].archiveEndingHeard,
      true
    );
  });
});

describe('Ironbloom 01 — Six minutes past (#356)', () => {
  test('validates 60x55 map, #350 isolated no-errand fixture with zero history & zero Ch 1 production, and packaged audio/no-chime guarantee', () => {
    const map = loadCampaignMap(IRONBLOOM_01_MAP_SPEC, { seed: 35601, strict: true });
    const mapCheck = validateCampaignMapLayout(map);
    assert.equal(mapCheck.valid, true, `M01 map issues: ${mapCheck.issues.map((i) => i.message).join('; ')}`);
    assert.deepEqual(
      { w: map.campaign.playBounds.widthTiles, h: map.campaign.playBounds.heightTiles },
      { w: 60, h: 55 }
    );
    assert.equal(map.campaign.namedLocations.length, 25);

    const pkgCheck = validateIsolatedMissionPackage(IRONBLOOM_01_AUTHORING_PACKAGE);
    assert.equal(pkgCheck.valid, true, `M01 pkg issues: ${pkgCheck.issues.map((i) => i.message).join('; ')}`);
    const isolatedReport = runIsolatedMissionFieldRehearsal(
      IRONBLOOM_01_AUTHORING_PACKAGE,
      IRONBLOOM_01_ISOLATED_NO_ERRAND_TRACE
    );
    assert.equal(isolatedReport.outcome, 'victory');
    assert.equal(isolatedReport.historyIsolation.zeroPriorHistory, true);
    assert.equal(isolatedReport.historyIsolation.storageTouched, false);
    assert.equal(isolatedReport.optionalRewardsClaimed, 0);
    assert.equal(isolatedReport.rosterEnforcement.hasAnyProduction, false);
    assert.equal(isolatedReport.rosterEnforcement.allFutureAttemptsRejected, true);

    // Packaged audio cues exist and paired horns NEVER trigger the departure chime
    assert.equal(IRONBLOOM_01_PRODUCTION_REFS.playsDepartureChime, false);
    assert.ok(resolveCampaignScoreTrack(IRONBLOOM_01_PRODUCTION_REFS.scoreTrackId));
    for (const sfx of IRONBLOOM_01_PRODUCTION_REFS.packagedSfxCueIds) {
      assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(sfx), `Missing M01 SFX ${sfx}`);
      assert.ok(!sfx.startsWith('chime:'), `M01 must never reference departure chime (${sfx})`);
    }
    for (const voice of IRONBLOOM_01_PRODUCTION_REFS.packagedVoiceCueIds) {
      assert.ok(VOICE_LINE_BY_ID.has(voice), `Missing M01 voice ${voice}`);
    }
  });

  test('executes Brother-first reverse discovery, single-droid finish, wheel trade vs jack rescue, tin delivery + kitchen thief, no-errand route, difficulties, authored loss/retry, and deterministic hashes', () => {
    // 1. Standard wheel trade + tins + thief + silent playthrough + deterministic repeatability
    const stdA = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade);
    const stdB = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade);
    assert.equal(stdA.stateHash, stdB.stateHash, 'Seeded M01 run must be byte-deterministic');
    assert.equal(stdA.outcome, 'victory');
    assert.equal(stdA.startingRosterSummary.strikers, 3);
    assert.equal(stdA.startingRosterSummary.cybertrucks, 1);
    assert.equal(stdA.startingRosterSummary.hasAnyProduction, false);
    assert.equal(stdA.startingRosterSummary.futureBuildRejected, true);
    assert.equal(stdA.startingRosterSummary.futureTrainRejected, true);
    assert.equal(stdA.unseenActorsHiddenBeforePitSight, true);
    assert.equal(stdA.cybertruckBlockedUnderKitchenAwning, true);
    assert.equal(stdA.tinsDeliveredCount, 2);
    assert.equal(stdA.clotheslineShortcutOpened, true);
    assert.equal(stdA.thiefCaught, true);
    assert.equal(stdA.wheelTradedAtCoord, 'D4');
    assert.equal(stdA.tackRepairHoldPausedAndResumed, true);
    assert.equal(stdA.tackRepairCompletedSec, 8);
    assert.equal(stdA.bothBusesCrossedGate47, true);
    assert.equal(stdA.playsDepartureChime, false);
    assert.equal(stdA.debriefCarryover.laundryGatePreopenedTomorrow, true);
    assert.equal(stdA.debriefCarryover.spotterUpgradeAvailableTomorrow, true);
    assert.equal(stdA.debriefCarryover.powerHouseKeysCarried, true);
    for (const disc of IRONBLOOM_01_DISCOVERIES) {
      assert.ok(stdA.debriefCarryover.discoveriesWitnessed.includes(disc.id));
    }
    assert.ok(stdA.silentEvidenceLog.some((line) => line.includes('no departure chime')));

    // 2. Find Brother before May + Jack rescue + single surviving droid finish (and direct comparison vs wheel trade)
    const rev = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.reverseBrotherFirstSingleDroidJackRescue);
    const sameSeedWheelTrade = runIronbloom01Scenario({
      ...IRONBLOOM_01_SEEDED_ROUTES.reverseBrotherFirstSingleDroidJackRescue,
      pitResolution: 'wheel_trade',
    });
    assert.equal(rev.outcome, 'victory');
    assert.equal(sameSeedWheelTrade.outcome, 'victory');
    assert.equal(rev.discoverySequence[0], 'brother-pit');
    assert.equal(rev.discoverySequence[1], 'may-layby');
    assert.equal(rev.noRetraceRequired, true);
    assert.equal(rev.wheelTradedAtCoord, null);
    assert.equal(sameSeedWheelTrade.wheelTradedAtCoord, 'D4');
    assert.notEqual(rev.stateHash, sameSeedWheelTrade.stateHash);
    assert.equal(rev.debriefCarryover.survivingUnitCount, 1);
    assert.deepEqual(rev.debriefCarryover.survivingUnitTypes, ['droid']);
    assert.equal(rev.bothBusesCrossedGate47, true);

    // 3. No-errand route (truck-only finish, zero hidden leaks, laundry gate NOT preopened tomorrow)
    const noErrand = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.noErrandMinimalRoute);
    assert.equal(noErrand.outcome, 'victory');
    assert.equal(noErrand.unseenActorsHiddenBeforePitSight, true);
    assert.equal(noErrand.tinsDeliveredCount, 0);
    assert.equal(noErrand.thiefCaught, false);
    assert.equal(noErrand.debriefCarryover.laundryGatePreopenedTomorrow, false);
    assert.equal(noErrand.debriefCarryover.spotterUpgradeAvailableTomorrow, false);
    assert.deepEqual(noErrand.debriefCarryover.survivingUnitTypes, ['scout']);

    // 4. Difficulty variations (gentle asleep beacon walker vs hard bus-wash wheel trade)
    const gentle = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.gentleAsleepWalker);
    assert.equal(gentle.outcome, 'victory');
    assert.equal(gentle.beaconWalkerState, 'asleep_gentle');

    const hard = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.hardWashWheelTrade);
    assert.equal(hard.outcome, 'victory');
    assert.equal(hard.beaconWalkerState, 'tracked_wheel_to_wash_hard');
    assert.equal(hard.wheelTradedAtCoord, 'E2');

    // 5. Authored loss + checkpoint retry with duplicate lunch favor payout blocked
    const retry = runIronbloom01Scenario(IRONBLOOM_01_SEEDED_ROUTES.authoredLossCheckpointRetry);
    assert.equal(retry.checkpointSavedBeforeRetry, true);
    assert.equal(retry.authoredLossTriggeredBeforeRetry, true);
    assert.equal(retry.duplicateLunchRewardBlockedOnRetry, true);
    assert.equal(retry.outcome, 'victory');
  });
});

describe('Ironbloom 02 — Keeping heat (#357)', () => {
  test('validates 80x65 starter-base map, #350 isolated Ch 2 fixture with zero Ch 3+ leaks, and packaged audio/shiver visual', () => {
    const map = loadCampaignMap(IRONBLOOM_02_MAP_SPEC, { seed: 35701, strict: true });
    const mapCheck = validateCampaignMapLayout(map);
    assert.equal(mapCheck.valid, true, `M02 map issues: ${mapCheck.issues.map((i) => i.message).join('; ')}`);
    assert.deepEqual(
      { w: map.campaign.playBounds.widthTiles, h: map.campaign.playBounds.heightTiles },
      { w: 80, h: 65 }
    );
    assert.equal(mapCheck.basePlacement.viable, true);
    assert.equal(mapCheck.basePlacement.depositReachable, true);

    const pkgCheck = validateIsolatedMissionPackage(IRONBLOOM_02_AUTHORING_PACKAGE);
    assert.equal(pkgCheck.valid, true, `M02 pkg issues: ${pkgCheck.issues.map((i) => i.message).join('; ')}`);
    const isolatedReport = runIsolatedMissionFieldRehearsal(
      IRONBLOOM_02_AUTHORING_PACKAGE,
      IRONBLOOM_02_ISOLATED_NO_ERRAND_TRACE
    );
    assert.equal(isolatedReport.outcome, 'victory');
    assert.equal(isolatedReport.historyIsolation.zeroPriorHistory, true);
    assert.equal(isolatedReport.optionalRewardsClaimed, 0);
    assert.equal(isolatedReport.rosterEnforcement.maxYardTier, 1);
    assert.deepEqual(isolatedReport.rosterEnforcement.allowedBuildings, ['droidbay', 'power', 'refinery']);
    assert.deepEqual(isolatedReport.rosterEnforcement.allowedUnits, ['droid']);
    assert.equal(isolatedReport.rosterEnforcement.allFutureAttemptsRejected, true);

    // Packaged audio cues + rail shiver visual equivalent
    assert.ok(resolveCampaignScoreTrack(IRONBLOOM_02_PRODUCTION_REFS.scoreTrackId));
    for (const sfx of IRONBLOOM_02_PRODUCTION_REFS.packagedSfxCueIds) {
      assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(sfx), `Missing M02 SFX ${sfx}`);
    }
    assert.ok(
      IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.coolingSteelShiver.toLowerCase().includes('shiver along the rail')
    );
    assert.equal(IRONBLOOM_02_TWELVE_MISSING_NAMES.length, 12);
  });

  test('supports power-first and refinery-first openings, live heat needles across 3 raids + jammed crane, both baths, M1/V1 carryover, twelve names, difficulties, and authored loss/retry', () => {
    // 1. Power-first + full M1/V1 carryover + both baths + silent shiver visual + deterministic repeatability
    const pFirstA = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.powerFirstFullCarryover);
    const pFirstB = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.powerFirstFullCarryover);
    assert.equal(pFirstA.stateHash, pFirstB.stateHash, 'Seeded M02 run must be byte-deterministic');
    assert.equal(pFirstA.outcome, 'victory');
    assert.equal(pFirstA.openingOrder, 'power_first');
    assert.equal(pFirstA.prepaidTurbineDocketUsed, true);
    assert.equal(pFirstA.shiftWagesPaidCredits, 1500);
    assert.equal(pFirstA.creditsAfterOpeningBuild, 380);
    assert.equal(pFirstA.chapter2RosterSummary.ch3PlansRejected, true);
    assert.equal(pFirstA.chapter2RosterSummary.normalDroidCostVisible, 180);
    assert.equal(pFirstA.overpressureFlywheelsBoosted, true);
    assert.equal(pFirstA.hatDisplayedOnFlywheel, 'folded_newspaper');
    assert.equal(pFirstA.coolingAndRaidsHeldUntilTriggersMet, true);
    assert.equal(pFirstA.unseenRaidersHiddenBeforeTrigger, true);
    assert.equal(pFirstA.towelCartBucketsVerified.warmBucketFoggedDroidBack, true);
    assert.equal(pFirstA.towelCartBucketsVerified.coldBucketLeftDroidBackClear, true);
    assert.equal(pFirstA.towelCartBucketsVerified.routedToBothBaths, true);
    assert.equal(pFirstA.footbridgeSpotterPosted, true);
    assert.equal(pFirstA.repoClaimSettledWithSample, true);
    assert.equal(pFirstA.craneJammedAcrossC3, true);
    assert.equal(pFirstA.craneBlocksVehiclesAllowsSingleFileDroids, true);
    assert.equal(pFirstA.raidsSurvivedCount, 3);
    assert.ok(pFirstA.bedOne.minObservedHeatSec > 0 && pFirstA.bedTwo.minObservedHeatSec > 0);
    assert.equal(pFirstA.bedRecoveryTwiceAsFastVerified, true);
    assert.equal(pFirstA.coolingSteelShiverVisualShown, true);
    assert.equal(pFirstA.survivingRunnersStoppedToWatch, true);
    assert.equal(pFirstA.twelveMissingNames.length, 12);
    assert.equal(pFirstA.debriefCarryover.tackBellSampleForMission04, true);
    for (const disc of IRONBLOOM_02_DISCOVERIES) {
      assert.ok(pFirstA.debriefCarryover.discoveriesWitnessed.includes(disc.id));
    }
    assert.ok(pFirstA.silentEvidenceLog.some((l) => l.toLowerCase().includes('shiver along the rail')));

    // 2. Refinery-first + wrong-pair canteen swap + first hauler reissue + bus-docket refinery second shot
    const rFirst = runIronbloom02Scenario({
      ...IRONBLOOM_02_SEEDED_ROUTES.refineryFirstWrongPairSwap,
      simulateRefineryLossBeforeWages: true,
    });
    assert.equal(rFirst.outcome, 'victory');
    assert.equal(rFirst.openingOrder, 'refinery_first');
    assert.equal(rFirst.creditsAfterOpeningBuild, 380);
    assert.equal(rFirst.firstHaulerReissued, true);
    assert.equal(rFirst.refineryBusDocketSecondShotUsed, true);
    assert.equal(rFirst.hatDisplayedOnFlywheel, 'duty_felt_hat');
    assert.equal(rFirst.debriefCarryover.bootInvoiceNoted, true);
    assert.equal(rFirst.towelCartBucketsVerified.wrongPairSwappedAtCanteen, true);
    assert.equal(rFirst.laundryGateOpen, true);
    assert.equal(rFirst.footbridgeSpotterPosted, false);

    // 3. No-errand route (gate stays shut, flywheels unboosted, zero hidden leaks)
    const noErrand = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.noErrandGateClosed);
    assert.equal(noErrand.outcome, 'victory');
    assert.equal(noErrand.laundryGateOpen, false);
    assert.equal(noErrand.overpressureFlywheelsBoosted, false);
    assert.equal(noErrand.debriefCarryover.tackBellSampleForMission04, false);
    assert.equal(noErrand.unseenRaidersHiddenBeforeTrigger, true);

    // 4. Difficulty variations (gentle 90s heat buffer vs hard swapped raid order with rack loading signal)
    const gentle = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.gentleNinetySecHeat);
    assert.equal(gentle.outcome, 'victory');
    assert.equal(gentle.bedOne.capacitySec, 90);
    assert.equal(gentle.bedTwo.capacitySec, 90);
    assert.deepEqual(gentle.raidOrder, [
      'west_sample_theft',
      'east_repossession_cart',
      'final_staggered_both_racks_crane_jam',
    ]);

    const hard = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.hardSwappedRaids);
    assert.equal(hard.outcome, 'victory');
    assert.ok(hard.hardRackLoadingSignal && hard.hardRackLoadingSignal.includes('East rack D1'));
    assert.deepEqual(hard.raidOrder, [
      'east_repossession_cart',
      'west_sample_theft',
      'final_staggered_both_racks_crane_jam',
    ]);

    // 5. Authored losses (cold bed AND lost Foundry-Yard) + checkpoint retry without duplicate bath favor payout
    const bedLoss = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.authoredBedColdLossAndRetry);
    assert.equal(bedLoss.checkpointSavedAtAssemblyReady, true);
    assert.equal(bedLoss.authoredLossTriggeredBeforeRetry, true);
    assert.equal(bedLoss.authoredLossReasonBeforeRetry, 'campaign_defeat:casting_bed_cold');
    assert.equal(bedLoss.duplicateBathRewardBlockedOnRetry, true);
    assert.equal(bedLoss.outcome, 'victory');

    const yardLoss = runIronbloom02Scenario(IRONBLOOM_02_SEEDED_ROUTES.authoredYardLostAndRetry);
    assert.equal(yardLoss.authoredLossTriggeredBeforeRetry, true);
    assert.equal(yardLoss.authoredLossReasonBeforeRetry, 'campaign_defeat:foundry_yard_lost');
    assert.equal(yardLoss.outcome, 'victory');
  });

  test('connects end-to-end Milestone 2 First Shift deployment: M01 -> Time Office Visit 1 -> M02 honoring both laundry/spotter and hat carryover', () => {
    const flow = runIronbloomFirstShiftDeployment({
      mission01: IRONBLOOM_01_SEEDED_ROUTES.standardWheelTrade,
      homeVisit1: { approach: 'block_lane_follow_moths', outcome: 'press-hook' },
      mission02: { openingOrder: 'refinery_first', bathMode: 'route_both_baths', repoMode: 'settle_with_sample' },
    });

    assert.equal(flow.mission01.outcome, 'victory');
    assert.equal(flow.homeVisit1.carryover.chosenHatForMission02, 'duty_felt_hat');
    assert.equal(flow.mission02.outcome, 'victory');
    assert.equal(flow.mission02.hatDisplayedOnFlywheel, 'duty_felt_hat');
    assert.equal(flow.mission02.debriefCarryover.bootInvoiceNoted, true);
    assert.equal(flow.mission02.footbridgeSpotterPosted, true);
    assert.equal(flow.mission02.debriefCarryover.twelveMissingNamesRevealed, true);
    assert.deepEqual(flow.store.commands.ironbloom.completedMissionIds, ['ironbloom-01', 'ironbloom-02']);
    assert.ok(flow.store.commands.ironbloom.unlockedMissionIds.includes('ironbloom-03'));
  });
});
