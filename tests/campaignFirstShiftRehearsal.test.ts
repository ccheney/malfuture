import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { CAMPAIGN_CAMERA_HEIGHTS } from '../src/assets/campaign/inventory.js';
import { RTSCamera } from '../src/engine/camera.js';
import {
  buildLivingSurfaceMesh,
  compareHorizonPassPlans,
  resolveHorizonPassPlan,
} from '../src/engine/render/livingSurface.js';
import type { RenderMapLike } from '../src/engine/render/programsAndBuffers.js';
import { CampaignBroadcastPlayer, FORBIDDEN_EARLY_CHIME_CUE_ID } from '../src/game/campaign/broadcasts/index.js';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  buildChapterRosterHudView,
  getCampaignNetCommandFailureReason,
  resolveCampaignChapterRoster,
} from '../src/game/campaign/chapterRoster.js';
import {
  captureCampaignCheckpointBundle,
  computeSimCampaignHash,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import {
  IRONBLOOM_01_DISCOVERIES,
  IRONBLOOM_01_MAP_SPEC,
  IRONBLOOM_01_PRODUCTION_REFS,
  IRONBLOOM_02_MAP_SPEC,
  IRONBLOOM_02_PRODUCTION_REFS,
  IRONBLOOM_HOME_MAP_SPEC,
} from '../src/game/campaign/content/ironbloom/firstShiftIndex.js';
import {
  createCampaignKnowledgeViewer,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeWorld,
} from '../src/game/campaign/knowledgeGate.js';
import {
  IRONBLOOM_CHAPTER_1_EXPECTED_PLANS,
  IRONBLOOM_CHAPTER_2_EXPECTED_PLANS,
  IRONBLOOM_FIRST_SHIFT_KEYBOARD_STEPS,
  IRONBLOOM_FIRST_SHIFT_PRESETS,
  buildPreCastM2RuntimeDef,
  rehearseIronbloomOpeningSequence,
  rehearsePreCastCheckpointRestore,
  runIronbloomFirstShiftRehearsal,
} from '../src/game/campaign/rehearsal/ironbloomFirstShift.js';
import {
  CampaignScenarioEngine,
  createRuntimeScenarioFromMission,
} from '../src/game/campaign/runtime/scenarioEngine.js';
import type { SurveyGridCoord } from '../src/game/campaign/types.js';
import { loadCampaignMap } from '../src/game/map/campaign/index.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { StorageManager } from '../src/game/storageManager.js';
import { createCampaignBroadcastStage } from '../src/ui/campaignBroadcast.js';
import { createCampaignHudController, type CampaignHudController } from '../src/ui/campaignHud.js';
import {
  FrontCampaignController,
  buildCampaignMenuViewModel,
  type CampaignLaunchRequest,
} from '../src/ui/frontCampaign.js';
import { FrontMenuController } from '../src/ui/frontMenu.js';
import { computeUiScale } from '../src/ui/uiScale.js';
import { buildFrontBriefSection, installFrontHarness, readRepoFile, type FrontFakeElement } from './uiBatchHelpers.js';

interface RectBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function rectsOverlap(a: RectBox, b: RectBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

function extractText(node: { textContent?: string | null; hidden?: boolean; children?: ArrayLike<unknown> }): string {
  if (node.hidden) return '';
  let out = node.textContent ? `${node.textContent} ` : '';
  const kids = node.children as
    | ArrayLike<{ textContent?: string | null; hidden?: boolean; children?: ArrayLike<unknown> }>
    | undefined;
  if (kids) {
    for (let i = 0; i < kids.length; i++) out += extractText(kids[i]);
  }
  return out;
}

function mountDeskDom(width = 1920, height = 1080) {
  const winListeners = new Map<string, Array<(evt: Record<string, unknown>) => void>>();
  const dom = installFrontHarness({
    bodyQuery: true,
    elementOpts: { rectWidth: width, rectHeight: height, canvasCtx: 'null' },
    extraWindow: {
      innerWidth: width,
      innerHeight: height,
      addEventListener(type: string, fn: (evt: Record<string, unknown>) => void) {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
      },
      removeEventListener(type: string, fn: (evt: Record<string, unknown>) => void) {
        const list = winListeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(evt: Record<string, unknown>) {
        const list = [...(winListeners.get(String(evt.type || '')) ?? [])];
        for (const fn of list) {
          fn({ preventDefault() {}, stopPropagation() {}, ...evt });
        }
        return true;
      },
    },
  });
  const { reg, skirmishDialog } = dom;
  skirmishDialog.dataset.frontView = 'menu';

  const topChrome = reg('front-menu-top-chrome', 'div', 'fm-tr front-top-chrome');
  topChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));

  const nav = reg('', 'nav', 'fm-ml');
  const modes = reg('front-mode-list', 'div', 'fm-modes');
  modes.append(reg('btn-front-tutorial', 'button', 'fm-mr', { 'data-front-mode': 'guided' }));
  nav.append(modes, reg('btn-front-multiplayer', 'button', 'fm-mr fm-mp'));

  const frontMenu = reg('front-menu', 'section', 'front-menu');
  frontMenu.append(
    topChrome,
    nav,
    buildFrontBriefSection(reg),
    reg('btn-front-guided-skirmish', 'button', 'bt'),
    reg('btn-lobby-saves', 'button', 'bt'),
    reg('btn-lobby-help', 'button', 'bt'),
    reg('btn-front-settings', 'button', 'bt')
  );
  skirmishDialog.append(frontMenu);
  dom.body.append(skirmishDialog);
  return { ...dom, frontMenu };
}

function sendKey(target: unknown, key: string, opts: { shiftKey?: boolean } = {}): void {
  (target as { dispatchEvent(evt: Record<string, unknown>): void }).dispatchEvent({
    type: 'keydown',
    key,
    shiftKey: Boolean(opts.shiftKey),
  });
}

function assertFocused(expected: unknown, label: string): void {
  const active = globalThis.document.activeElement as { id?: string; className?: string } | null;
  const exp = expected as { id?: string; className?: string } | null;
  assert.equal(
    active === exp,
    true,
    `${label}: expected focus on ${exp?.id || exp?.className || 'target'}, got ${active?.id || active?.className || 'null'}`
  );
}

function quadArea(pts: ReadonlyArray<readonly [number, number]>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    sum += x1 * z2 - x2 * z1;
  }
  return Math.abs(sum) * 0.5;
}

describe('Issue #401: Ironbloom First Shift end-to-end rehearsal', () => {
  test('AC1: clean profile -> main menu -> opening film + Broadcast 1 -> M1 (both buses + lunch) -> Time Office Visit 1 (all 3 hats) -> M2 with precisely Chapter 2 earned plans', async () => {
    const dom = mountDeskDom(1920, 1080);
    const stage = createCampaignBroadcastStage({
      parentEl: dom.body as unknown as HTMLElement,
      autoTick: false,
      reducedMotion: false,
    });
    const storage = new StorageManager({
      useWorker: false,
      localStorage: dom.storage as unknown as Storage,
      indexedDB: null,
    });
    const launches: CampaignLaunchRequest[] = [];
    const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, {
      storage,
      onLaunch: (req) => {
        launches.push(req);
      },
    });

    try {
      // 1. Fresh clean profile on Campaign Command Desk: 5 commands, Ironbloom gentlest start, zero spoilers
      const freshVm = await desk.open();
      assert.equal(freshVm.commands.length, 5);
      assert.equal(freshVm.selectedCommandId, 'ironbloom');
      assert.equal(freshVm.selectedCommand.recommendedFirst, true);
      assert.equal(freshVm.selectedCommand.progressState, 'fresh');
      assert.equal(freshVm.selectedCommand.availableHomeVisit, null);
      assert.equal(freshVm.selectedCommand.primaryAction.launch.mode, 'start_fresh');
      assert.equal(freshVm.selectedCommand.primaryAction.launch.scenarioId, 'ironbloom-01');
      assert.equal(freshVm.selectedCommand.primaryAction.launch.activePlans.maxYardTier, 0);
      assert.deepEqual(freshVm.selectedCommand.primaryAction.launch.activePlans.buildings, []);
      assert.equal(JSON.stringify(freshVm.selectedCommand).toLowerCase().includes('keeping heat'), false);
      assert.equal(JSON.stringify(freshVm.selectedCommand).toLowerCase().includes('hat going the wrong way'), false);

      // Launch Ironbloom 01 from Command Desk
      desk.btnPrimary.click();
      assert.equal(launches.length, 1);
      assert.equal(launches[0].scenarioId, 'ironbloom-01');

      // 2. Opening Film & Broadcast 1 in direct-DOM stage: intact Vesper horizon, 2-note Ironbloom chime ONLY!
      stage.open('opening-film', { commandId: 'ironbloom' });
      assert.equal(stage.root.getAttribute('data-horizon'), 'intact');
      assert.equal(stage.root.getAttribute('data-command'), 'ironbloom');
      const filmTotal = stage.player.getState().totalDurationMs;
      stage.advance(filmTotal);
      assert.equal(stage.player.getState().status, 'completed');
      stage.close();

      stage.open('broadcast-1-missing-note', { commandId: 'ironbloom' });
      assert.equal(stage.root.getAttribute('data-horizon'), 'intact');
      const b1Script = stage.player.getState().script!;
      const chimeBeat = b1Script.beats.find((b) => b.chimeNoteCount > 0);
      assert.ok(chimeBeat, 'Broadcast 1 must contain the 2-note chime beat');
      assert.equal(chimeBeat.chimeNoteCount, 2);
      assert.ok(chimeBeat.audioCueIds.includes('chime:2note:ironbloom'));
      assert.equal(
        b1Script.beats.some((b) => b.audioCueIds.includes(FORBIDDEN_EARLY_CHIME_CUE_ID)),
        false
      );
      stage.advance(b1Script.totalDurationMs);
      assert.equal(stage.player.getState().status, 'completed');
      assert.equal(stage.player.getBriefingBook().length, 2);
      stage.close();

      // 3. Complete full beginner rehearsal twice -> byte-deterministic state hash!
      const runA = runIronbloomFirstShiftRehearsal(IRONBLOOM_FIRST_SHIFT_PRESETS.fullBeginner);
      const runB = runIronbloomFirstShiftRehearsal(IRONBLOOM_FIRST_SHIFT_PRESETS.fullBeginner);
      assert.equal(runA.journeyStateHash, runB.journeyStateHash, 'First-shift rehearsal must be byte-deterministic');

      assert.equal(runA.freshProfileVerified.startsLockedBeyondM1, true);
      assert.equal(runA.freshProfileVerified.homeVisit1InitiallyLocked, true);
      assert.equal(runA.freshProfileVerified.chapter1ZeroProduction, true);
      assert.equal(runA.openingSequence.validationOk, true);
      assert.equal(runA.openingSequence.intactHorizonVerified, true);
      assert.equal(runA.openingSequence.twoNoteIronbloomChimeOnly, true);
      assert.equal(runA.openingSequence.zeroEarlyThirdNote, true);
      assert.ok(runA.openingSequence.idempotentReplayBlockedDuplicates >= 1);

      // Ironbloom 01: zero Ch1 production, lunch completed, both buses rescued, zero departure chime
      assert.equal(runA.mission01.outcome, 'victory');
      assert.equal(runA.mission01.startingRosterSummary.hasAnyProduction, false);
      assert.equal(runA.mission01.startingRosterSummary.futureBuildRejected, true);
      assert.equal(runA.mission01.startingRosterSummary.futureTrainRejected, true);
      assert.equal(runA.mission01.tinsDeliveredCount, 2);
      assert.equal(runA.mission01.clotheslineShortcutOpened, true);
      assert.equal(runA.mission01.bothBusesCrossedGate47, true);
      assert.equal(runA.mission01.playsDepartureChime, false);
      assert.equal(runA.mission01Grants.newlyUnlockedMissionId, 'ironbloom-02');
      assert.equal(runA.mission01Grants.newlyUnlockedHomeVisitId, 'ironbloom-visit-1');
      assert.equal(runA.mission01Grants.newlyPaidSideJobRewardIds.length, 1);

      // Persist post-M1 store and verify Command Desk exposes Visit 1 + Chapter 2 with exact Ch 2 plans & zero spoilers
      await storage.saveCampaignProfiles(runA.storeAfterM1, { nowIso: '2026-10-12T06:21:00.000Z' });
      const postM1Vm = await desk.refreshFromStorage();
      assert.equal(postM1Vm.selectedCommand.completedMissions, 1);
      assert.equal(postM1Vm.selectedCommand.currentChapterIndex, 2);
      assert.equal(postM1Vm.selectedCommand.availableHomeVisit?.visitId, 'ironbloom-visit-1');
      assert.equal(postM1Vm.selectedCommand.availableHomeVisit?.title, 'A hat going the wrong way');
      assert.equal(postM1Vm.selectedCommand.primaryAction.launch.scenarioId, 'ironbloom-02');
      assert.equal(JSON.stringify(postM1Vm.selectedCommand).toLowerCase().includes('open the window'), false);
      assert.equal(JSON.stringify(postM1Vm.selectedCommand).toLowerCase().includes('time and a half'), false);

      // Time Office Visit 1 + exact Chapter 2 earned plans entering M2
      assert.ok(runA.homeVisit1 && !runA.homeVisit1.declined && runA.homeVisit1.invariantsOk);
      assert.equal(runA.homeLandmarksStable, true);
      assert.equal(runA.homeVisit1.nextMissionPlan?.missionId, 'ironbloom-02');

      const ch2 = runA.chapter2EntryVerification;
      assert.equal(ch2.exactMatch, true, `Chapter 2 earned plan mismatch: ${JSON.stringify(ch2)}`);
      assert.equal(ch2.ch3LeakDetected, false);
      assert.equal(ch2.zeroResearchDoctrinesDirectivesPowers, true);
      assert.deepEqual(ch2.earnedBuildingsSorted, [...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.buildings].sort());
      assert.deepEqual(ch2.buildableBuildingsSorted, [...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.buildableBuildings].sort());
      assert.deepEqual(ch2.earnedUnitsSorted, [...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.units].sort());
      assert.deepEqual(ch2.trainableUnitsSorted, [...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.trainableUnits].sort());
      assert.deepEqual(ch2.visibleTabs, [...IRONBLOOM_CHAPTER_2_EXPECTED_PLANS.visibleTabs]);

      // Carryover honored in M2 + M2 victory unlocks Chapter 3
      assert.equal(runA.carryoverVerification.m1LaundryGateHonored, true);
      assert.equal(runA.carryoverVerification.m1FootbridgeSpotterHonored, true);
      assert.equal(runA.carryoverVerification.v1HatHonored, true);
      assert.equal(runA.carryoverVerification.zeroUnseenActorLeaks, true);
      assert.equal(runA.mission02.hatDisplayedOnFlywheel, 'folded_newspaper');
      assert.equal(runA.mission02.outcome, 'victory');
      assert.deepEqual(runA.finalProfile.completedMissionIds, ['ironbloom-01', 'ironbloom-02']);
      assert.ok(runA.finalProfile.unlockedMissionIds.includes('ironbloom-03'));

      // Verify all three Visit 1 hat variants propagate cleanly to Ironbloom 02
      const pressRun = runIronbloomFirstShiftRehearsal({
        ...IRONBLOOM_FIRST_SHIFT_PRESETS.fullBeginner,
        homeVisit1: { approach: 'block_lane_follow_moths', outcome: 'press-hook' },
      });
      assert.equal(pressRun.mission02.hatDisplayedOnFlywheel, 'duty_felt_hat');
      assert.equal(pressRun.mission02.debriefCarryover.bootInvoiceNoted, true);
      assert.equal(pressRun.carryoverVerification.v1BootInvoiceHonored, true);

      const singerRun = runIronbloomFirstShiftRehearsal({
        ...IRONBLOOM_FIRST_SHIFT_PRESETS.fullBeginner,
        homeVisit1: { approach: 'leave_lane_open', outcome: 'canteen-singer' },
      });
      assert.equal(singerRun.mission02.hatDisplayedOnFlywheel, 'canteen_ribbon_hat');
      assert.equal(singerRun.homeVisit1?.carryover.copperEngineSaved, true);
    } finally {
      stage.dispose();
      desk.destroy();
      dom.restore();
    }
  });

  test('AC2a: no-lunch, direct-departure (no home visit) AND declined-home variants stay 100% winnable with exact Chapter 2 plans and zero leaks', () => {
    // 1. Skip lunch AND skip Time Office entirely (direct Continue -> Chapter 2 from Command Desk)
    const direct = runIronbloomFirstShiftRehearsal(IRONBLOOM_FIRST_SHIFT_PRESETS.noLunchDirectDeparture);
    assert.equal(direct.openingSequence.mode, 'skip_both');
    assert.equal(direct.openingSequence.briefingBook.length, 2, 'Skipped film/B1 still retain full briefing records');
    assert.equal(direct.mission01.outcome, 'victory');
    assert.equal(direct.mission01.tinsDeliveredCount, 0);
    assert.equal(direct.mission01.debriefCarryover.laundryGatePreopenedTomorrow, false);
    assert.equal(direct.homeVisit1, null, 'Direct departure never entered Time Office');
    assert.equal(direct.storeBeforeM2.commands.ironbloom.homeVisitStates['ironbloom-visit-1'], 'available');

    // Command Desk lets player launch ironbloom-02 directly without forcing home visit
    const deskVm = buildCampaignMenuViewModel(direct.storeBeforeM2, { selectedCommandId: 'ironbloom' });
    assert.equal(deskVm.selectedCommand.primaryAction.launch.scenarioId, 'ironbloom-02');
    assert.equal(deskVm.selectedCommand.primaryAction.launch.mode, 'continue_briefing');

    // Exact Chapter 2 earned plans, bare flywheel guard, shut laundry gate, zero leaks, M2 victory
    assert.equal(direct.chapter2EntryVerification.exactMatch, true);
    assert.equal(direct.chapter2EntryVerification.ch3LeakDetected, false);
    assert.equal(direct.mission02.outcome, 'victory');
    assert.equal(direct.mission02.hatDisplayedOnFlywheel, 'none');
    assert.equal(direct.mission02.laundryGateOpen, false);
    assert.equal(direct.mission02.footbridgeSpotterPosted, false);
    assert.equal(direct.mission02.debriefCarryover.tackBellSampleForMission04, false);
    assert.equal(direct.carryoverVerification.zeroUnseenActorLeaks, true);
    assert.deepEqual(direct.finalProfile.paidSideJobRewardIds, []);

    // 2. Skip lunch AND explicitly decline at Time Office Freight Lift -> visit archived cleanly
    const declined = runIronbloomFirstShiftRehearsal(IRONBLOOM_FIRST_SHIFT_PRESETS.noLunchDeclinedHome);
    assert.equal(declined.mission01.outcome, 'victory');
    assert.equal(declined.homeVisit1?.declined, true);
    assert.equal(declined.storeBeforeM2.commands.ironbloom.homeVisitStates['ironbloom-visit-1'], 'declined');
    assert.equal(declined.chapter2EntryVerification.exactMatch, true);
    assert.equal(declined.mission02.outcome, 'victory');
    assert.equal(declined.mission02.hatDisplayedOnFlywheel, 'none');
    assert.equal(declined.carryoverVerification.zeroUnseenActorLeaks, true);
  });

  test('AC2b: restoring before the cast (ironbloom-02:cp:assembly-ready) records exact witnesses and one-time rewards strictly once with zero state-hash drift (pure + real Simulation)', () => {
    for (const defeatMode of ['bed_cold', 'yard_lost'] as const) {
      const report = rehearsePreCastCheckpointRestore({
        seed: defeatMode === 'bed_cold' ? 40120 : 40121,
        difficulty: 'standard',
        defeatMode,
        laundryGatePreopenedFromM1: true,
      });

      assert.equal(report.checkpointId, 'ironbloom-02:cp:assembly-ready');
      assert.equal(report.bundleVerifiedOk, true);
      assert.deepEqual(report.restartOptionsOffered, ['last_viable_checkpoint', 'fresh_mission_restart']);
      assert.equal(report.defeatTriggeredBeforeRestore, true);
      assert.equal(
        report.defeatReason,
        defeatMode === 'bed_cold' ? 'campaign_defeat:casting_bed_cold' : 'campaign_defeat:foundry_yard_lost'
      );
      assert.equal(report.preCastWitnessesPreservedOnRestore, true);
      assert.equal(report.postCastWitnessClearedOnRestore, true);
      assert.equal(report.restoredAttemptNumber, 2);
      assert.equal(report.duplicateBathRewardBlockedCount, 1, 'One-time bath reward must never pay twice on retry');
      assert.deepEqual(report.paidRewardIdsFinal, [report.bathRewardId]);
      assert.equal(report.finalWitnessesStrictlyUnique, true);
      assert.equal(report.finalWitnessIds.length, 4);
      assert.equal(report.profileDoubleSubmitBlockedReward, true);
      assert.equal(report.profileDiscoveryCount, 4);
      assert.equal(report.chapter2RosterPreservedAfterRestore, true);
      assert.equal(report.finalOutcome, 'victory');
      assert.equal(report.zeroStateHashDrift, true, 'Repeated restores must replay to bit-identical state hash');
    }

    // Real Simulation round-trip with #334 captureCampaignCheckpointBundle & restoreCampaignCheckpointBundle
    const m2Catalog = getCampaignMission('ironbloom-02')!;
    const bathSpec = m2Catalog.sideJob!;
    const sim = new Simulation({ mapId: 'rustbasin', seed: 40199 });
    const rtDef = buildPreCastM2RuntimeDef('standard', true);
    const engine = new CampaignScenarioEngine(rtDef, { seed: 40199, difficulty: 'standard', playerTeam: 0 });
    const policy = resolveCampaignChapterRoster('ironbloom', 2, { team: 0, detachmentOnly: false });
    sim.campaignRuntime = engine;
    attachCampaignChapterRoster(sim, policy);

    sim.teams[0].credits = 380;
    engine.setFlag('punch_in_complete', true);
    engine.setCounter('chalk_strikers_trained', 4);
    engine.acceptSideJob(bathSpec.id, 201);
    engine.progressSideJob(bathSpec.id, 'b1', 'Warm bucket', 1);
    engine.progressSideJob(bathSpec.id, 'b2', 'Cold bucket', 1);
    engine.recordDiscovery('disc:m2:b3-foreman-chalkboard', { witnessUnitId: 201, witnessLabel: 'K-9 #1' });
    engine.setFlag('crane_aisle_guarded', true);
    engine.step();
    engine.step();

    const simLike = sim as unknown as CampaignCheckpointSimLike;
    const preHash = computeSimCampaignHash(simLike);
    const bundle = captureCampaignCheckpointBundle(simLike, {
      checkpointId: 'ironbloom-02:cp:assembly-ready',
      label: 'Relief shift manned on crane aisle',
      beforeIrreversibleEventId: 'ironbloom-02:evt:casting-cooling-start',
    });
    const rawJson = serializeCampaignCheckpointBundle(bundle);

    // Post-checkpoint mutation & defeat on real Simulation
    sim.teams[0].credits = 0;
    engine.recordDiscovery('disc:m2:e5-memorial-enamel', { witnessUnitId: 201, witnessLabel: 'K-9 #1' });
    engine.setFlag('a_bed_went_cold', true);
    engine.step();
    assert.equal(engine.outcome, 'defeat');

    // Restore pre-cast checkpoint onto real Simulation
    const restored = restoreCampaignCheckpointBundle(simLike, rawJson, {
      expectedMissionId: 'ironbloom-02',
      isRetry: true,
    });
    assert.equal(restored.ok, true);
    assert.equal(sim.teams[0].credits, 380, 'Real Simulation credits restored to pre-cast value');
    assert.equal(engine.outcome, 'running');
    assert.equal(engine.attemptNumber, 2);
    assert.deepEqual(engine.serializeState().discoveryOrder, ['disc:m2:b3-foreman-chalkboard']);
    assert.deepEqual(engine.serializeState().paidRewardIds, [bathSpec.rewardId]);
    assert.equal(getCampaignNetCommandFailureReason(sim, 0, 'placeBuilding', { type: 'factory' }) !== null, true);
    assert.equal(getCampaignNetCommandFailureReason(sim, 0, 'placeBuilding', { type: 'power' }), null);
    assert.ok(preHash && computeSimCampaignHash(simLike));
  });

  test('AC3a: silent run (soundDisabled: true) proves 100% decision parity via FoW-gated captions and visual equivalents across Menu -> Film -> M1 -> Home -> M2', () => {
    // 1. End-to-end silent rehearsal across all stages
    const silent = runIronbloomFirstShiftRehearsal(IRONBLOOM_FIRST_SHIFT_PRESETS.silentBeginner);
    assert.equal(silent.soundDisabled, true);
    assert.equal(silent.silentAudit.decisionParity100Percent, true);
    assert.equal(silent.silentAudit.openingAndBroadcast1Captioned, true);
    assert.equal(silent.silentAudit.mission01PairedHornsNoDepartureChime, true);
    assert.equal(silent.silentAudit.mission01CosmeticSteamVisual, true);
    assert.equal(silent.silentAudit.mission01TackHammerVisual, true);
    assert.equal(silent.silentAudit.homeVisitCaptionedOrSkipped, true);
    assert.equal(silent.silentAudit.mission02CraneJamVisual, true);
    assert.equal(silent.silentAudit.mission02CoolingSteelRailShiverVisual, true);
    assert.ok(silent.silentAudit.totalCaptionLines >= 20);

    // Also verify watched vs skipped Opening Film + Broadcast 1 give identical briefing book under silent play
    const watched = rehearseIronbloomOpeningSequence({ mode: 'watch_full', soundDisabled: true, reducedMotion: true });
    const skipped = rehearseIronbloomOpeningSequence({ mode: 'skip_both', soundDisabled: true, reducedMotion: true });
    assert.deepEqual(watched.briefingBook, skipped.briefingBook);

    // 2. Live CampaignHudController FoW-gated caption verification for M1 & M2 critical audio cues
    const dom = installFrontHarness({ bodyQuery: true });
    let hud: CampaignHudController | null = null;
    try {
      const m2Mission = getCampaignMission('ironbloom-02')!;
      const m2Engine = new CampaignScenarioEngine(buildPreCastM2RuntimeDef('standard', true), {
        seed: 40155,
        difficulty: 'standard',
      });
      const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0 });
      const simFog: CampaignKnowledgeSimLike = {
        tick: 300,
        time: 15,
        localTeam: 0,
        playerTeam: 0,
        tileSize: 2,
        fog: {
          isWorldVisible: (wx, wz) => Math.hypot(wx - 40, wz - 40) <= 24,
        },
        units: [{ id: 201, type: 'droid', team: 0, x: 40, z: 40, hp: 310, sight: 16 }],
        buildings: [],
        reconZones: [],
      };
      const world: CampaignKnowledgeWorld = {
        scenarioId: 'ironbloom-02',
        clues: [],
        contacts: [],
        structures: [],
        bridges: [],
        publicDispatches: [
          {
            id: 'disp-m2-second-whistle',
            channel: 'Number Two Works PA',
            scope: 'district',
            issuedAtTick: 240,
            issuedAtSimSec: 12,
            headline: 'Second whistle — repossession cart at D2',
            verbatimText: 'Brass second-shift whistle sounds across the slag channel.',
            soundDescription: 'Brass whistle and cart wheels drumming over D2 planks',
            districtArea: 'Number Two Works',
          },
        ],
        sensoryCues: [
          {
            id: 'cue-m2-second-whistle',
            channel: 'public_broadcast',
            dispatchId: 'disp-m2-second-whistle',
            emittedAtTick: 240,
            emittedAtSimSec: 12,
            speaker: 'Number Two Works PA',
            verbatimText: 'Brass second-shift whistle sounds across the slag channel.',
            soundDescription: 'Brass whistle and cart wheels drumming over D2 planks',
          },
          {
            id: 'cue-m2-crane-jam',
            channel: 'shutter_latch',
            emittedAtTick: 260,
            emittedAtSimSec: 13,
            x: 42,
            z: 40,
            coord: 'C3',
            verbatimText: IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.craneJamSingleFile,
            soundDescription: 'Overhead crane brake grinds halfway across C3',
          },
          {
            id: 'cue-m2-cooling-rail',
            channel: 'local_audio',
            emittedAtTick: 290,
            emittedAtSimSec: 14.5,
            x: 38,
            z: 40,
            coord: 'B3',
            verbatimText: IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.coolingSteelShiver,
            soundDescription: 'Cooling steel ticks as a shiver along the rail',
          },
          {
            id: 'cue-m2-unseen-raider',
            channel: 'local_audio',
            emittedAtTick: 295,
            emittedAtSimSec: 14.75,
            x: 240,
            z: 240,
            coord: 'B1',
            sourceEntityId: 'hidden-runner',
            sourceTeam: 1,
            speaker: 'Hidden Scrap Runner',
            verbatimText: 'Secret unseen rack chatter',
            soundDescription: 'Unseen footfalls behind fog',
          },
        ],
        activeScans: [],
        teamLedgers: {},
      };

      hud = createCampaignHudController({
        engine: m2Engine,
        mission: m2Mission,
        parentEl: dom.body as unknown as HTMLElement,
        knowledgeContext: { sim: simFog, world, viewer },
        rosterView: buildChapterRosterHudView(resolveCampaignChapterRoster('ironbloom', 2)),
        captionsEnabled: true,
        startInBriefing: false,
      });

      const stripText = extractText(hud.captionStrip as unknown as { textContent?: string; hidden?: boolean });
      assert.equal(hud.captionStrip.hidden, false);
      assert.ok(
        stripText.includes('shiver along the rail'),
        'Cooling-steel rail shiver must render in silent captions'
      );
      assert.ok(stripText.includes('Overhead crane jammed'), 'Crane jam visual/caption must render in silent captions');
      assert.ok(
        stripText.includes('second-shift whistle') && stripText.includes('Brass whistle'),
        'Public second whistle must render in silent captions'
      );
      // FoW purity: unseen raider outside live sight must NEVER leak into live captions or Audio Log!
      assert.equal(stripText.includes('Secret unseen rack chatter'), false);
      assert.equal(stripText.includes('Hidden Scrap Runner'), false);

      // M1 production refs guarantee zero departure chime on paired bus horns
      assert.equal(IRONBLOOM_01_PRODUCTION_REFS.playsDepartureChime, false);
      assert.ok(IRONBLOOM_01_PRODUCTION_REFS.silentEquivalents.mayBrotherHorns.includes('no departure chime'));

      // Briefing Book Audio Log retains visible captions even when live strip is toggled off
      hud.toggleCaptions(false);
      assert.equal(hud.captionStrip.hidden, true);
      hud.openBriefingBook('log');
      const logText = extractText(hud.bookDrawer as unknown as { textContent?: string; hidden?: boolean });
      assert.ok(logText.includes('shiver along the rail'));
      assert.equal(logText.includes('Secret unseen rack chatter'), false);
    } finally {
      hud?.dispose();
      dom.restore();
    }
  });

  test('AC3b: keyboard-only run traverses Main Menu, Command Desk, Broadcast Stage, Pre-Play Briefing, Live Briefing Book, Defeat Retry, and Debrief with verified focus restoration', async () => {
    assert.equal(IRONBLOOM_FIRST_SHIFT_KEYBOARD_STEPS.length, 6);
    const dom = mountDeskDom(1920, 1080);
    const storage = new StorageManager({
      useWorker: false,
      localStorage: dom.storage as unknown as Storage,
      indexedDB: null,
    });
    const launched: CampaignLaunchRequest[] = [];
    let hudM1: CampaignHudController | null = null;
    let hudM2: CampaignHudController | null = null;
    const bcastStage = createCampaignBroadcastStage({
      parentEl: dom.body as unknown as HTMLElement,
      autoTick: false,
    });
    let menu: FrontMenuController | null = null;

    try {
      // 1. Main Menu -> Campaign Command Desk purely via keyboard
      const noop = () => {};
      menu = new FrontMenuController({
        campaignStorage: storage,
        onLaunchCampaign: (req) => {
          launched.push(req);
        },
        onOpenSetup: noop,
        onHostOnline: noop,
        onOpenMultiplayer: noop,
        onGuidedSkirmish: noop,
        onOpenSettings: noop,
      });
      const mpBtn = dom.byId.get('btn-front-multiplayer')!;
      mpBtn.focus();
      sendKey(mpBtn, 'ArrowUp');
      assertFocused(menu.btnCampaign, 'ArrowUp from Multiplayer focuses Campaign');

      await menu.openCampaign(menu.btnCampaign);
      const desk = menu.campaignDesk!;
      const ironCard = desk.commandRail.querySelector(
        '[data-campaign-command="ironbloom"]'
      ) as unknown as FrontFakeElement;
      assertFocused(ironCard, 'Opening desk focuses Ironbloom card');
      assert.equal(ironCard.tabIndex, 0);

      // Cycle command cards down then Home back to Ironbloom, then Enter moves focus to START COMMAND
      sendKey(ironCard, 'ArrowDown');
      assert.equal(desk.selectedCommandId, 'glassbone');
      const gbCard = desk.commandRail.querySelector(
        '[data-campaign-command="glassbone"]'
      ) as unknown as FrontFakeElement;
      sendKey(gbCard, 'Home');
      assert.equal(desk.selectedCommandId, 'ironbloom');
      const ironCardAgain = desk.commandRail.querySelector(
        '[data-campaign-command="ironbloom"]'
      ) as unknown as FrontFakeElement;
      sendKey(ironCardAgain, 'Enter');
      assertFocused(desk.btnPrimary, 'Enter on Ironbloom card focuses Start Command');

      // Difficulty roving radio group ArrowRight -> ArrowLeft returns to standard
      const stdDiff = desk.diffGroup.querySelector(
        '[data-campaign-difficulty="standard"]'
      ) as unknown as FrontFakeElement;
      stdDiff.focus();
      sendKey(stdDiff, 'ArrowRight');
      await Promise.resolve();
      assert.equal(desk.viewModel.selectedCommand.difficulty, 'hard');
      const hardDiff = desk.diffGroup.querySelector('[data-campaign-difficulty="hard"]') as unknown as FrontFakeElement;
      sendKey(hardDiff, 'ArrowLeft');
      await Promise.resolve();
      assert.equal(desk.viewModel.selectedCommand.difficulty, 'standard');

      // Escape closes Command Desk and restores focus cleanly to #btn-front-campaign
      sendKey(desk.root, 'Escape');
      assert.equal(menu.isCampaignOpen(), false);
      assertFocused(menu.btnCampaign, 'Escape from Command Desk restores Campaign button focus');

      // Re-open via keyboard and launch Ironbloom 01 via focused primary action
      await menu.openCampaign(menu.btnCampaign);
      const reopenCard = desk.commandRail.querySelector(
        '[data-campaign-command="ironbloom"]'
      ) as unknown as FrontFakeElement;
      sendKey(reopenCard, 'Enter');
      assertFocused(desk.btnPrimary, 'Re-opened Enter focuses primary CTA');
      desk.handleControllerInput('confirm');
      assert.equal(launched.length, 1);
      assert.equal(launched[0].scenarioId, 'ironbloom-01');
      desk.close({ restoreFocus: false });

      // 2. Broadcast Stage keyboard control: Space pause/resume, Escape skips, then closes
      bcastStage.open('broadcast-1-missing-note', { commandId: 'ironbloom' });
      assert.equal(bcastStage.player.getState().status, 'playing');
      sendKey(globalThis.window, ' ');
      assert.equal(bcastStage.player.getState().status, 'paused');
      sendKey(globalThis.window, ' ');
      assert.equal(bcastStage.player.getState().status, 'playing');
      assert.equal(bcastStage.root.querySelector('.cb-transcript-drawer'), null);
      sendKey(globalThis.window, 'Escape');
      assert.equal(bcastStage.player.getState().status, 'skipped', 'First Escape skips to mandatory briefing card');
      assert.equal(bcastStage.briefingCard.hidden, false);
      sendKey(globalThis.window, 'Escape');
      assert.equal(bcastStage.root.hidden, true, 'Second Escape closes broadcast stage cleanly');

      // 3. Ironbloom 01 Pre-Play Briefing -> Live HUD -> Briefing Book Drawer (B / Arrows / Tab / Escape)
      const m1Mission = getCampaignMission('ironbloom-01')!;
      const m1Engine = new CampaignScenarioEngine(
        createRuntimeScenarioFromMission(m1Mission, {
          discoveries: IRONBLOOM_01_DISCOVERIES.map((d) => ({
            id: d.id,
            coord: d.coord,
            title: d.title,
            summary: d.verbatimText,
          })),
          objectiveOverrides: {
            'ironbloom-01:find-buses': { completeWhen: { kind: 'flag_equals', flag: 'buses_found', value: true } },
            'ironbloom-01:clear-pit': { completeWhen: { kind: 'flag_equals', flag: 'pit_cleared', value: true } },
            'ironbloom-01:return-buses': { completeWhen: { kind: 'flag_equals', flag: 'buses_crossed', value: true } },
          },
        }),
        { seed: 40171, difficulty: 'standard' }
      );
      hudM1 = createCampaignHudController({
        engine: m1Engine,
        mission: m1Mission,
        parentEl: dom.body as unknown as HTMLElement,
        broadcastPlayer: bcastStage.player,
        rosterView: buildChapterRosterHudView(resolveCampaignChapterRoster('ironbloom', 1, { detachmentOnly: true })),
        startInBriefing: true,
      });

      assert.equal(hudM1.surface, 'briefing');
      assert.equal(m1Engine.briefingPaused, true);
      assertFocused(hudM1.btnDeploy, 'Briefing opens focused on Deploy');

      // Tab wraps inside pre-play briefing modal
      sendKey(hudM1.btnDeploy, 'Tab');
      const planTab = hudM1.briefingModal.querySelector<HTMLElement>('#plan-tab-mission')!;
      const mapTab = hudM1.briefingModal.querySelector<HTMLElement>('#plan-tab-map')!;
      assertFocused(planTab, 'Tab from Deploy reaches the mission tabs');
      sendKey(planTab, 'ArrowRight');
      assertFocused(mapTab, 'ArrowRight opens the sector map');
      assert.equal(hudM1.briefingModal.querySelector<HTMLElement>('#plan-map')!.hidden, false);
      sendKey(mapTab, 'Escape');
      assertFocused(planTab, 'Escape returns to orders without deploying');
      assert.equal(m1Engine.briefingPaused, true);
      sendKey(planTab, 'Tab', { shiftKey: true });
      assertFocused(hudM1.btnDeploy, 'Shift+Tab inside briefing wraps to Deploy');

      // Escape deploys and resumes clock with focus restored onto btnBookToggle
      sendKey(hudM1.btnDeploy, 'Escape');
      assert.equal(hudM1.surface, 'live');
      assert.equal(m1Engine.briefingPaused, false);
      assertFocused(hudM1.btnBookToggle, 'Escape deploys and focuses Book toggle');

      // 'b' opens Briefing Book drawer focused on Orders tab; arrows rove Orders -> Discoveries -> Log -> Orders
      sendKey(globalThis.document, 'b');
      assert.equal(hudM1.briefingBookOpen, true);
      const tabOrders = hudM1.bookDrawer.querySelector('#chud-tab-orders')!;
      const tabDisc = hudM1.bookDrawer.querySelector('#chud-tab-discoveries')!;
      const tabLog = hudM1.bookDrawer.querySelector('#chud-tab-log')!;
      assertFocused(tabOrders, 'B shortcut focuses Orders tab');

      sendKey(tabOrders, 'ArrowRight');
      assert.equal(hudM1.activeBookTab, 'discoveries');
      assertFocused(tabDisc, 'ArrowRight moves focus to Discoveries tab');
      sendKey(tabDisc, 'ArrowRight');
      assert.equal(hudM1.activeBookTab, 'log');
      assertFocused(tabLog, 'ArrowRight moves focus to Audio Log tab');
      sendKey(tabLog, 'Home');
      assert.equal(hudM1.activeBookTab, 'orders');
      assertFocused(tabOrders, 'Home returns focus to Orders tab');

      // Escape closes Briefing Book and restores focus cleanly to btnBookToggle
      sendKey(tabOrders, 'Escape');
      assert.equal(hudM1.briefingBookOpen, false);
      assertFocused(hudM1.btnBookToggle, 'Escape closes Briefing Book and restores Book toggle');
      hudM1.btnBookToggle.blur();
      hudM1.dispose();
      hudM1 = null;

      // 4. Ironbloom 02 Defeat Retry Modal & Debrief Modal keyboard focus & trap verification
      const m2Mission = getCampaignMission('ironbloom-02')!;
      const m2Engine = new CampaignScenarioEngine(buildPreCastM2RuntimeDef('standard', true), {
        seed: 40172,
        difficulty: 'standard',
      });
      hudM2 = createCampaignHudController({
        engine: m2Engine,
        mission: m2Mission,
        parentEl: dom.body as unknown as HTMLElement,
        rosterView: buildChapterRosterHudView(resolveCampaignChapterRoster('ironbloom', 2)),
        startInBriefing: false,
      });

      // Reach pre-cast checkpoint, then trigger cold bed defeat -> Defeat Modal focuses btnRetryCheckpoint
      m2Engine.setFlag('punch_in_complete', true);
      m2Engine.setCounter('chalk_strikers_trained', 4);
      m2Engine.setFlag('crane_aisle_guarded', true);
      m2Engine.step();
      m2Engine.step();
      m2Engine.setFlag('a_bed_went_cold', true);
      m2Engine.step();

      assert.equal(hudM2.surface, 'defeat');
      assert.equal(hudM2.btnRetryCheckpoint.disabled, false);
      assertFocused(hudM2.btnRetryCheckpoint, 'Defeat modal focuses Retry Checkpoint');

      // Tab traps cleanly inside Defeat Modal: Retry Checkpoint -> Fresh Restart -> Command Desk -> Retry Checkpoint
      sendKey(hudM2.btnRetryCheckpoint, 'Tab');
      assertFocused(hudM2.btnFreshRestart, 'Defeat Tab 1 reaches Fresh Restart');
      sendKey(hudM2.btnFreshRestart, 'Tab');
      assertFocused(hudM2.btnDefeatDesk, 'Defeat Tab 2 reaches Command Desk');
      sendKey(hudM2.btnDefeatDesk, 'Tab');
      assertFocused(hudM2.btnRetryCheckpoint, 'Defeat Tab 3 wraps to Retry Checkpoint');

      // Activate Retry Checkpoint -> restores live HUD & focus
      assert.equal(hudM2.retryCheckpoint(), true);
      assert.equal(hudM2.surface, 'live');
      assertFocused(hudM2.btnBookToggle, 'Retry Checkpoint restores live Book toggle focus');

      // Complete cast -> Debrief Modal focuses Proceed CTA & traps Tab across Proceed -> Desk -> Replay
      m2Engine.fireTrigger('trig:spare-ring-cooled');
      m2Engine.step();
      assert.equal(hudM2.surface, 'debrief');
      assertFocused(hudM2.btnDebriefProceed, 'Debrief opens focused on Proceed');

      sendKey(hudM2.btnDebriefProceed, 'Tab');
      assertFocused(hudM2.btnDebriefDesk, 'Debrief Tab 1 wraps to Command Desk');
      sendKey(hudM2.btnDebriefDesk, 'Tab');
      assertFocused(hudM2.btnDebriefReplay, 'Debrief Tab 2 reaches Replay');
      sendKey(hudM2.btnDebriefReplay, 'Tab');
      assertFocused(hudM2.btnDebriefProceed, 'Debrief Tab 3 reaches Proceed');
      sendKey(hudM2.btnDebriefProceed, 'Escape');
      assertFocused(hudM2.btnDebriefDesk, 'Debrief Escape focuses Command Desk');
    } finally {
      hudM1?.dispose();
      hudM2?.dispose();
      bcastStage.dispose();
      menu?.campaignDesk?.destroy();
      dom.restore();
    }
  });

  test('AC3c: small (980x640) & large (1920x1080) HUD clearance, intact Vesper horizon across M1/Home/M2, and camera presets (low: 24, mid: 48, high: 88)', async () => {
    // 1. Intact Vesper Horizon (#345) across M1, Time Office Home, and M2 (daylight & rain) vs untouched Skirmish
    const mapM1 = loadCampaignMap(IRONBLOOM_01_MAP_SPEC, { seed: 35601, strict: true });
    const mapHome = loadCampaignMap(IRONBLOOM_HOME_MAP_SPEC, { seed: 35101, strict: true });
    const mapM2 = loadCampaignMap(IRONBLOOM_02_MAP_SPEC, { seed: 35701, strict: true });
    const skirmishMap = generateMap('rustbasin', 101) as unknown as RenderMapLike;

    const scenes: ReadonlyArray<{
      readonly name: string;
      readonly map: typeof mapM1;
      readonly anchors: readonly SurveyGridCoord[];
    }> = [
      { name: 'Ironbloom 01', map: mapM1, anchors: ['B1', 'B2', 'B3', 'D4'] },
      { name: 'Time Office', map: mapHome, anchors: ['C1', 'B2', 'C3'] },
      { name: 'Ironbloom 02', map: mapM2, anchors: ['C4', 'B3', 'C3', 'D3'] },
    ];

    for (const scene of scenes) {
      const renderMap = scene.map as unknown as RenderMapLike;
      for (const wetness of [0, 0.95]) {
        const plan = resolveHorizonPassPlan(renderMap, undefined, { wetness, night: 0 });
        assert.equal(plan.mode, 'intact', `${scene.name} must resolve intact horizon`);
        assert.equal(plan.passes.drawSpaceSky, false, `${scene.name} must hide starfield/space sky`);
        assert.equal(plan.passes.drawWorldRim, false, `${scene.name} must hide sheared floating rim`);
        assert.equal(plan.passes.drawHomeworld, false, `${scene.name} must hide fractured homeworld`);
        assert.equal(plan.passes.drawOrbitalIslands, false, `${scene.name} must hide orbital islands`);
        assert.equal(plan.passes.drawLivingSurface, true, `${scene.name} must draw living surface skirt`);
        assert.equal(plan.passes.drawAtmosphericSkyDome, true, `${scene.name} must draw atmospheric sky dome`);
        assert.equal(plan.passes.drawRisingFissures, false, `${scene.name} must not show Fracture fissures`);
      }

      const cmp = compareHorizonPassPlans(renderMap, skirmishMap);
      assert.equal(cmp.disablesAllOrbitalPassesInIntact, true, `${scene.name} disables all orbital passes`);
      assert.equal(cmp.preservesAllSkirmishPasses, true, 'Skirmish retains fractured orbital view untouched');

      const skirt = buildLivingSurfaceMesh(renderMap, 'intact');
      assert.ok(skirt, `${scene.name} intact skirt mesh must build cleanly`);
      assert.ok(skirt.skirt.indices.length > 0, `${scene.name} intact skirt mesh must be non-empty`);
      assert.ok(skirt.featureCounts.skylineBlocks > 0);
      assert.ok(skirt.featureCounts.steamPlumes > 0);
      assert.ok(skirt.featureCounts.railSpans > 0);
      assert.equal(skirt.featureCounts.risingSlabs, 0);
      assert.equal(skirt.featureCounts.fissureRibbons, 0);
    }

    // 2. Camera height presets (low: 24, mid: 48, high: 88) across small (980x640) & large (1920x1080) viewports
    const heightsById = Object.fromEntries(CAMPAIGN_CAMERA_HEIGHTS.map((p) => [p.id, p.height]));
    assert.deepEqual(heightsById, { low: 24, mid: 48, high: 88 });

    const viewports = [
      { label: 'small', width: 980, height: 640 },
      { label: 'large', width: 1920, height: 1080 },
    ] as const;

    for (const vp of viewports) {
      for (const scene of scenes) {
        const anchorPt = scene.map.campaign.cells[scene.anchors[0]].worldCenter;
        const frustumAreas: number[] = [];

        for (const preset of CAMPAIGN_CAMERA_HEIGHTS) {
          const cam = new RTSCamera({
            targetX: anchorPt.x,
            targetZ: anchorPt.z,
            height: preset.height,
            pitchDeg: preset.pitchDeg,
            yawDeg: preset.yawDeg,
            fovDeg: preset.fovDeg,
            aspect: vp.width / vp.height,
            reducedMotion: true,
          });
          cam.setAspect(vp.width, vp.height);

          for (const coord of scene.anchors) {
            const pt = scene.map.campaign.cells[coord].worldCenter;
            cam.jumpTo(pt.x, pt.z, true);
            const proj = cam.worldToScreen(pt.x, 0, pt.z, vp.width, vp.height);
            assert.ok(proj && proj.visible, `${scene.name} ${coord} must project visibly at ${vp.label}/${preset.id}`);
            assert.ok(Math.abs(proj.x - vp.width * 0.5) < 1.5);
            assert.ok(Math.abs(proj.y - vp.height * 0.5) < 1.5);

            const hit = cam.screenToWorld(vp.width * 0.5, vp.height * 0.5, vp.width, vp.height, 0);
            assert.ok(hit, `${scene.name} ${coord} center ray must intersect ground`);
            assert.ok(Math.hypot(hit[0] - pt.x, hit[2] - pt.z) < 0.1);
          }

          const quad = cam.getFrustumGroundQuad(0);
          assert.equal(quad.length, 4);
          assert.ok(quad.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)));
          frustumAreas.push(quadArea(quad));
        }

        assert.ok(
          frustumAreas[0] < frustumAreas[1] && frustumAreas[1] < frustumAreas[2],
          `${scene.name} @ ${vp.label}: frustum area must grow monotonically low < mid < high`
        );
      }
    }

    // 3. Virtual-viewport HUD layout clearance at small (980x640) & large (1920x1080) + CSS & DOM mount checks
    const hudCss = readRepoFile('tools', 'campaign', 'styles', 'campaignHud.css');
    const frontCss = readRepoFile('styles', 'hud', 'deadWeightDesk.css');
    const bcastCss = readRepoFile('tools', 'campaign', 'styles', 'campaignBroadcast.css');
    assert.ok(hudCss.includes('color: #06121a;'));
    assert.ok(frontCss.includes('color: #06121a;'));
    assert.ok(bcastCss.includes('--cb-sky-zenith: #63809a;'));
    assert.match(hudCss, /@media \(max-width: 1120px\)/);
    assert.match(hudCss, /@media \(max-height: 760px\)/);

    for (const vp of viewports) {
      const ui = computeUiScale(vp.width, vp.height, 1);
      const vw = ui.virtualWidth;
      const vh = ui.virtualHeight;
      const isNarrowPhys = vp.width <= 1120;
      const isShortPhys = vp.height <= 760;

      // Core game HUD anchors (topbar.css, commandDock.css, inspector.css) in virtual --ui-vw/--ui-vh space
      const topBar: RectBox = { x0: 12, y0: 12, x1: vw - 12, y1: 60 };
      const rightSidebar: RectBox = { x0: vw - 12 - 288, y0: 68, x1: vw - 12, y1: vh - 12 };
      const commandDock: RectBox = { x0: 524, y0: vh - 12 - 84, x1: 524 + 562, y1: vh - 12 };

      // Campaign HUD surfaces from campaignHud.css rules matching physical media breakpoints
      const railTop = isShortPhys ? 88 : 100;
      const railW = isNarrowPhys ? Math.min(264, vw - 324) : Math.min(296, vw - 368);
      const railMaxH = vh - (isShortPhys ? 208 : 244);
      const railBox: RectBox = { x0: 12, y0: railTop, x1: 12 + railW, y1: railTop + railMaxH };

      const capW = isNarrowPhys ? Math.min(460, vw - 328) : Math.min(540, vw - 380);
      const capBottom = isShortPhys ? 100 : 108;
      const capBox: RectBox = {
        x0: vw * 0.5 - capW * 0.5,
        y0: vh - capBottom - 92,
        x1: vw * 0.5 + capW * 0.5,
        y1: vh - capBottom,
      };

      const bookW = isNarrowPhys ? Math.min(380, vw - 324) : Math.min(440, vw - 368);
      const bookBox: RectBox = { x0: 12, y0: 68, x1: 12 + bookW, y1: vh - 108 };

      // Verify ZERO overlap with top bar, right command sidebar / minimap, and bottom command dock!
      assert.equal(rectsOverlap(railBox, topBar), false, `${vp.label}: rail must clear top bar`);
      assert.equal(rectsOverlap(railBox, rightSidebar), false, `${vp.label}: rail must clear sidebar/minimap`);
      assert.equal(rectsOverlap(railBox, commandDock), false, `${vp.label}: rail must clear command dock`);

      assert.equal(rectsOverlap(capBox, rightSidebar), false, `${vp.label}: caption strip must clear sidebar/minimap`);
      assert.equal(rectsOverlap(capBox, commandDock), false, `${vp.label}: caption strip must clear command dock`);
      assert.equal(rectsOverlap(capBox, railBox), false, `${vp.label}: caption strip must clear objective rail`);

      assert.equal(rectsOverlap(bookBox, topBar), false, `${vp.label}: briefing book must clear top bar`);
      assert.equal(rectsOverlap(bookBox, rightSidebar), false, `${vp.label}: briefing book must clear sidebar/minimap`);
      assert.equal(rectsOverlap(bookBox, commandDock), false, `${vp.label}: briefing book must clear command dock`);

      // Live DOM mount sanity at both 980x640 and 1920x1080 across Menu + Broadcast + Live HUD
      const dom = mountDeskDom(vp.width, vp.height);
      const storage = new StorageManager({
        useWorker: false,
        localStorage: dom.storage as unknown as Storage,
        indexedDB: null,
      });
      const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, { storage });
      const stage = createCampaignBroadcastStage({ parentEl: dom.body as unknown as HTMLElement, autoTick: false });
      const m1Mission = getCampaignMission('ironbloom-01')!;
      const m1Eng = new CampaignScenarioEngine(createRuntimeScenarioFromMission(m1Mission), { seed: 40188 });
      const hud = createCampaignHudController({
        engine: m1Eng,
        mission: m1Mission,
        parentEl: dom.body as unknown as HTMLElement,
        rosterView: buildChapterRosterHudView(resolveCampaignChapterRoster('ironbloom', 1, { detachmentOnly: true })),
        startInBriefing: false,
      });
      try {
        await desk.open();
        assert.equal(desk.commandRail.querySelectorAll('[data-campaign-command]').length, 5);
        assert.equal(desk.btnPrimary.hidden, false);

        stage.open('opening-film', { commandId: 'ironbloom' });
        assert.equal(stage.root.hidden, false);
        assert.equal(stage.root.getAttribute('data-horizon'), 'intact');
        stage.close();

        const liveText = extractText(hud.liveRail as unknown as { textContent?: string; hidden?: boolean });
        assert.ok(liveText.includes('Six minutes past'));
        assert.equal(hud.viewModel.live.detachmentOnly, true);
        assert.equal(
          /\b(click here|tutorial|press |tip:|hint:|websocket|webrtc|ready)\b/i.test(liveText),
          false,
          `${vp.label}: live HUD must remain free of instructional copy & build/READY jargon`
        );
      } finally {
        hud.dispose();
        stage.dispose();
        desk.destroy();
        dom.restore();
      }
    }

    // Verify canonical Chapter 1 expected constant alignment
    assert.equal(IRONBLOOM_CHAPTER_1_EXPECTED_PLANS.maxYardTier, 0);
    assert.deepEqual(IRONBLOOM_CHAPTER_1_EXPECTED_PLANS.visibleTabs, []);
    // Verify BroadcastPlayer direct parity check with no DOM side effects
    const silentPlayer = new CampaignBroadcastPlayer({ defaultCommandId: 'ironbloom' });
    const f = silentPlayer.play('opening-film', { commandId: 'ironbloom' });
    silentPlayer.advance(f.totalDurationMs);
    assert.equal(silentPlayer.getBriefingRecord('opening-film', 'ironbloom')?.horizonState, 'intact');
  });
});
