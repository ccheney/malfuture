import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { COMMISSION_CATALOG, SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_AUDIO_SCENE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP, NAMED_LIBRARY_SCORE_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  CHITIN_PRIVATE_MEMORIES,
  LITTLE_THINGS_ART_MANIFEST,
  MINERS_SEA_ENVELOPE_TEXT,
  buildLittleThingsRehearsalRequest,
  loadLittleThingsMap,
  openLittleThingsHome,
  readChitinHomeRestorationStatus,
  resolveLittleThingsStage,
} from '../src/game/campaign/content/chitin/home.js';
import {
  DEAD_LETTER_OFFICE_ART_HOOKS,
  GLASSBONE_CANDIDATE_STAIRCASES,
  buildDeadLetterOfficeRehearsalRequest,
  evaluateProjectedStreetWalk,
  listGlassboneHomeFavorSummary,
  loadDeadLetterOfficeMap,
  openGlassboneDeadLetterOffice,
  resolveDeadLetterOfficeStage,
} from '../src/game/campaign/content/glassbone/home.js';
import { readCommandHomeFavorLedger, type CampaignHomeCommitResult } from '../src/game/campaign/homes/index.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import { runCampaignRehearsal } from '../src/game/campaign/rehearsal/runner.js';
import type { CampaignRehearsalRequest } from '../src/game/campaign/rehearsal/types.js';
import {
  SURVEY_GRID_COORDS,
  makeMissionId,
  type CampaignCommandId,
  type CampaignMissionIndex,
} from '../src/game/campaign/types.js';

function finishMissionsThrough(
  initial: CampaignProfileStore,
  commandId: CampaignCommandId,
  startIdx: CampaignMissionIndex,
  endIdx: CampaignMissionIndex
): CampaignProfileStore {
  let current = initial;
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const mIdx = idx as CampaignMissionIndex;
    current = recordMissionVictory(current, {
      missionId: makeMissionId(commandId, mIdx),
      difficulty: 'standard',
      durationSec: 290 + mIdx * 17,
      timestampIso: `2026-11-01T0${mIdx}:15:00.000Z`,
    }).store;
  }
  return current;
}

function finishEndingFor(store: CampaignProfileStore, commandId: CampaignCommandId): CampaignProfileStore {
  return recordLastFreightCard(store, {
    commandId,
    optionId: CAMPAIGN_CATALOG.ending.roadChoices[commandId].options[0].id,
    timestampIso: '2026-11-01T23:00:00.000Z',
  }).store;
}

function assertCleanIsolatedRehearsals(
  requests: readonly CampaignRehearsalRequest[],
  readOnlyStore: CampaignProfileStore
): void {
  for (const req of requests) {
    const report = runCampaignRehearsal(req, { readOnlyProfileStore: readOnlyStore });
    assert.equal(report.diagnostics.hasErrors, false, `${req.id} errors: ${JSON.stringify(report.diagnostics.items)}`);
    assert.equal(report.mapValidation.valid, true);
    assert.equal(report.profileIsolation.persistentWrites, 0);
  }
}

function assertArchiveReplayPreservesRecord(
  archiveCommit: CampaignHomeCommitResult,
  standingBefore: CampaignCommandProfileRecord
): void {
  assert.equal(archiveCommit.wasArchiveReplay, true);
  assert.deepEqual(archiveCommit.newlyPaidRewardIds, []);
  assert.deepEqual(archiveCommit.committedEffects, []);
  assert.equal(archiveCommit.visitRecord?.state, 'declined');
  assert.equal(archiveCommit.visitRecord?.archiveEndingHeard, true);
  assert.deepEqual(archiveCommit.profile.completedMissionIds, standingBefore.completedMissionIds);
  assert.deepEqual(archiveCommit.profile.earnedPlans, standingBefore.earnedPlans);
  assert.deepEqual(archiveCommit.profile.localStoryFlags, standingBefore.localStoryFlags);
  assert.deepEqual(archiveCommit.profile.paidSideJobRewardIds, standingBefore.paidSideJobRewardIds);
  assert.deepEqual(archiveCommit.profile.lastFreightCard, standingBefore.lastFreightCard);
}

test('Glassbone & Chitin home art hooks, commissions, and packaged audio cues align with #326/#346/#347/#348 catalogs', () => {
  const commissionIds = new Set(COMMISSION_CATALOG.map((c) => c.id));
  const gbAudit = SHEET_ASSET_AUDITS.find((s) => s.sheetId === 'glassbone-home');
  const chAudit = SHEET_ASSET_AUDITS.find((s) => s.sheetId === 'chitin-home');
  assert.ok(gbAudit && chAudit, 'Expected glassbone-home and chitin-home asset audits');

  // Glassbone art hooks & audio cues
  assert.deepEqual([...DEAD_LETTER_OFFICE_ART_HOOKS.onHandProps], [...gbAudit.onHandIds]);
  assert.deepEqual([...DEAD_LETTER_OFFICE_ART_HOOKS.commissions], [...gbAudit.commissionIds]);
  for (const cid of DEAD_LETTER_OFFICE_ART_HOOKS.commissions) {
    assert.ok(commissionIds.has(cid), `Unknown Glassbone commission id "${cid}"`);
  }

  const hotPress = CAMPAIGN_SFX_CATALOG_MAP.get(DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressCueId);
  assert.ok(hotPress, 'Expected packaged hot-press SFX cue');
  assert.ok(hotPress.visibleEquivalent?.kind === 'steam_plume');
  assert.ok(hotPress.variants.some((v) => v.variantId === DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressDryVariantId));
  assert.ok(hotPress.variants.some((v) => v.variantId === DEAD_LETTER_OFFICE_ART_HOOKS.audio.hotPressWetVariantId));
  assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(DEAD_LETTER_OFFICE_ART_HOOKS.audio.chimeCueId));
  assert.ok(VOICE_LINE_BY_ID.has(DEAD_LETTER_OFFICE_ART_HOOKS.audio.missedVisit1VoiceLineId));
  assert.ok(NAMED_LIBRARY_SCORE_MAP.has('azure-overpass'));
  assert.ok(NAMED_LIBRARY_SCORE_MAP.has('glassbone-resonance'));
  assert.ok(CAMPAIGN_SCORE_TRACK_MAP.has('glassbone-piano-lesson'));
  assert.ok(CAMPAIGN_AUDIO_SCENE_MAP.has('glassbone-home'));

  // Chitin art hooks & audio cues
  assert.equal(LITTLE_THINGS_ART_MANIFEST.elderLegRemainsInanimate, true);
  assert.deepEqual([...LITTLE_THINGS_ART_MANIFEST.onHandMaterials], [...chAudit.onHandIds]);
  assert.deepEqual([...LITTLE_THINGS_ART_MANIFEST.commissions], [...chAudit.commissionIds]);
  for (const cid of LITTLE_THINGS_ART_MANIFEST.commissions) {
    assert.ok(commissionIds.has(cid), `Unknown Chitin commission id "${cid}"`);
  }

  const spoonCup = CAMPAIGN_SFX_CATALOG_MAP.get(LITTLE_THINGS_ART_MANIFEST.cues.spoonCupSfxId);
  assert.ok(spoonCup, 'Expected packaged spoon-against-empty-cup SFX cue');
  assert.equal(spoonCup.visibleEquivalent?.kind, 'cup_ring_ripple');
  assert.ok(CAMPAIGN_SFX_CATALOG_MAP.has(LITTLE_THINGS_ART_MANIFEST.cues.departureChimeId));
  assert.ok(CAMPAIGN_SCORE_TRACK_MAP.has('chitin-sea-song-spoons'));
  assert.ok(NAMED_LIBRARY_SCORE_MAP.has('spore-canopy'));
  assert.ok(VOICE_LINE_BY_ID.has(LITTLE_THINGS_ART_MANIFEST.cues.tikSingularVoiceId));
  assert.ok(VOICE_LINE_BY_ID.has(LITTLE_THINGS_ART_MANIFEST.cues.tikSpoonBarkId));
  assert.ok(VOICE_LINE_BY_ID.has(LITTLE_THINGS_ART_MANIFEST.cues.longMotherVoiceId));
  assert.ok(CAMPAIGN_AUDIO_SCENE_MAP.has('chitin-home'));
});

test('25-cell authored maps and #335 isolated rehearsals pass cleanly for all Glassbone and Chitin home stages', () => {
  for (const stage of ['after_m1', 'after_m4', 'after_m7', 'after_ending'] as const) {
    const gb = loadDeadLetterOfficeMap(stage);
    assert.equal(gb.validation.valid, true, `Glassbone ${stage} invalid: ${JSON.stringify(gb.validation.issues)}`);
    assert.equal(gb.map.campaign.playBounds.widthTiles, 40);
    assert.equal(gb.map.campaign.playBounds.heightTiles, 65);
    assert.equal(gb.map.campaign.namedLocations.length, SURVEY_GRID_COORDS.length);

    const ch = loadLittleThingsMap(stage);
    assert.equal(ch.validation.valid, true, `Chitin ${stage} invalid: ${JSON.stringify(ch.validation.issues)}`);
    assert.equal(ch.map.campaign.playBounds.widthTiles, 55);
    assert.equal(ch.map.campaign.playBounds.heightTiles, 55);
    assert.equal(ch.map.campaign.namedLocations.length, SURVEY_GRID_COORDS.length);
    // Floor slopes strictly north (Row 1) -> south (Row 5) toward where the toes used to be
    assert.ok(ch.map.campaign.cells.C1.elevation > ch.map.campaign.cells.C3.elevation);
    assert.ok(ch.map.campaign.cells.C3.elevation > ch.map.campaign.cells.C5.elevation);
    assert.equal(ch.map.campaign.cells.E3.infantryOnly, true);
  }

  const readOnlyStore = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  const beforeJson = JSON.stringify(readOnlyStore);

  assertCleanIsolatedRehearsals(
    [
      buildDeadLetterOfficeRehearsalRequest('glassbone-visit-1', { silentMode: true }),
      buildDeadLetterOfficeRehearsalRequest('glassbone-visit-2', { silentMode: true }),
      buildDeadLetterOfficeRehearsalRequest('glassbone-visit-3', { silentMode: true }),
      buildLittleThingsRehearsalRequest('chitin-visit-1'),
      buildLittleThingsRehearsalRequest('chitin-visit-2'),
      buildLittleThingsRehearsalRequest('chitin-visit-3'),
    ],
    readOnlyStore
  );

  assert.equal(JSON.stringify(readOnlyStore), beforeJson, 'Isolated rehearsals must never mutate profile store');
});

test('#352 Glassbone home: silent route preserves picture, staircase check, both street reconstructions, changing stages, and post-ending state', () => {
  let store = createFreshCampaignProfileStore('2026-11-02T06:00:00.000Z');

  // === After M1: Visit 1 ("Do not bend") on silent route ===
  store = finishMissionsThrough(store, 'glassbone', 1, 1);
  const home1 = openGlassboneDeadLetterOffice(store, 'glassbone-visit-1', { silentMode: true });
  assert.equal(home1.isSilentMode(), true);
  assert.equal(home1.stage.stageId, 'after_m1');
  assert.equal(home1.stage.pellChairPosition, 'by_stop');
  assert.equal(home1.stage.officeEmptySeatOccupied, false);

  // Hot press dry -> wet shirt -> dry room tone transitions emit caption + visual equivalents
  assert.equal(home1.getHotPressState(), 'press_state_dry_standby');
  const wetCue = home1.triggerHotPressWetShirt();
  assert.equal(wetCue.variantId, 'press_state_wet_shirt_steam');
  assert.equal(wetCue.silentPlaySufficient, true);
  home1.returnHotPressToDry();
  assert.equal(home1.getHotPressState(), 'press_state_dry_standby');

  home1.startDoNotBend();
  home1.stillAerialWithSpareBike('aerial_1');
  home1.crossMastAerial('aerial_1');
  home1.waitOutAerialInFittingBay('aerial_2');
  home1.crossMastAerial('aerial_2');
  home1.stillAerialWithSpareBike('aerial_3');
  home1.crossMastAerial('aerial_3');
  home1.visitGirlWithWoodenHand();
  const v1Done = home1.lowerEarModelOnRibbon();

  assert.equal(v1Done.routeTaken, 'fallen_mast');
  assert.equal(v1Done.paperCreased, false);
  assert.equal(v1Done.triangularCreaseCount, 0);
  assert.equal(v1Done.earModelLoweredOnRibbon, true);
  assert.equal(v1Done.childrenCanHearThroughWall, true);
  assert.equal(v1Done.chromeOpticsRevealed, true);
  assert.equal(v1Done.bottletopShapesForRill, true);

  const commit1 = home1.commitActiveAssignment(store, '2026-11-02T07:00:00.000Z');
  assert.equal(commit1.committed, true);
  store = commit1.store;
  const depart1 = home1.declineAndDepart(store, '2026-11-02T07:05:00.000Z');
  assert.equal(depart1.declinedVisitId, null);
  assert.equal(depart1.nextMissionPlan?.missionId, 'glassbone-02');
  assert.equal(depart1.nextMissionPlan?.resourceLeakAudit.ok, true);
  assert.ok(depart1.nextMissionPlan?.letters.some((l) => l.title.includes('Chrome Optics')));

  // === After M4: Visit 2 ("Care of the bearer") ===
  store = finishMissionsThrough(store, 'glassbone', 2, 4);
  const home2 = openGlassboneDeadLetterOffice(store, 'glassbone-visit-2', { silentMode: true });
  assert.equal(home2.stage.stageId, 'after_m4');
  assert.equal(home2.stage.mailStackHeight, 4);
  assert.equal(home2.stage.pellChairPosition, 'by_stop');
  assert.equal(GLASSBONE_CANDIDATE_STAIRCASES.filter((s) => s.movedOldPlaque).length, 3);

  home2.startCareOfBearer();
  // Wrong door -> collector chalks Skimmer -> hot drain -> slips in starch -> tow free on clothesline
  const chalked = home2.inspectStairPlaque('stair_west');
  assert.equal(chalked.wrongDoorNoiseTriggered, true);
  assert.equal(chalked.droidChalkedByCollector, true);
  const slipped = home2.washChalkInHotDrain();
  assert.equal(slipped.collectorSlippedInStarch, true);
  const towed = home2.resolveStarchCollector('tow_clothesline');
  assert.equal(towed.staircaseDebtorFactLearned, true);

  // Mast lookout spots all apartment window clues and matches true canal staircase
  home2.spotWindowFromMast('stair_record');
  home2.spotWindowFromMast('stair_east');
  home2.spotWindowFromMast('stair_canal');
  home2.inspectStairPlaque('stair_canal');
  const v2Done = home2.deliverInterestCheck('stair_canal');

  assert.equal(v2Done.trueStaircaseRisen, true);
  assert.equal(v2Done.checkPlacedInLargestShoe, true);
  assert.equal(v2Done.blackoutImprintTaken, true);
  assert.equal(v2Done.pellRecognizedPlayerName, true);
  assert.equal(v2Done.lastStorageBoxKeptClosed, true);
  assert.equal(v2Done.capsuleRowLampPaid, true);

  const commit2 = home2.commitActiveAssignment(store, '2026-11-02T09:00:00.000Z');
  assert.equal(commit2.committed, true);
  store = commit2.store;
  const depart2 = home2.declineAndDepart(store, '2026-11-02T09:05:00.000Z');
  assert.equal(depart2.nextMissionPlan?.missionId, 'glassbone-05');
  assert.ok(depart2.nextMissionPlan?.favoredRoutes.some((r) => r.routeId === 'glassbone-05:south-capsule-lamp'));

  // After M5 Pell moves her chair up to the end of the platform
  store = finishMissionsThrough(store, 'glassbone', 5, 5);
  assert.equal(resolveDeadLetterOfficeStage(store.commands.glassbone).pellChairPosition, 'platform_end');

  // === After M7: Visit 3 ("Three minutes of street") — test bad run + BOTH working reconstructions ===
  store = finishMissionsThrough(store, 'glassbone', 6, 7);
  const home3 = openGlassboneDeadLetterOffice(store, 'glassbone-visit-3', { silentMode: true });
  assert.equal(home3.stage.stageId, 'after_m7');
  assert.equal(home3.stage.pellChairPosition, 'platform_end');
  assert.equal(home3.stage.southLaneState, 'blank_apron');
  home3.startThreeMinutesOfStreet();

  // Bad arrangement -> silent comedy, zero score, newspaper spoiled
  const comedyRun = home3.projectStreet(['tied_dog', 'fish_seller', 'tram_stop', 'freight_lift', 'dry_cleaner_awning']);
  assert.equal(comedyRun.working, false);
  assert.equal(comedyRun.scored, false);
  assert.equal(comedyRun.walkDurationSec, 180);
  assert.equal(comedyRun.newspaperUnspoiled, false);
  assert.ok(comedyRun.comedyBeat && comedyRun.comedyBeat.length > 0);

  // Working reconstruction #1: buys fish before tram, puts dog on tram, shelters under awning, reaches lift dry
  const street1 = home3.projectStreet(['fish_seller', 'tram_stop', 'tied_dog', 'dry_cleaner_awning', 'freight_lift']);
  assert.equal(street1.working, true);
  assert.equal(street1.reconstructionKind, 'fish_and_tram');
  assert.equal(street1.newspaperUnspoiled, true);

  // Working reconstruction #2: takes back alley under awning to lift and turns away before entering
  const street2 = home3.projectStreet(['fish_seller', 'back_alley', 'dry_cleaner_awning', 'freight_lift', 'tram_stop']);
  assert.equal(street2.working, true);
  assert.equal(street2.reconstructionKind, 'back_alley_turn');
  assert.equal(street2.newspaperUnspoiled, true);

  // Showing both working streets makes her slip the brown dog into the back alley
  const v3Done = home3.finalizeStreetProjection();
  assert.equal(v3Done.silentComedyCount, 1);
  assert.deepEqual([...v3Done.discoveredReconstructions].sort(), ['back_alley_turn', 'fish_and_tram']);
  assert.equal(v3Done.brownDogSlippedIntoAlley, true);
  assert.equal(v3Done.outdoorScreenState, 'brown_dog_in_rain');

  // Silent-route caption feed covers every visual/caption cue cleanly
  const feed = home3.getCaptionFeed();
  assert.ok(feed.length >= 5);
  assert.ok(feed.every((c) => c.silentPlaySufficient && c.visualEquivalent.length > 0 && c.captionText.length > 0));

  const commit3 = home3.commitActiveAssignment(store, '2026-11-02T11:00:00.000Z');
  assert.equal(commit3.committed, true);
  store = commit3.store;

  // === Post-Ending Revisit ===
  store = finishMissionsThrough(store, 'glassbone', 8, 9);
  store = finishEndingFor(store, 'glassbone');

  const postHome = openGlassboneDeadLetterOffice(store, null, { silentMode: true });
  assert.equal(postHome.session.mode, 'post_fracture_idle');
  assert.equal(postHome.stage.stageId, 'after_ending');
  assert.equal(postHome.stage.pellChairPosition, 'platform_end');
  assert.equal(postHome.stage.officeEmptySeatOccupied, false);
  assert.equal(postHome.stage.southLaneState, 'brown_dog_in_rain');
  assert.equal(postHome.stage.musicCueId, 'comm:score:glassbone-piano-lesson');

  const summary = listGlassboneHomeFavorSummary(store.commands.glassbone);
  assert.deepEqual(summary, {
    picturePreservedUncreased: true,
    chromeOpticsKnown: true,
    staircaseLampLit: true,
    collectorRescued: true,
    brownDogOutdoorScreen: true,
    visitOrder: [1, 2, 3],
  });
});

test('#352 Glassbone home: alternate creased/solitary outcomes, missed favor bark, and post-ending declined archive replay without mutating campaign record', () => {
  // Verify missed Visit 1 emits Pell's missed-visit cue without paying favors
  let missedV1Store = finishMissionsThrough(
    createFreshCampaignProfileStore('2026-11-03T06:00:00.000Z'),
    'glassbone',
    1,
    1
  );
  const skipV1 = openGlassboneDeadLetterOffice(missedV1Store, 'glassbone-visit-1');
  const skipRes = skipV1.declineAndDepart(missedV1Store, '2026-11-03T06:10:00.000Z');
  assert.equal(skipRes.declinedVisitId, 'glassbone-visit-1');
  assert.ok(skipV1.getCaptionFeed().some((c) => c.audioCueId === 'voice:pell:optional-route-bark'));
  assert.equal(readCommandHomeFavorLedger(skipRes.profile).allEffects.length, 0);

  // Alternate route: Visit 1 creased via boardinghouse (and verify unsafe swinging aerial also creases)
  let store = finishMissionsThrough(createFreshCampaignProfileStore('2026-11-03T07:00:00.000Z'), 'glassbone', 1, 1);
  const swingTest = openGlassboneDeadLetterOffice(store, 'glassbone-visit-1');
  swingTest.startDoNotBend();
  assert.equal(swingTest.crossMastAerial('aerial_1', true).paperCreased, true);

  const v1Alt = openGlassboneDeadLetterOffice(store, 'glassbone-visit-1');
  v1Alt.startDoNotBend();
  const creased = v1Alt.takeBoardinghouseShortRoute();
  assert.equal(creased.paperCreased, true);
  assert.equal(creased.triangularCreaseCount, 2);
  v1Alt.visitGirlWithWoodenHand();
  const v1AltDone = v1Alt.lowerEarModelOnRibbon();
  assert.equal(v1AltDone.chromeOpticsRevealed, false);
  assert.equal(v1AltDone.bottletopShapesForRill, true);
  store = v1Alt.commitActiveAssignment(store, '2026-11-03T07:30:00.000Z').store;

  // Decline Visit 2 directly
  store = finishMissionsThrough(store, 'glassbone', 2, 4);
  const v2Decline = openGlassboneDeadLetterOffice(store, 'glassbone-visit-2');
  store = v2Decline.declineAndDepart(store, '2026-11-03T08:30:00.000Z').store;
  assert.equal(store.commands.glassbone.homeVisitRecords['glassbone-visit-2'].state, 'declined');
  assert.equal(store.commands.glassbone.homeVisitRecords['glassbone-visit-2'].archivedFromDecline, true);

  // Visit 3: only show back-alley reconstruction -> solitary back-alley projection
  store = finishMissionsThrough(store, 'glassbone', 5, 7);
  const v3Alt = openGlassboneDeadLetterOffice(store, 'glassbone-visit-3');
  v3Alt.startThreeMinutesOfStreet();
  const onlyAlley = evaluateProjectedStreetWalk([
    'tram_stop',
    'fish_seller',
    'back_alley',
    'dry_cleaner_awning',
    'freight_lift',
  ]);
  assert.equal(onlyAlley.reconstructionKind, 'back_alley_turn');
  v3Alt.projectStreet(onlyAlley.slots);
  const v3Final = v3Alt.finalizeStreetProjection();
  assert.equal(v3Final.brownDogSlippedIntoAlley, false);
  assert.equal(v3Final.outdoorScreenState, 'solitary_back_alley');
  store = v3Alt.commitActiveAssignment(store, '2026-11-03T10:00:00.000Z').store;

  // Finish campaign & Shared Ending, snapshot standing record
  store = finishMissionsThrough(store, 'glassbone', 8, 9);
  store = finishEndingFor(store, 'glassbone');
  const postStage = resolveDeadLetterOfficeStage(store.commands.glassbone);
  assert.equal(postStage.southLaneState, 'solitary_back_alley');

  const standingBefore = store.commands.glassbone;

  // Replay declined Visit 2 from archive AFTER ending (alternate: leave collector sitting in starch) -> must NOT rewrite campaign record!
  const replayV2 = openGlassboneDeadLetterOffice(store, 'glassbone-visit-2', { silentMode: true });
  assert.equal(replayV2.session.mode, 'archive_replay');
  assert.equal(replayV2.session.historicalChapterIndex, 4);
  replayV2.startCareOfBearer();
  replayV2.inspectStairPlaque('stair_west');
  replayV2.washChalkInHotDrain();
  const leftSitting = replayV2.resolveStarchCollector('leave_sitting');
  assert.equal(leftSitting.collectorOutcome, 'left_sitting');
  assert.equal(leftSitting.staircaseDebtorFactLearned, false);
  replayV2.spotWindowFromMast('stair_canal');
  replayV2.deliverInterestCheck('stair_canal');
  const archiveCommit = replayV2.commitActiveAssignment(store, '2026-11-03T12:00:00.000Z');
  assertArchiveReplayPreservesRecord(archiveCommit, standingBefore);
});

test('#353 Chitin home: restores nursery light, delivered taste, family meal, changing stages, and keeps private memories private through the last letter', () => {
  let store = createFreshCampaignProfileStore('2026-11-04T06:00:00.000Z');

  // === After M1: Visit 1 ("An egg in the wall") — restore nursery light ===
  store = finishMissionsThrough(store, 'chitin', 1, 1);
  const home1 = openLittleThingsHome(store, 'chitin-visit-1');
  assert.equal(home1.stage.stageId, 'after_m1');
  assert.equal(home1.stage.elderLegRemainsInanimate, true);
  assert.equal(home1.verifyFloorSlopesToToes(), true);

  // Overhead foot shadow darkens room & triggers outside lanterns without implying shed leg came alive
  const shadow = home1.triggerOverheadFootPass(true);
  assert.equal(shadow.roomDarkened, true);
  assert.equal(shadow.outsideLanternsLit, true);
  assert.equal(shadow.elderLegRemainsInanimate, true);
  assert.equal(home1.setBreathingWallHeight('swelled_high'), 'swelled_high');

  // Last letter strictly unavailable before Fracture
  assert.equal(home1.openFoldedLastLetter('swarm-oracle').readable, false);

  home1.startEggInWall();
  assert.equal(home1.tryOldMantisCrawlWall().allowed, false);
  const uphill = home1.attemptDirectEggPickup();
  assert.equal(uphill.rolledUphillAttempts, 1);
  assert.equal(uphill.eggCoord, 'C3');

  const anchored = home1.moveOldMantisUnderBluePump();
  assert.equal(anchored.oldMantisUnderBluePump, true);
  assert.equal(anchored.eggAnchoredAtWallHole, true);

  home1.crawlYoungMantisThroughHole(3);
  home1.passGiftThroughTinCup('button');
  const spoonTraded = home1.passGiftThroughTinCup('spoon');
  assert.deepEqual([...spoonTraded.returnsReceived], ['picture', 'right_bowled_spoons']);
  assert.equal(spoonTraded.spoonOrientation, 'paired_left_and_right');
  assert.equal(spoonTraded.mechanicalMoonReceived, true);

  const nurseryRestored = home1.chooseMechanicalMoonFate('keep-mechanical-moon');
  assert.equal(nurseryRestored.nurseryLightStatus, 'blue_moon_cradle');
  assert.equal(nurseryRestored.darkSleepComplaintsReceived, true);
  assert.equal(home1.auditPrivateMemoryNonLeak(store.commands.chitin).ok, true);

  store = home1.commitActiveVisit(store, '2026-11-04T07:00:00.000Z').store;
  const depart1 = home1.declineAndDepart(store, '2026-11-04T07:05:00.000Z');
  assert.equal(depart1.nextMissionPlan?.missionId, 'chitin-02');
  assert.ok(depart1.nextMissionPlan?.alternativeScenes.some((s) => s.sceneCue === 'chitin-02:supper-blue-shore-glow'));

  // === After M4: Visit 2 ("Please carry this taste") — silk-wrapped sour brine barrel ===
  store = finishMissionsThrough(store, 'chitin', 2, 4);
  const home2 = openLittleThingsHome(store, 'chitin-visit-2');
  assert.equal(home2.stage.stageId, 'after_m4');
  assert.equal(home2.stage.nurseryLight, 'blue_moon_cradle');
  assert.equal(home2.stage.outsideLanternsLit, true);

  home2.startCarryTaste();
  home2.gatherLaundryTaste('sour');
  home2.gatherLaundryTaste('sweet');
  home2.gatherLaundryTaste('salty');
  home2.wrapTasteWithWeaverMite('sour');
  // Two passing-footstep turns mutate unwrapped sweet & salty while silk keeps sour crisp!
  home2.advanceFootstepTurn();
  const afterTwoSteps = home2.advanceFootstepTurn();
  assert.equal(afterTwoSteps.tastes.sour.state, 'fresh');
  assert.equal(afterTwoSteps.tastes.sweet.state, 'forgotten');

  const delivered = home2.deliverTastesToCorkPostman();
  assert.equal(delivered.resolvedAddress, 'north_mine_brine_barrel');
  assert.equal(delivered.replyArtifact, 'lift_operator_sketch');
  assert.equal(delivered.cinemaCoatBrineMatch, true);
  assert.equal(delivered.danceFloorScheduled, true);
  assert.equal(delivered.envelopeBackText, MINERS_SEA_ENVELOPE_TEXT);
  assert.equal(home2.auditPrivateMemoryNonLeak(store.commands.chitin).ok, true);

  store = home2.commitActiveVisit(store, '2026-11-04T09:00:00.000Z').store;

  // === After M7: Visit 3 ("The unshared meal") — restore family meal & reunite grandmother ===
  store = finishMissionsThrough(store, 'chitin', 5, 7);
  const home3 = openLittleThingsHome(store, 'chitin-visit-3');
  assert.equal(home3.stage.stageId, 'after_m7');
  assert.equal(home3.stage.longMotherNearby, false);
  assert.equal(home3.stage.sharedDreamsActive, false);
  assert.equal(home3.stage.laundryDanceFloorActive, true);

  home3.startUnsharedMeal();
  // Verify authentic pot physics: young root eats neighboring open orange rind; salt moth salts warm pot until door opens
  home3.carryIngredientWithYoungMantis('pot_2', 'orange_rind');
  const rootAteRind = home3.carryIngredientWithYoungMantis('pot_1', 'young_root');
  assert.equal(rootAteRind.pots.pot_2.rindEatenByNeighborRoot, true);
  assert.equal(rootAteRind.pots.pot_2.ingredient, null);

  home3.carryIngredientWithYoungMantis('pot_3', 'salt_moth');
  home3.moveFireWithOldMantis('pot_1');
  assert.equal(home3.getUnsharedMealState().pots.pot_1.saltedByMoth, true);
  home3.openOuterDoor();

  // Red meat in light makes guest fold into living room chair at A3
  home3.carryIngredientWithYoungMantis('pot_2', 'red_meat');
  const inChair = home3.servePotToGuest('pot_2');
  assert.equal(inChair.guestStatus, 'folded_in_chair');

  // Guest starts leaving; closing cold empty pot_4 on the wall-child's spoon-in-tin-cup tap reunites grandmother!
  home3.triggerGuestDepartureAndWallSpoonTap();
  assert.ok(home3.getCaptionLog().some((c) => c.visibleCueKind === 'cup_ring_ripple'));
  const reunited = home3.closeColdPotOnSpoonTap('pot_4');
  assert.equal(reunited.grandmotherIdentityFound, true);
  assert.equal(reunited.doorToDoorJourneyMade, true);
  assert.equal(reunited.guestStatus, 'reunited_grandmother');
  assert.equal(reunited.pots.pot_4.trappedSound, 'comm:sfx:chitin-spoon-empty-cup');

  store = home3.commitActiveVisit(store, '2026-11-04T11:00:00.000Z').store;
  assert.equal(home3.auditPrivateMemoryNonLeak(store.commands.chitin).ok, true);

  // === Post-Ending Revisit & STRICT Private-Memory Non-Leak Through Last Letter ===
  store = finishMissionsThrough(store, 'chitin', 8, 9);
  store = finishEndingFor(store, 'chitin');

  const postHome = openLittleThingsHome(store, null);
  assert.equal(postHome.session.mode, 'post_fracture_idle');
  assert.equal(postHome.stage.stageId, 'after_ending');
  assert.equal(postHome.stage.lastLetterArrived, true);
  assert.equal(postHome.stage.elderLegRemainsInanimate, true);

  // Last letter readable ONLY by swarm-oracle, strictly folded back up and refused to chorus/Long Mother/public line
  for (const blockedReader of ['covenant-chorus', 'long-mother', 'public-line'] as const) {
    const denied = postHome.openFoldedLastLetter(blockedReader);
    assert.equal(denied.readable, false);
    assert.equal(denied.reason, 'FOLDED_PRIVATE');
    assert.equal(denied.foldedBackUp, true);
    assert.equal(denied.sharedWithChorus, false);
  }
  const privateRead = postHome.openFoldedLastLetter('swarm-oracle');
  assert.equal(privateRead.readable, true);
  assert.equal(privateRead.cornerInscription, 'For you');
  assert.equal(privateRead.foldedBackUp, true);
  assert.equal(privateRead.sharedWithChorus, false);
  assert.equal(privateRead.drawings?.length, 2);

  // Attempting to share ANY private memory with the Covenant chorus is strictly refused & folded back up
  for (const mem of CHITIN_PRIVATE_MEMORIES) {
    const refusal = postHome.attemptShareWithChorus(mem.id);
    assert.equal(refusal.shared, false);
    assert.equal(refusal.foldedBackUp, true);
    assert.equal(refusal.leakedToChorus, false);
    assert.equal(refusal.reason, 'PRIVATE_MEMORY_PROTECTED');
  }

  const chorusView = postHome.inspectChorusPublicView();
  assert.equal(chorusView.privateMemoriesExposed, 0);
  const audit = postHome.auditPrivateMemoryNonLeak(store.commands.chitin);
  assert.equal(audit.ok, true, `Private memory leak detected: ${audit.leakedTokens.join(', ')}`);
  assert.equal(audit.protectedMemoryCount, 5);
  assert.deepEqual(audit.leakedTokens, []);

  // Negative proof: auditor actively flags any private last-letter token leaking into public story flags
  const tamperedAudit = postHome.auditPrivateMemoryNonLeak({
    ...store.commands.chitin,
    localStoryFlags: {
      ...store.commands.chitin.localStoryFlags,
      'debug.chorus_leak': 'For you — six legs too many',
    },
  });
  assert.equal(tamperedAudit.ok, false);
  assert.ok(tamperedAudit.leakedTokens.some((t) => t.startsWith('priv:last-letter-for-you:')));

  assert.deepEqual(readChitinHomeRestorationStatus(store.commands.chitin), {
    nurseryLightRestored: true,
    wallStarMapDrilled: false,
    brineTasteDelivered: true,
    familyMealReunited: true,
    twoPartFeastDrawingLeft: false,
    privateMemoriesSealed: true,
  });
});

test('#353 Chitin home: alternate star-map/pond/two-part-drawing outcomes and post-ending declined archive replay isolation', () => {
  let store = finishMissionsThrough(createFreshCampaignProfileStore('2026-11-05T06:00:00.000Z'), 'chitin', 1, 1);

  // Visit 1 alternate: return mechanical moon -> star map + sixth nose-shaped hole
  const v1 = openLittleThingsHome(store, 'chitin-visit-1');
  v1.startEggInWall();
  v1.moveOldMantisUnderBluePump();
  v1.passGiftThroughTinCup('seed');
  v1.passGiftThroughTinCup('button');
  const starMap = v1.chooseMechanicalMoonFate('return-mechanical-moon');
  assert.equal(starMap.nurseryLightStatus, 'nose_star_map');
  assert.equal(starMap.noseShapedSixthHoleDrilled, true);
  store = v1.commitActiveVisit(store, '2026-11-05T07:00:00.000Z').store;

  // Visit 2 alternate: test nearest-match pool (rusty locker token) and forgotten sweet -> sixty-year pretend-sea pond
  store = finishMissionsThrough(store, 'chitin', 2, 4);
  const poolCheck = openLittleThingsHome(store, 'chitin-visit-2');
  poolCheck.startCarryTaste();
  poolCheck.gatherLaundryTaste('sour');
  poolCheck.gatherLaundryTaste('sweet');
  poolCheck.gatherLaundryTaste('salty');
  const poolRes = poolCheck.deliverTastesToCorkPostman();
  assert.equal(poolRes.resolvedAddress, 'the_pool');
  assert.equal(poolRes.replyArtifact, 'rusty_locker_token');

  const v2 = openLittleThingsHome(store, 'chitin-visit-2');
  v2.startCarryTaste();
  v2.gatherLaundryTaste('sour');
  v2.gatherLaundryTaste('sweet');
  v2.gatherLaundryTaste('salty');
  v2.advanceFootstepTurn();
  const pondRes = v2.deliverTastesToCorkPostman();
  assert.equal(pondRes.resolvedAddress, 'pretend_sea_pond');
  assert.equal(pondRes.replyArtifact, 'pickled_apricot_independence');
  store = v2.commitActiveVisit(store, '2026-11-05T09:00:00.000Z').store;

  // Visit 3 declined live -> archived for post-ending replay
  store = finishMissionsThrough(store, 'chitin', 5, 7);
  const v3Declined = openLittleThingsHome(store, 'chitin-visit-3');
  store = v3Declined.declineAndDepart(store, '2026-11-05T10:00:00.000Z').store;
  assert.equal(store.commands.chitin.homeVisitRecords['chitin-visit-3'].state, 'declined');
  assert.equal(store.commands.chitin.homeVisitRecords['chitin-visit-3'].archivedFromDecline, true);

  // Finish campaign & Shared Ending
  store = finishMissionsThrough(store, 'chitin', 8, 9);
  store = finishEndingFor(store, 'chitin');
  assert.equal(resolveLittleThingsStage(store.commands.chitin).nurseryLight, 'nose_star_map');
  const standingBefore = store.commands.chitin;

  // Replay declined Visit 3 from archive after ending (test guest reactions + cold-pot two-part feast drawing)
  const replayV3 = openLittleThingsHome(store, 'chitin-visit-3');
  assert.equal(replayV3.session.mode, 'archive_replay');
  assert.equal(replayV3.session.historicalChapterIndex, 7);
  replayV3.startUnsharedMeal();
  replayV3.carryIngredientWithYoungMantis('pot_1', 'young_root');
  assert.equal(replayV3.servePotToGuest('pot_1').guestStatus, 'dug_dish_cave');
  replayV3.carryIngredientWithYoungMantis('pot_3', 'orange_rind');
  assert.equal(replayV3.servePotToGuest('pot_3').guestStatus, 'whistling_to_bed');
  const coldPot = replayV3.letGuestLeaveWithoutRecognition();
  assert.equal(coldPot.twoPartFeastDrawingLeft, true);
  assert.equal(coldPot.guestStatus, 'left_cold_pot');

  const archiveCommit = replayV3.commitActiveVisit(store, '2026-11-05T12:00:00.000Z');
  assertArchiveReplayPreservesRecord(archiveCommit, standingBefore);
  assert.equal(replayV3.auditPrivateMemoryNonLeak(archiveCommit.profile).ok, true);
});
