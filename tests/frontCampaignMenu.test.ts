import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CAMPAIGN_CATALOG, getCampaignCommand } from '../src/game/campaign/catalog.js';
import {
  createCampaignProfileEnvelope,
  parseAndMigrateCampaignProfiles,
  serializeCampaignProfileEnvelope,
} from '../src/game/campaign/profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  declineHomeVisit,
  recordHomeVisitChoice,
  recordLastFreightCard,
  recordMissionVictory,
  startCampaignRun,
  type CampaignProfileStore,
} from '../src/game/campaign/profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  makeMissionId,
  type CampaignCommandId,
  type CampaignMissionIndex,
} from '../src/game/campaign/types.js';
import {
  CAMPAIGN_PROFILE_BACKUP_KEY,
  CAMPAIGN_PROFILE_QUARANTINE_KEY,
  CAMPAIGN_PROFILE_STORAGE_KEY,
  StorageManager,
} from '../src/game/storageManager.js';
import { DialogsController } from '../src/ui/dialogs.js';
import {
  FrontCampaignController,
  buildCampaignMenuViewModel,
  mapGamepadStateToCampaignAction,
  type CampaignLaunchRequest,
  type CampaignProfileStorageLike,
} from '../src/ui/frontCampaign.js';
import { FrontMenuController, TUTORIAL_SPOTLIGHT_KEY } from '../src/ui/frontMenu.js';
import { loadSkirmishSetup, saveSkirmishSetup } from '../src/ui/skirmishSetupStore.js';
import { buildFrontBriefSection, installFrontHarness, readRepoFile, type FrontFakeElement } from './uiBatchHelpers.js';

const CANONICAL_CALLSIGNS: Readonly<Record<CampaignCommandId, string>> = {
  ironbloom: 'FORGE-MARSHAL',
  glassbone: 'PRISM TACTICIAN',
  chitin: 'SWARM ORACLE',
  aurelia: 'ORBITAL DIRECTOR',
  rustborn: 'SCRAPJACK',
};

function createCampaignFrontHarness(viewport: { width: number; height: number } = { width: 1920, height: 1080 }) {
  const harness = installFrontHarness({
    elementOpts: { rectWidth: viewport.width, rectHeight: viewport.height, canvasCtx: 'null' },
    extraWindow: { innerWidth: viewport.width, innerHeight: viewport.height },
  });
  const { byId, reg, skirmishDialog } = harness;
  const get = (id: string): FrontFakeElement => byId.get(id)!;
  skirmishDialog.dataset.frontView = 'menu';

  const topChrome = reg('front-menu-top-chrome', 'div', 'fm-tr front-top-chrome');
  topChrome.append(reg('lobby-history-badge'), reg('btn-lobby-settings', 'button'));

  const continueBox = reg('front-continue', 'div', 'fm-cont');
  continueBox.hidden = true;
  const btnResume = reg('btn-resume-autosave', 'button', 'fm-cgo');
  btnResume.append(
    reg('front-continue-title', 'b'),
    reg('front-continue-sub', 'small'),
    reg('front-continue-time', 'span')
  );
  continueBox.append(btnResume, reg('btn-discard-autosave', 'button', 'fm-cclose'));

  const navMl = reg('', 'nav', 'fm-ml');
  const modeList = reg('front-mode-list', 'div', 'fm-modes');
  modeList.append(reg('btn-front-tutorial', 'button', 'fm-mr', { 'data-front-mode': 'guided' }));
  navMl.append(continueBox, modeList, reg('btn-front-multiplayer', 'button', 'fm-mr fm-mp'));

  const brief = buildFrontBriefSection(reg);
  const frontMenu = reg('front-menu', 'section', 'front-menu');
  frontMenu.append(
    topChrome,
    navMl,
    brief,
    reg('btn-front-guided-skirmish', 'button', 'bt'),
    reg('btn-lobby-saves', 'button', 'bt'),
    reg('btn-lobby-help', 'button', 'bt'),
    reg('btn-front-settings', 'button', 'bt')
  );

  const matchSetup = reg('match-setup', 'div');
  matchSetup.hidden = true;
  matchSetup.append(reg('btn-setup-back', 'button'), reg('setup-top-chrome'));

  const frontMaps = reg('front-maps', 'section');
  frontMaps.hidden = true;
  frontMaps.append(reg('btn-maps-back', 'button'), reg('front-maps-top-chrome'));

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.hidden = true;
  frontMp.append(reg('btn-mp-back', 'button'), reg('front-mp-top-chrome'), reg('front-mp-sdp-slot'));

  const cmdDialog = reg('command-menu-dialog', 'dialog');
  skirmishDialog.append(frontMenu, matchSetup, frontMaps, frontMp);
  harness.body.append(skirmishDialog, cmdDialog);

  return { ...harness, get, frontMenu, navMl };
}

function advanceMissions(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  throughChapter: number
): CampaignProfileStore {
  let next = store;
  for (let i = 1; i <= throughChapter; i++) {
    next = recordMissionVictory(next, {
      missionId: makeMissionId(commandId, i as CampaignMissionIndex),
      difficulty: 'standard',
      durationSec: 420 + i * 25,
      timestampIso: `2026-05-0${i}T12:00:00.000Z`,
    }).store;
  }
  return next;
}

function createStorage(localStorage: Storage): StorageManager {
  return new StorageManager({ useWorker: false, localStorage, indexedDB: null });
}

describe('Issue #336: Campaign command desk from main menu', () => {
  test('offers all five commands with canonical callsigns, portraits, and strictly spoiler-safe progress across lifecycle states', () => {
    const freshStore = createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z');
    const freshVm = buildCampaignMenuViewModel(freshStore);

    assert.equal(freshVm.commands.length, 5);
    assert.deepEqual(
      freshVm.commands.map((c) => c.commandId),
      [...CAMPAIGN_COMMAND_ORDER]
    );
    assert.equal(freshVm.saveNotice, null);
    assert.equal(freshVm.hasAnyProgress, false);

    for (const card of freshVm.commands) {
      const def = getCampaignCommand(card.commandId);
      assert.equal(card.callsign, CANONICAL_CALLSIGNS[card.commandId]);
      assert.equal(card.bookTitle, def.bookTitle);
      assert.equal(card.promise, def.promise);
      assert.ok(card.portraitSrc.includes(card.commandId), `${card.commandId} portrait URL resolves`);
      assert.equal(card.recommendedFirst, card.commandId === 'ironbloom');
      assert.equal(card.progressState, 'fresh');
      assert.equal(card.canReplay, false);
      assert.equal(card.canReset, false);
      assert.equal(card.availableHomeVisit, null);
      assert.equal(card.manifestSummary, null);
      assert.equal(card.pentadLaunch, null);
      assert.equal(card.primaryAction.launch.mode, 'start_fresh');
      assert.equal(card.primaryAction.launch.scenarioId, makeMissionId(card.commandId, 1));
      assert.equal(card.primaryAction.launch.chapterIndex, 1);
      assert.equal(card.primaryAction.launch.isReplay, false);

      // Strict spoiler check: fresh card must NEVER reveal locked missions 2..9, home visits, or Fracture/Last Lift
      const serialized = JSON.stringify(card).toLowerCase();
      for (const lockedMission of def.missions.slice(1)) {
        assert.equal(
          serialized.includes(lockedMission.title.toLowerCase()),
          false,
          `fresh ${card.commandId} must not leak locked mission "${lockedMission.title}"`
        );
      }
      for (const lockedVisit of def.home.visits) {
        assert.equal(
          serialized.includes(lockedVisit.title.toLowerCase()),
          false,
          `fresh ${card.commandId} must not leak locked home visit "${lockedVisit.title}"`
        );
      }
      assert.equal(serialized.includes('the last lift'), false, 'fresh command must not leak ending title');
      assert.equal(serialized.includes('fracture'), false, 'fresh command must not leak Fracture');
      assert.equal(serialized.includes('singularity core'), false, 'fresh command must not leak Core objective');
      assert.equal(
        serialized.includes(CAMPAIGN_CATALOG.ending.roadChoices[card.commandId].roadName.toLowerCase()),
        false,
        'fresh command must not leak Last Lift road'
      );
    }

    // Mid-campaign (Glassbone completed chapters 1..3, visit 1 completed): chapter 4 unlocked, chapters 5..9 & visits 2..3 hidden
    let midStore = advanceMissions(freshStore, 'glassbone', 3);
    midStore = recordHomeVisitChoice(midStore, {
      visitId: 'glassbone-visit-1',
      choiceId: 'clean-paper',
      timestampIso: '2026-05-04T12:00:00.000Z',
    }).store;
    const midVm = buildCampaignMenuViewModel(midStore, { selectedCommandId: 'glassbone' });
    const gb = midVm.selectedCommand;
    const gbDef = getCampaignCommand('glassbone');

    assert.equal(gb.progressState, 'in_progress');
    assert.equal(gb.currentChapterIndex, 4);
    assert.equal(gb.primaryAction.launch.mode, 'continue_briefing');
    assert.equal(gb.primaryAction.launch.scenarioId, 'glassbone-04');
    assert.equal(gb.canReplay, true);
    assert.equal(gb.canReset, true);
    // Replay entries: missions 1, 2, 3 + archived visit 1 = 4 entries, zero locked entries
    assert.deepEqual(
      gb.replayEntries.map((e) => e.id),
      ['glassbone-01', 'glassbone-visit-1', 'glassbone-02', 'glassbone-03']
    );
    const gbSerialized = JSON.stringify(gb).toLowerCase();
    for (const lockedMission of gbDef.missions.slice(4)) {
      assert.equal(
        gbSerialized.includes(lockedMission.title.toLowerCase()),
        false,
        `mid-campaign must hide locked mission "${lockedMission.title}"`
      );
    }
    for (const lockedVisit of gbDef.home.visits.slice(1)) {
      assert.equal(
        gbSerialized.includes(lockedVisit.title.toLowerCase()),
        false,
        `mid-campaign must hide locked visit "${lockedVisit.title}"`
      );
    }
    assert.equal(gbSerialized.includes('the last lift'), false);

    // Other four commands remain completely unaffected and fresh
    for (const other of midVm.commands.filter((c) => c.commandId !== 'glassbone')) {
      assert.equal(other.progressState, 'fresh');
      assert.equal(other.canReplay, false);
      assert.equal(other.canReset, false);
    }

    // After mission 9 completes (endingUnlocked, not completed): offers Final Lift without leaking road choices
    const preEndingStore = advanceMissions(freshStore, 'chitin', 9);
    const preEndingVm = buildCampaignMenuViewModel(preEndingStore, { selectedCommandId: 'chitin' });
    assert.equal(preEndingVm.selectedCommand.progressState, 'ending_ready');
    assert.equal(preEndingVm.selectedCommand.primaryAction.launch.scenarioId, CAMPAIGN_ENDING_ID);
    assert.equal(preEndingVm.selectedCommand.primaryAction.launch.mode, 'ending');
    assert.equal(preEndingVm.selectedCommand.pentadLaunch, null);
    assert.equal(preEndingVm.selectedCommand.manifestSummary, null);
    assert.equal(
      JSON.stringify(preEndingVm.selectedCommand).includes(CAMPAIGN_CATALOG.ending.roadChoices.chitin.options[0].label),
      false,
      'ending options stay hidden until chosen'
    );

    // After ending completes: shows recorded freight manifest card and enables ending replay
    const chosenOption = CAMPAIGN_CATALOG.ending.roadChoices.chitin.options[0];
    const doneStore = recordLastFreightCard(preEndingStore, {
      commandId: 'chitin',
      optionId: chosenOption.id,
      timestampIso: '2026-05-12T06:00:00.000Z',
    }).store;
    const doneVm = buildCampaignMenuViewModel(doneStore, { selectedCommandId: 'chitin' });
    assert.equal(doneVm.selectedCommand.progressState, 'completed');
    assert.equal(doneVm.selectedCommand.manifestSummary?.optionLabel, chosenOption.label);
    assert.equal(doneVm.selectedCommand.manifestSummary?.roadName, CAMPAIGN_CATALOG.ending.roadChoices.chitin.roadName);
    assert.ok(doneVm.selectedCommand.replayEntries.some((e) => e.id === CAMPAIGN_ENDING_ID));

    const interrupted = startCampaignRun(doneStore, {
      commandId: 'chitin',
      kind: 'mission',
      scenarioId: 'chitin-01',
      runId: 'first-chapter-replay',
      difficulty: 'hard',
      timestampIso: '2026-05-13T06:00:00.000Z',
    });
    const card = buildCampaignMenuViewModel(interrupted.store, { selectedCommandId: 'chitin' }).selectedCommand;
    assert.equal(card.primaryAction.launch.scenarioId, 'chitin-01');
    assert.equal(card.pentadLaunch?.scenarioId, CAMPAIGN_ENDING_ID);
    assert.equal(card.pentadLaunch?.difficulty, 'standard');
  });

  test('The Fifth Claim launches beside Final Lift replay for all five saved commands at the selected difficulty', async () => {
    const dom = createCampaignFrontHarness();
    const storage = createStorage(dom.storage as unknown as Storage);
    const launches: CampaignLaunchRequest[] = [];
    const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, {
      storage,
      onLaunch: (request) => {
        launches.push(request);
      },
    });
    try {
      let store = createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z');
      for (const [i, commandId] of CAMPAIGN_COMMAND_ORDER.entries()) {
        store = recordLastFreightCard(advanceMissions(store, commandId, 9), {
          commandId,
          optionId: CAMPAIGN_CATALOG.ending.roadChoices[commandId].options[i % 2].id,
          timestampIso: '2026-05-12T06:00:00.000Z',
        }).store;
      }
      await storage.saveCampaignProfiles(store);
      await desk.open();
      for (const [i, commandId] of CAMPAIGN_COMMAND_ORDER.entries()) {
        desk.selectCommand(commandId);
        const difficulty = i % 2 ? 'gentle' : 'hard';
        await desk.setDifficulty(difficulty);
        assert.equal(desk.replaySection.hidden, true);
        assert.equal(desk.btnPentad.hidden, false);
        const endings = desk.viewModel.selectedCommand.replayEntries.filter((e) => e.kind === 'ending');
        assert.equal(endings.length, 1);
        assert.equal(endings[0].launch.mode, 'replay_ending');
        desk.btnPrimary.click();
        assert.deepEqual(launches.pop(), endings[0].launch);
        desk.btnPrimary.focus();
        desk.handleControllerInput('right');
        assert.equal(globalThis.document.activeElement as unknown, desk.btnPentad);
        desk.handleControllerInput('confirm');
        assert.deepEqual(launches.pop(), {
          ...endings[0].launch,
          mode: 'pentad_skirmish',
          commandId,
          difficulty,
          isReplay: true,
        });
        assert.equal(desk.store.commands[commandId].chosenLiftOptionId, store.commands[commandId].chosenLiftOptionId);
      }
      desk.requestResetConfirmation();
      await desk.confirmCommandReset();
      assert.equal(desk.btnPentad.hidden, true);
      desk.btnPentad.click();
      assert.equal(launches.length, 0);
    } finally {
      desk.destroy();
      storage.destroy();
      dom.restore();
    }
  });

  test('separates Continue/Resume Objective, Home Visit, historical Chapter Replay, and 2-step Confirmed Reset', async () => {
    const dom = createCampaignFrontHarness();
    try {
      const storage = createStorage(dom.storage as unknown as Storage);
      let store = advanceMissions(createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z'), 'ironbloom', 3);
      // Decline home visit 1 -> archived revisit
      store = declineHomeVisit(store, { visitId: 'ironbloom-visit-1', timestampIso: '2026-05-02T14:00:00.000Z' }).store;
      // Advance rustborn to chapter 2 with visit 1 available and an interrupted checkpoint on chapter 2
      store = advanceMissions(store, 'rustborn', 1);
      const rbMission2 = getCampaignCommand('rustborn').missions[1];
      const cpSpec = rbMission2.retry.checkpoints[0];
      store = startCampaignRun(store, {
        commandId: 'rustborn',
        kind: 'mission',
        scenarioId: 'rustborn-02',
        runId: 'rb-run-1',
        difficulty: 'hard',
        checkpoint: {
          schemaVersion: 1,
          checkpointId: cpSpec.id,
          scenarioId: 'rustborn-02',
          savedAtTick: 2400,
          savedAtSimSec: 120,
          roadState: { B3: 'clear' },
          civilianStates: {},
          attachedParcels: {},
          publicKnowledgeIds: [],
          remainingWindowsSec: {},
          dialogueLineVersions: {},
          paidFavorIds: [],
        },
        timestampIso: '2026-05-05T10:00:00.000Z',
      }).store;
      await storage.saveCampaignProfiles(store, { nowIso: '2026-05-05T10:00:00.000Z' });

      const launched: CampaignLaunchRequest[] = [];
      const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, {
        storage,
        onLaunch: (req) => {
          launched.push(req);
        },
      });

      await desk.open();

      // Interrupted rustborn is auto-selected and offers Resume Objective + Clean Restart + Available Home Visit
      assert.equal(desk.selectedCommandId, 'rustborn');
      assert.equal(desk.btnCleanRestart.hidden, false);
      assert.equal(desk.homeRow.hidden, false);
      assert.ok(desk.briefingMeta.textContent.includes(cpSpec.label), 'shows saved checkpoint objective label');

      // 1a. Primary click resumes saved checkpoint objective
      desk.btnPrimary.click();
      assert.equal(launched.length, 1);
      assert.equal(launched[0].mode, 'resume_checkpoint');
      assert.equal(launched[0].scenarioId, 'rustborn-02');
      assert.equal(launched[0].checkpoint?.checkpointId, cpSpec.id);
      assert.equal(launched[0].difficulty, 'hard');

      // 1b. Separate Clean Restart launches same chapter without checkpoint, keeping chapter 1 intact
      desk.btnCleanRestart.click();
      assert.equal(launched.length, 2);
      assert.equal(launched[1].mode, 'clean_restart_chapter');
      assert.equal(launched[1].scenarioId, 'rustborn-02');
      assert.equal(launched[1].checkpoint, undefined);
      assert.deepEqual(desk.store.commands.rustborn.completedMissionIds, ['rustborn-01']);

      // 1c. Separate Home Visit button launches available visit 1
      desk.btnHomeVisit.click();
      assert.equal(launched.length, 3);
      assert.equal(launched[2].mode, 'home_visit');
      assert.equal(launched[2].scenarioId, 'rustborn-visit-1');

      // 2. Switch to ironbloom -> open Chapter Replay -> replay Chapter 1 & archived declined Visit 1
      desk.selectCommand('ironbloom');
      assert.equal(desk.btnReplayToggle.disabled, false);
      assert.equal(desk.replaySection.hidden, true);
      desk.btnReplayToggle.click();
      assert.equal(desk.replaySection.hidden, false);

      const replayBtns = [...desk.replayList.querySelectorAll<HTMLButtonElement>('[data-campaign-replay-target]')];
      assert.deepEqual(
        replayBtns.map((b) => b.dataset.campaignReplayTarget),
        ['ironbloom-01', 'ironbloom-visit-1', 'ironbloom-02', 'ironbloom-03']
      );

      // Replay chapter 1 restores Chapter 1 detachment limits (maxYardTier: 0) without mutating standing Chapter 4 progress
      replayBtns[0].click();
      assert.equal(launched.length, 4);
      assert.equal(launched[3].mode, 'replay_mission');
      assert.equal(launched[3].isReplay, true);
      assert.equal(launched[3].chapterIndex, 1);
      assert.equal(launched[3].activePlans.maxYardTier, 0);
      assert.equal(launched[3].restrictedComparedToStanding, true);
      assert.deepEqual(desk.store.commands.ironbloom.completedMissionIds, [
        'ironbloom-01',
        'ironbloom-02',
        'ironbloom-03',
      ]);
      assert.equal(desk.store.commands.ironbloom.earnedPlans.maxYardTier, 2);

      // Replay declined archived home visit 1 preserves declined state & later missions
      replayBtns[1].click();
      assert.equal(launched.length, 5);
      assert.equal(launched[4].mode, 'replay_home_visit');
      assert.equal(launched[4].scenarioId, 'ironbloom-visit-1');
      assert.equal(launched[4].isReplay, true);

      // 3. Separate 2-step Confirmed Reset scoped ONLY to ironbloom
      assert.equal(desk.resetConfirmBox.hidden, true);
      desk.btnReset.click();
      assert.equal(desk.resetConfirmBox.hidden, false, 'step 1 opens explicit confirmation');
      assert.equal(desk.replaySection.hidden, true, 'opening reset closes replay drawer');
      assert.equal(globalThis.document.activeElement as unknown, desk.btnResetCancel, 'focus lands safely on Cancel');
      assert.ok(desk.resetConfirmTitle.textContent.includes('FORGE-MARSHAL'));
      assert.equal(desk.store.commands.ironbloom.completedMissionIds.length, 3, 'step 1 does not mutate progress');

      // Cancel aborts without mutating anything and restores focus to Reset button
      desk.btnResetCancel.click();
      assert.equal(desk.resetConfirmBox.hidden, true);
      assert.equal(globalThis.document.activeElement as unknown, desk.btnReset);
      assert.equal(desk.store.commands.ironbloom.completedMissionIds.length, 3);

      // Re-open reset confirmation -> confirm resets ONLY ironbloom, leaving rustborn untouched
      desk.btnReset.click();
      desk.btnResetConfirm.click();
      await new Promise((r) => setTimeout(r, 0));

      assert.equal(desk.resetConfirmBox.hidden, true);
      assert.deepEqual(desk.store.commands.ironbloom.completedMissionIds, []);
      assert.equal(desk.viewModel.selectedCommand.progressState, 'fresh');
      assert.equal(desk.btnReset.disabled, true);
      assert.equal(desk.btnReplayToggle.disabled, true);
      assert.equal(globalThis.document.activeElement as unknown, desk.btnPrimary);

      // Verify rustborn is completely untouched both in-memory and persisted on disk
      assert.deepEqual(desk.store.commands.rustborn.completedMissionIds, ['rustborn-01']);
      assert.ok(desk.store.commands.rustborn.activeRun !== null);
      const reloaded = await storage.loadCampaignProfiles({ persistRecovery: false });
      assert.deepEqual(reloaded.store.commands.ironbloom.completedMissionIds, []);
      assert.deepEqual(reloaded.store.commands.rustborn.completedMissionIds, ['rustborn-01']);
      desk.destroy();
    } finally {
      dom.restore();
    }
  });

  test('supports full keyboard, focus restoration, layered Escape/Back, pointer, and controller/gamepad parity', async () => {
    const dom = createCampaignFrontHarness();
    try {
      const storage = createStorage(dom.storage as unknown as Storage);
      const seeded = advanceMissions(createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z'), 'ironbloom', 2);
      await storage.saveCampaignProfiles(seeded, { nowIso: '2026-05-02T12:00:00.000Z' });

      const launched: CampaignLaunchRequest[] = [];
      const menu = new FrontMenuController({
        onOpenSetup: () => {},
        onHostOnline: () => {},
        onOpenMultiplayer: () => {},
        onGuidedSkirmish: () => {},
        onOpenSettings: () => {},
        campaignStorage: storage,
        onLaunchCampaign: (req) => {
          launched.push(req);
        },
      });

      assert.ok(menu.btnCampaign, 'Campaign button mounted in main menu');
      assert.ok(menu.campaignDesk, 'Campaign desk mounted in #front-menu');
      assert.equal(menu.isCampaignOpen(), false);

      // Keyboard navigation in main menu nav reaches #btn-front-campaign without breaking Home/End
      const mpBtn = dom.get('btn-front-multiplayer');
      mpBtn.focus();
      mpBtn.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
      assert.equal(globalThis.document.activeElement as unknown, menu.btnCampaign);

      // Open via Enter on #btn-front-campaign
      menu.btnCampaign!.focus();
      await menu.openCampaign(menu.btnCampaign);
      const desk = menu.campaignDesk!;
      assert.equal(menu.isCampaignOpen(), true);
      assert.equal(dom.frontMenu.dataset.campaignOpen, 'true');

      // Focus lands on selected command card with roving tabindex
      const ironCard = desk.commandRail.querySelector(
        '[data-campaign-command="ironbloom"]'
      ) as unknown as FrontFakeElement;
      assert.equal(globalThis.document.activeElement as unknown, ironCard);
      assert.equal(ironCard.tabIndex, 0);

      // ArrowRight / ArrowDown cycles commands with roving tabindex
      ironCard.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
      assert.equal(desk.selectedCommandId, 'glassbone');
      const gbCard = desk.commandRail.querySelector(
        '[data-campaign-command="glassbone"]'
      ) as unknown as FrontFakeElement;
      assert.equal(globalThis.document.activeElement as unknown, gbCard);
      assert.equal(gbCard.tabIndex, 0);
      assert.equal(
        (desk.commandRail.querySelector('[data-campaign-command="ironbloom"]') as unknown as FrontFakeElement).tabIndex,
        -1
      );

      // Home returns to ironbloom, Enter moves focus to primary Start/Continue button
      gbCard.dispatchEvent({ type: 'keydown', key: 'Home' });
      assert.equal(desk.selectedCommandId, 'ironbloom');
      const ironCard2 = desk.commandRail.querySelector(
        '[data-campaign-command="ironbloom"]'
      ) as unknown as FrontFakeElement;
      ironCard2.dispatchEvent({ type: 'keydown', key: 'Enter' });
      assert.equal(globalThis.document.activeElement as unknown, desk.btnPrimary);

      // Difficulty roving group switches difficulty via ArrowRight
      const stdBtn = desk.diffGroup.querySelector(
        '[data-campaign-difficulty="standard"]'
      ) as unknown as FrontFakeElement;
      stdBtn.focus();
      stdBtn.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
      await Promise.resolve();
      assert.equal(desk.viewModel.selectedCommand.difficulty, 'hard');

      // Layered Escape: Reset Confirm -> Replay Drawer -> Close Campaign Desk & restore focus to #btn-front-campaign
      desk.requestResetConfirmation();
      assert.equal(desk.isResetConfirmOpen, true);
      (desk.root as unknown as FrontFakeElement).dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(desk.isResetConfirmOpen, false);
      assert.equal(menu.isCampaignOpen(), true, 'first Escape only cancels reset confirmation');
      assert.equal(globalThis.document.activeElement as unknown, desk.btnReset);

      desk.toggleReplayDrawer(true);
      assert.equal(desk.isReplayOpen, true);
      (desk.root as unknown as FrontFakeElement).dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(desk.isReplayOpen, false);
      assert.equal(menu.isCampaignOpen(), true, 'Escape closes replay drawer before exiting desk');
      assert.equal(globalThis.document.activeElement as unknown, desk.btnReplayToggle);

      (desk.root as unknown as FrontFakeElement).dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(menu.isCampaignOpen(), false, 'final Escape exits campaign desk');
      assert.equal(dom.frontMenu.dataset.campaignOpen, undefined);
      assert.equal(
        globalThis.document.activeElement as unknown,
        menu.btnCampaign,
        'focus restores to Campaign entry button'
      );

      // Gamepad / Controller mapping + input parity
      assert.equal(mapGamepadStateToCampaignAction({ buttons: [{ pressed: true }] }), 'confirm');
      assert.equal(mapGamepadStateToCampaignAction({ buttons: [{ pressed: false }, { pressed: true }] }), 'back');
      assert.equal(
        mapGamepadStateToCampaignAction({
          buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 5 })),
        }),
        'next_command'
      );
      assert.equal(
        mapGamepadStateToCampaignAction({
          buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
          axes: [0.8, 0],
        }),
        'right'
      );
      assert.equal(
        mapGamepadStateToCampaignAction({
          buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
          axes: [0.1, -0.1],
        }),
        null,
        'respects stick deadzone'
      );

      // Re-open and drive full flow via controller inputs: RB -> confirm -> confirm (launch) -> B (back)
      await menu.openCampaign(menu.btnCampaign);
      desk.handleControllerInput('next_command');
      assert.equal(desk.selectedCommandId, 'glassbone');
      desk.handleControllerInput('confirm');
      assert.equal(globalThis.document.activeElement as unknown, desk.btnPrimary);
      desk.handleControllerInput('confirm');
      assert.equal(launched.length, 1);
      assert.equal(launched[0].commandId, 'glassbone');
      assert.equal(launched[0].scenarioId, 'glassbone-01');
      desk.handleControllerInput('back');
      assert.equal(menu.isCampaignOpen(), false);
      assert.equal(globalThis.document.activeElement as unknown, menu.btnCampaign);
      desk.destroy();
    } finally {
      dom.restore();
    }
  });

  test('the campaign row and its brief both open the Command Desk and let players start a command', async () => {
    const dom = createCampaignFrontHarness();
    try {
      const launches: CampaignLaunchRequest[] = [];
      const dialogs = new DialogsController({
        onLaunchCampaign: (request) => {
          launches.push(request);
        },
      });
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      const { btnCampaign, btnOpenCampaignBrief, campaignDesk } = dialogs.frontMenu;
      assert.ok(btnCampaign && btnOpenCampaignBrief && campaignDesk);
      assert.equal(btnCampaign.parentNode, dom.get('btn-front-multiplayer').parentNode);
      assert.ok(!btnCampaign.hidden && !btnCampaign.disabled);

      btnCampaign.click();
      assert.equal(campaignDesk.isOpen, true);
      campaignDesk.btnBack.click();
      assert.equal(campaignDesk.isOpen, false);

      (btnCampaign as unknown as FrontFakeElement).dispatchEvent('pointerenter');
      assert.equal(btnOpenCampaignBrief.hidden, false);
      assert.equal(dom.get('front-brief-kind').textContent, 'CAMPAIGN · 5 FACTIONS');
      assert.equal(dom.get('front-brief-maps').textContent, '45 MISSIONS · 15 DISTRICT VISITS');
      assert.match(dom.get('front-brief-tag').textContent, /Replay a battle/);
      const strip = dom.get('front-brief-strip');
      const preview = strip.querySelector('[data-preview-command="chitin"]')!;
      preview.dispatchEvent('pointerenter');
      assert.equal(strip.querySelector('.dw-preview-title')!.textContent, 'The Drill Came Back');
      preview.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(campaignDesk.selectedCommandId, 'chitin');
      assert.equal(campaignDesk.btnPrimary.dataset.warDeploy, 'chitin-01');
      campaignDesk.btnBack.click();
      btnOpenCampaignBrief.click();
      assert.equal(campaignDesk.isOpen, true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (const command of CAMPAIGN_COMMAND_ORDER) {
        const card: HTMLButtonElement | null = campaignDesk.commandRail.querySelector(
          `[data-campaign-command="${command}"]`
        );
        assert.ok(card && !card.hidden && !card.disabled);
        card.click();
        assert.equal(campaignDesk.root.querySelector('#btn-war-prologue'), null);
        assert.ok(campaignDesk.root.querySelector('.dwd-objective')!.textContent);
        assert.equal(campaignDesk.root.querySelectorAll('.dwd-plan').length, 2);
        campaignDesk.btnPrimary.click();
      }
      assert.deepEqual(
        launches.map((request) => request.scenarioId),
        CAMPAIGN_COMMAND_ORDER.map((id) => makeMissionId(id, 1))
      );
      campaignDesk.destroy();
    } finally {
      dom.restore();
    }
  });

  test('Escape inside campaign desk does not open Command Menu inside DialogsController', async () => {
    const dom = createCampaignFrontHarness();
    try {
      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      await dialogs.frontMenu.openCampaign(dialogs.frontMenu.btnCampaign);
      assert.equal(dialogs.frontMenu.isCampaignOpen(), true);

      const deskRoot = dialogs.frontMenu.campaignDesk!.root as unknown as FrontFakeElement;
      deskRoot.dispatchEvent({ type: 'keydown', key: 'Escape' });
      assert.equal(dialogs.frontMenu.isCampaignOpen(), false);
      assert.equal(
        dom.get('command-menu-dialog').open,
        false,
        'Escape closes campaign desk instead of opening Command Menu'
      );
      assert.equal(globalThis.document.activeElement as unknown, dialogs.frontMenu.btnCampaign);
      dialogs.frontMenu.campaignDesk?.destroy();
    } finally {
      dom.restore();
    }
  });

  test('handles absent, migrated, torn-write backup, incompatible version, unreadable, and throwing storage without discarding progress', async () => {
    const JARGON_RE = /\b(schema|json|checksum|indexeddb|localstorage|envelope|payload|ipc|quarantine|v0|v1)\b/i;

    const runStorageCase = async (
      seed: (dom: ReturnType<typeof createCampaignFrontHarness>) => void,
      verify: (
        dom: ReturnType<typeof createCampaignFrontHarness>,
        desk: FrontCampaignController,
        vm: ReturnType<typeof buildCampaignMenuViewModel>
      ) => Promise<void> | void
    ) => {
      const dom = createCampaignFrontHarness();
      try {
        seed(dom);
        const storage = createStorage(dom.storage as unknown as Storage);
        const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, { storage });
        const vm = await desk.open();
        await verify(dom, desk, vm);
        desk.destroy();
      } finally {
        dom.restore();
      }
    };

    // 1. Absent save: fresh install, zero writes on open, no error banner
    await runStorageCase(
      () => {},
      (dom, desk, vm) => {
        assert.equal(vm.saveNotice, null);
        assert.equal(desk.noticeBanner.hidden, true);
        assert.equal(
          dom.storage.getItem(CAMPAIGN_PROFILE_STORAGE_KEY),
          null,
          'absent save does not write on passive open'
        );
      }
    );

    // 2. Incompatible future schema version: preserves primary save untouched AND keeps quarantine copy!
    const futureRaw = JSON.stringify({
      format: 'malfuture-campaign-profiles',
      envelopeVersion: 1,
      schemaVersion: 99,
      writeState: 'committed',
      payload: { futureProgress: 'keep-me-safe' },
    });
    await runStorageCase(
      (dom) => {
        dom.storage.setItem(CAMPAIGN_PROFILE_STORAGE_KEY, futureRaw);
      },
      async (dom, desk, vm) => {
        assert.equal(vm.preservesIncompatibleSave, true);
        assert.equal(vm.saveNotice?.kind, 'incompatible_preserved');
        assert.equal(desk.noticeBanner.hidden, false);
        assert.doesNotMatch(`${vm.saveNotice!.title} ${vm.saveNotice!.detail}`, JARGON_RE);
        assert.equal(dom.storage.getItem(CAMPAIGN_PROFILE_STORAGE_KEY), futureRaw);
        assert.equal(dom.storage.getItem(CAMPAIGN_PROFILE_QUARANTINE_KEY), futureRaw);
        await desk.setDifficulty('hard');
        assert.equal(dom.storage.getItem(CAMPAIGN_PROFILE_STORAGE_KEY), futureRaw);
      }
    );

    // 3. Torn write with intact backup: recovers progress without discarding anything
    await runStorageCase(
      (dom) => {
        const intact = advanceMissions(createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z'), 'aurelia', 4);
        const backupRaw = serializeCampaignProfileEnvelope(intact, { savedAtIso: '2026-05-05T00:00:00.000Z' });
        const tornPrimary = JSON.stringify(
          createCampaignProfileEnvelope(createFreshCampaignProfileStore('2026-05-06T00:00:00.000Z'), {
            writeState: 'writing',
            savedAtIso: '2026-05-06T00:00:00.000Z',
          })
        );
        dom.storage.setItem(CAMPAIGN_PROFILE_STORAGE_KEY, tornPrimary);
        dom.storage.setItem(CAMPAIGN_PROFILE_BACKUP_KEY, backupRaw);
      },
      (_dom, desk, vm) => {
        assert.equal(vm.saveNotice?.kind, 'recovered_backup');
        assert.doesNotMatch(`${vm.saveNotice!.title} ${vm.saveNotice!.detail}`, JARGON_RE);
        assert.equal(desk.store.commands.aurelia.completedMissionIds.length, 4, 'aurelia progress fully restored');
      }
    );

    // 3b. Unreadable / malformed JSON without backup: keeps raw record preserved without overwriting primary
    const malformedRaw = '{truncated-campaign-record';
    await runStorageCase(
      (dom) => {
        dom.storage.setItem(CAMPAIGN_PROFILE_STORAGE_KEY, malformedRaw);
      },
      (dom, _desk, vm) => {
        assert.equal(vm.preservesIncompatibleSave, true);
        assert.equal(vm.saveNotice?.kind, 'unreadable_preserved');
        assert.doesNotMatch(`${vm.saveNotice!.title} ${vm.saveNotice!.detail}`, JARGON_RE);
        assert.equal(dom.storage.getItem(CAMPAIGN_PROFILE_STORAGE_KEY), malformedRaw);
        assert.equal(dom.storage.getItem(CAMPAIGN_PROFILE_QUARANTINE_KEY), malformedRaw);
      }
    );

    // 4. Legacy v0 migration: upgrades cleanly with jargon-free notice
    {
      const migrated = parseAndMigrateCampaignProfiles(
        JSON.stringify({
          schemaVersion: 0,
          factions: { ironbloom: { completedMissions: [1, 2] } },
        }),
        { nowIso: '2026-05-05T00:00:00.000Z' }
      );
      const vm = buildCampaignMenuViewModel(migrated.store, { loadResult: migrated });
      assert.equal(vm.saveNotice?.kind, 'migrated');
      assert.doesNotMatch(`${vm.saveNotice!.title} ${vm.saveNotice!.detail}`, JARGON_RE);
      assert.equal(vm.commands[0].completedMissions, 2);
    }

    // 5. Storage read failure: never crashes, surfaces calm notice
    {
      const dom = createCampaignFrontHarness();
      try {
        const brokenStorage: CampaignProfileStorageLike = {
          async loadCampaignProfiles() {
            throw new Error('storage blocked');
          },
          async saveCampaignProfiles() {
            throw new Error('storage blocked');
          },
        };
        const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, { storage: brokenStorage });
        const vm = await desk.open();
        assert.equal(vm.saveNotice?.kind, 'storage_unavailable');
        assert.doesNotMatch(`${vm.saveNotice!.title} ${vm.saveNotice!.detail}`, JARGON_RE);
        assert.equal(vm.commands.length, 5);
        desk.destroy();
      } finally {
        dom.restore();
      }
    }
  });

  test('keeps tutorial spotlight, skirmish setup store, skirmish continue, and multiplayer completely independent', async () => {
    const dom = createCampaignFrontHarness();
    try {
      // Seed skirmish setup, tutorial state, and skirmish autosave
      saveSkirmishSetup({
        version: 1,
        gameMode: 'skirmish',
        mapId: 'quadrant_megaplex',
        startingCredits: 3000,
        slots: [
          { isHuman: true, faction: 'aurelia', allianceTeam: 1 },
          { isHuman: false, faction: 'ironbloom', difficulty: 'hard', allianceTeam: 2 },
        ],
      });
      const beforeSetup = JSON.stringify(loadSkirmishSetup());
      const storage = createStorage(dom.storage as unknown as Storage);
      const seeded = advanceMissions(createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z'), 'ironbloom', 2);
      await storage.saveCampaignProfiles(seeded);

      const dialogs = new DialogsController();
      dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });
      dialogs.setAutosaveInfo({
        mapId: 'rustbasin',
        mapName: 'Rustbasin Gulch',
        elapsedSec: 305,
        buildings: 7,
        units: 18,
      });
      assert.equal(dom.get('front-continue').hidden, false);
      assert.equal(dom.storage.getItem(TUTORIAL_SPOTLIGHT_KEY), null);

      // Open Campaign, change difficulty, reset Ironbloom, close Campaign
      const desk = dialogs.frontMenu.campaignDesk!;
      desk.setStorage(storage);
      await dialogs.frontMenu.openCampaign(dialogs.frontMenu.btnCampaign);
      await desk.setDifficulty('gentle');
      desk.requestResetConfirmation();
      await desk.confirmCommandReset();
      desk.close({ restoreFocus: true });

      // Tutorial spotlight, skirmish setup, and skirmish Continue slot are completely untouched
      assert.equal(dom.storage.getItem(TUTORIAL_SPOTLIGHT_KEY), null);
      assert.equal(dom.get('btn-front-tutorial').hidden, false);
      assert.equal(JSON.stringify(loadSkirmishSetup()), beforeSetup);
      assert.equal(dom.get('front-continue').hidden, false);
      assert.equal(dom.get('front-continue-time').textContent, '05:05');
      assert.equal(dialogs.frontViewHost.currentView, 'menu');
      desk.destroy();
    } finally {
      dom.restore();
    }
  });

  test('verifies small (980x640 / 1024x720) and wide (1920x1080 / 2560x1440) layout CSS, #06121a cyan contrast, and reduced motion', async () => {
    const liveCss = readRepoFile('styles', 'hud', 'frontMenu.css');
    const frontCss = readRepoFile('tools', 'campaign', 'styles', 'campaignMenu.css');
    assert.doesNotMatch(liveCss, /\.fcmp-/);
    assert.match(liveCss, /#front-menu\[data-campaign-open='true'\]/);
    assert.match(readRepoFile('tools', 'campaign', 'stage.css'), /styles\/campaignMenu\.css/);
    assert.match(frontCss, /\.fcmp-film\s*\{/);

    // Wide & small responsive breakpoints for #front-campaign
    assert.match(frontCss, /@media \(min-width: 1680px\)[\s\S]*?\.fcmp-workspace/);
    assert.match(frontCss, /@media \(max-width: 1120px\)[\s\S]*?\.fcmp-workspace[\s\S]*?grid-template-columns:\s*1fr;/);
    assert.match(frontCss, /@media \(max-width: 1120px\)[\s\S]*?\.fcmp-rail[\s\S]*?repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(frontCss, /@media \(max-height: 760px\)[\s\S]*?\.fcmp-detail/);

    // #06121a text on cyan fills
    assert.match(frontCss, /\.fcmp-primary\s*\{[^}]*background:\s*var\(--voltaic\);[^}]*color:\s*#06121a;/);
    assert.match(frontCss, /\.fcmp-rec-chip\s*\{[^}]*background:\s*var\(--voltaic\);[^}]*color:\s*#06121a;/);

    // Explicit [hidden] rules win over display
    assert.match(liveCss, /#front-campaign\[hidden\]/);
    assert.match(frontCss, /\.fcmp-replay\[hidden\]/);
    assert.match(frontCss, /\.fcmp-reset-confirm\[hidden\]/);

    // Reduced-motion gating covers #front-campaign in both media query and explicit root attribute
    for (const css of [liveCss, frontCss]) {
      assert.match(css, /:where\(:root:not\(\[data-reduced-motion='false'\]\)\) #front-campaign/);
      assert.match(css, /:root\[data-reduced-motion='true'\] #front-campaign/);
    }

    // Functional rendering parity across small (980x640, 1024x720) and wide (1920x1080, 2560x1440) viewports
    for (const vp of [
      { width: 980, height: 640 },
      { width: 1024, height: 720 },
      { width: 1920, height: 1080 },
      { width: 2560, height: 1440 },
    ]) {
      const dom = createCampaignFrontHarness(vp);
      try {
        const storage = createStorage(dom.storage as unknown as Storage);
        const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, { storage });
        await desk.open();
        assert.equal(desk.commandRail.querySelectorAll('[data-campaign-command]').length, 5);
        assert.equal(desk.diffGroup.querySelectorAll('[data-campaign-difficulty]').length, 3);
        assert.equal(desk.btnPrimary.hidden, false);
        assert.equal(desk.btnBack.hidden, false);
        desk.destroy();
      } finally {
        dom.restore();
      }
    }
  });
});

test('the command desk and every unlocked story use dedicated, distinct gallery images', async () => {
  const dom = createCampaignFrontHarness();
  const storage = createStorage(dom.storage as unknown as Storage);
  const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, { storage });
  try {
    let store = createFreshCampaignProfileStore('2026-05-01T00:00:00.000Z');
    for (const command of CAMPAIGN_COMMAND_ORDER) store = advanceMissions(store, command, 9);
    await storage.saveCampaignProfiles(store);
    await desk.open();
    desk.btnStories.click();
    const used = new Set<string>();
    for (const command of CAMPAIGN_COMMAND_ORDER) {
      desk.selectCommand(command);
      const backdrop = command + '-menu';
      assert.equal(
        desk.detailPanel.style.getPropertyValue('--vesper'),
        `url("./assets/campaign/gallery/${backdrop}.webp")`
      );
      used.add(backdrop);
      const cards = desk.root.querySelectorAll<HTMLElement>('.fcmp-film');
      assert.equal(cards.length, 15);
      for (const card of cards) {
        const id = card.dataset.story!;
        assert.equal(card.querySelector('img')?.src, `./assets/campaign/gallery/${id}.webp`);
        used.add(id);
      }
    }
    const dir = join(import.meta.dirname, '../assets/campaign/gallery');
    const { images } = JSON.parse(readFileSync(join(dir, 'provenance.json'), 'utf8')) as {
      images: Record<string, { source: string; sourceSha256: string; sha256: string }>;
    };
    assert.equal(used.size, 60);
    assert.deepEqual(new Set(Object.keys(images)), used);
    for (const hash of ['sourceSha256', 'sha256'] as const)
      assert.equal(new Set(Object.values(images).map((image) => image[hash])).size, used.size);
    for (const [id, image] of Object.entries(images)) {
      assert.match(image.source, /^(Campaign\/ref|Second-pass\/Studies)\/[\w-]+\.png$/);
      const bytes = readFileSync(join(dir, id + '.webp'));
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', id);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), image.sha256, id);
    }
  } finally {
    desk.destroy();
    dom.restore();
  }
});

test('Stories follows the selected faction and Back returns to the exact story without starting a mission', async () => {
  const dom = createCampaignFrontHarness();
  const launches: CampaignLaunchRequest[] = [];
  const storage = createStorage(dom.storage as unknown as Storage);
  const desk = new FrontCampaignController(dom.frontMenu as unknown as HTMLElement, {
    storage,
    onLaunch: (r) => {
      launches.push(r);
    },
  });
  try {
    await desk.open({ selectedCommandId: 'glassbone' });
    desk.btnStories.click();
    const list = desk.root.querySelector<HTMLElement>('#campaign-stories')!;
    assert.equal(list.hidden, false);
    for (const command of CAMPAIGN_COMMAND_ORDER) {
      desk.selectCommand(command);
      const ids = [...list.querySelectorAll<HTMLElement>('.fcmp-film')].map((el) => el.dataset.story);
      assert.deepEqual(ids, [command + '-prologue', 'opening-film', 'broadcast-1-missing-note', 'twelve-days']);
    }
    for (const id of ['opening-film', 'broadcast-1-missing-note'] as const) {
      const target = list.querySelector<HTMLElement>('[data-story="' + id + '"]')!;
      desk.openBroadcastReplay(id, target);
      const selection = desk.selectedCommandId;
      desk.handleControllerInput('prev_command');
      assert.equal(desk.selectedCommandId, selection);
      assert.equal(desk.handleBackAction(), 'closed_broadcast');
      assert.equal(globalThis.document.activeElement as unknown, target);
    }
    assert.equal(launches.length, 0);
    assert.equal(desk.handleBackAction(), 'closed_stories');
    assert.equal(list.hidden, true);
    assert.equal(desk.detailPanel.hidden, false);
    assert.equal(desk.selectedCommandId, 'rustborn');
    desk.btnPrimary.click();
    assert.equal(launches[0].commandId, 'rustborn');
    desk.close();
    await desk.open();
    assert.equal(desk.selectedCommandId, 'rustborn');
  } finally {
    desk.destroy();
    dom.restore();
  }
});
