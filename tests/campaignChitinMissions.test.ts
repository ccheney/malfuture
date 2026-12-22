import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { COMMISSION_CATALOG, SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_PROP_SPECS } from '../src/assets/campaign/props.js';
import { CAMPAIGN_AUDIO_CUES, CAMPAIGN_AUDIO_SCENE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP, NAMED_LIBRARY_SCORE_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { ORIGINAL_CORE_ID } from '../src/game/campaign/coreRelay/index.js';
import {
  CHITIN_AUTHORED_MISSIONS,
  CHITIN_HOME_ID,
  CHITIN_PRIVATE_MEMORIES,
  auditChitinMissionPrivateMemoryNonLeak,
  getChitinAuthoredMission,
  openLittleThingsHome,
  rehearseChitin01BitterPatch,
  rehearseChitin02Supper,
  rehearseChitin03MilkTeeth,
  rehearseChitin04FortyHooks,
  rehearseChitin05BodyForJourney,
  rehearseChitin06WeightOfShip,
  rehearseChitin07HoleInChoir,
  rehearseChitin08WhatMouthIsFor,
  rehearseChitin09LengthOfBreath,
  verifyAllChitinMissions,
  verifyChitinChapterProgression,
} from '../src/game/campaign/content/chitin/index.js';
import { createFreshCampaignProfileStore, recordMissionVictory } from '../src/game/campaign/profiles.js';
import { SURVEY_GRID_COORDS, type CampaignMissionId } from '../src/game/campaign/types.js';

const EXPECTED_FOOTPRINTS: Readonly<Record<string, readonly [number, number]>> = {
  'chitin-01': [65, 65],
  'chitin-02': [90, 85],
  'chitin-03': [115, 110],
  'chitin-04': [115, 105],
  'chitin-05': [125, 125],
  'chitin-06': [135, 115],
  'chitin-07': [145, 120],
  'chitin-08': [175, 160],
  'chitin-09': [160, 75],
};

function isKnownPackagedAudioCue(cueId: string): boolean {
  if (CAMPAIGN_AUDIO_CUES.some((c) => c.cueId === cueId)) return true;
  if (CAMPAIGN_SFX_CATALOG_MAP.has(cueId)) return true;
  if (VOICE_LINE_BY_ID.has(cueId)) return true;
  if (cueId.startsWith('music:') && NAMED_LIBRARY_SCORE_MAP.has(cueId.slice('music:'.length))) return true;
  if (cueId.startsWith('comm:score:') && CAMPAIGN_SCORE_TRACK_MAP.has(cueId.slice('comm:score:'.length))) return true;
  return false;
}

describe('Chitin Covenant Campaign Missions 01–09 (#374–#382)', () => {
  test('full 9-mission verification matrix: footprints, 25-cell maps, determinism, branches, no-errand, loss+retry, gentle/hard, silent, and privacy', () => {
    assert.equal(CHITIN_HOME_ID, 'chitin-home');
    assert.equal(CHITIN_AUTHORED_MISSIONS.length, 9);

    const report = verifyAllChitinMissions();
    assert.equal(report.ok, true, `Chitin verification failed:\n${report.errors.join('\n')}`);
    assert.equal(report.missionCount, 9);
    assert.equal(report.progressionAudit.ok, true);

    for (let i = 0; i < 9; i++) {
      const authored = CHITIN_AUTHORED_MISSIONS[i];
      const summary = report.summaries[i];
      const privacy = report.privacyAudits[i];
      const expectedId = `chitin-0${i + 1}` as CampaignMissionId;
      const catalogMission = getCampaignMission(expectedId);
      assert.ok(catalogMission, `Expected catalog entry for ${expectedId}`);
      assert.equal(authored.missionId, expectedId);
      assert.equal(authored.issueNumber, 374 + i);
      assert.equal(getChitinAuthoredMission(expectedId), authored);

      // Footprint & 25-cell survey match
      const [expW, expH] = EXPECTED_FOOTPRINTS[expectedId];
      assert.equal(catalogMission.map.footprint.widthTiles, expW);
      assert.equal(catalogMission.map.footprint.heightTiles, expH);
      assert.equal(summary.mapValid, true, `${expectedId} map invalid`);
      assert.equal(summary.footprintMatchesSheet, true);
      assert.equal(summary.all25CellsMapped, true);
      assert.equal(Object.keys(catalogMission.map.grid).length, SURVEY_GRID_COORDS.length);

      // Reproducible state hash, zero errors, zero future-plan leaks, zero persistent profile writes
      assert.equal(summary.deterministicHashMatch, true);
      assert.deepEqual(summary.errors, []);
      assert.equal(summary.standardWin.report.outcome, 'victory');
      assert.equal(summary.noErrandRun.report.outcome, 'victory');
      assert.equal(summary.noErrandRun.report.rewards.granted.length, 0);
      assert.equal(summary.lossAndRetryRun.report.outcome, 'victory');
      assert.ok(summary.lossAndRetryRun.report.checkpoints.retryCount >= 1);
      assert.equal(summary.lossAndRetryRun.report.rewards.doublePayoutViolations, 0);
      assert.equal(summary.gentleRun.difficulty, 'gentle');
      assert.equal(summary.hardRun.difficulty, 'hard');
      assert.equal(summary.silentRun.silentGaps.length, 0);
      assert.ok(summary.silentRun.silentCuesAudited >= 3);
      assert.ok(summary.branchRuns.length >= 2);

      // Strict Chitin private-memory non-leak compliance
      assert.equal(privacy.ok, true, `${expectedId} leaked private tokens: ${privacy.leakedTokens.join(', ')}`);
      assert.equal(privacy.protectedMemoriesChecked, CHITIN_PRIVATE_MEMORIES.length);
    }
  });

  test('all 9 Chitin missions reference ONLY already-packaged audio, voice, prop, and commission catalog IDs', () => {
    const commissionIds = new Set(COMMISSION_CATALOG.map((c) => c.id));
    const propIds = new Set(Object.keys(CAMPAIGN_PROP_SPECS));

    for (const authored of CHITIN_AUTHORED_MISSIONS) {
      assert.ok(CAMPAIGN_AUDIO_SCENE_MAP.has(authored.missionId), `Missing audio scene for ${authored.missionId}`);
      const audit = SHEET_ASSET_AUDITS.find((a) => a.sheetId === authored.missionId);
      assert.ok(audit, `Missing sheet asset audit for ${authored.missionId}`);

      const validArtIds = new Set<string>([...audit.onHandIds, ...commissionIds, ...propIds]);
      for (const artId of authored.localProduction.propsAndArt) {
        assert.ok(validArtIds.has(artId), `${authored.missionId} references unpackaged art/prop id "${artId}"`);
      }
      for (const cid of audit.commissionIds) {
        assert.ok(
          authored.localProduction.propsAndArt.includes(cid),
          `${authored.missionId} missing required sheet commission "${cid}"`
        );
      }

      for (const cueId of authored.localProduction.audioCueIds) {
        assert.ok(isKnownPackagedAudioCue(cueId), `${authored.missionId} references unpackaged audio cue "${cueId}"`);
      }
      for (const silentCue of authored.silentCues) {
        assert.ok(
          isKnownPackagedAudioCue(silentCue.audioCueId),
          `${authored.missionId} silent cue "${silentCue.id}" uses unpackaged audio "${silentCue.audioCueId}"`
        );
      }
    }
  });

  test('#333 Chitin chapter progression & exception table (Ch 1 zero tabs, Ch 5 Mantis morph only, Ch 8 Crusher morphs + T4, Ch 9 field-only Core)', () => {
    const prog = verifyChitinChapterProgression();
    assert.equal(prog.ok, true, prog.errors.join('\n'));
    assert.deepEqual([...prog.verifiedChapters], [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('#374 M1 The bitter patch: first hurt + crystal heal, fox moss vs attack, separated 5-at-home survivor, and M8 carryover', () => {
    const moss = rehearseChitin01BitterPatch({ foxAction: 'lead_over_moss' });
    assert.equal(moss.victory, true);
    assert.equal(moss.firstHurtNonLethal, true);
    assert.equal(moss.sympatheticDoubleImageShown, true);
    assert.equal(moss.foldedLegPortraitClueShown, true);
    assert.equal(moss.healedOnLivingCrystal, true);
    assert.equal(moss.crackShortcutOpened, true);
    assert.equal(moss.m8FoxCarryover, 'six_foot_whistle');
    assert.equal(moss.tikNameChosen, 'Tik');

    const attack = rehearseChitin01BitterPatch({ foxAction: 'attack_fox' });
    assert.equal(attack.crackShortcutOpened, false);
    assert.equal(attack.jointedLegsRevealed, true);
    assert.equal(attack.m8FoxCarryover, 'four_foot_with_two_stalkers');

    const solo = rehearseChitin01BitterPatch({ foxAction: 'skip_fox', leaveFiveAtHome: true });
    assert.equal(solo.victory, true);
    assert.equal(solo.separatedFiveAtHomeValid, true);
    assert.equal(solo.survivingOriginalStalkersAtSpring, 1);
    assert.equal(solo.m8FoxCarryover, 'practice_whistle_tent');
  });

  test('#375 M2 Supper: Grazer recall, mistaken grazing recovery, turnstile tune vs loose tooth, Visit 1 blue moon carryover, and 40 hooks', () => {
    // Wire Home Visit 1 ("An egg in the wall") blue moon choice into M2 Supper shore light!
    let store = createFreshCampaignProfileStore('2026-12-01T06:00:00.000Z');
    store = recordMissionVictory(store, {
      missionId: 'chitin-01',
      difficulty: 'standard',
      durationSec: 540,
      timestampIso: '2026-12-01T06:12:00.000Z',
    }).store;
    const home = openLittleThingsHome(store, 'chitin-visit-1');
    home.startEggInWall();
    home.moveOldMantisUnderBluePump();
    home.passGiftThroughTinCup('button');
    home.passGiftThroughTinCup('spoon');
    home.chooseMechanicalMoonFate('keep-mechanical-moon');
    const committed = home.commitActiveVisit(store, '2026-12-01T06:20:00.000Z');
    const moonKept = committed.profile.localStoryFlags['chitin.mechanical_moon_kept'] === true;
    assert.equal(moonKept, true);

    const tuneRun = rehearseChitin02Supper({
      homeMechanicalMoonKept: moonKept,
      grazeLastNurseryPatchByMistake: true,
      turnstileMode: 'full_six_tooth_tune',
    });
    assert.equal(tuneRun.victory, true);
    assert.equal(tuneRun.shoreBlueLitFromHomeVisit1, true);
    assert.equal(tuneRun.mistakenlyGrazedFieldRestored, true);
    assert.equal(tuneRun.spoonMemoryPictureEarned, true);
    assert.equal(tuneRun.fortyHooksRevealedOnSkyTurn, true);

    const earlyRelease = rehearseChitin02Supper({
      turnstileMode: 'early_loose_tooth_release',
      divertHungryFamilyToEmptyKitchen: false,
    });
    assert.equal(earlyRelease.victory, true);
    assert.equal(earlyRelease.spoonMemoryPictureEarned, false);
    assert.equal(earlyRelease.nurseryCracks, 1);
    assert.equal(earlyRelease.nurserySurvived, true);
  });

  test('#376 M3 Milk teeth: Vitrix Basin shared battle with aurelia-03, stripped shortcut fallback, Reed wet stone vs mold, and white fourth bed', () => {
    const rescued = rehearseChitin03MilkTeeth({ reedAction: 'stop_on_wet_stone', shortcutStripped: false });
    assert.equal(rescued.victory, true);
    assert.equal(rescued.hardenedCuticleUnlockedInCh3, true);
    assert.equal(rescued.livingClutchesSaved, 3);
    assert.equal(rescued.fourthBedRemainsWhiteAlreadyLost, true);
    assert.equal(rescued.zeroMusicUnderTikBite, true);
    assert.equal(rescued.enemyHarvesterDisabledByScales, true);
    assert.equal(rescued.milkToothPaintTrackedForM6, true);
    assert.equal(rescued.sharedBattleKey, 'vitrix-basin');

    const stripped = rehearseChitin03MilkTeeth({ reedAction: 'smelt_for_mold', shortcutStripped: true });
    assert.equal(stripped.victory, true);
    assert.equal(stripped.strippedShortcutUsedStoneRoad, true);
    assert.equal(stripped.livingClutchesSaved, 2);
    assert.equal(stripped.reedStampOutcome, 'mold_print_only');
    assert.equal(stripped.milkToothPaintTrackedForM6, false);
  });

  test('#377 M4 Forty hooks: any vent order, stolen motor & rubble lower panel recovery, and two cinema cartridge orders', () => {
    const orderA = rehearseChitin04FortyHooks({
      ventOrder: ['south', 'west', 'east'],
      cinemaOrder: ['wool_coat', 'expensive_fruit', 'open_lift'],
    });
    assert.equal(orderA.victory, true);
    assert.equal(orderA.compoundEyeAndWeaverMiteUnlockedInCh4, true);
    assert.equal(orderA.audienceOutcome, 'unanimous_applause_clears_staff_gate');

    const orderB = rehearseChitin04FortyHooks({
      ventOrder: ['east', 'west', 'south'],
      cinemaOrder: ['open_lift', 'expensive_fruit', 'wool_coat'],
      recoverStolenEastMotor: true,
      useCollapsedLowerPanel: true,
    });
    assert.equal(orderB.victory, true);
    assert.equal(orderB.audienceOutcome, 'split_verdict_opens_old_union_lift');
    assert.equal(orderB.eastMotorRecoveredFromE1, true);
    assert.equal(orderB.rubbleLowerPanelUsed, true);
  });

  test('#378 M5 A body for the journey: three #339 dynamic molts, 2 surviving beds, bent-antenna morph, hidden Crusher morph, and curled foot', () => {
    const sym = rehearseChitin05BodyForJourney({
      doctrine: 'chitin_symbiosis',
      loseEastBed: false,
      saltTrainMode: 'moths_slow_sampling_glass',
    });
    assert.equal(sym.victory, true);
    assert.equal(sym.mantisToPurgeUnlockedInCh5, true);
    assert.equal(sym.crusherMorphsStillHiddenInCh5, true);
    assert.equal(sym.calcifiedChitinWeaveUnlocked, true);
    assert.equal(sym.roadChangesAppliedCount, 3);
    assert.equal(sym.caughtHarvesterShuntedSafely, true);
    assert.equal(sym.bentAntennaRetainedAfterMorph, true);
    assert.equal(sym.curledFootPreservedForLaterScenes, true);

    const swarmEastLost = rehearseChitin05BodyForJourney({
      doctrine: 'chitin_brood_swarm',
      loseEastBed: true,
      saltTrainMode: 'moths_kept_in_shade_home',
    });
    assert.equal(swarmEastLost.victory, true);
    assert.equal(swarmEastLost.survivingBeds, 2);
    assert.equal(swarmEastLost.eastBedLostSurvivable, true);
  });

  test('#379 M6 The weight of a ship: Slag Delta shared ironbloom-06 whistles, longest route without paint/auction, barrow/shutter, and blue square', () => {
    const longest = rehearseChitin06WeightOfShip({ m3MilkToothPaint: false, barrowChoice: 'skipped' });
    assert.equal(longest.victory, true);
    assert.equal(longest.ambushCystAndMandiblesUnlockedInCh6, true);
    assert.equal(longest.synchronizedWhistleCueId, 'comm:sfx:quarry-whistle-dual-mic');
    assert.equal(longest.longestRouteWithoutPaintOrAuctionVerified, true);
    assert.equal(longest.blueChannelFloodedAt90s, true);
    assert.equal(longest.centralCrossingLostAt180s, true);
    assert.equal(longest.wardsEvacuatedToE5Limestone, 3);
    assert.equal(longest.e3SaltShelfRejectedAsFalseHighGround, true);
    assert.equal(longest.tackVisibleOnNorthBlock, true);
    assert.equal(longest.tikBlueSquareTracedByNorthArm, true);
    assert.equal(longest.sharedBattleKey, 'slag-delta');

    const shutter = rehearseChitin06WeightOfShip({ m3MilkToothPaint: true, barrowChoice: 'returned_d2_shutter' });
    const barrow = rehearseChitin06WeightOfShip({ m3MilkToothPaint: true, barrowChoice: 'kept_fast_clutch' });
    assert.equal(shutter.barrowChoice, 'returned_d2_shutter');
    assert.equal(barrow.barrowChoice, 'kept_fast_clutch');
  });

  test('#380 M7 A hole in the choir: local stomachs never double-charge shared bank, walking parcel shell warning, overland rescue, and non-muted alerts', () => {
    const res = rehearseChitin07HoleInChoir({
      lastDeliveryBank: 'east',
      rootWestOffIdeal: true,
      deliverWalkingParcel: true,
      runOverlandBypassRescue: true,
    });
    assert.equal(res.victory, true);
    assert.equal(res.matriarchAndAirliftUnlockedInCh7, true);
    assert.equal(res.offIdealPlacementSupported, true);
    assert.equal(res.westNestRootedCoord, 'B4');
    assert.equal(res.longMotherCarrierTargetedBank, 'east');
    assert.equal(res.sharedBankDoubleCharged, false);
    assert.equal(res.sharedBankCreditsAfterLocalFeed, res.sharedBankCreditsBeforeLocalFeed);
    assert.equal(res.walkingParcelShellWarningActive, true);
    assert.equal(res.longOverlandBypassRescueCompleted, true);
    assert.equal(res.criticalAlertsAudibleInQuietGap, true);
    assert.equal(res.nimAfterwardKeptStrictlyPrivate, true);
  });

  test('#381 M8 What the mouth is for: all 3 M1 fox carryovers, shell recall, outer-only collapse, zero-shot Long Mother admission, and paired marks', () => {
    const mossFox = rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: 'led_over_moss' });
    assert.equal(mossFox.victory, true);
    assert.equal(mossFox.crusherMorphsAndT4UnlockedInCh8, true);
    assert.equal(mossFox.reserveUnlockMechanism, 'six_foot_fox_circuit');
    assert.equal(mossFox.shotsFiredAtLongMother, 0);
    assert.equal(mossFox.outerGalleriesCollapsedOnly, true);
    assert.equal(mossFox.centerCeilingDropBlocked, true);
    assert.equal(mossFox.longMotherWaitedUntilGuardWithdrew, true);
    assert.equal(mossFox.pairedCaveMarksPreserved, true);

    assert.equal(
      rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: 'attacked_and_chased' }).reserveUnlockMechanism,
      'four_foot_fox_plus_two_stalkers'
    );
    assert.equal(
      rehearseChitin08WhatMouthIsFor({ m1FoxOutcome: 'never_met' }).reserveUnlockMechanism,
      'survey_tent_practice_whistle'
    );
  });

  test('#382 M9 The length of a breath: #349 CoreRelaySystem 04:10 -> 04:19 -> 04:31 handoff, full-store cut, regrowth, wet recovery, valve sight/sound, both pipe uses & Coal lift defeat', () => {
    const bridgeRun = rehearseChitin09LengthOfBreath({
      difficulty: 'gentle',
      valveSolveMethod: 'sight_bubble',
      ceramicPipeUse: 'non_conductive_bridge',
      simulateWetGroundDrop: true,
      simulateReceiverStealAndIntercept: true,
    });
    assert.equal(bridgeRun.victory, true);
    assert.equal(bridgeRun.fieldOnlyCoreAndCannotManufacture, true);
    assert.equal(bridgeRun.coreId, ORIGINAL_CORE_ID);
    assert.equal(bridgeRun.coreCountSingleton, 1);
    assert.equal(bridgeRun.receivedFromGlassboneAt0410, true);
    assert.equal(bridgeRun.handedOffToRustbornAt0431, true);
    assert.equal(bridgeRun.handoffLocalTime, '04:31');
    assert.equal(bridgeRun.rustbornReceiverType, 'scout');
    assert.equal(bridgeRun.carrierSpeedReducedTo65Percent, true);
    assert.equal(bridgeRun.fullStoresUsedFeedChuteB5, true);
    assert.equal(bridgeRun.rootRegrowthTestedAndRecleared, true);
    assert.equal(bridgeRun.wetGroundDropRecoveredWithoutInstantLoss, true);
    assert.equal(bridgeRun.enemyCoalLiftIntercepted, true);
    assert.equal(bridgeRun.socketBonusesDisabledDuringCampaign, true);
    assert.equal(bridgeRun.gentleLongerCeramicBridge, true);
    assert.equal(bridgeRun.relayInvariantsOk, true);
    assert.equal(bridgeRun.dieselCutIntoRustborn09Ready, true);

    const homePipesHard = rehearseChitin09LengthOfBreath({
      difficulty: 'hard',
      valveSolveMethod: 'sound_cough_valve',
      ceramicPipeUse: 'home_water_mains',
    });
    assert.equal(homePipesHard.victory, true);
    assert.equal(homePipesHard.ceramicPipeUse, 'home_water_mains');
    assert.equal(homePipesHard.valveChildrenFreedBy, 'sound_cough_valve');
    assert.equal(homePipesHard.hardRegrowthDuringBridgeCrossing, true);

    const coalLiftLoss = rehearseChitin09LengthOfBreath({ simulateCoalLiftDefeat: true });
    assert.equal(coalLiftLoss.coalLiftDefeatTriggered, true);
    assert.equal(coalLiftLoss.victory, false);
    assert.equal(coalLiftLoss.coreCountSingleton, 1);
  });

  test('private-memory non-leak auditor catches any accidental leak of protected Chitin private tokens', () => {
    const m7 = getChitinAuthoredMission('chitin-07')!;
    assert.equal(auditChitinMissionPrivateMemoryNonLeak(m7).ok, true);
    const leaked = auditChitinMissionPrivateMemoryNonLeak(m7, ['Revealing what Nim did afterward to the chorus']);
    assert.equal(leaked.ok, false);
    assert.ok(leaked.leakedTokens.some((t) => t.startsWith('priv:tik-nim-afterward:')));
  });
});
