/**
 * Unit & DOM tests for `src/ui/campaignInteractivePanels.ts`:
 *  1. Chapter / District Arrival Plate Banner (`.chud-arrival-banner`)
 *  2. Walkable Home Visit Interactive Drawer (`.chud-home-panel`) — local stories,
 *     outing guide, reversible returning-favor choice cards, decline, and commit.
 *  3. Day-12 Finale Ceremony — witnessed dispatches, C3 White-Line Hold, explicit
 *     dock order, 6-stage Fracture (Stage-5 3-note chime + horizon callbacks),
 *     Two-Group Freight Control Booth (reversible reservation + brass bell),
 *     3-part Epilogue, and physical Freight Manifest Card.
 */

import { describe, expect, it, vi } from 'vitest';

import {
  FRACTURE_STAGE5_CHIME_PROOF_ID,
  createCampaignLiveAudioPlayer,
  type CampaignLiveAudioPlayer,
} from '../src/engine/campaign/liveAudioBridge.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap, loadLastLiftCampaignMap } from '../src/game/campaign/content/index.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import { getAllHomeOutingSpecs, getHomeOutingSpec } from '../src/game/campaign/homes/index.js';
import { favorBenefits } from '../src/ui/campaignFavors.js';
import { homeChoiceSummary } from '../src/ui/campaignHomeStories.js';
import {
  buildFoWSafeKnowledgeAndCaptions,
  resolveMissionOpeningDispatches,
} from '../src/game/campaign/narrative/liveRadioFeed.js';
import {
  CampaignScenarioEngine,
  buildLiveCampaignScenarioDef,
  buildLiveEndingScenarioDef,
  buildLiveHomeVisitScenarioDef,
} from '../src/game/campaign/runtime/index.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  type CampaignCommandId,
  type CampaignHomeVisitId,
} from '../src/game/campaign/types.js';
import { loadCampaignMap } from '../src/game/map/campaign/index.js';
import { createCampaignHudController } from '../src/ui/campaignHud.js';
import { createCampaignInteractivePanels, lastLiftScenes } from '../src/ui/campaignInteractivePanels.js';
import { storyArt, timedPictures } from '../src/ui/campaignPictures.js';
import { DEFAULT_SETTINGS } from '../src/ui/settingsStore.js';
import { createFrontFakeElement, installFrontHarness } from './uiBatchHelpers.js';

function createMockAudio(): CampaignLiveAudioPlayer {
  return {
    setMuted: vi.fn(),
    setMusicMuted: vi.fn(),
    setPaused: vi.fn(),
    setVolumes: vi.fn(),
    getActiveTrackTitle: vi.fn(() => 'Quiet Foundry'),
    playBroadcastBeat: vi.fn(),
    playMissionScore: vi.fn(),
    playSceneScore: vi.fn(),
    playCommandChime: vi.fn(),
    playFractureThreeNoteChime: vi.fn(() => true),
    playDistrictAmbience: vi.fn(),
    playVoiceLine: vi.fn(() => true),
    playCue: vi.fn(),
    playRecording: vi.fn(),
    stopAmbience: vi.fn(),
    stopBroadcast: vi.fn(),
    stopAll: vi.fn(),
  };
}

function visitPanel(visitId: CampaignHomeVisitId = 'ironbloom-visit-1', isReplay = false) {
  const outing = getHomeOutingSpec(visitId)!;
  const map = loadCampaignMap(homeMapForVisit(visitId), { seed: 42001 });
  const engine = new CampaignScenarioEngine({
    definition: buildLiveHomeVisitScenarioDef(outing.commandId, visitId, map),
  });
  engine.setBriefingPaused(false, 'test');
  const issueMove = vi.fn();
  const onEmitRadio = vi.fn();
  const audio = createMockAudio();
  const ctrl = createCampaignInteractivePanels({
    kind: 'home_visit',
    commandId: outing.commandId,
    scenarioId: visitId,
    chapterLabel: 'Visit',
    titleLabel: outing.title,
    locationLabel: outing.homeId,
    engine,
    map,
    sim: { units: [{ id: 1, team: 0, hp: 500 }], issueMove },
    audio,
    isReplay,
    parentEl: document.body,
    onEmitRadio,
  });
  ctrl.tick(0.1);
  const panel = ctrl.root.querySelector<HTMLElement>('.chud-home-panel')!;
  const btn = (name: string) => panel.querySelector<HTMLButtonElement>('.chud-home-' + name)!;
  return { panel, btn, engine, ctrl, issueMove, onEmitRadio, audio };
}

function finalePanel(commandId: CampaignCommandId, { isReplay = false, reducedMotion = false } = {}) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const map = loadLastLiftCampaignMap(commandId, { seed: 49900 });
  const engine = new CampaignScenarioEngine({
    definition: buildLiveEndingScenarioDef(commandId, map),
  });
  engine.setBriefingPaused(false, 'test');

  const audio = createMockAudio();
  const onEmitRadio = vi.fn();
  const horizonStates: string[] = [];

  const ctrl = createCampaignInteractivePanels({
    kind: 'ending',
    commandId,
    scenarioId: CAMPAIGN_ENDING_ID,
    chapterLabel: 'DAY 12 · PENTAD JOINT YARD',
    titleLabel: 'The Fracture & The Last Lift',
    locationLabel: 'South Ring · Pentad Loading Floor',
    engine,
    map,
    sim: { units: [{ id: 1, team: 0, hp: 1200 }], issueMove: vi.fn() },
    audio,
    parentEl: parent,
    reducedMotion,
    isReplay,
    onEmitRadio,
    onHorizonStateChange: (st) => horizonStates.push(st),
  });

  return { ctrl, engine, audio, onEmitRadio, horizonStates };
}

describe('CampaignInteractivePanels', () => {
  it('shows and fades the Chapter / District Arrival Plate banner cleanly', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const mission = CAMPAIGN_CATALOG.commands.ironbloom.missions[0];
      const map = loadAuthoredCampaignMissionMap(mission.id, { seed: 40100 });
      const engine = new CampaignScenarioEngine({
        definition: buildLiveCampaignScenarioDef(mission, map),
      });
      engine.setBriefingPaused(false, 'test');

      const ctrl = createCampaignInteractivePanels({
        kind: 'mission',
        commandId: 'ironbloom',
        scenarioId: mission.id,
        chapterLabel: 'CHAPTER 1 · DAY 1',
        titleLabel: mission.title,
        locationLabel: 'Foundry Row · Gate 47',
        engine,
        map,
        sim: { units: [], issueMove: vi.fn() },
        audio: createMockAudio(),
        parentEl: parent,
        onEmitRadio: vi.fn(),
      });

      const banner = ctrl.root.querySelector<HTMLElement>('.chud-arrival-banner')!;
      expect(banner.hidden).toBe(true);
      ctrl.showArrivalBanner();
      expect(banner.hidden).toBe(false);
      expect(banner.textContent).toContain('CHAPTER 1 · DAY 1');
      expect(banner.textContent).toContain(mission.title);

      ctrl.tick(4.0);
      expect(banner.classList.contains('is-fading')).toBe(true);
      ctrl.tick(1.0);
      expect(banner.hidden).toBe(true);
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('keeps local stories separate from orders and only sends the crew on request', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const { panel, btn, engine, issueMove, onEmitRadio, ctrl } = visitPanel();
      expect(panel.hidden).toBe(false);
      expect(panel.textContent).toContain('Stop the baggage tractor');
      expect(panel.textContent).not.toContain('Baggage tractors roll');
      expect(btn('resident')).toBeNull();
      btn('talk').click();
      expect(panel.textContent).toContain('Time Office Clerk');
      expect(panel.textContent).not.toMatch(/\[[A-E][1-5]\]|production|blueprint/i);
      btn('resident').click();
      expect(panel.textContent).toContain('My bus leaves in five minutes');
      expect(onEmitRadio).toHaveBeenCalledWith(expect.objectContaining({ speaker: 'Time Office Clerk' }));
      expect(engine.getFlag('home:resident_talked:ib-clerk')).toBe(true);
      expect(issueMove).not.toHaveBeenCalled();
      btn('visit').click();
      expect(issueMove).toHaveBeenCalledOnce();
      btn('vehicle').click();
      expect(panel.textContent).not.toMatch(/production|blueprint/i);
      btn('stories').click();
      btn('back').click();
      expect(panel.textContent).toContain('Step 1 / 2');
      expect(engine.getFlag('home:depart_requested')).toBe(false);
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it.each(getAllHomeOutingSpecs())('reviews all outcomes and commits one explicit choice for $visitId', (outing) => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const { panel, btn, engine, ctrl, issueMove, onEmitRadio, audio } = visitPanel(outing.visitId);
      for (const [index, step] of outing.steps.entries()) {
        expect(btn('btn-depart')).toBeNull();
        expect(btn('choice-card')).toBeNull();
        btn('guide-btn').click();
        expect(issueMove).toHaveBeenCalledTimes(index + 1);
        engine.setFlag('home:step:' + index + ':done', true);
        if (step === outing.steps.at(-1)) engine.setFlag('home:outing_ready', true);
        ctrl.tick(0.1);
      }
      expect(btn('btn-depart')).toBeNull();
      expect(engine.getFlag('home:selected_choice_id')).toBe('');
      expect(panel.querySelectorAll('.chud-home-choice-card')).toHaveLength(outing.choices.length);
      for (const [index, choice] of outing.choices.entries()) {
        const card = panel.querySelectorAll<HTMLButtonElement>('.chud-home-choice-card')[index];
        card.click();
        expect(engine.getFlag('home:selected_choice_id')).toBe(choice.id);
        expect(panel.textContent).toContain(choice.label);
        expect(panel.textContent).toContain(homeChoiceSummary(choice));
        for (const benefit of favorBenefits(choice)) {
          expect(panel.textContent).toContain(benefit.chapter);
          if (benefit.supplies) expect(panel.textContent).toContain(benefit.supplies);
          for (const detail of benefit.details) expect(panel.textContent).toContain(detail);
        }
        expect(engine.getFlag('home:depart_requested')).toBe(false);
        expect(onEmitRadio).not.toHaveBeenCalled();
        btn('change').click();
        expect(engine.getFlag('home:selected_choice_id')).toBe('');
        expect(document.activeElement).toBe(card);
      }
      btn('choice-card').click();
      btn('btn-depart').click();
      expect(engine.getFlag('home:depart_requested')).toBe(true);
      expect(engine.getFlag('home:selected_choice_id')).toBe(outing.choices[0].id);
      expect(onEmitRadio).toHaveBeenCalledOnce();
      expect(audio.playCommandChime).toHaveBeenCalledWith(outing.commandId);
      expect(panel.hidden).toBe(true);
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('allows a confirmed early departure and preserves the errand on cancellation', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const { panel, btn, engine, ctrl } = visitPanel();
      btn('btn-skip').click();
      expect(panel.textContent).toContain('Leave without a favor?');
      btn('cancel').click();
      expect(engine.getFlag('home:depart_requested')).toBe(false);
      expect(engine.getFlag('home:selected_choice_id')).toBe('');
      btn('btn-skip').click();
      btn('confirm-skip').click();
      expect(engine.getFlag('home:depart_requested')).toBe(true);
      expect(engine.getFlag('home:selected_choice_id')).toBe('__declined__');
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('restores an uncommitted choice in a replay without offering new supplies', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const { panel, btn, engine, ctrl } = visitPanel('ironbloom-visit-1', true);
      engine.setFlag('home:outing_ready', true);
      engine.setFlag('home:selected_choice_id', 'return-to-clerk');
      ctrl.tick(0.1);
      expect(panel.textContent).toContain('The clerk catches her bus.');
      expect(panel.textContent).toContain('Your original choice stays on record.');
      expect(panel.textContent).not.toMatch(/Vitrix|Alloy/);
      btn('change').click();
      expect(panel.textContent).not.toMatch(/Vitrix|Alloy/);
      btn('choice-card').click();
      btn('btn-depart').click();
      expect(engine.getFlag('home:depart_requested')).toBe(true);
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it.each(CAMPAIGN_COMMAND_ORDER)('plays the full %s finale replay up to each explicit decision', async (commandId) => {
    const harness = installFrontHarness({
      bodyQuery: true,
      createElement(tag) {
        const element = createFrontFakeElement(tag);
        if (tag === 'img') element.decode = () => Promise.resolve();
        return element;
      },
    });
    try {
      const { ctrl, engine, audio } = finalePanel(commandId, { isReplay: true });
      engine.setFlag('ending:at_white_line', true);
      engine.setFlag('ending:explicit_dock_ordered', true);
      ctrl.tick(0.1);
      const stage = ctrl.root.querySelector<HTMLElement>('.cb-story')!;
      const controls = stage.querySelector<HTMLElement>('.cb-control-buttons')!;
      expect(Array.from(controls.querySelectorAll('button'), (b) => b.textContent)).toEqual([
        'PAUSE',
        'SKIP',
        'REPLAY',
        'SUBTITLES',
      ]);
      expect(stage.classList.contains('campaign-broadcast-stage')).toBe(true);
      expect(stage.querySelector('.cb-horizon-backdrop')?.querySelector('.cb-art-stack')).toBeTruthy();
      expect(stage.querySelector('.cb-art-vignette')).toBeTruthy();
      expect(document.activeElement).toBe(controls.querySelector('.cb-btn-pause'));
      for (const id of ['yard-1', 'yard-2', 'yard-3', 'yard-4', 'yard-5', 'yard-6', 'landing-' + commandId]) {
        const track = sceneTrack(id, commandId);
        await Promise.resolve();
        const plate = stage.querySelector<HTMLImageElement>('.cb-art-plate')!;
        expect(plate.src).toBe(storyArt(timedPictures(track)[0].art));
        expect(ctrl.root.querySelector('.chud-modal')).toBeNull();
        expect(ctrl.root.querySelector('.cb-control-buttons')).toBe(controls);
        expect(stage.querySelector('.cb-subtitle-line')?.textContent).toBe(track.cues[0].text);
        if (id === 'yard-4') {
          expect(stage.querySelector('.cb-title')?.textContent).toBe('The Spare Ring');
          expect(stage.getAttribute('aria-label')).toBe('The Spare Ring');
          const fill = stage.querySelector<HTMLElement>('.cb-progress-fill')!;
          const time = stage.querySelector('.cb-time-readout')!;
          const pause = controls.querySelector<HTMLButtonElement>('.cb-btn-pause')!;
          ctrl.tick(1.5);
          const progress = fill.style.transform;
          expect(progress).not.toBe('scaleX(0)');
          expect(time.textContent).toMatch(/^00:01\.5 \/ /);
          pause.click();
          expect(pause.textContent).toBe('RESUME');
          ctrl.tick(100);
          expect(fill.style.transform).toBe(progress);
          controls.querySelector<HTMLButtonElement>('.cb-btn-replay')!.click();
          expect(pause.textContent).toBe('PAUSE');
          expect(fill.style.transform).toBe('scaleX(0)');
          expect(stage.querySelector('.cb-title')?.textContent).toBe('The Spare Ring');
        }
        if (id === 'yard-5') controls.querySelector<HTMLButtonElement>('.cb-btn-skip')!.click();
        else ctrl.tick(track.durationMs / 1000 + 1);
      }
      expect(audio.playFractureThreeNoteChime).not.toHaveBeenCalled();
      expect(audio.playCue).not.toHaveBeenCalledWith('bell:third');
      expect(ctrl.root.querySelector('.cb-story')).toBeNull();
      expect(ctrl.root.querySelectorAll('.chud-booth-card')).toHaveLength(2);
      ctrl.tick(120);
      expect(ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!.disabled).toBe(true);
      ctrl.root.querySelector<HTMLButtonElement>('.chud-booth-btn-hold')!.click();
      ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!.click();
      for (let i = 0; i < 5; i++) {
        expect(ctrl.root.querySelector('.cb-control-buttons')).toBe(controls);
        expect(ctrl.root.querySelector('.chud-modal')).toBeNull();
        ctrl.tick(300);
      }
      expect(ctrl.root.querySelector('.cb-story')).toBeNull();
      expect(vi.mocked(audio.playCue).mock.calls.filter(([cue]) => cue === 'bell:actuator')).toHaveLength(1);
      expect(ctrl.root.querySelector('.chud-manifest-sheet')).toBeTruthy();
      expect(engine.getFlag(`${CAMPAIGN_ENDING_ID}:docked`)).not.toBe(true);
      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('runs Day-12 Finale from White-Line Hold through 6-stage Fracture, reversible Freight Booth, Epilogue, and Manifest', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const { ctrl, engine, audio, onEmitRadio, horizonStates } = finalePanel('rustborn', { reducedMotion: true });

      // Approach phase streams witnessed 04:10..04:55 dispatches
      ctrl.tick(2.0);
      expect(onEmitRadio).toHaveBeenCalled();
      const finaleBar = ctrl.root.querySelector<HTMLElement>('.chud-finale-bar')!;
      expect(finaleBar.hidden).toBe(false);

      // Reach C3 White Line -> switches to WHITE LINE HOLD & plays Number Nine white-line voice
      engine.setFlag('ending:at_white_line', true);
      ctrl.tick(0.2);
      expect(finaleBar.textContent).toContain('WHITE LINE HOLD');
      expect(audio.playVoiceLine).toHaveBeenCalledWith('voice:nine-driver:white-line-fare');

      // Issue explicit dock order -> opens 6-stage Fracture sequence
      const btnExplicitDock = finaleBar.querySelector<HTMLButtonElement>('.chud-finale-btn-dock')!;
      expect(btnExplicitDock.hidden).toBe(false);
      btnExplicitDock.click();
      expect(ctrl.isModalBlockingInput()).toBe(true);

      expect(audio.playBroadcastBeat).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'yard-1',
          speechPath: './assets/sfx/voices/en/campaign/broadcasts/rustborn/yard-1.mp3',
        })
      );
      expect(ctrl.root.querySelector('.chud-finale-tell')).toBeNull();
      const stage = ctrl.root.querySelector<HTMLElement>('.cb-story')!;
      expect(stage.classList.contains('is-reduced-motion')).toBe(true);
      const dialogue = stage.querySelector<HTMLElement>('.cb-subtitles')!;
      const subtitles = stage.querySelector<HTMLButtonElement>('.cb-btn-subtitles')!;
      const skip = stage.querySelector<HTMLButtonElement>('.cb-btn-skip')!;
      const pressKey = (key: string) =>
        document.dispatchEvent({ type: 'keydown', key, stopImmediatePropagation() {} } as KeyboardEvent);
      pressKey('Tab');
      expect(document.activeElement).toBe(skip);
      expect(dialogue.hidden).toBe(false);
      expect(subtitles.getAttribute('aria-pressed')).toBe('true');
      subtitles.click();
      expect(dialogue.hidden).toBe(true);
      subtitles.click();
      expect(dialogue.hidden).toBe(false);
      // Step through all 6 Fracture stages -> verifies horizon transitions & Stage-5 3-note chime
      for (let s = 0; s < 6; s++) {
        if (s === 4) ctrl.tick(sceneTrack('yard-5', 'rustborn').chimeAtMs / 1000 + 0.1);
        skip.click();
      }
      expect(horizonStates).toContain('intact');
      expect(horizonStates).toContain('rising');
      expect(horizonStates).toContain('fractured');
      expect(audio.playFractureThreeNoteChime).toHaveBeenCalledWith(FRACTURE_STAGE5_CHIME_PROOF_ID);

      expect(stage.querySelector('.cb-title')?.textContent).toBe('The Landing');
      expect(ctrl.root.querySelector('.chud-booth-grid')).toBeNull();
      pressKey('Escape');
      expect(harness.docListeners.get('keydown') ?? []).toHaveLength(0);
      expect(ctrl.root.querySelector('.cb-story')).toBeNull();

      // Now in Two-Group Freight Control Booth: ring bell disabled until berth held
      let ringBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
      expect(ringBtn.textContent).toContain('RING BRASS FREIGHT BELL');
      expect(ringBtn.disabled).toBe(true);

      // Place card in booth for Group 1, listen on radio, then reversibly return it and place Group 2
      const boothCards = Array.from(ctrl.root.querySelectorAll<HTMLElement>('.chud-booth-card'));
      expect(boothCards.length).toBe(2);
      ctrl.root
        .querySelectorAll<HTMLElement>('.chud-booth-card')[0]
        .querySelector<HTMLButtonElement>('.chud-booth-btn-hold')!
        .click();
      ctrl.root
        .querySelectorAll<HTMLElement>('.chud-booth-card')[0]
        .querySelector<HTMLButtonElement>('.chud-booth-btn-hold')!
        .click();
      ctrl.root
        .querySelectorAll<HTMLElement>('.chud-booth-card')[1]
        .querySelector<HTMLButtonElement>('.chud-booth-btn-hold')!
        .click();

      const calls = ctrl.root.querySelectorAll<HTMLButtonElement>('.chud-replay-call');
      expect(calls.length).toBe(1);
      calls[0].click();
      expect(VOICE_LINE_BY_ID.has('voice:sunday:day12-making-room')).toBe(true);
      expect(audio.playBroadcastBeat).toHaveBeenCalledWith(expect.objectContaining({ id: 'landing-rustborn' }));
      expect(ctrl.root.querySelector('.cb-story')).toBe(stage);
      ctrl.tick(30);
      expect(ctrl.root.querySelectorAll('.chud-booth-card')[1].classList.contains('is-reserved')).toBe(true);
      ringBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
      expect(ringBtn.disabled).toBe(false);
      ringBtn.click();
      expect(audio.playCue).toHaveBeenCalledWith('bell:actuator');

      // Pausing the bell also pauses the 550 ms before the first word.
      const lift = expect.objectContaining({ id: 'lift-rustborn-1' });
      const pause = stage.querySelector<HTMLButtonElement>('.cb-btn-pause')!;
      ctrl.tick(0.25);
      pause.click();
      ctrl.tick(2);
      expect(audio.playBroadcastBeat).not.toHaveBeenCalledWith(lift);
      pause.click();
      ctrl.tick(0.299);
      expect(audio.playBroadcastBeat).not.toHaveBeenCalledWith(lift);
      expect(stage.querySelector<HTMLElement>('.cb-progress-fill')!.style.transform).toBe('scaleX(0)');
      ctrl.tick(0.001);
      expect(audio.playBroadcastBeat).toHaveBeenLastCalledWith(lift);

      // The selected passengers and the view from the landing precede the three codas.
      for (let e = 0; e < 4; e++) {
        expect(ctrl.root.querySelector('.cb-btn-skip')).toBe(skip);
        skip.click();
      }
      const closing = sceneTrack('after-rustborn', 'rustborn');
      expect(audio.playCue).not.toHaveBeenCalledWith('sfx:campaign/rustborn_closing_knock');
      ctrl.tick(closing.knockAtMs / 1000 + 0.1);
      expect(audio.playCue).toHaveBeenCalledWith('sfx:campaign/rustborn_closing_knock');
      expect(ctrl.root.querySelector('.chud-manifest-sheet')).toBeNull();
      ctrl.tick((closing.durationMs - closing.knockAtMs) / 1000 + 1);

      expect(audio.playBroadcastBeat).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'after-rustborn',
          speechPath: './assets/sfx/voices/en/campaign/broadcasts/rustborn/after-rustborn.mp3',
        })
      );
      expect(audio.playFractureThreeNoteChime).toHaveBeenCalledTimes(1);
      // Final Manifest Card -> RECORD MANIFEST & FINISH sets `the-fracture-last-lift:docked = true`
      const manifestRows = ctrl.root.querySelectorAll('.chud-manifest-row');
      expect(manifestRows.length).toBeGreaterThanOrEqual(4);
      const finishBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
      finishBtn.click();
      expect(ctrl.isModalBlockingInput()).toBe(false);
      expect(engine.getState().flags[`${CAMPAIGN_ENDING_ID}:docked`]).toBe(true);

      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('hides Closed Captions by default, labels character dialogue COMMS, shows real diegetic sound descriptions, and queues voice lines', () => {
    // 0. Closed Captions (soundCaptionsEnabled) defaults to OFF in System Settings
    expect(DEFAULT_SETTINGS.soundCaptionsEnabled).toBe(false);

    // Keep the unvoiced version of the piano scene as a silent-mode fixture.
    const ib03Dispatches = resolveMissionOpeningDispatches('ironbloom', 'ironbloom-03');
    expect(ib03Dispatches.length).toBeGreaterThan(0);
    expect(ib03Dispatches[0].voiceCueId).toBe('voice:tack:dispatch-ironbloom-03');
    expect(ib03Dispatches[0].sfxCueId).toBe('comm:sfx:suspended-piano-plank');
    const ib03Projected = buildFoWSafeKnowledgeAndCaptions({
      scenarioId: 'ironbloom-03',
      commandId: 'ironbloom',
      dispatches: [{ ...ib03Dispatches[0], voiceCueId: undefined }],
      visibleCoords: ['B1', 'C3'],
    });
    expect(ib03Projected.captionObservation.captions[0]?.channel).toBe('local_audio');
    expect(ib03Projected.captionObservation.captions[0]?.soundDescription).toBe(
      'Upright piano chord resonating beneath the bridgehead'
    );

    // 2. Venn opens the mission. Tack is still missing until the rescue.
    const ib01Dispatches = resolveMissionOpeningDispatches('ironbloom', 'ironbloom-01');
    expect(ib01Dispatches.length).toBe(1);
    expect(ib01Dispatches[0].voiceCueId).toBe('voice:venn:ib01-second-shift');
    expect(ib01Dispatches[0].text).not.toContain('Tack');
    const ib01Projected = buildFoWSafeKnowledgeAndCaptions({
      scenarioId: 'ironbloom-01',
      commandId: 'ironbloom',
      dispatches: [
        ...ib01Dispatches,
        {
          id: 'radio:test:tack',
          speaker: 'Tack',
          voiceCueId: 'voice:tack:ib01-hello-47',
          text: 'Hello, Forty-Seven.',
          coord: 'D4',
        },
      ],
      visibleCoords: ['B3', 'D4'],
    });
    expect(ib01Projected.captionObservation.captions[0]?.channel).toBe('voice_line');
    expect(ib01Projected.captionObservation.captions[1]?.channel).toBe('voice_line');
    expect(ib01Projected.captionObservation.captions[1]?.soundDescription).toBe('');

    // Verify DOM HUD hides CC button and strip by default, and renders COMMS + omits empty bracketed line when enabled
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const mission = CAMPAIGN_CATALOG.commands.ironbloom.missions[2];
      const map = loadAuthoredCampaignMissionMap(mission.id, { seed: 40300 });
      const engine = new CampaignScenarioEngine({
        definition: buildLiveCampaignScenarioDef(mission, map),
      });
      engine.setBriefingPaused(false, 'test');

      const hud = createCampaignHudController({
        engine,
        mission,
        parentEl: parent,
        startInBriefing: false,
        captionsEnabled: DEFAULT_SETTINGS.soundCaptionsEnabled,
        showCaptionsToggle: DEFAULT_SETTINGS.soundCaptionsEnabled,
        captionObservation: ib03Projected.captionObservation,
      });
      expect(hud.captionStrip.hidden).toBe(true);
      expect(hud.btnCaptionsToggle.hidden).toBe(true);

      // Enable Closed Captions as from Accessibility Settings -> COMMS badge + real piano sound, zero "district audio cue" jargon
      hud.setShowCaptionsToggle(true);
      hud.toggleCaptions(true, true);
      expect(hud.captionStrip.hidden).toBe(false);
      expect(hud.btnCaptionsToggle.hidden).toBe(false);
      expect(hud.captionStrip.textContent).toContain('COMMS');
      expect(hud.captionStrip.textContent).not.toContain('SOUND');
      expect(hud.captionStrip.textContent).not.toContain('district audio cue');
      expect(hud.captionStrip.textContent).toContain('[Upright piano chord resonating beneath the bridgehead]');

      // Sync a pure-dialogue caption with no environmental SFX -> zero bracketed [...] sub-line rendered
      hud.sync({
        captionObservation: {
          ...ib01Projected.captionObservation,
          captions: [ib01Projected.captionObservation.captions[1]],
        },
      });
      expect(hud.captionStrip.querySelector('.chud-caption-sound')).toBeNull();
      hud.dispose();
    } finally {
      harness.restore();
    }

    // 3. FIFO voice queue plays second line after first ends, and interrupt preempts immediately
    const prevAudio = globalThis.Audio;
    const created: Array<{
      url: string;
      paused: boolean;
      loop: boolean;
      volume: number;
      currentTime: number;
      listeners: Record<string, () => void>;
    }> = [];
    class FakeAudio {
      url: string;
      preload = 'auto';
      loop = false;
      volume = 1;
      currentTime = 0;
      paused = true;
      ended = false;
      listeners: Record<string, () => void> = {};
      constructor(url: string) {
        this.url = url;
        created.push(this);
      }
      addEventListener(evt: string, cb: () => void) {
        this.listeners[evt] = cb;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    try {
      const player = createCampaignLiveAudioPlayer();
      expect(player.playVoiceLine('voice:venn:ib01-second-shift')).toBe(true);
      expect(player.playVoiceLine('voice:tack:ib01-hello-47')).toBe(true);
      expect(created.length).toBe(1);
      expect(created[0].url).toContain('venn_ib01_second_shift.mp3');

      // Finish Venn's clip -> Tack's queued clip starts automatically
      created[0].listeners.ended?.();
      expect(created.length).toBe(2);
      expect(created[1].url).toContain('tack_ib01_hello_47.mp3');

      // Archive/manual interrupt preempts immediately
      expect(player.playVoiceLine('voice:pell:gb01-good-job', { interrupt: true })).toBe(true);
      expect(created.length).toBe(3);
      expect(created[2].url).toContain('pell_gb01_good_job.mp3');

      const finished = vi.fn();
      const stop = player.playRecording('archive/press-day-01.mp3', finished)!;
      const reading = created.at(-1)!;
      expect(created[2].paused).toBe(true);
      expect(reading.paused).toBe(false);
      reading.currentTime = 2;
      stop();
      expect(reading.paused).toBe(true);
      expect(reading.currentTime).toBe(0);
      expect(finished).toHaveBeenCalledTimes(1);
      const oldStop = player.playRecording('field-call.mp3', finished)!;
      player.playVoiceLine('voice:tack:ib01-hello-47');
      oldStop();
      expect(created.at(-1)?.paused).toBe(false);
      expect(finished).toHaveBeenCalledTimes(2);
      player.playRecording('archive/press-day-02.mp3', finished);
      created.at(-1)!.listeners.ended();
      expect(finished).toHaveBeenCalledTimes(3);
      player.stopAll();

      vi.useFakeTimers();
      player.setVolumes({ master: 1, music: 1, sfx: 1, voice: 1 });
      player.playBroadcastBeat({
        id: 'of-03-second-circuit',
        speechPath: './assets/sfx/voices/en/campaign/broadcasts/of-03-second-circuit.mp3',
        audioCueIds: ['comm:amb:vesper-busy-street-bed', 'sfx:amb_rain_metal', 'comm:sfx:tram-ticket-punch-doors'],
      });
      const active = created.filter((item) => !item.paused);
      const rain = active.find((item) => item.url.endsWith('amb_rain_metal.mp3'))!;
      expect(active.filter((item) => item.loop)).toEqual([rain]);
      expect(rain.volume).toBe(0);
      vi.advanceTimersByTime(400);
      expect(rain.volume).toBeCloseTo(0.049, 3);
      player.setPaused(true);
      vi.advanceTimersByTime(600);
      expect(rain.volume).toBeCloseTo(0.049, 3);
      player.setPaused(false);
      vi.advanceTimersByTime(400);
      expect(rain.volume).toBeCloseTo(0.098, 3);
      const narration = active.find((item) => item.url.endsWith('of-03-second-circuit.mp3'))!;
      expect(narration.volume).toBe(1);
      expect(active.find((item) => item.url.endsWith('tram_ticket_punch_doors.mp3'))?.volume).toBeCloseTo(0.22);
      narration.currentTime = 8.75;
      expect(player.getBroadcastTimeMs?.()).toBe(8750);
      narration.listeners.ended();
      expect(player.getBroadcastTimeMs?.()).toBeNull();
      expect(rain.volume).toBeCloseTo(0.098, 3);
      player.stopAll();
      expect(rain.paused).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
      (globalThis as unknown as { Audio: unknown }).Audio = prevAudio;
    }
  });
});

it('uses the chosen passengers, Venn and Rill to select the recorded homecoming', () => {
  for (const [id, first, second, suffix] of [
    ['ironbloom', 'dies', 'shop', 'lost'],
    ['glassbone', 'racks', 'charts', 'silent'],
    ['chitin', 'long-mother', 'nursery', 'nursery'],
    ['aurelia', 'pots', 'children', 'children'],
    ['rustborn', 'school', 'kitchen', 'school'],
  ] as const) {
    for (const [index, option] of [first, second].entries()) {
      for (const saved of [true, false]) {
        const scenes = lastLiftScenes(id, id + '-lift-' + option, saved, saved);
        expect(scenes[0].id).toBe('lift-' + id + '-' + index);
        const alt = id === 'ironbloom' || id === 'glassbone' ? !saved : option === suffix;
        expect(scenes.at(-1)?.id).toBe('after-' + id + (alt ? '-' + suffix : ''));
        expect(scenes.slice(1, 4).map((s) => s.id)).toEqual(['view', 'after-pool', 'after-hospital']);
      }
    }
  }
});

it.each([
  ['school', 'sandwich', 'hubcap'],
  ['kitchen', 'school rings its bell', 'baking tray'],
])('keeps the Rustborn %s passengers consistent across both recordings', (option, lift, home) => {
  const scenes = lastLiftScenes('rustborn', 'rustborn-lift-' + option, true, true);
  const lines = (id: string) =>
    sceneTrack(id, 'rustborn')
      .cues.map((cue) => cue.text)
      .join(' ');
  expect(lines(scenes[0].id)).toContain(lift);
  expect(lines(scenes.at(-1)!.id)).toContain(home);
});
