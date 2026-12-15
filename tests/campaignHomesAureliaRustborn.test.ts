import { describe, expect, it } from 'vitest';
import { COMMISSION_CATALOG, SHEET_ASSET_AUDITS } from '../src/assets/campaign/commissions.js';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { resolveCampaignScoreTrack } from '../src/engine/campaign/scoreCatalog.js';
import { getCampaignSfxEntry } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import {
  AURELIA_HOME_ART_AND_AUDIO,
  AURELIA_HOME_MAP_SPEC,
  buildAureliaHomeMapForStage,
  getAureliaHomeBundleSummary,
  loadAureliaHomeMap,
  rehearseAureliaNightAudit,
  rehearseAureliaRoomService,
  rehearseAureliaVeryBigCar,
  resolveAureliaHearingSweeperOutcome,
  resolveAureliaHomeCarryForward,
  resolveAureliaHomeStage,
  resolveAureliaHotelChairState,
  revisitAureliaHomePostEnding,
  type AureliaHomeStageId,
} from '../src/game/campaign/content/aurelia/home.js';
import {
  RUSTBORN_HOME_ART_AND_AUDIO,
  RUSTBORN_HOME_MAP_SPEC,
  buildRustbornHomeMapForStop,
  getRustbornHomeBundleSummary,
  loadRustbornHomeMap,
  rehearseRustbornFirstDelivery,
  rehearseRustbornLegalTender,
  rehearseRustbornMileOfTeeth,
  resolvePrintedStreetAddressName,
  resolveRustbornCarryForward,
  resolveRustbornCoilInvariant,
  resolveRustbornGarageStop,
  revisitRustbornGaragePostEnding,
  type RustbornHomeStopId,
} from '../src/game/campaign/content/rustborn/home.js';
import { verifyAllDeclinedCommandRoute } from '../src/game/campaign/homes/index.js';
import type { CampaignRehearsalReport } from '../src/game/campaign/rehearsal/index.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import { SURVEY_GRID_COORDS, makeMissionId, type CampaignMissionIndex } from '../src/game/campaign/types.js';

function advanceCommandMissions(
  startStore: CampaignProfileStore,
  commandId: 'aurelia' | 'rustborn',
  fromMission: CampaignMissionIndex,
  toMission: CampaignMissionIndex,
  flagsByMission?: Readonly<Partial<Record<CampaignMissionIndex, Readonly<Record<string, boolean | string | number>>>>>
): CampaignProfileStore {
  let store = startStore;
  for (let m = fromMission; m <= toMission; m++) {
    const idx = m as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId(commandId, idx),
      difficulty: 'standard',
      durationSec: 380 + idx * 25,
      storyFlags: flagsByMission?.[idx],
      timestampIso: `2026-11-12T0${idx}:00:00.000Z`,
    }).store;
  }
  return store;
}

function completedObjectiveIds(report: CampaignRehearsalReport): string[] {
  return Object.values(report.state.objectives)
    .filter((o) => o.status === 'completed')
    .map((o) => o.id);
}

function assertCleanRehearsalVictory(report: CampaignRehearsalReport, expectedObjectiveIds?: readonly string[]): void {
  expect(
    report.diagnostics.hasErrors,
    `Rehearsal ${report.rehearsalId} errors: ${report.diagnostics.items.map((d) => `${d.code}:${d.message}`).join('; ')}`
  ).toBe(false);
  expect(report.outcome).toBe('victory');
  if (expectedObjectiveIds) {
    expect(completedObjectiveIds(report)).toEqual([...expectedObjectiveIds]);
  }
}

function assertCueExistsInPackagedCatalogs(cueId: string): void {
  const inSfxCatalog = Boolean(getCampaignSfxEntry(cueId));
  const inCueSheet = CAMPAIGN_AUDIO_CUE_MAP.has(cueId) || CAMPAIGN_AUDIO_CUE_MAP.has(`sfx:${cueId}`);
  const inVoice = VOICE_LINE_BY_ID.has(cueId);
  const inScore = Boolean(resolveCampaignScoreTrack(cueId));
  expect(inSfxCatalog || inCueSheet || inVoice || inScore, `Unknown campaign audio cue "${cueId}"`).toBe(true);
}

describe('Aurelia home ("A desk with a view") (#354)', () => {
  it('stages a strictly valid 25-cell 60x45 authored map across all four changing home stages', () => {
    const bundle = getAureliaHomeBundleSummary();
    expect(bundle.surveyCellCount).toBe(25);
    expect(bundle.homeSpec.homeId).toBe('aurelia-home');
    expect(bundle.catalogHome.title).toBe('A desk with a view');
    expect(AURELIA_HOME_MAP_SPEC.footprint).toEqual({ widthTiles: 60, heightTiles: 45 });
    expect(Object.keys(AURELIA_HOME_MAP_SPEC.cells)).toEqual([...SURVEY_GRID_COORDS]);

    const stages: readonly AureliaHomeStageId[] = ['post_m1', 'post_m4', 'post_m7', 'post_ending'];
    for (const stage of stages) {
      const spec = buildAureliaHomeMapForStage(stage);
      expect(spec.forceNight ?? false).toBe(stage === 'post_m7');
      const { map, validation } = loadAureliaHomeMap(stage);
      expect(validation.valid, `Aurelia stage ${stage}: ${validation.issues.map((i) => i.message).join('; ')}`).toBe(
        true
      );
      expect(validation.issues).toHaveLength(0);
      expect(map.campaign.playBounds.widthTiles).toBe(60);
      expect(map.campaign.playBounds.heightTiles).toBe(45);
    }
  });

  it('tracks the changing home area, June inspection frame, Orris head tilt, and Gale hotel chair across all stages', () => {
    let store = createFreshCampaignProfileStore('2026-11-01T08:00:00.000Z');
    store = advanceCommandMissions(store, 'aurelia', 1, 1);

    const s1 = resolveAureliaHomeStage(store.commands.aurelia);
    expect(s1.stage).toBe('post_m1');
    expect(s1.openForecourtRatio).toBe(0.45);
    expect(s1.oxygenLightsLitUpstairs).toBe(12);
    expect(s1.pianoDrainingOnSteps).toBe(true);
    expect(s1.juneFrame.rightStripUnrenderedBlack).toBe(true);
    expect(s1.juneFrame.orrisHeadTiltState).toBe('compensating_slightly');
    expect(s1.hotelChair.sewnFeltTag).toBe('GALE');
    expect(s1.hotelChair.signaturePracticeYears).toBe(83);
    expect(s1.hotelChair.brassNameplateAttached).toBe(true);
    expect(s1.hotelChair.arrivesAfterFracture).toBe(true);

    store = advanceCommandMissions(store, 'aurelia', 2, 4);
    const s4 = resolveAureliaHomeStage(store.commands.aurelia);
    expect(s4.stage).toBe('post_m4');
    expect(s4.openForecourtRatio).toBe(0.75);
    expect(s4.oxygenLightsLitUpstairs).toBe(8);
    expect(s4.juneFrame.orrisHeadTiltState).toBe('compensating_habitually');
    expect(s4.hotelChair.phase).toBe('listening_at_counter');

    store = advanceCommandMissions(store, 'aurelia', 5, 7);
    const s7 = resolveAureliaHomeStage(store.commands.aurelia);
    expect(s7.stage).toBe('post_m7');
    expect(s7.nightLighting).toBe(true);
    expect(s7.openForecourtRatio).toBe(1.0);
    expect(s7.oxygenLightsLitUpstairs).toBe(3);
    expect(s7.directorsUnmaskedInCorridor).toBe(true);
    expect(s7.juneFrame.orrisHeadTiltState).toBe('catches_himself_with_june_present');
    expect(s7.hotelChair.phase).toBe('nameplate_offered');
  });

  it('plays Visit 1 ("Room service") in any table order with intact yolks, spilled-yolk blotter alternate, and declined branch', () => {
    const intact = rehearseAureliaRoomService({
      tableOrder: ['room_wedding', 'room_cloud', 'room_bread_car'],
      revolvingDoorStrategy: 'chase_around_building',
      crossLaundryWash: false,
    });
    assertCleanRehearsalVictory(intact.rehearsalReport, ['au-v1:serve-three-tables', 'au-v1:deliver-gale-chair']);
    expect(intact.tableDeliveryOrder).toEqual(['room_wedding', 'room_cloud', 'room_bread_car']);
    expect(intact.yolksIntact).toBe(true);
    expect(intact.volunteerCleanerAppeared).toBe(false);
    expect(intact.galeFootageMinutes).toBe(3);
    expect(intact.hotelBlotterDuplicateSignature).toBe(false);
    expect(intact.chairState.phase).toBe('gale_stair_footage_unlocked');
    expect(intact.chairState.stairFootageMinutes).toBe(3);
    expect(intact.choiceId).toBe('intact-yolks-gale-footage');
    expect(intact.mission2Favors.length).toBeGreaterThan(0);
    expect(intact.nextMissionPlan?.resourceLeakAudit.ok).toBe(true);

    const spilled = rehearseAureliaRoomService({
      tableOrder: ['room_bread_car', 'room_wedding', 'room_cloud'],
      crossLaundryWash: true,
    });
    assertCleanRehearsalVictory(spilled.rehearsalReport);
    expect(spilled.yolksIntact).toBe(false);
    expect(spilled.volunteerCleanerAppeared).toBe(true);
    expect(spilled.galeFootageMinutes).toBe(0);
    expect(spilled.hotelBlotterDuplicateSignature).toBe(true);
    expect(spilled.choiceId).toBe('spilled-yolk-hotel-blotter');
    expect(spilled.mission2Favors.length).toBeGreaterThan(0);

    const declined = rehearseAureliaRoomService({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.commitResult).toBeNull();
    expect(declined.store.commands.aurelia.homeVisitRecords['aurelia-visit-1'].state).toBe('declined');
    expect(declined.store.commands.aurelia.homeVisitRecords['aurelia-visit-1'].archivedFromDecline).toBe(true);
    expect(declined.mission2Favors).toHaveLength(0);
  });

  it('plays Visit 2 ("The very big car") across carpeted viaduct, sideways store detour, ashtray blocker, and Broadcast 3 sweeper hearing linkage', () => {
    const carpeted = rehearseAureliaVeryBigCar({ route: 'carpeted_viaduct', removeAshtrays: true });
    assertCleanRehearsalVictory(carpeted.rehearsalReport, ['au-v2:reach-viaduct-lamp', 'au-v2:lower-rear-window']);
    expect(carpeted.routeTaken).toBe('carpeted_viaduct');
    expect(carpeted.rearWindowScratchedByBrush).toBe(true);
    expect(carpeted.jewelryPlateBillIssued).toBe(false);
    expect(carpeted.hearingSweeper.visitedPersonally).toBe(true);
    expect(carpeted.hearingSweeper.sweeperKnowsDirectorName).toBe(true);
    expect(carpeted.hearingSweeper.clearsPathToMicrophone).toBe(true);
    expect(carpeted.hearingSweeper.broadcast3VoiceCueId).toBe('voice:sweeper:b3-visited-by-june');
    expect(carpeted.hearingSweeper.missedVisitBarkCueId).toBeNull();
    expect(carpeted.hearingSweeper.broadcast3Script.id).toBe('broadcast-3-public-hearing');
    expect(carpeted.hearingSweeper.hearingBeatLine.toLowerCase()).toContain(
      'i know your voice from the viaduct, director.'
    );
    expect(carpeted.hearingSweeper.hearingBeatLine.toLowerCase()).toContain('clear a path for you');
    expect(carpeted.mission7Favors.length).toBeGreaterThan(0);

    const detour = rehearseAureliaVeryBigCar({ route: 'department_store_detour', removeAshtrays: true });
    assertCleanRehearsalVictory(detour.rehearsalReport);
    expect(detour.routeTaken).toBe('department_store_detour');
    expect(detour.jewelryPlateBillIssued).toBe(true);
    expect(detour.hearingSweeper.routeTaken).toBe('sideways_department_store');
    expect(detour.hearingSweeper.jewelryPlateInvoiceReceived).toBe(true);
    expect(detour.hearingSweeper.sweeperKnowsDirectorName).toBe(true);
    expect(detour.hearingSweeper.broadcast3VoiceCueId).toBe('voice:sweeper:b3-visited-by-june');

    const blockedAshtrays = rehearseAureliaVeryBigCar({ route: 'carpeted_viaduct', removeAshtrays: false });
    expect(completedObjectiveIds(blockedAshtrays.rehearsalReport)).toEqual(['au-v2:reach-viaduct-lamp']);
    expect(blockedAshtrays.ashtraysUnloaded).toBe(false);

    const declined = rehearseAureliaVeryBigCar({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.routeTaken).toBe('attendant_pool_car');
    expect(declined.rearWindowScratchedByBrush).toBe(true);
    expect(declined.hearingSweeper.visitedPersonally).toBe(false);
    expect(declined.hearingSweeper.sweeperKnowsDirectorName).toBe(false);
    expect(declined.hearingSweeper.clearsPathToMicrophone).toBe(false);
    expect(declined.hearingSweeper.broadcast3VoiceCueId).toBe('voice:sweeper:b3-missed-visit');
    expect(declined.hearingSweeper.missedVisitBarkCueId).toBe('voice:june:optional-missed-visit-audit');
    expect(declined.hearingSweeper.hearingBeatLine.toLowerCase()).toContain('very big car');
    expect(declined.mission7Favors).toHaveLength(0);

    const resolvedFromProfile = resolveAureliaHearingSweeperOutcome(declined.store.commands.aurelia);
    expect(resolvedFromProfile.visitedPersonally).toBe(false);
    expect(resolvedFromProfile.broadcast3VoiceCueId).toBe('voice:sweeper:b3-missed-visit');
  });

  it('plays Visit 3 ("Night audit") testing wet-towel collision recovery, BOTH lodger arrangements, hotel chair state, and declined fallback', () => {
    const withNameplate = rehearseAureliaNightAudit({
      arrangement: 'accept-gale-nameplate',
      triggerSameDoorArgumentFirst: true,
    });
    assertCleanRehearsalVictory(withNameplate.rehearsalReport, ['au-v3:separate-lodgers', 'au-v3:arrange-second-face']);
    expect(withNameplate.sameDoorWetTowelArgumentTriggered).toBe(true);
    expect(withNameplate.rehearsalReport.state.discoveryOrder).toContain('same-door-wet-towel-argument');
    expect(withNameplate.dayDoorCoord).toBe('B1');
    expect(withNameplate.nightDoorCoord).toBe('D1');
    expect(withNameplate.lodgersArrangement.arrangement).toBe('gale_nameplate_two_gold_shapes');
    expect(withNameplate.lodgersArrangement.twoGoldShapesInDawnWindow).toBe(true);
    expect(withNameplate.lodgersArrangement.companyCarGiftedToNursery).toBe(true);
    expect(withNameplate.lodgersArrangement.separateLobbyChairShifts).toBe(false);
    expect(withNameplate.lodgersArrangement.juneFoldedVisitorPassSmile).toBe(false);
    expect(withNameplate.chairState.brassNameplateAttached).toBe(false);
    expect(withNameplate.chairState.phase).toBe('nameplate_donated_for_lodgers');
    expect(withNameplate.mission8Favors.length).toBeGreaterThan(0);

    const paperFace = rehearseAureliaNightAudit({
      arrangement: 'decline-nameplate-paper-face',
      triggerSameDoorArgumentFirst: false,
    });
    assertCleanRehearsalVictory(paperFace.rehearsalReport);
    expect(paperFace.lodgersArrangement.arrangement).toBe('lobby_shifts_folded_visitor_pass');
    expect(paperFace.lodgersArrangement.twoGoldShapesInDawnWindow).toBe(false);
    expect(paperFace.lodgersArrangement.companyCarGiftedToNursery).toBe(false);
    expect(paperFace.lodgersArrangement.separateLobbyChairShifts).toBe(true);
    expect(paperFace.lodgersArrangement.juneFoldedVisitorPassSmile).toBe(true);
    expect(paperFace.chairState.brassNameplateAttached).toBe(true);
    expect(paperFace.chairState.phase).toBe('lobby_shifts_occupied');
    expect(paperFace.mission8Favors.length).toBeGreaterThan(0);

    const declined = rehearseAureliaNightAudit({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.lodgersArrangement.resolved).toBe(false);
    expect(declined.lodgersArrangement.arrangement).toBe('unarranged');
    expect(declined.mission8Favors).toHaveLength(0);
  });

  it('runs all three Aurelia home assignments in campaign order, revisits after ending, and replays a declined job without rewriting the campaign record', () => {
    let store = createFreshCampaignProfileStore('2026-11-01T08:00:00.000Z');
    store = advanceCommandMissions(store, 'aurelia', 1, 1);

    // Visit 1 completed (intact yolks)
    const v1 = rehearseAureliaRoomService({ store, crossLaundryWash: false });
    store = v1.store;

    // Missions 2..4 -> Visit 2 DECLINED (attendant drives pool car -> missed sweeper hearing variant)
    store = advanceCommandMissions(store, 'aurelia', 2, 4);
    const v2 = rehearseAureliaVeryBigCar({ store, decline: true });
    store = v2.store;

    // Missions 5..7 -> Visit 3 completed (accept Gale's brass nameplate)
    store = advanceCommandMissions(store, 'aurelia', 5, 7);
    const v3 = rehearseAureliaNightAudit({ store, arrangement: 'accept-gale-nameplate' });
    store = v3.store;

    // Missions 8..9 + Last Lift ending (both passenger options checked via post-ending snapshot)
    store = advanceCommandMissions(store, 'aurelia', 8, 9);
    store = recordLastFreightCard(store, {
      commandId: 'aurelia',
      optionId: 'aurelia-lift-pots',
      timestampIso: '2026-11-14T20:00:00.000Z',
    }).store;

    const carryBeforeReplay = resolveAureliaHomeCarryForward(store.commands.aurelia);
    expect(carryBeforeReplay.roomService.yolksIntact).toBe(true);
    expect(carryBeforeReplay.roomService.galeFootageMinutes).toBe(3);
    expect(carryBeforeReplay.hearingSweeper.visitedPersonally).toBe(false);
    expect(carryBeforeReplay.lodgersArrangement.twoGoldShapesInDawnWindow).toBe(true);
    expect(carryBeforeReplay.hotelChair.phase).toBe('post_fracture_part_of_room');
    expect(carryBeforeReplay.hotelChair.coord).toBe('A3');
    expect(carryBeforeReplay.hotelChair.arrivesAfterFracture).toBe(true);

    // Revisit post-ending and replay the DECLINED Visit 2 from archive
    const revisit = revisitAureliaHomePostEnding(store, 'aurelia-visit-2', 'june-drives-personally');
    expect(revisit.idleSession.mode).toBe('post_fracture_idle');
    expect(revisit.replaySession.mode).toBe('archive_replay');
    expect(revisit.replayCommit.wasArchiveReplay).toBe(true);
    expect(revisit.replayCommit.newlyPaidRewardIds).toHaveLength(0);
    expect(revisit.campaignRecordUnchanged).toBe(true);
    expect(revisit.stageSnapshot.isPostEnding).toBe(true);
    expect(revisit.stageSnapshot.audio.musicTrackId).toBe('low-orbit-calm');
    expect(revisit.stageSnapshot.epilogueNote).toContain('Two small gold shapes');
    expect(revisit.stageSnapshot.replayableVisitIds).toEqual(['aurelia-visit-1', 'aurelia-visit-2', 'aurelia-visit-3']);

    // Campaign record still records Visit 2 as declined and hearing sweeper as missed-visit!
    const afterProfile = revisit.store.commands.aurelia;
    expect(afterProfile.homeVisitRecords['aurelia-visit-2'].state).toBe('declined');
    expect(afterProfile.homeVisitRecords['aurelia-visit-2'].archiveEndingHeard).toBe(true);
    expect(resolveAureliaHearingSweeperOutcome(afterProfile).visitedPersonally).toBe(false);
    expect(resolveAureliaHotelChairState(afterProfile, 'post_ending').brassNameplateAttached).toBe(false);

    // Also verify alternate Last Lift option ('aurelia-lift-children') renders distinct epilogue detail
    const altEndStore = recordLastFreightCard(store, {
      commandId: 'aurelia',
      optionId: 'aurelia-lift-children',
      overwriteExisting: true,
      timestampIso: '2026-11-14T21:00:00.000Z',
    }).store;
    const altSnap = resolveAureliaHomeStage(altEndStore.commands.aurelia, { stage: 'post_ending' });
    expect(altSnap.epilogueNote).toContain('Station children crowd June');

    // Declining all three visits still leaves Aurelia 100% winnable
    expect(verifyAllDeclinedCommandRoute('aurelia').winnable).toBe(true);
  });

  it('verifies Aurelia local art hooks, commissions, packaged audio cues, ambient shifts, and caption equivalents against aurelia/home.md', () => {
    const sheetAudit = SHEET_ASSET_AUDITS.find((a) => a.sheetId === 'aurelia-home');
    expect(sheetAudit).toBeDefined();
    expect(AURELIA_HOME_ART_AND_AUDIO.onHandAssetIds).toEqual(sheetAudit!.onHandIds);
    expect(AURELIA_HOME_ART_AND_AUDIO.commissionIds).toEqual(sheetAudit!.commissionIds);
    for (const commId of AURELIA_HOME_ART_AND_AUDIO.commissionIds) {
      expect(COMMISSION_CATALOG.some((c) => c.id === commId)).toBe(true);
    }

    const stages: readonly AureliaHomeStageId[] = ['post_m1', 'post_m4', 'post_m7', 'post_ending'];
    const ambientNotes = new Set<string>();
    for (const stage of stages) {
      const audio = AURELIA_HOME_ART_AND_AUDIO.audioByStage[stage];
      ambientNotes.add(audio.ambientShiftNote);
      expect(resolveCampaignScoreTrack(audio.musicTrackId)).toBeTruthy();
      for (const cueId of [...audio.ambienceCueIds, ...audio.sfxCueIds, ...audio.voiceCueIds]) {
        assertCueExistsInPackagedCatalogs(cueId);
      }
      expect(audio.captionIds.length).toBeGreaterThanOrEqual(3);
      for (const capId of audio.captionIds) {
        const cap = AURELIA_HOME_ART_AND_AUDIO.captionEquivalents[capId];
        expect(cap).toBeDefined();
        expect(cap.caption.length).toBeGreaterThan(15);
        expect(cap.visualSignal.length).toBeGreaterThan(15);
        assertCueExistsInPackagedCatalogs(cap.audioCueId);
      }
    }
    expect(ambientNotes.size).toBe(4);
    expect(AURELIA_HOME_ART_AND_AUDIO.audioByStage.post_m1.sfxCueIds).toContain('comm:sfx:aurelia-home-draining-piano');
  });
});

describe('Rustborn home ("The rolling garage") (#355)', () => {
  it('stages a strictly valid 25-cell 65x45 service yard map across all four changing stops and street names', () => {
    const bundle = getRustbornHomeBundleSummary();
    expect(bundle.surveyCellCount).toBe(25);
    expect(bundle.homeSpec.homeId).toBe('rustborn-home');
    expect(bundle.catalogHome.title).toBe('The rolling garage');
    expect(RUSTBORN_HOME_MAP_SPEC.footprint).toEqual({ widthTiles: 65, heightTiles: 45 });
    expect(Object.keys(RUSTBORN_HOME_MAP_SPEC.cells)).toEqual([...SURVEY_GRID_COORDS]);

    const stops: readonly RustbornHomeStopId[] = ['post_m1', 'post_m4', 'post_m7', 'post_ending'];
    for (const stop of stops) {
      const streetName = stop === 'post_m7' ? 'NO END' : undefined;
      const spec = buildRustbornHomeMapForStop(stop, streetName);
      if (stop === 'post_m7') {
        expect(spec.cells.D2.name).toContain('NO END');
        expect(spec.districtTitle).toContain('NO END');
      }
      const { map, validation } = loadRustbornHomeMap(stop, { streetName });
      expect(validation.valid, `Rustborn stop ${stop}: ${validation.issues.map((i) => i.message).join('; ')}`).toBe(
        true
      );
      expect(validation.issues).toHaveLength(0);
      expect(map.campaign.playBounds.widthTiles).toBe(65);
      expect(map.campaign.playBounds.heightTiles).toBe(45);
    }
  });

  it('tracks rolling-on-flatbeds vs stopped-ramps-lowered mode, changing road backdrops, falling axle quote, and post-ending odometer knock', () => {
    let store = createFreshCampaignProfileStore('2026-11-02T08:00:00.000Z');
    store = advanceCommandMissions(store, 'rustborn', 1, 1);

    const rollingM1 = resolveRustbornGarageStop(store.commands.rustborn, { motionMode: 'rolling_on_flatbeds' });
    expect(rollingM1.motionMode).toBe('rolling_on_flatbeds');
    expect(rollingM1.loadingRampsLowered).toBe(false);
    expect(rollingM1.flatbedPlayCoords).toEqual(['B3', 'C3', 'D3', 'C2']);
    expect(rollingM1.roadBackdrop).toBe('roadside_cement_animals');
    expect(rollingM1.beltRoadSignLooping).toBe(true);
    expect(rollingM1.axleLift.wrongAxleOnLift).toBe(true);
    expect(rollingM1.axleLift.matchingOldWeldCount).toBe(3);
    expect(rollingM1.axleLift.quotationCredits).toBe(420);
    expect(rollingM1.coilDeparture.coilPresentInGarage).toBe(true);

    store = advanceCommandMissions(store, 'rustborn', 2, 4);
    const stopM4 = resolveRustbornGarageStop(store.commands.rustborn);
    expect(stopM4.stop).toBe('post_m4');
    expect(stopM4.loadingRampsLowered).toBe(true);
    expect(stopM4.roadBackdrop).toBe('toll_plaza_frontage');
    expect(stopM4.axleLift.quotationCredits).toBe(295);

    store = advanceCommandMissions(store, 'rustborn', 5, 7, { 7: { 'rustborn.street_name': 'END INN' } });
    const stopM7BeforeDepart = resolveRustbornGarageStop(store.commands.rustborn);
    expect(stopM7BeforeDepart.stop).toBe('post_m7');
    expect(stopM7BeforeDepart.roadBackdrop).toBe('franchise_office_street');
    expect(stopM7BeforeDepart.surroundingRoadNote).toContain('END INN');
    expect(stopM7BeforeDepart.axleLift.quotationCredits).toBe(140);

    const stopM7AtDepart = resolveRustbornGarageStop(store.commands.rustborn, { atPostM7Departure: true });
    expect(stopM7AtDepart.coilDeparture.coilPresentInGarage).toBe(false);
    expect(stopM7AtDepart.coilDeparture.coilMissingAtDeparture).toBe(true);
    expect(stopM7AtDepart.axleLift.sheetState).toBe('rolled_tight_empty');
    expect(stopM7AtDepart.axleLift.quotationCredits).toBeNull();
  });

  it('plays Visit 1 ("The mile of teeth") across 4-tooth full dive, 3-tooth tow-hook alternate, declined branch, and zero borrowed Tow-Rig leakage', () => {
    const fourTeeth = rehearseRustbornMileOfTeeth({ teethRaised: 4, parkRigUnderGiraffeTail: true });
    assertCleanRehearsalVictory(fourTeeth.rehearsalReport, ['rb-v1:tip-giraffe', 'rb-v1:retrieve-garage-keys']);
    // Borrowed Tow-Rig production request in Chapter 1 must remain denied by the roster audit
    expect(
      fourTeeth.rehearsalReport.chapterRoster.productionRequests.some((d) => d.itemId === 'towrig' && !d.allowed)
    ).toBe(true);
    expect(fourTeeth.borrowedTowRigLeakedToM2).toBe(false);
    expect(fourTeeth.giraffeSecondHeadLowered).toBe(true);
    expect(fourTeeth.teethRaised).toBe(4);
    expect(fourTeeth.souvenirTicketsCarried).toBe(true);
    expect(fourTeeth.mirrorHouseTagSwinging).toBe(true);
    expect(fourTeeth.postmanKeysCount).toBe(111);
    expect(fourTeeth.choiceId).toBe('four-teeth-full-dive');
    expect(fourTeeth.mission2Favors.length).toBeGreaterThan(0);
    expect(fourTeeth.nextMissionPlan?.resourceLeakAudit.ok).toBe(true);

    const threeTeeth = rehearseRustbornMileOfTeeth({ teethRaised: 3 });
    assertCleanRehearsalVictory(threeTeeth.rehearsalReport);
    expect(threeTeeth.teethRaised).toBe(3);
    expect(threeTeeth.souvenirTicketsCarried).toBe(true);
    expect(threeTeeth.mirrorHouseTagSwinging).toBe(false);
    expect(threeTeeth.postmanKeysCount).toBe(0);
    expect(threeTeeth.borrowedTowRigLeakedToM2).toBe(false);
    expect(threeTeeth.choiceId).toBe('three-teeth-tow-hook');
    expect(threeTeeth.mission2Favors.length).toBeGreaterThan(0);

    const declined = rehearseRustbornMileOfTeeth({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.souvenirTicketsCarried).toBe(false);
    expect(declined.borrowedTowRigLeakedToM2).toBe(false);
    expect(declined.mission2Favors).toHaveLength(0);
    expect(declined.store.commands.rustborn.homeVisitRecords['rustborn-visit-1'].state).toBe('declined');
  });

  it('plays Visit 2 ("Legal tender") across garden-fence slowdown, horizon match, blurred Spin Salon alternate, and declined Coil bark', () => {
    const gardenFence = rehearseRustbornLegalTender({ photoOutcome: 'garden_fence_slowdown' });
    assertCleanRehearsalVictory(gardenFence.rehearsalReport, ['rb-v2:match-speed', 'rb-v2:expose-strip']);
    expect(gardenFence.projectedPreviewAvoidedReflexTest).toBe(true);
    expect(gardenFence.gardenFenceMadeSundaySlowDown).toBe(true);
    expect(gardenFence.stationaryBuildingRateWon).toBe(true);
    expect(gardenFence.spinSalonCriticScheduled).toBe(false);
    expect(gardenFence.choiceId).toBe('stationary-tax-print');
    expect(gardenFence.mission5Favors.length).toBeGreaterThan(0);

    const horizon = rehearseRustbornLegalTender({ photoOutcome: 'horizon_match' });
    assertCleanRehearsalVictory(horizon.rehearsalReport);
    expect(horizon.gardenFenceMadeSundaySlowDown).toBe(false);
    expect(horizon.stationaryBuildingRateWon).toBe(true);
    expect(horizon.choiceId).toBe('stationary-tax-print');
    expect(horizon.mission5Favors.length).toBeGreaterThan(0);

    const blurred = rehearseRustbornLegalTender({ photoOutcome: 'blurred_spin_salon' });
    assertCleanRehearsalVictory(blurred.rehearsalReport);
    expect(blurred.stationaryBuildingRateWon).toBe(false);
    expect(blurred.spinSalonCriticScheduled).toBe(true);
    expect(blurred.choiceId).toBe('blurred-spin-salon');
    const blurredCarry = resolveRustbornCarryForward(blurred.store.commands.rustborn);
    expect(blurredCarry.propertyPortrait.carried).toBe(true);
    expect(blurredCarry.propertyPortrait.spinSalonDateMarkedOnCalendar).toBe(true);
    expect(blurredCarry.propertyPortrait.radioCriticSavagesShow).toBe(true);
    expect(blurredCarry.propertyPortrait.skipsClaimsTentInM5).toBe(false);

    const declined = rehearseRustbornLegalTender({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.missedVisitCoilBarkCueId).toBe('voice:coil:optional-missed-visit-bark');
    expect(declined.mission5Favors).toHaveLength(0);
    expect(resolveRustbornCarryForward(declined.store.commands.rustborn).propertyPortrait.missedVisitVoiceCueId).toBe(
      'voice:coil:optional-missed-visit-bark'
    );
  });

  it('plays Visit 3 ("The first delivery") with printed street address, zero late penalty, BOTH outcomes + decline, and STRICT Coil missing-at-departure invariant', () => {
    const renumbered = rehearseRustbornFirstDelivery({
      streetName: 'NO END',
      deliveryMethod: 'renumber-family-front',
      elapsedMinutes: 8,
    });
    assertCleanRehearsalVictory(renumbered.rehearsalReport, [
      'rb-v3:track-burnt-sugar',
      'rb-v3:deliver-and-return-home',
    ]);
    expect(renumbered.printedStreetName).toBe('NO END');
    expect(renumbered.elapsedMinutes).toBe(8);
    expect(renumbered.latePenaltyApplied).toBe(false);
    expect(renumbered.bookkeeperCoinProvedStreet).toBe(true);
    expect(renumbered.childrenGotSweets).toBe(true);
    expect(renumbered.debtCollectorJoinedSchool).toBe(false);
    expect(renumbered.coilDeparture.coilPresentInGarage).toBe(false);
    expect(renumbered.coilDeparture.coilMissingAtDeparture).toBe(true);
    expect(renumbered.coilDeparture.garageWallFoldedBack).toBe(true);
    expect(renumbered.coilDeparture.axleSheetRolledEmpty).toBe(true);
    expect(renumbered.coilDeparture.invariantSatisfied).toBe(true);
    expect(renumbered.mission8Favors.length).toBeGreaterThan(0);

    const pullout = rehearseRustbornFirstDelivery({
      streetName: 'END INN',
      deliveryMethod: 'pullout-wrong-signature',
    });
    assertCleanRehearsalVictory(pullout.rehearsalReport);
    expect(pullout.printedStreetName).toBe('END INN');
    expect(pullout.bookkeeperCoinProvedStreet).toBe(true);
    expect(pullout.childrenGotSweets).toBe(false);
    expect(pullout.debtCollectorJoinedSchool).toBe(true);
    expect(pullout.coilDeparture.coilPresentInGarage).toBe(false);
    expect(pullout.coilDeparture.coilMissingAtDeparture).toBe(true);
    expect(pullout.coilDeparture.invariantSatisfied).toBe(true);

    // Declined Visit 3 MUST STILL leave Coil missing at departure!
    const declined = rehearseRustbornFirstDelivery({ decline: true });
    expect(declined.declined).toBe(true);
    expect(declined.printedStreetName).toBe('Route 04');
    expect(declined.coilDeparture.coilPresentInGarage).toBe(false);
    expect(declined.coilDeparture.coilMissingAtDeparture).toBe(true);
    expect(declined.coilDeparture.garageWallFoldedBack).toBe(true);
    expect(declined.coilDeparture.axleSheetRolledEmpty).toBe(true);
    expect(declined.coilDeparture.invariantSatisfied).toBe(true);
    expect(declined.mission8Favors).toHaveLength(0);

    // Printed street address helper defaults cleanly to Route 04 when M7 letters were not minted
    const defaultAddr = resolvePrintedStreetAddressName(declined.store.commands.rustborn);
    expect(defaultAddr).toEqual({ streetName: 'Route 04', isCustomMintedName: false, source: 'default_route_04' });
  });

  it('carries forward souvenir ticket, property portrait, and printed street address through ending, leaves Coil missing, and replays a declined job without mutating the record', () => {
    let store = createFreshCampaignProfileStore('2026-11-02T08:00:00.000Z');
    store = advanceCommandMissions(store, 'rustborn', 1, 1);

    // Visit 1 completed -> souvenir tickets + metal house tag on mirror
    const v1 = rehearseRustbornMileOfTeeth({ store, teethRaised: 4 });
    store = v1.store;

    // Missions 2..4 -> Visit 2 completed -> crisp property portrait / stationary building rate
    store = advanceCommandMissions(store, 'rustborn', 2, 4);
    const v2 = rehearseRustbornLegalTender({ store, photoOutcome: 'garden_fence_slowdown' });
    store = v2.store;

    // Missions 5..7 (minting custom printed street address) -> Visit 3 DECLINED so we can replay a declined job post-ending!
    store = advanceCommandMissions(store, 'rustborn', 5, 7, { 7: { 'rustborn.street_name': 'NO END' } });
    const v3Declined = rehearseRustbornFirstDelivery({ store, decline: true });
    store = v3Declined.store;

    // Missions 8..9 + Last Lift ending
    store = advanceCommandMissions(store, 'rustborn', 8, 9);
    store = recordLastFreightCard(store, {
      commandId: 'rustborn',
      optionId: 'rustborn-lift-kitchen',
      timestampIso: '2026-11-15T20:00:00.000Z',
    }).store;

    const carry = resolveRustbornCarryForward(store.commands.rustborn);
    expect(carry.souvenirTicket.carried).toBe(true);
    expect(carry.souvenirTicket.skipsTurnoutWaitInM2).toBe(true);
    expect(carry.souvenirTicket.mirrorHouseTagSwinging).toBe(true);
    expect(carry.souvenirTicket.postmanKeysInspected).toBe(111);
    expect(carry.propertyPortrait.carried).toBe(true);
    expect(carry.propertyPortrait.stationaryBuildingRateActive).toBe(true);
    expect(carry.propertyPortrait.skipsClaimsTentInM5).toBe(true);
    expect(carry.printedStreetAddress.streetName).toBe('NO END');
    expect(carry.printedStreetAddress.isCustomMintedName).toBe(true);
    expect(carry.printedStreetAddress.inkedOnTravelingOfficeAndKiteSoil).toBe(true);
    expect(carry.coilDeparture.coilPresentInGarage).toBe(false);
    expect(carry.coilDeparture.coilMissingAtDeparture).toBe(true);

    // Revisit post-ending and replay the DECLINED Visit 3 without rewriting campaign record
    const revisit = revisitRustbornGaragePostEnding(store, 'rustborn-visit-3', {
      choiceId: 'renumber-family-front',
      streetName: 'NO END',
    });
    expect(revisit.postEndingSession.mode).toBe('post_fracture_idle');
    expect(revisit.archiveSession.mode).toBe('archive_replay');
    expect(revisit.archiveCommit.wasArchiveReplay).toBe(true);
    expect(revisit.archiveCommit.newlyPaidRewardIds).toHaveLength(0);
    expect(revisit.recordPreservedUnchanged).toBe(true);
    expect(revisit.stopSnapshot.postEnding).toBe(true);
    expect(revisit.stopSnapshot.odometerReading).toBe('000000');
    expect(revisit.stopSnapshot.frontDoorKnockAfter84Years).toBe(true);
    expect(revisit.stopSnapshot.beltRoadSignLooping).toBe(false);
    expect(revisit.stopSnapshot.epilogueSummary).toContain('NO END');
    expect(revisit.stopSnapshot.epilogueSummary).toContain('eighty-four years');
    expect(revisit.stopSnapshot.archivedReplayVisits).toEqual([
      'rustborn-visit-1',
      'rustborn-visit-2',
      'rustborn-visit-3',
    ]);

    // Visit 3 remains declined in campaign record, and Coil remains strictly missing
    const afterProfile = revisit.store.commands.rustborn;
    expect(afterProfile.homeVisitRecords['rustborn-visit-3'].state).toBe('declined');
    expect(afterProfile.homeVisitRecords['rustborn-visit-3'].archiveEndingHeard).toBe(true);
    expect(resolveRustbornCoilInvariant(afterProfile, 'post_ending').coilMissingAtDeparture).toBe(true);
    expect(resolveRustbornCoilInvariant(afterProfile, 'post_ending').coilPresentInGarage).toBe(false);

    // Declining all three visits still leaves Rustborn 100% winnable
    expect(verifyAllDeclinedCommandRoute('rustborn').winnable).toBe(true);
  });

  it('verifies Rustborn local art hooks, commissions, packaged audio cues, ambient shifts, and caption equivalents against rustborn/home.md', () => {
    const sheetAudit = SHEET_ASSET_AUDITS.find((a) => a.sheetId === 'rustborn-home');
    expect(sheetAudit).toBeDefined();
    expect(RUSTBORN_HOME_ART_AND_AUDIO.onHandIds).toEqual(sheetAudit!.onHandIds);
    expect(RUSTBORN_HOME_ART_AND_AUDIO.commissionRefs).toEqual(sheetAudit!.commissionIds);
    for (const commId of RUSTBORN_HOME_ART_AND_AUDIO.commissionRefs) {
      expect(COMMISSION_CATALOG.some((c) => c.id === commId)).toBe(true);
    }

    const stops: readonly RustbornHomeStopId[] = ['post_m1', 'post_m4', 'post_m7', 'post_ending'];
    const mixNotes = new Set<string>();
    for (const stop of stops) {
      const audio = RUSTBORN_HOME_ART_AND_AUDIO.audioByStop[stop];
      mixNotes.add(audio.mixChangeNote);
      expect(resolveCampaignScoreTrack(audio.scoreTrackId)).toBeTruthy();
      for (const cueId of [...audio.ambientIds, ...audio.sfxIds, ...audio.voiceIds]) {
        assertCueExistsInPackagedCatalogs(cueId);
      }
      expect(audio.captionKeys.length).toBeGreaterThanOrEqual(2);
      for (const key of audio.captionKeys) {
        const cap = RUSTBORN_HOME_ART_AND_AUDIO.captions[key];
        expect(cap).toBeDefined();
        expect(cap.text.length).toBeGreaterThan(15);
        expect(cap.visualHook.length).toBeGreaterThan(15);
        assertCueExistsInPackagedCatalogs(cap.cueId);
      }
    }
    expect(mixNotes.size).toBe(4);
    expect(RUSTBORN_HOME_ART_AND_AUDIO.audioByStop.post_m1.sfxIds).toContain('comm:sfx:rustborn-gearbox-belt-sign');
    expect(RUSTBORN_HOME_ART_AND_AUDIO.audioByStop.post_ending.sfxIds).toContain('comm:sfx:rustborn-closing-knock');
  });
});
