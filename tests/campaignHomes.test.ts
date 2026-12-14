import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CAMPAIGN_CATALOG, getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  buildChapterRosterHudView,
  canBuildCampaignBuilding,
  canResearchCampaignTech,
  canTrainCampaignUnit,
  attachCampaignChapterRoster,
} from '../src/game/campaign/chapterRoster.js';
import {
  CAMPAIGN_WALKABLE_HOMES,
  DEFAULT_HOME_RULES,
  ZERO_HOME_ECONOMY,
  CampaignHomeError,
  auditHomeToBattleIsolation,
  createCampaignHomeSession,
  encodeHomeFavorFlagKey,
  getAllHomeFavorEffects,
  getAllHomeOutingSpecs,
  getHomeFavorEffectById,
  getHomeFavorsForMission,
  getHomeOutingSpec,
  getWalkableHomeSpec,
  openHomeSessionFromStore,
  prepareNextMissionLaunch,
  readCommandHomeFavorLedger,
  verifyAllDeclinedCampaignWinnability,
  type CampaignHomeFavorCategory,
  type CampaignHomeSession,
} from '../src/game/campaign/homes/index.js';
import { LOCAL_CAMPAIGN_CHOICES } from '../src/game/campaign/narrative/continuity.js';
import {
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionIndex,
} from '../src/game/campaign/types.js';

function advanceMissions(
  initial: CampaignProfileStore,
  commandId: CampaignCommandId,
  fromIdx: CampaignMissionIndex,
  toIdx: CampaignMissionIndex
): CampaignProfileStore {
  let store = initial;
  for (let i = fromIdx; i <= toIdx; i++) {
    const idx = i as CampaignMissionIndex;
    store = recordMissionVictory(store, {
      missionId: makeMissionId(commandId, idx),
      difficulty: 'standard',
      durationSec: 320 + idx * 25,
      timestampIso: `2026-10-01T10:0${idx}:00.000Z`,
    }).store;
  }
  return store;
}

function playAndStageOuting(session: CampaignHomeSession, choiceId: string) {
  const unitId = session.getUnits()[0].id;
  session.moveUnitToZone(unitId, 'job_accept_spot');
  const accepted = session.acceptOuting(unitId);
  assert.equal(accepted.accepted, true, `Expected acceptOuting to succeed for ${session.visitId}`);
  for (const step of session.outingSpec!.steps) {
    session.performOutingStep(step.id, unitId);
  }
  return session.stageOutingOutcome(choiceId);
}

test('all 5 walkable homes and 15 visits align with campaign catalog, cover all favor categories, and match narrative choices', () => {
  assert.deepEqual(Object.keys(CAMPAIGN_WALKABLE_HOMES), [...CAMPAIGN_COMMAND_ORDER]);
  const allOutings = getAllHomeOutingSpecs();
  assert.equal(allOutings.length, 15, 'Expected exactly 15 home visit outings across 5 commands');

  const seenEffectIds = new Set<string>();
  const seenRewardIds = new Set<string>();
  const seenCategories = new Set<CampaignHomeFavorCategory>();

  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const catHome = CAMPAIGN_CATALOG.commands[commandId].home;
    const spec = getWalkableHomeSpec(commandId);
    assert.equal(getWalkableHomeSpec(catHome.id), spec);
    assert.equal(spec.homeId, catHome.id);
    assert.equal(spec.title, catHome.title);
    assert.equal(spec.sourceSheet, catHome.sourceSheet);
    assert.deepEqual(spec.footprint, catHome.footprint);
    assert.deepEqual(spec.fixedLandmarks, catHome.fixedLandmarks);

    const zoneKinds = new Set(spec.zones.map((z) => z.kind));
    for (const required of [
      'departure_bay',
      'job_accept_spot',
      'roster_board',
      'public_line',
      'tomorrows_work',
    ] as const) {
      assert.ok(zoneKinds.has(required), `${spec.homeId} missing required zone "${required}"`);
    }
    assert.ok(spec.residents.length >= 2, `${spec.homeId} should have named residents`);
    for (const r of spec.residents) {
      assert.ok(r.dialogueLines.length > 0);
      for (const line of r.dialogueLines) {
        assert.ok(line.verbatimText.length > 0 && line.soundDescription.length > 0);
      }
    }
    assert.ok(spec.parkedNeighborVehicles.length >= 2, `${spec.homeId} should have observable neighbor vehicles`);
    for (const v of spec.parkedNeighborVehicles) {
      assert.equal(v.grantsProductionPlan, false);
      assert.ok(v.unlocksAtMissionIndex >= 3);
    }

    assert.equal(spec.outings.length, 3);
    for (let i = 0; i < 3; i++) {
      const outing = spec.outings[i];
      const catVisit = catHome.visits[i];
      assert.equal(outing.visitId, catVisit.id);
      assert.equal(outing.title, catVisit.title);
      assert.equal(outing.unlockedAfterMissionId, catVisit.unlockedAfterMissionId);
      assert.equal(outing.historicalChapterIndex, CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[i]);
      assert.equal(getHomeOutingSpec(outing.visitId), outing);
      assert.ok(outing.detachment.length > 0);
      assert.ok(outing.detachment.every((u) => u.homeIssuedOnly === true));
      assert.ok(outing.choices.length >= 2);
      assert.ok(!seenRewardIds.has(outing.visitFavorRewardId));
      seenRewardIds.add(outing.visitFavorRewardId);

      for (const choice of outing.choices) {
        assert.ok(choice.effects.length > 0);
        for (const eff of choice.effects) {
          assert.equal(eff.commandId, commandId);
          assert.equal(eff.visitId, outing.visitId);
          assert.equal(eff.choiceId, choice.id);
          assert.equal(getHomeFavorEffectById(eff.id), eff);
          assert.ok(!seenEffectIds.has(eff.id), `Duplicate favor effect id ${eff.id}`);
          assert.ok(!seenRewardIds.has(eff.rewardId), `Duplicate favor reward id ${eff.rewardId}`);
          seenEffectIds.add(eff.id);
          seenRewardIds.add(eff.rewardId);
          seenCategories.add(eff.category);
          assert.ok(eff.targetMissionIds.length > 0);
          for (const targetMid of eff.targetMissionIds) {
            const target = getCampaignMission(targetMid);
            assert.ok(target && target.commandId === commandId, `Invalid target mission ${targetMid}`);
          }
        }
      }
    }
  }

  assert.equal(getAllHomeFavorEffects().length, seenEffectIds.size);
  assert.deepEqual(
    [...seenCategories].sort(),
    ['alternative_scene', 'carried_object', 'favored_route', 'letter'],
    'All four returning-favor categories must be represented'
  );

  // Verify narrative continuity choices for home visits match authored outing choice IDs (excluding decline fallbacks)
  const declineAliases = new Set(['skip-stair-visit', 'attendant-sends-car']);
  for (const rule of LOCAL_CAMPAIGN_CHOICES) {
    const outing = getHomeOutingSpec(rule.chapterId);
    if (!outing) continue;
    const validChoiceIds = new Set(outing.choices.map((c) => c.id));
    for (const branch of rule.options) {
      if (declineAliases.has(branch)) continue;
      assert.ok(
        validChoiceIds.has(branch),
        `Narrative continuity branch "${branch}" for ${rule.chapterId} missing from home outing choices`
      );
    }
  }
});

test('home-only roster disables production/matchmaking/upkeep/idle earnings, neighbor vehicles never unlock plans, and idle views work cleanly', () => {
  let store = createFreshCampaignProfileStore('2026-10-01T08:00:00.000Z');
  store = advanceMissions(store, 'ironbloom', 1, 1);

  // Locked visits cannot open live before their unlock mission
  assert.throws(
    () => openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-2'),
    (err: unknown) => err instanceof CampaignHomeError && err.code === 'HOME_VISIT_LOCKED'
  );

  const session = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-1');
  assert.equal(session.mode, 'live');
  assert.equal(session.historicalChapterIndex, 1);
  assert.deepEqual(session.rules, DEFAULT_HOME_RULES);
  assert.deepEqual(session.getEconomy(), ZERO_HOME_ECONOMY);

  // Home roster policy strictly suppresses ALL combat production tabs, powers, buildings, units, and research
  const hudView = buildChapterRosterHudView(session.rosterPolicy);
  assert.equal(session.rosterPolicy.detachmentOnly, true);
  assert.equal(session.rosterPolicy.hasAnyProduction, false);
  assert.equal(session.rosterPolicy.maxYardTier, 0);
  assert.deepEqual(hudView.visibleTabs, []);
  assert.deepEqual(hudView.visiblePowers, []);
  assert.equal(hudView.hasAnyProduction, false);

  const mockSim = { localTeam: 0 };
  attachCampaignChapterRoster(mockSim, session.rosterPolicy);
  assert.equal(canBuildCampaignBuilding(mockSim, 0, 'power'), false);
  assert.equal(canTrainCampaignUnit(mockSim, 0, 'droid'), false);
  assert.equal(canResearchCampaignTech(mockSim, 0, 'upg_wall_t2'), false);

  // Long idle dwell produces ZERO credits, ZERO Alloy, ZERO power, ZERO upkeep, ZERO idle earnings, and does NOT start outing clock
  for (let i = 0; i < 2000; i++) session.step(50);
  assert.deepEqual(session.getEconomy(), ZERO_HOME_ECONOMY);
  assert.equal(session.getOutingState().clockStarted, false);
  assert.equal(session.getOutingState().clockElapsedMs, 0);

  // All four idle views work cleanly without unlocking future plans or locking the player
  const rosterBoard = session.inspectIdleView('roster_board', { profile: store.commands.ironbloom });
  assert.equal(rosterBoard.kind, 'roster_board');
  assert.equal(rosterBoard.completedMissionCount, 1);
  assert.equal(rosterBoard.highestUnlockedChapter, 2);

  const publicLine = session.inspectIdleView('public_line');
  assert.equal(publicLine.kind, 'public_line');
  assert.equal(publicLine.postFracture, false);
  assert.ok(publicLine.neighborhoodLine.length > 0);

  const tomorrow = session.inspectIdleView('tomorrows_work');
  assert.equal(tomorrow.kind, 'tomorrows_work');
  assert.equal(tomorrow.nextMissionId, 'ironbloom-02');
  assert.equal(tomorrow.hidesFuturePlans, true);

  // Non-blocking resident conversation drops cleanly on urgent move order and archives unread lines verbatim
  const convView = session.inspectIdleView('resident_conversation', { residentId: 'ib-clerk' });
  assert.equal(convView.kind, 'resident_conversation');
  assert.equal(convView.conversation.status, 'playing');

  const unitId = session.getUnits()[0].id;
  const moveRes = session.moveUnitToZone(unitId, 'public_line', { urgent: true });
  assert.equal(moveRes.moved, true);
  assert.deepEqual(moveRes.droppedConversationResidentIds, ['ib-clerk']);
  assert.ok(moveRes.storedUnreadLineCount >= 1);
  assert.ok(session.getConversationLog().some((e) => e.deliveryStatus === 'stored_unread'));

  // Observing parked neighbor vehicles (chapter 6 towrig & chapter 3 tank) NEVER unlocks future production plans
  for (const v of session.getParkedNeighborVehicles()) {
    const obs = session.observeNeighborVehicle(v.id, unitId);
    assert.equal(obs.observed, true);
    assert.deepEqual(obs.grantedPlanIds, []);
    assert.equal(obs.rosterMutated, false);
  }
  assert.equal(store.commands.ironbloom.earnedPlans.units.includes('towrig'), false);
  assert.equal(store.commands.ironbloom.earnedPlans.units.includes('tank'), false);
  assert.equal(canTrainCampaignUnit(mockSim, 0, 'towrig'), false);
  assert.equal(session.auditInvariants(store.commands.ironbloom).ok, true);
});

test('job acceptance, move-away cancellation, departure-bay return, re-acceptance, and direct departure', () => {
  let store = createFreshCampaignProfileStore('2026-10-01T08:00:00.000Z');
  store = advanceMissions(store, 'glassbone', 1, 1);

  const session = openHomeSessionFromStore(store, 'glassbone', 'glassbone-visit-1');
  const [carrierBike] = session.getUnits();

  // Move unit away from letter chute -> proximity check blocks accidental accept
  session.moveUnitToZone(carrierBike.id, 'departure_bay');
  const tooFar = session.acceptOuting(carrierBike.id);
  assert.equal(tooFar.accepted, false);
  assert.equal(tooFar.reason, 'OUT_OF_ACCEPT_RANGE');

  // Move to letter chute -> accept outing cleanly
  session.moveUnitToZone(carrierBike.id, 'job_accept_spot');
  const accepted = session.acceptOuting(carrierBike.id);
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.outingStatus, 'active');
  assert.equal(session.getOutingState().clockStarted, true);
  session.step(1000);
  assert.equal(session.getOutingState().clockElapsedMs, 1000);

  // Move away with cancelOutingOnMoveAway -> cleanly abandons without trapping crew
  const movedAway = session.moveUnitToZone(carrierBike.id, 'public_line', { cancelOutingOnMoveAway: true });
  assert.equal(movedAway.cancelledOuting, true);
  assert.equal(session.getOutingState().status, 'cancelled');
  assert.equal(session.getOutingState().cancelCount, 1);

  // Re-accept, stage provisional outcome, then return to painted departure bay -> hands job back & revokes provisional rewards!
  session.moveUnitToZone(carrierBike.id, 'job_accept_spot');
  assert.equal(session.acceptOuting(carrierBike.id).accepted, true);
  const staged = session.stageOutingOutcome('over-mast-uncreased');
  assert.ok(staged.provisionalRewardIds.length > 0);
  assert.ok(staged.provisionalEffects.length > 0);

  session.moveUnitToZone(carrierBike.id, 'departure_bay');
  const returned = session.returnToDepartureBay(carrierBike.id);
  assert.equal(returned.cancelled, true);
  assert.equal(returned.reason, 'returned_to_departure_bay');
  assert.deepEqual(returned.revokedRewardIds, staged.provisionalRewardIds);
  assert.equal(session.getOutingState().provisionalEffects.length, 0);
  assert.equal(session.getOutingState().provisionalRewardIds.length, 0);
  assert.equal(session.getOutingState().returnToBayCount, 1);

  // Direct departure to next briefing archives the unfinished visit as declined with zero favors paid & zero resource leak
  const departed = session.departToNextMission(store, { timestampIso: '2026-10-01T08:30:00.000Z' });
  assert.equal(departed.departed, true);
  assert.equal(departed.declinedVisitId, 'glassbone-visit-1');
  assert.equal(departed.profile.homeVisitRecords['glassbone-visit-1'].state, 'declined');
  assert.equal(departed.profile.homeVisitRecords['glassbone-visit-1'].archived, true);
  assert.equal(departed.profile.homeVisitRecords['glassbone-visit-1'].archivedFromDecline, true);
  assert.equal(readCommandHomeFavorLedger(departed.profile).allEffects.length, 0);
  assert.ok(departed.nextMissionPlan && departed.nextMissionPlan.missionId === 'glassbone-02');
  assert.equal(departed.nextMissionPlan.resourceLeakAudit.ok, true);
});

test('three visits across full campaign persist favored routes, objects, letters, scenes, survive envelope round-trip, and isolate commands', () => {
  let store = createFreshCampaignProfileStore('2026-10-02T08:00:00.000Z');
  const baselineOtherCommands = Object.fromEntries(
    CAMPAIGN_COMMAND_ORDER.filter((c) => c !== 'ironbloom').map((c) => [c, JSON.stringify(store.commands[c])])
  );

  // Mission 1 -> Visit 1 (alternative_scene + letter + carried_object)
  store = advanceMissions(store, 'ironbloom', 1, 1);
  const v1 = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-1');
  playAndStageOuting(v1, 'return-to-clerk');
  const c1 = v1.returnAndCommitOuting(store, '2026-10-02T08:15:00.000Z');
  assert.equal(c1.committed, true);
  assert.equal(c1.wasArchiveReplay, false);
  assert.ok(c1.newlyPaidRewardIds.includes('ironbloom-visit-1:favor'));
  store = c1.store;

  const launchM2 = v1.departToNextMission(store, { timestampIso: '2026-10-02T08:16:00.000Z' }).nextMissionPlan!;
  assert.equal(launchM2.missionId, 'ironbloom-02');
  assert.equal(launchM2.resourceLeakAudit.ok, true);
  assert.equal(launchM2.alternativeScenes.length, 1);
  assert.equal(launchM2.letters.length, 1);
  assert.equal(launchM2.carriedObjects.length, 1);
  assert.ok(launchM2.letters[0].letterText?.includes('Em'));

  // Missions 2..4 -> Visit 2 (favored_route + carried_object + letter)
  store = advanceMissions(store, 'ironbloom', 2, 4);
  const v2 = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-2');
  assert.equal(v2.historicalChapterIndex, 4);
  assert.equal(v2.rosterPolicy.hasAnyProduction, false);
  playAndStageOuting(v2, 'recruit-ibis-orange-stair');
  const c2 = v2.returnAndCommitOuting(store, '2026-10-02T09:15:00.000Z');
  assert.equal(c2.committed, true);
  store = c2.store;

  const launchM5 = v2.departToNextMission(store, { timestampIso: '2026-10-02T09:16:00.000Z' }).nextMissionPlan!;
  assert.equal(launchM5.missionId, 'ironbloom-05');
  assert.equal(launchM5.resourceLeakAudit.ok, true);
  assert.equal(launchM5.favoredRoutes.length, 1);
  assert.equal(launchM5.favoredRoutes[0].routeId, 'ironbloom-05:orange-stair-entrance');

  // Missions 5..7 -> Visit 3 (alternative_scene + letter + carried_object)
  store = advanceMissions(store, 'ironbloom', 5, 7);
  const v3 = openHomeSessionFromStore(store, 'ironbloom', 'ironbloom-visit-3');
  assert.equal(v3.historicalChapterIndex, 7);
  playAndStageOuting(v3, 'complete-3-station-loop-and-invite');
  const c3 = v3.returnAndCommitOuting(store, '2026-10-02T10:15:00.000Z');
  assert.equal(c3.committed, true);
  store = c3.store;

  const launchM8 = v3.departToNextMission(store, { timestampIso: '2026-10-02T10:16:00.000Z' }).nextMissionPlan!;
  assert.equal(launchM8.missionId, 'ironbloom-08');
  assert.equal(launchM8.resourceLeakAudit.ok, true);
  assert.equal(launchM8.alternativeScenes[0]?.id, 'ib-v3-scene-band-doors');

  // Missions 8..9 + Shared Ending -> Post-Fracture home idle view shows Apricot Street plate
  store = advanceMissions(store, 'ironbloom', 8, 9);
  store = recordLastFreightCard(store, {
    commandId: 'ironbloom',
    optionId: CAMPAIGN_CATALOG.ending.roadChoices.ironbloom.options[0].id,
    timestampIso: '2026-10-02T11:00:00.000Z',
  }).store;

  const postHome = openHomeSessionFromStore(store, 'ironbloom', null);
  assert.equal(postHome.mode, 'post_fracture_idle');
  const postPublic = postHome.inspectIdleView('public_line', { profile: store.commands.ironbloom });
  assert.equal(postPublic.kind, 'public_line');
  assert.equal(postPublic.postFracture, true);
  assert.ok(postPublic.epilogueDetail?.includes('Apricot Street'));

  // Serialize & parse through campaign profile persistence envelope -> 100% lossless round-trip!
  const rawEnvelope = serializeCampaignProfileEnvelope(store, { savedAtIso: '2026-10-02T11:05:00.000Z' });
  const parsed = parseAndMigrateCampaignProfiles(rawEnvelope, { nowIso: '2026-10-02T11:06:00.000Z' });
  assert.equal(parsed.status, 'loaded');

  const ledgerBefore = readCommandHomeFavorLedger(store.commands.ironbloom);
  const ledgerAfter = readCommandHomeFavorLedger(parsed.store.commands.ironbloom);
  assert.deepEqual(ledgerAfter, ledgerBefore);
  assert.equal(ledgerAfter.resolvedVisitIds.length, 3);
  assert.equal(ledgerAfter.favoredRoutes.length, 1);
  assert.equal(ledgerAfter.carriedObjects.length, 3);
  assert.equal(ledgerAfter.letters.length, 3);
  assert.equal(ledgerAfter.alternativeScenes.length, 2);
  assert.equal(ledgerAfter.storyFlags['ironbloom.ibis_recruited'], true);
  assert.equal(ledgerAfter.storyFlags['ironbloom.lodging_voter_present'], true);
  assert.ok(getHomeFavorsForMission(parsed.store.commands.ironbloom, 'ironbloom-05').length >= 3);

  // Strict per-command scoping: other 4 commands untouched, and stray cross-command flag is ignored by ledger reader
  for (const other of CAMPAIGN_COMMAND_ORDER) {
    if (other === 'ironbloom') continue;
    assert.equal(JSON.stringify(parsed.store.commands[other]), baselineOtherCommands[other]);
    assert.equal(readCommandHomeFavorLedger(parsed.store.commands[other]).allEffects.length, 0);
  }
  const contaminatedProfile = {
    ...parsed.store.commands.glassbone,
    localStoryFlags: {
      ...parsed.store.commands.glassbone.localStoryFlags,
      [encodeHomeFavorFlagKey('favored_route', 'ib-v2-route-orange-stair')]: 'recruit-ibis-orange-stair',
    },
  };
  assert.equal(readCommandHomeFavorLedger(contaminatedProfile).favoredRoutes.length, 0);
});

test('revoked rewards after checkpoint retry AND no repeated payments on commit replay or post-commit checkpoint restore', () => {
  let store = createFreshCampaignProfileStore('2026-10-03T08:00:00.000Z');
  store = advanceMissions(store, 'aurelia', 1, 4);

  const session = openHomeSessionFromStore(store, 'aurelia', 'aurelia-visit-2');
  const [limo] = session.getUnits();
  session.moveUnitToZone(limo.id, 'job_accept_spot');
  const accepted = session.acceptOuting(limo.id);
  assert.equal(accepted.accepted, true);

  // Save explicit checkpoint before choosing an outing branch
  session.performOutingStep('roll-carpet-grating', limo.id);
  const cp = session.saveCheckpoint('aurelia-v2:cp:before-rescue-choice', 'Carpet laid across viaduct grating');
  assert.equal(cp.provisionalRewardIds.length, 0);

  // Stage choice A (department-store detour) -> stages provisional letter & route rewards
  const stagedA = session.stageOutingOutcome('department-store-detour');
  assert.equal(stagedA.isArchiveReplay, false);
  assert.ok(stagedA.provisionalRewardIds.includes('aurelia-visit-2:favor'));
  assert.ok(stagedA.provisionalRewardIds.includes('aurelia-visit-2:reward:au-v2-letter-jewelry-bill'));
  assert.equal(session.getOutingState().status, 'ready_to_return');

  // Roll back to pre-choice checkpoint BEFORE commit -> uncommitted provisional rewards & effects are CLEANLY REVOKED!
  const retryBeforeCommit = session.retryFromCheckpoint('aurelia-v2:cp:before-rescue-choice');
  assert.equal(retryBeforeCommit.restored, true);
  assert.equal(retryBeforeCommit.outingStatus, 'active');
  assert.deepEqual(retryBeforeCommit.revokedRewardIds, stagedA.provisionalRewardIds);
  assert.deepEqual(
    retryBeforeCommit.revokedEffectIds,
    stagedA.provisionalEffects.map((e) => e.id)
  );
  assert.equal(session.getOutingState().provisionalEffects.length, 0);
  assert.equal(session.getOutingState().provisionalRewardIds.length, 0);
  assert.equal(session.getOutingState().selectedChoiceId, null);
  assert.ok(session.getEvents().some((e) => e.kind === 'home.rewards_revoked'));

  // Now complete step 2 and stage choice B (June drives personally) -> commit cleanly!
  session.performOutingStep('clear-promotional-ashtrays', limo.id);
  const stagedB = session.stageOutingOutcome('june-drives-personally');
  assert.ok(stagedB.provisionalRewardIds.includes('aurelia-visit-2:reward:au-v2-route-pentad-sweeper'));

  const committed = session.returnAndCommitOuting(store, '2026-10-03T08:40:00.000Z');
  assert.equal(committed.committed, true);
  assert.deepEqual(committed.blockedDuplicateRewardIds, []);
  assert.ok(committed.newlyPaidRewardIds.includes('aurelia-visit-2:favor'));
  assert.ok(committed.newlyPaidRewardIds.includes('aurelia-visit-2:reward:au-v2-route-pentad-sweeper'));
  store = committed.store;

  // Verify ONLY choice B persisted — revoked choice A's jewelry bill did NOT leak into profile!
  const ledger = readCommandHomeFavorLedger(store.commands.aurelia);
  assert.equal(ledger.letters.length, 0, 'Revoked jewelry bill letter must not leak after checkpoint retry');
  assert.equal(ledger.favoredRoutes.length, 1);
  assert.equal(ledger.favoredRoutes[0].id, 'au-v2-route-pentad-sweeper');

  // Repeating commit on the same session is blocked by paidRewardIds guard
  const duplicateCommit = session.returnAndCommitOuting(store, '2026-10-03T08:45:00.000Z');
  assert.equal(duplicateCommit.committed, false);
  assert.deepEqual(duplicateCommit.newlyPaidRewardIds, []);
  assert.ok(duplicateCommit.blockedDuplicateRewardIds.includes('aurelia-visit-2:favor'));

  // Even restoring the earlier checkpoint AFTER commit NEVER un-pays or double-pays committed rewards!
  const retryAfterCommit = session.retryFromCheckpoint('aurelia-v2:cp:before-rescue-choice');
  assert.ok(retryAfterCommit.preservedCommittedPaidRewardIds.includes('aurelia-visit-2:favor'));
  const reStaged = session.stageOutingOutcome('department-store-detour');
  assert.deepEqual(reStaged.provisionalEffects, []);
  assert.deepEqual(reStaged.provisionalRewardIds, []);
  const blockedRetryCommit = session.returnAndCommitOuting(store, '2026-10-03T08:50:00.000Z');
  assert.equal(blockedRetryCommit.committed, false);
  assert.deepEqual(blockedRetryCommit.newlyPaidRewardIds, []);
  assert.ok(blockedRetryCommit.blockedDuplicateRewardIds.includes('aurelia-visit-2:favor'));

  // Even opening a forced live session against the committed profile blocks duplicate payment
  const forcedLive = createCampaignHomeSession({
    commandId: 'aurelia',
    profile: store.commands.aurelia,
    visitId: 'aurelia-visit-2',
    mode: 'live',
  });
  playAndStageOuting(forcedLive, 'june-drives-personally');
  const blockedFresh = forcedLive.returnAndCommitOuting(store, '2026-10-03T08:55:00.000Z');
  assert.equal(blockedFresh.committed, false);
  assert.deepEqual(blockedFresh.newlyPaidRewardIds, []);
  assert.deepEqual(blockedFresh.profile.paidSideJobRewardIds, store.commands.aurelia.paidSideJobRewardIds);
  assert.equal(session.auditInvariants(store.commands.aurelia).ok, true);
});

test('archive replay of declined and completed visits uses historical chapter roster without mutating completed record', () => {
  let store = createFreshCampaignProfileStore('2026-10-04T08:00:00.000Z');
  store = advanceMissions(store, 'chitin', 1, 1);

  // Decline Visit 1 directly
  const v1 = openHomeSessionFromStore(store, 'chitin', 'chitin-visit-1');
  store = v1.departToNextMission(store, { timestampIso: '2026-10-04T08:10:00.000Z' }).store;
  assert.equal(store.commands.chitin.homeVisitRecords['chitin-visit-1'].archivedFromDecline, true);

  // Advance through Mission 4, complete Visit 2, then finish through Mission 9 & shared ending
  store = advanceMissions(store, 'chitin', 2, 4);
  const v2 = openHomeSessionFromStore(store, 'chitin', 'chitin-visit-2');
  playAndStageOuting(v2, 'silk-wrapped-sour-brine');
  store = v2.returnAndCommitOuting(store, '2026-10-04T09:00:00.000Z').store;

  store = advanceMissions(store, 'chitin', 5, 9);
  store = recordLastFreightCard(store, {
    commandId: 'chitin',
    optionId: CAMPAIGN_CATALOG.ending.roadChoices.chitin.options[0].id,
    timestampIso: '2026-10-04T11:00:00.000Z',
  }).store;

  const standingBefore = store.commands.chitin;

  // Replay declined Visit 1 from archive -> historical chapter 1 roster, hears BOTH endings without mutating completed record!
  const replayDeclined = openHomeSessionFromStore(store, 'chitin', 'chitin-visit-1');
  assert.equal(replayDeclined.mode, 'archive_replay');
  assert.equal(replayDeclined.historicalChapterIndex, 1);
  assert.deepEqual(replayDeclined.historicalChapterPlans, buildChapterPlansForMission('chitin', 1));
  assert.equal(replayDeclined.rosterPolicy.hasAnyProduction, false);

  const stageMoon = playAndStageOuting(replayDeclined, 'keep-mechanical-moon');
  assert.equal(stageMoon.isArchiveReplay, true);
  assert.deepEqual(stageMoon.provisionalEffects, []);
  assert.deepEqual(stageMoon.provisionalRewardIds, []);

  const heard1 = replayDeclined.returnAndCommitOuting(store, '2026-10-04T12:00:00.000Z');
  assert.equal(heard1.wasArchiveReplay, true);
  assert.deepEqual(heard1.newlyPaidRewardIds, []);
  assert.deepEqual(heard1.committedEffects, []);
  assert.equal(heard1.visitRecord!.state, 'declined');
  assert.equal(heard1.visitRecord!.archivedFromDecline, true);
  assert.equal(heard1.visitRecord!.archiveEndingHeard, true);
  assert.deepEqual(heard1.visitRecord!.heardChoiceIds, ['keep-mechanical-moon']);
  assert.equal(heard1.visitRecord!.revisitCount, 1);

  // Completed missions, standing Chapter 9 plans, Visit 2 favors, paid rewards, and freight card stay 100% untouched!
  assert.deepEqual(heard1.profile.completedMissionIds, standingBefore.completedMissionIds);
  assert.deepEqual(heard1.profile.earnedPlans, standingBefore.earnedPlans);
  assert.deepEqual(heard1.profile.paidSideJobRewardIds, standingBefore.paidSideJobRewardIds);
  assert.deepEqual(heard1.profile.localStoryFlags, standingBefore.localStoryFlags);
  assert.deepEqual(
    heard1.profile.homeVisitRecords['chitin-visit-2'],
    standingBefore.homeVisitRecords['chitin-visit-2']
  );
  assert.deepEqual(heard1.profile.lastFreightCard, standingBefore.lastFreightCard);
  assert.equal(replayDeclined.auditInvariants(heard1.profile).ok, true);

  // Also replay already-completed Visit 2 to hear the alternate branch -> preserves original choiceId & paid rewards!
  const replayCompleted = openHomeSessionFromStore(heard1.store, 'chitin', 'chitin-visit-2');
  assert.equal(replayCompleted.mode, 'archive_replay');
  assert.equal(replayCompleted.historicalChapterIndex, 4);
  playAndStageOuting(replayCompleted, 'pool-or-pond-reply');
  const heard2 = replayCompleted.returnAndCommitOuting(heard1.store, '2026-10-04T12:15:00.000Z');
  assert.equal(heard2.wasArchiveReplay, true);
  assert.equal(heard2.visitRecord!.state, 'completed');
  assert.equal(heard2.visitRecord!.choiceId, 'silk-wrapped-sour-brine');
  assert.deepEqual(heard2.visitRecord!.heardChoiceIds, ['silk-wrapped-sour-brine', 'pool-or-pond-reply']);
  assert.deepEqual(heard2.newlyPaidRewardIds, []);
  assert.deepEqual(heard2.profile.paidSideJobRewardIds, standingBefore.paidSideJobRewardIds);
  assert.deepEqual(heard2.profile.localStoryFlags, standingBefore.localStoryFlags);
});

test('zero resource leakage into next battle across borrowed home vehicles, long idles, and leak auditor', () => {
  // Rustborn Visit 1 issues a borrowed Heavy Salvage Tow-Rig (production locked until Mission 3!)
  let store = createFreshCampaignProfileStore('2026-10-05T08:00:00.000Z');
  store = advanceMissions(store, 'rustborn', 1, 1);

  const session = openHomeSessionFromStore(store, 'rustborn', 'rustborn-visit-1');
  const borrowedTowRig = session.getUnits().find((u) => u.unitType === 'towrig');
  assert.ok(borrowedTowRig && borrowedTowRig.borrowedFromLaterChapter && borrowedTowRig.homeIssuedOnly);

  // Observe parked neighbor vehicles (Land-Train MCV & Thunderhead Siege) and idle 500 ticks
  for (const v of session.getParkedNeighborVehicles()) session.observeNeighborVehicle(v.id);
  for (let i = 0; i < 500; i++) session.step(50);

  playAndStageOuting(session, 'four-teeth-full-dive');
  const committed = session.returnAndCommitOuting(store, '2026-10-05T08:20:00.000Z');
  const departed = session.departToNextMission(committed.store, { timestampIso: '2026-10-05T08:21:00.000Z' });
  const plan = departed.nextMissionPlan!;
  const m2Spec = getCampaignMission('rustborn-02')!;

  assert.equal(plan.missionId, 'rustborn-02');
  assert.equal(plan.economy.credits, m2Spec.economy.credits);
  assert.equal(plan.economy.alloy, m2Spec.economy.alloy);
  assert.equal(plan.economy.basePreset, m2Spec.economy.basePreset);
  assert.equal(plan.powerStartsFresh, true);
  assert.deepEqual(plan.homeUnitsCarriedOver, []);
  assert.equal(
    plan.chapterPlans.units.includes('towrig'),
    false,
    'Borrowed Visit 1 Tow-Rig must not leak into Mission 2 plans'
  );
  assert.equal(
    plan.chapterPlans.units.includes('mcv'),
    false,
    'Neighbor Land-Train must not leak into Mission 2 plans'
  );
  assert.equal(
    plan.chapterPlans.units.includes('siege'),
    false,
    'Neighbor Howitzer must not leak into Mission 2 plans'
  );
  assert.equal(plan.resourceLeakAudit.ok, true);
  assert.equal(plan.favoredRoutes[0]?.id, 'rb-v1-route-turnout-tickets');
  assert.equal(plan.carriedObjects[0]?.id, 'rb-v1-obj-mirror-house');

  // Verify auditHomeToBattleIsolation catches tampered credits, Alloy, leaked home units, and leaked unearned plans
  const tamperedAudit = auditHomeToBattleIsolation(session, {
    ...plan,
    economy: { ...plan.economy, credits: plan.economy.credits + 500, alloy: plan.economy.alloy + 250 },
    homeUnitsCarriedOver: [borrowedTowRig as unknown as never],
    chapterPlans: { ...plan.chapterPlans, units: [...plan.chapterPlans.units, 'towrig'] },
  });
  assert.equal(tamperedAudit.ok, false);
  assert.equal(tamperedAudit.creditsMatchMissionSpec, false);
  assert.equal(tamperedAudit.alloyMatchMissionSpec, false);
  assert.equal(tamperedAudit.homeUnitsLeaked, 1);
  assert.ok(tamperedAudit.unearnedPlansLeaked >= 1);

  // Verify deterministic session serialization & restore round-trip
  const snap = session.serializeState();
  const cloneSession = openHomeSessionFromStore(store, 'rustborn', 'rustborn-visit-1');
  cloneSession.restoreState(snap);
  assert.deepEqual(cloneSession.serializeState(), snap);
});

test('declining every home job leaves all 9 missions and the shared ending 100% winnable across all 5 commands', () => {
  const report = verifyAllDeclinedCampaignWinnability();
  assert.equal(report.ok, true, `Expected all 5 declined routes winnable: ${JSON.stringify(report)}`);

  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const res = report.commands[commandId];
    assert.equal(res.winnable, true, `${commandId} failed: ${res.issues.join('; ')}`);
    assert.equal(res.completedMissions, 9);
    assert.deepEqual(res.declinedVisitIds, [
      `${commandId}-visit-1` as CampaignHomeVisitId,
      `${commandId}-visit-2` as CampaignHomeVisitId,
      `${commandId}-visit-3` as CampaignHomeVisitId,
    ]);
    assert.equal(res.allDeclinedArchived, true);
    assert.equal(res.endingUnlocked, true);
    assert.equal(res.endingCompleted, true);
    assert.equal(res.fullChapterPlansIntact, true);
    assert.equal(res.zeroFavorsRequired, true);
    assert.equal(res.zeroResourceLeaks, true);
    assert.equal(res.archiveReplayPreservesRecord, true);
    assert.equal(res.otherCommandsUntouched, true);
    assert.deepEqual(res.issues, []);
  }

  // Also sanity-check prepareNextMissionLaunch rejects cross-command requests cleanly
  const fresh = createFreshCampaignProfileStore();
  assert.throws(
    () => prepareNextMissionLaunch(fresh.commands.ironbloom, 'glassbone-01'),
    (err: unknown) => err instanceof CampaignHomeError && err.code === 'COMMAND_MISMATCH'
  );
});

test('all 5 commands complete all 3 visits end-to-end with zero resource leaks, unique paid rewards, and clean persistence', () => {
  let store = createFreshCampaignProfileStore('2026-10-06T08:00:00.000Z');
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const visitChapters: readonly [CampaignMissionIndex, CampaignHomeVisitId][] = [
      [1, `${commandId}-visit-1` as CampaignHomeVisitId],
      [4, `${commandId}-visit-2` as CampaignHomeVisitId],
      [7, `${commandId}-visit-3` as CampaignHomeVisitId],
    ];
    let prevMission = 0;
    for (const [unlockIdx, visitId] of visitChapters) {
      store = advanceMissions(store, commandId, (prevMission + 1) as CampaignMissionIndex, unlockIdx);
      prevMission = unlockIdx;

      const session = openHomeSessionFromStore(store, commandId, visitId);
      assert.equal(session.historicalChapterIndex, unlockIdx);
      assert.equal(session.rosterPolicy.hasAnyProduction, false);
      const firstChoice = session.outingSpec!.choices[0];
      playAndStageOuting(session, firstChoice.id);
      const committed = session.returnAndCommitOuting(store, `2026-10-06T09:0${unlockIdx}:00.000Z`);
      assert.equal(committed.committed, true, `${visitId} failed to commit`);
      assert.ok(committed.newlyPaidRewardIds.includes(`${visitId}:favor`));
      assert.deepEqual(committed.blockedDuplicateRewardIds, []);
      store = committed.store;

      const departed = session.departToNextMission(store, {
        timestampIso: `2026-10-06T09:1${unlockIdx}:00.000Z`,
      });
      assert.equal(departed.declinedVisitId, null);
      assert.ok(departed.nextMissionPlan && departed.nextMissionPlan.resourceLeakAudit.ok);
      assert.equal(session.auditInvariants(departed.profile).ok, true);
    }

    const ledger = readCommandHomeFavorLedger(store.commands[commandId]);
    assert.equal(ledger.resolvedVisitIds.length, 3, `${commandId} should resolve all 3 home visits`);
    assert.equal(ledger.declinedVisitIds.length, 0);
    assert.ok(ledger.allEffects.length >= 6, `${commandId} should accumulate returning favors across 3 visits`);
    assert.ok(ledger.paidRewardIds.length >= 9);
  }

  const envelope = serializeCampaignProfileEnvelope(store, { savedAtIso: '2026-10-06T12:00:00.000Z' });
  const hydrated = parseAndMigrateCampaignProfiles(envelope, { nowIso: '2026-10-06T12:01:00.000Z' });
  assert.equal(hydrated.status, 'loaded');
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    assert.deepEqual(
      readCommandHomeFavorLedger(hydrated.store.commands[commandId]),
      readCommandHomeFavorLedger(store.commands[commandId])
    );
  }
});
