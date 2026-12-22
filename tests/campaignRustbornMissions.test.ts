import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { CAMPAIGN_PROP_SPECS } from '../src/assets/campaign/props.js';
import { COMMISSION_CATALOG } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { CORE_RELAY_CARRIER_SPEED_MULT, ORIGINAL_CORE_ID } from '../src/game/campaign/coreRelay/index.js';
import { TRACTOR_COUNT_RULES } from '../src/game/campaign/narrative/continuity.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import { SURVEY_GRID_COORDS, type CampaignMissionId } from '../src/game/campaign/types.js';
import { buildAuthoredMissionMap, rehearseAuthoredMission } from '../src/game/campaign/content/missionKit.js';
import {
  RUSTBORN_HOME_MAP_SPEC,
  RUSTBORN_MISSIONS,
  RUSTBORN_MISSION_01,
  RUSTBORN_MISSION_02,
  RUSTBORN_MISSION_03,
  RUSTBORN_MISSION_04,
  RUSTBORN_MISSION_05,
  RUSTBORN_MISSION_06,
  RUSTBORN_MISSION_07,
  RUSTBORN_MISSION_08,
  RUSTBORN_MISSION_09,
  RUSTBORN_SHARED_BATTLES,
  auditRustbornChapterProgression,
  getRustbornMission,
  rehearseRustborn08SchoolPull,
  rehearseRustborn09CoreRelay,
  resolvePrintedStreetAddressName,
  verifyAllRustbornMissions,
  verifyRustbornCampaignContinuity,
  verifyRustbornMission,
} from '../src/game/campaign/content/rustborn/index.js';

const EXPECTED_FOOTPRINTS: Readonly<Record<string, readonly [number, number]>> = {
  'rustborn-01': [70, 60],
  'rustborn-02': [85, 85],
  'rustborn-03': [115, 100],
  'rustborn-04': [145, 105],
  'rustborn-05': [180, 100],
  'rustborn-06': [160, 150],
  'rustborn-07': [160, 160],
  'rustborn-08': [175, 145],
  'rustborn-09': [165, 120],
};

function isKnownPackagedAudioCue(cueId: string): boolean {
  return CAMPAIGN_AUDIO_CUE_MAP.has(cueId) || CAMPAIGN_SFX_CATALOG_MAP.has(cueId) || VOICE_LINE_BY_ID.has(cueId);
}

describe('Rustborn Nomads Missions 01–09 (#392–#400)', () => {
  test('barrel exports home + all 9 authored missions matching catalog footprints, issues, and 25 survey cells', () => {
    assert.equal(RUSTBORN_HOME_MAP_SPEC.id, 'campaign_rustborn_home_rolling_garage');
    assert.equal(RUSTBORN_MISSIONS.length, 9);

    RUSTBORN_MISSIONS.forEach((authored, idx) => {
      const expectedId = `rustborn-0${idx + 1}` as CampaignMissionId;
      assert.equal(authored.missionId, expectedId);
      assert.equal(authored.issueNumber, 392 + idx);
      assert.equal(getRustbornMission(expectedId), authored);

      const catalogMission = getCampaignMission(expectedId);
      assert.ok(catalogMission, `Missing catalog entry for ${expectedId}`);
      const [w, h] = EXPECTED_FOOTPRINTS[expectedId];
      assert.equal(catalogMission.map.footprint.widthTiles, w);
      assert.equal(catalogMission.map.footprint.heightTiles, h);

      const bundle = buildAuthoredMissionMap(authored);
      assert.equal(
        bundle.validation.valid,
        true,
        `${expectedId} map invalid: ${JSON.stringify(bundle.validation.issues)}`
      );
      assert.equal(bundle.mapSpec.footprint.widthTiles, w);
      assert.equal(bundle.mapSpec.footprint.heightTiles, h);
      for (const coord of SURVEY_GRID_COORDS) {
        assert.equal(bundle.mapSpec.cells[coord].name, catalogMission.map.grid[coord]);
      }
    });
  });

  test('verifyAllRustbornMissions passes full rehearsal matrix (win, no-errand, branches, loss/retry, gentle, hard, silent, hash)', () => {
    const summaries = verifyAllRustbornMissions();
    assert.equal(summaries.length, 9);

    for (const s of summaries) {
      assert.deepEqual(s.errors, [], `${s.missionId} matrix errors: ${s.errors.join('; ')}`);
      assert.equal(s.mapValid, true);
      assert.equal(s.footprintMatchesSheet, true);
      assert.equal(s.all25CellsMapped, true);
      assert.equal(s.deterministicHashMatch, true);

      assert.equal(s.standardWin.report.outcome, 'victory');
      assert.equal(s.noErrandRun.report.outcome, 'victory');
      assert.equal(s.lossAndRetryRun.report.outcome, 'victory');
      assert.equal(s.gentleRun.report.outcome, 'victory');
      assert.equal(s.hardRun.report.outcome, 'victory');
      assert.equal(s.silentRun.report.outcome, 'victory');
      assert.ok(s.branchRuns.length >= 2, `${s.missionId} must test at least 2 authored branches`);
      assert.ok(s.silentRun.silentCuesAudited >= 3, `${s.missionId} must audit >= 3 silent cues`);
      assert.deepEqual(s.silentRun.silentGaps, []);

      // Verify checkpoint retry triggered and paid zero duplicate side-job rewards!
      assert.equal(s.lossAndRetryRun.report.rewards.doublePayoutViolations, 0);
      assert.ok(
        s.lossAndRetryRun.report.rewards.blockedDuplicates.length >= 1,
        `${s.missionId} retry should block duplicate side-job reward payout`
      );
      assert.equal(s.lossAndRetryRun.report.checkpoints.retryCount, 1);

      // Verify no-errand run leaves side job unaccepted and leaks zero future plans or persistent profile writes
      assert.deepEqual(s.noErrandRun.hiddenFuturePlansLeaked, []);
      assert.equal(s.noErrandRun.report.profileIsolation.persistentWrites, 0);
      assert.equal(s.noErrandRun.report.rewards.granted.length, 0);
    }
  });

  test('#392 M1 Cash on collection: solo Rig finish, relish maze, bell rubbing, and Ch1 borrowed Tow-Rig ban', () => {
    const summary = verifyRustbornMission('rustborn-01');
    const soloRig = summary.branchRuns.find((b) => b.routeId === 'solo-rig-west-ford');
    const dinerRelish = summary.branchRuns.find((b) => b.routeId === 'relish-to-diner-east-bridge');
    assert.ok(soloRig && dinerRelish);

    assert.equal(soloRig.report.outcome, 'victory');
    assert.equal(soloRig.carryoverFlags['rustborn.m1_solo_rig_finish'], true);
    assert.equal(soloRig.carryoverFlags['rustborn.m1_technical_wrecked_home_repair'], true);
    assert.equal(soloRig.carryoverFlags['rustborn.m1_bell_rubbing_preserved'], true);
    assert.equal(dinerRelish.carryoverFlags['rustborn.m1_relish_outcome'], 'diner_tip');

    // Borrowed Tow-Rig must strictly be rejected for production in Chapter 1!
    const towAudit = soloRig.report.chapterRoster.productionRequests.find((a) => a.itemId === 'towrig');
    assert.ok(towAudit, 'Solo Rig route must audit borrowed towrig production request');
    assert.equal(towAudit.allowed, false);
    assert.equal(RUSTBORN_MISSION_01.startingDetachment.find((u) => u.type === 'towrig')?.borrowed, true);
  });

  test('#393 M2 Roadside attractions: garage ticket lane vs cold bypass, true sign, postcard exposures, pie tin', () => {
    const summary = verifyRustbornMission('rustborn-02');
    const ticketRoute = summary.branchRuns.find((b) => b.routeId === 'garage-ticket-residents-lane');
    const coldRoute = summary.branchRuns.find((b) => b.routeId === 'bathhouse-cold-bypass-keep-print');
    assert.ok(ticketRoute && coldRoute);

    assert.equal(ticketRoute.carryoverFlags['rustborn.m2_used_garage_ticket'], true);
    assert.equal(ticketRoute.carryoverFlags['rustborn.m2_postcard_outcome'], 'warned_mayor_snack_truck');
    assert.equal(ticketRoute.carryoverFlags['rustborn.m2_empty_pie_tin_received'], true);

    assert.equal(coldRoute.carryoverFlags['rustborn.m2_cold_bypass_cleared'], true);
    assert.equal(coldRoute.carryoverFlags['rustborn.m2_postcard_outcome'], 'kept_sunday_fence_note');
    assert.equal(coldRoute.carryoverFlags['rustborn.m2_sign_recovered'], true);
    assert.ok(RUSTBORN_MISSION_02.discoveries.some((d) => d.id === 'rb02-lookout-cloud-upside-down'));
  });

  test('#394 M3 Everything goes (Acid Bridgehead <-> ironbloom-03): intact vs lost weigh office, mold excluded, piano chord', () => {
    const summary = verifyRustbornMission('rustborn-03');
    const intact = summary.branchRuns.find((b) => b.routeId === 'honest-scale-intact-office');
    const riverLoss = summary.branchRuns.find((b) => b.routeId === 'office-lost-in-river-bank-tonnage');
    assert.ok(intact && riverLoss);

    assert.equal(intact.carryoverFlags['rustborn.m3_weigh_office_intact'], true);
    assert.equal(intact.carryoverFlags['rustborn.m3_scale_fraud_proved'], true);
    assert.equal(intact.carryoverFlags['rustborn.m3_lent_magnet_to_ironbloom'], true);
    assert.equal(intact.carryoverFlags['rustborn.m3_mold_excluded'], true);
    assert.equal(intact.carryoverFlags['shared.acid_bridgehead_piano_chord'], 'underside');

    assert.equal(riverLoss.carryoverFlags['rustborn.m3_weigh_office_intact'], false);
    assert.equal(riverLoss.carryoverFlags['rustborn.m3_recovered_derelict_tonnage'], true);
    assert.equal(riverLoss.carryoverFlags['rustborn.m3_mold_excluded'], true);
    assert.equal(RUSTBORN_MISSION_03.carryover.sharedBattleLink, 'ironbloom-03');
  });

  test('#395 M4 The free span (Harbor Exchange <-> aurelia-04): one-coin early/spent/later, paused print, emergency brake', () => {
    const summary = verifyRustbornMission('rustborn-04');
    const saveCoin = summary.branchRuns.find((b) => b.routeId === 'save-one-coin-for-registry');
    const spendCoin = summary.branchRuns.find((b) => b.routeId === 'spend-coin-emergency-brake-paused-print');
    const deferCoin = summary.branchRuns.find((b) => b.routeId === 'no-dog-learn-coin-later');
    assert.ok(saveCoin && spendCoin && deferCoin);

    assert.equal(saveCoin.carryoverFlags['rustborn.m4_one_coin_discovered_early'], true);
    assert.equal(saveCoin.carryoverFlags['rustborn.m4_one_coin_carried'], true);
    assert.equal(spendCoin.carryoverFlags['rustborn.m4_spent_coin_at_fish_booth'], true);
    assert.equal(spendCoin.carryoverFlags['rustborn.m4_paused_print_handled'], true);
    assert.equal(spendCoin.carryoverFlags['rustborn.m4_emergency_brake_wedged'], true);
    assert.equal(spendCoin.carryoverFlags['rustborn.m4_damaged_bathhouse_last'], true);
    assert.equal(deferCoin.carryoverFlags['rustborn.m4_one_coin_discovered_early'], false);
    assert.equal(RUSTBORN_MISSION_04.carryover.sharedBattleLink, 'aurelia-04');
  });

  test('#396 M5 The thing under the floor: twice-packed Yard, leaving all movable shops, doctrines, bus detours, missing garden', () => {
    const summary = verifyRustbornMission('rustborn-05');
    const scrapFort = summary.branchRuns.find((b) => b.routeId === 'scrap-fortress-portrait-scatter-detour');
    const dieselConvoy = summary.branchRuns.find((b) => b.routeId === 'diesel-convoy-south-dunes-detour');
    const soloTrain = summary.branchRuns.find((b) => b.routeId === 'left-all-movable-shops-behind');
    assert.ok(scrapFort && dieselConvoy && soloTrain);

    assert.equal(scrapFort.carryoverFlags['rustborn.m5_doctrine'], 'rustborn_scrap_fortress');
    assert.equal(scrapFort.carryoverFlags['rustborn.m5_skipped_claims_tent'], true);
    assert.equal(scrapFort.carryoverFlags['rustborn.m5_bus_detour'], 'scatter_tracks');
    assert.equal(dieselConvoy.carryoverFlags['rustborn.m5_doctrine'], 'rustborn_diesel_convoy');
    assert.equal(dieselConvoy.carryoverFlags['rustborn.m5_bus_detour'], 'southern_dunes_road');
    assert.equal(soloTrain.carryoverFlags['rustborn.m5_left_all_shops_behind'], true);
    assert.equal(soloTrain.carryoverFlags['rustborn.m5_used_porch_emergency_crate'], true);
    assert.equal(soloTrain.carryoverFlags['rustborn.m5_missing_garden_revealed'], true);
    assert.ok(RUSTBORN_MISSION_05.discoveries.some((d) => d.id === 'rb05-kite-front-garden'));
  });

  test('#397 M6 A house call (Terrace Mesa <-> aurelia-06): both square orders, dirty vent retest, pancake choice, June at lunch', () => {
    const summary = verifyRustbornMission('rustborn-06');
    const highFirst = summary.branchRuns.find((b) => b.routeId === 'high-then-west-gasket-vent-retest');
    const westFirst = summary.branchRuns.find((b) => b.routeId === 'west-then-high-keep-pancake');
    assert.ok(highFirst && westFirst);

    assert.equal(highFirst.carryoverFlags['rustborn.m6_square_order'], 'sun_high_west');
    assert.equal(highFirst.carryoverFlags['rustborn.m6_dirty_reading_retested'], true);
    assert.equal(highFirst.carryoverFlags['rustborn.m6_pancake_outcome'], 'gasket_sealed_vent');
    assert.equal(highFirst.carryoverFlags['rustborn.m6_june_met_at_lunch'], true);

    assert.equal(westFirst.carryoverFlags['rustborn.m6_square_order'], 'sun_west_high');
    assert.equal(westFirst.carryoverFlags['rustborn.m6_pancake_outcome'], 'kept_surveyor_secret');
    assert.equal(RUSTBORN_MISSION_06.carryover.sharedBattleLink, 'aurelia-06');
  });

  test('#398 M7 No fixed address: five plates, dislodged custodian replacement, island Yard, minted street names vs Route 04', () => {
    const summary = verifyRustbornMission('rustborn-07');
    const noEnd = summary.branchRuns.find((b) => b.routeId === 'mint-no-end-replace-dislodged');
    const endInn = summary.branchRuns.find((b) => b.routeId === 'mint-end-inn-dual-ns');
    const route04 = summary.branchRuns.find((b) => b.routeId === 'accept-default-route-04');
    assert.ok(noEnd && endInn && route04);

    assert.equal(noEnd.carryoverFlags['rustborn.m7_dislodged_custodian_replaced'], true);
    assert.equal(noEnd.carryoverFlags['rustborn.m7_second_yard_on_island'], true);
    assert.equal(noEnd.carryoverFlags['rustborn.street_name'], 'NO END');
    assert.equal(endInn.carryoverFlags['rustborn.street_name'], 'END INN');
    assert.equal(route04.carryoverFlags['rustborn.street_name'], 'Route 04');

    // Verify all three street-name branches resolve identically through rustborn/home.ts!
    for (const [label, expectedCustom, expectedSrc] of [
      ['NO END', true, 'rustborn_07_salvaged_type'],
      ['END INN', true, 'rustborn_07_salvaged_type'],
      ['Route 04', false, 'default_route_04'],
    ] as const) {
      let store = createFreshCampaignProfileStore('2026-11-10T09:00:00.000Z');
      store = recordMissionVictory(store, {
        missionId: 'rustborn-07',
        difficulty: 'standard',
        durationSec: 1200,
        storyFlags: { 'rustborn.street_name': label },
        allowOutOfOrder: true,
        timestampIso: '2026-11-10T10:00:00.000Z',
      }).store;
      const resolved = resolvePrintedStreetAddressName(store.commands.rustborn);
      assert.equal(resolved.streetName, label);
      assert.equal(resolved.isCustomMintedName, expectedCustom);
      assert.equal(resolved.source, expectedSrc);
    }
    assert.equal(RUSTBORN_MISSION_07.localProduction.sharedBattleKey, 'pentad_road_blockade');
  });

  test('#399 M8 School’s out: live #341 nine-tractor articulated pull down to 1 surviving tractor + #327 bell/window math', () => {
    const oneTractor = rehearseRustborn08SchoolPull({ survivingTractors: 1, useMechanicRecovery: false });
    assert.equal(oneTractor.passed, true);
    assert.equal(oneTractor.convoyReport.arrivedAtMineDoor, true);
    assert.equal(oneTractor.convoyReport.safeExitOffBlockedCheapLane, true);
    assert.equal(oneTractor.convoyReport.warRigParkedOnTollApron, true);
    assert.equal(oneTractor.convoyReport.audit.airliftBanIntact, true);
    assert.equal(oneTractor.survivingTractors, 1);
    assert.equal(oneTractor.bellCount, 1);
    assert.equal(oneTractor.day12CrossingWindowSec, 90);
    assert.equal(oneTractor.matchesCanonicalTractorRules, true);

    const mechanicFive = rehearseRustborn08SchoolPull({ survivingTractors: 5, useMechanicRecovery: true });
    assert.equal(mechanicFive.passed, true);
    assert.equal(mechanicFive.survivingTractors, 5);
    assert.equal(mechanicFive.bellCount, 5);
    assert.equal(mechanicFive.day12CrossingWindowSec, TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(5));
    assert.equal(mechanicFive.day12CrossingWindowSec, 114);

    const allNine = rehearseRustborn08SchoolPull({ survivingTractors: 9 });
    assert.equal(allNine.passed, true);
    assert.equal(allNine.survivingTractors, 9);
    assert.equal(allNine.bellCount, 9);
    assert.equal(allNine.day12CrossingWindowSec, 138);

    // Deterministic seeded hash across repeated runs
    const repeat = rehearseRustborn08SchoolPull({ survivingTractors: 1 });
    assert.equal(oneTractor.convoyReport.stateHash, repeat.convoyReport.stateHash);
    assert.ok(RUSTBORN_MISSION_08.discoveries.some((d) => d.id === 'rb08-coil-maker-plate-axle'));
  });

  test('#400 M9 On the front seat: live #349 CoreRelay 04:31 Chitin -> Technical -> 04:46 Aurelia, wet-edge recovery, E2 intercept & defeat', () => {
    // 1. Minimum 1-tractor 90s window + wet-edge drop rescue + collector intercept recovery + Wrench-Rat High gate booth
    const wetAndIntercept = rehearseRustborn09CoreRelay({
      survivingTractorsFromM8: 1,
      simulateWetEdgeDrop: true,
      simulateEnemyCollectorIntercept: true,
      highGateMethod: 'wrench_rat_booth',
    });
    assert.equal(wetAndIntercept.passed, true);
    assert.equal(wetAndIntercept.coreId, ORIGINAL_CORE_ID);
    assert.equal(wetAndIntercept.coreCount, 1);
    assert.equal(wetAndIntercept.chitinToRustbornTime, '04:31');
    assert.equal(wetAndIntercept.rustbornToAureliaTime, '04:46');
    assert.equal(wetAndIntercept.crossingWindowSec, 90);
    assert.equal(wetAndIntercept.bellCount, 1);
    assert.ok(Math.abs(wetAndIntercept.technicalSlowdownRatio - CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6);
    assert.equal(wetAndIntercept.beaconExposedGlobally, true);
    assert.equal(wetAndIntercept.stealthRejected, true);
    assert.ok(wetAndIntercept.transportBypassesRejected.includes('dropship_board'));
    assert.ok(wetAndIntercept.transportBypassesRejected.includes('airlift_bearer'));
    assert.ok(wetAndIntercept.transportBypassesRejected.includes('salvager_towrig_pickup'));
    assert.equal(wetAndIntercept.socketBonusesDisabled.campaignSocketBonusesDisabled, true);
    assert.equal(wetAndIntercept.wetEdgeDropRecoveredToDryShelf, true);
    assert.equal(wetAndIntercept.enemyCollectorInterceptedAndRecovered, true);
    assert.equal(wetAndIntercept.enemyExitDefeatTriggered, false);
    assert.equal(wetAndIntercept.handoffs.length, 2);
    assert.equal(wetAndIntercept.handoffs[0].fromCommandId, 'chitin');
    assert.equal(wetAndIntercept.handoffs[0].toCommandId, 'rustborn');
    assert.equal(wetAndIntercept.handoffs[1].fromCommandId, 'rustborn');
    assert.equal(wetAndIntercept.handoffs[1].toCommandId, 'aurelia');

    // 2. Pigeon Bus lighthouse winch route with 9 surviving tractors (138s window)
    const pigeonRoute = rehearseRustborn09CoreRelay({
      survivingTractorsFromM8: 9,
      highGateMethod: 'lighthouse_winch',
    });
    assert.equal(pigeonRoute.passed, true);
    assert.equal(pigeonRoute.crossingWindowSec, 138);
    assert.equal(pigeonRoute.bellCount, 9);
    assert.equal(pigeonRoute.highGateMethod, 'lighthouse_winch');

    // 3. Authored defeat: Collector carries Bell through E2 Collector camp exit
    const enemyExitLoss = rehearseRustborn09CoreRelay({ allowEnemyExitDefeat: true });
    assert.equal(enemyExitLoss.passed, true);
    assert.equal(enemyExitLoss.enemyExitDefeatTriggered, true);
    assert.equal(enemyExitLoss.missionOutcome, 'defeat_enemy_exit');
    assert.equal(enemyExitLoss.departedExitId, 'exit-rustborn-collector-camp');
    assert.equal(enemyExitLoss.coreCount, 1);

    // 4. Deterministic hash & mission matrix check
    const repeat = rehearseRustborn09CoreRelay({
      survivingTractorsFromM8: 1,
      simulateWetEdgeDrop: true,
      simulateEnemyCollectorIntercept: true,
      highGateMethod: 'wrench_rat_booth',
    });
    assert.equal(wetAndIntercept.stateHash, repeat.stateHash);
    assert.equal(RUSTBORN_MISSION_09.carryover.sharedBattleLink, 'chitin-09 -> rustborn-09 -> aurelia-09');
  });

  test('#333 Rustborn chapter progression & exception table across Chapters 1..9', () => {
    const audit = auditRustbornChapterProgression();
    assert.deepEqual(audit.errors, []);
    assert.equal(audit.passed, true);
    assert.equal(audit.chapterSummaries.length, 9);
    assert.equal(audit.chapterSummaries[0].visibleTabs.length, 0);
    assert.equal(audit.chapterSummaries[4].canPackYard, true);
    assert.deepEqual([...audit.chapterSummaries[4].packableFacilities].sort(), ['droidbay', 'factory']);
    assert.equal(audit.chapterSummaries[7].maxYardTier, 4);
    assert.equal(audit.chapterSummaries[8].fieldOnlyCoreObjective, true);
    assert.equal(audit.chapterSummaries[8].canManufactureCore, false);
  });

  test('strict Coil-missing-at-departure continuity & home carry-forward across all 9 missions and 3 visits', () => {
    const customCompleted = verifyRustbornCampaignContinuity({
      streetName: 'NO END',
      survivingTractorsInM8: 4,
      declineVisit3: false,
    });
    assert.equal(customCompleted.passed, true);
    assert.equal(customCompleted.ticketSkipsM2Wait, true);
    assert.equal(customCompleted.portraitSkipsM5ClaimsTent, true);
    assert.equal(customCompleted.resolvedStreetName, 'NO END');
    assert.equal(customCompleted.isCustomStreetName, true);
    assert.equal(customCompleted.coilPresentBeforePostM7Departure, true);
    assert.equal(customCompleted.coilAtPostM7Departure.coilMissingAtDeparture, true);
    assert.equal(customCompleted.coilAtPostM7Departure.coilPresentInGarage, false);
    assert.equal(customCompleted.coilAtPostM7Departure.axleSheetRolledEmpty, true);
    assert.equal(customCompleted.coilAtM8Start.coilMissingAtDeparture, true);
    assert.equal(customCompleted.coilAtM9Start.coilMissingAtDeparture, true);
    assert.equal(customCompleted.survivingTractorsCarriedToM9, 4);
    assert.equal(customCompleted.bellCountCarriedToLastLift, 4);
    assert.equal(customCompleted.crossingWindowSecInM9, 108);

    // Declining Visit 3 MUST STILL enforce Coil-missing-at-departure and preserve Route 04 default!
    const declinedDefault = verifyRustbornCampaignContinuity({
      streetName: 'Route 04',
      survivingTractorsInM8: 1,
      declineVisit3: true,
    });
    assert.equal(declinedDefault.passed, true);
    assert.equal(declinedDefault.resolvedStreetName, 'Route 04');
    assert.equal(declinedDefault.isCustomStreetName, false);
    assert.equal(declinedDefault.coilAtPostM7Departure.coilMissingAtDeparture, true);
    assert.equal(declinedDefault.coilAtM8Start.coilMissingAtDeparture, true);
    assert.equal(declinedDefault.crossingWindowSecInM9, 90);
  });

  test('all referenced audio cues, silent cues, shared battles, props, and commissions exist in packaged catalogs', () => {
    const commissionIds = new Set(COMMISSION_CATALOG.map((c) => c.id));
    const propIds = new Set(Object.keys(CAMPAIGN_PROP_SPECS));

    for (const mission of RUSTBORN_MISSIONS) {
      for (const cueId of mission.localProduction.audioCueIds) {
        assert.equal(isKnownPackagedAudioCue(cueId), true, `${mission.missionId}: unknown audio cue "${cueId}"`);
      }
      for (const silent of mission.silentCues) {
        assert.equal(
          isKnownPackagedAudioCue(silent.audioCueId),
          true,
          `${mission.missionId}: unknown silent audio cue "${silent.audioCueId}"`
        );
      }
      for (const item of mission.localProduction.propsAndArt) {
        assert.equal(
          propIds.has(item) || commissionIds.has(item),
          true,
          `${mission.missionId}: unknown prop/commission "${item}"`
        );
      }
    }

    assert.equal(RUSTBORN_SHARED_BATTLES.length, 4);
    for (const sb of RUSTBORN_SHARED_BATTLES) {
      for (const cueId of sb.sharedAudioCueIds) {
        assert.equal(isKnownPackagedAudioCue(cueId), true, `shared battle ${sb.key}: unknown cue "${cueId}"`);
      }
    }

    // Spot-check isolated prior history injection without profile mutation
    const injectedM5 = rehearseAuthoredMission(RUSTBORN_MISSION_05, {
      routeId: 'history-injected-portrait',
      routeKind: 'standard',
      historyFlags: { 'rustborn.stationary_tax_rate': true },
    });
    assert.equal(injectedM5.report.outcome, 'victory');
    assert.equal(injectedM5.report.profileIsolation.persistentWrites, 0);
  });
});
