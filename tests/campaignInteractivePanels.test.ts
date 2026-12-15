/**
 * Unit & DOM tests for `src/ui/campaignInteractivePanels.ts`:
 *  1. Chapter / District Arrival Plate Banner (`.chud-arrival-banner`)
 *  2. Walkable Home Visit Interactive Drawer (`.chud-home-panel`) — resident chips,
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
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap, loadLastLiftCampaignMap } from '../src/game/campaign/content/index.js';
import { IRONBLOOM_HOME_MAP_SPEC } from '../src/game/campaign/content/ironbloom/home.js';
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
import { CAMPAIGN_ENDING_ID } from '../src/game/campaign/types.js';
import { loadCampaignMap } from '../src/game/map/campaign/index.js';
import { createCampaignHudController } from '../src/ui/campaignHud.js';
import { createCampaignInteractivePanels, lastLiftScenes } from '../src/ui/campaignInteractivePanels.js';
import { DEFAULT_SETTINGS } from '../src/ui/settingsStore.js';
import { installFrontHarness } from './uiBatchHelpers.js';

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

  it('renders Walkable Home Visit compound chips, reversible favor choices, and commit departure', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const map = loadCampaignMap(IRONBLOOM_HOME_MAP_SPEC, { seed: 42001 });
      const engine = new CampaignScenarioEngine({
        definition: buildLiveHomeVisitScenarioDef('ironbloom', 'ironbloom-visit-1', map),
      });
      engine.setBriefingPaused(false, 'test');

      const issueMove = vi.fn();
      const onEmitRadio = vi.fn();
      const audio = createMockAudio();

      const ctrl = createCampaignInteractivePanels({
        kind: 'home_visit',
        commandId: 'ironbloom',
        scenarioId: 'ironbloom-visit-1',
        chapterLabel: 'FOUNDRY ROW · WALKABLE VISIT',
        titleLabel: 'Visit 1',
        locationLabel: 'Ironbloom Syndicate',
        engine,
        map,
        sim: { units: [{ id: 1, team: 0, hp: 500 }], issueMove },
        audio,
        parentEl: parent,
        onEmitRadio,
      });

      ctrl.tick(0.1);
      const homePanel = ctrl.root.querySelector<HTMLElement>('.chud-home-panel')!;
      expect(homePanel).toBeTruthy();
      expect(homePanel.hidden).toBe(false);

      // Talk to resident chip -> moves friendly squad and emits radio caption
      const chips = Array.from(homePanel.querySelectorAll<HTMLButtonElement>('.chud-home-chip'));
      expect(chips.length).toBeGreaterThanOrEqual(4);
      chips[2].click();
      expect(issueMove).toHaveBeenCalled();
      expect(onEmitRadio).toHaveBeenCalled();

      // Departure cannot claim the favor before the two physical stops.
      const departure = homePanel.querySelector<HTMLButtonElement>('.chud-home-btn-depart')!;
      expect(departure.disabled).toBe(true);
      departure.click();
      expect(engine.getState().flags['home:depart_requested']).toBe(false);
      engine.setFlag('home:step:0:done', true);
      engine.setFlag('home:step:1:done', true);
      engine.setFlag('home:outing_ready', true);
      ctrl.tick(0.1);
      expect(departure.disabled).toBe(false);
      // Reversible favor choices: select second card, then switch to first card
      const choiceCards = Array.from(homePanel.querySelectorAll<HTMLButtonElement>('.chud-home-choice-card'));
      expect(choiceCards.length).toBeGreaterThanOrEqual(2);
      choiceCards[1].click();
      const secondId = engine.getState().flags['home:selected_choice_id'];
      expect(typeof secondId).toBe('string');
      expect(secondId).not.toBe('');

      choiceCards[0].click();
      const firstId = engine.getState().flags['home:selected_choice_id'];
      expect(firstId).not.toBe(secondId);

      // Commit & depart sets depart_requested and plays 2-note command chime
      const btnDepart = homePanel.querySelector<HTMLButtonElement>('.chud-home-btn-depart')!;
      btnDepart.click();
      expect(engine.getState().flags['home:depart_requested']).toBe(true);
      expect(audio.playCommandChime).toHaveBeenCalledWith('ironbloom');

      ctrl.dispose();
    } finally {
      harness.restore();
    }
  });

  it('runs Day-12 Finale from White-Line Hold through 6-stage Fracture, reversible Freight Booth, Epilogue, and Manifest', () => {
    const harness = installFrontHarness({ bodyQuery: true });
    try {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const map = loadLastLiftCampaignMap('rustborn', { seed: 49900 });
      const engine = new CampaignScenarioEngine({
        definition: buildLiveEndingScenarioDef('rustborn', map),
      });
      engine.setBriefingPaused(false, 'test');

      const audio = createMockAudio();
      const onEmitRadio = vi.fn();
      const horizonStates: string[] = [];

      const ctrl = createCampaignInteractivePanels({
        kind: 'ending',
        commandId: 'rustborn',
        scenarioId: CAMPAIGN_ENDING_ID,
        chapterLabel: 'DAY 12 · PENTAD JOINT YARD',
        titleLabel: 'The Fracture & The Last Lift',
        locationLabel: 'South Ring · Pentad Loading Floor',
        engine,
        map,
        sim: { units: [{ id: 1, team: 0, hp: 1200 }], issueMove: vi.fn() },
        audio,
        parentEl: parent,
        reducedMotion: true,
        onEmitRadio,
        onHorizonStateChange: (st) => horizonStates.push(st),
      });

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
      const dialogue = ctrl.root.querySelector<HTMLElement>('.chud-finale-dialogue')!;
      const subtitles = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-subtitles')!;
      expect(dialogue.hidden).toBe(false);
      expect(subtitles.getAttribute('aria-pressed')).toBe('true');
      subtitles.click();
      expect(dialogue.hidden).toBe(true);
      subtitles.click();
      expect(dialogue.hidden).toBe(false);
      // Step through all 6 Fracture stages -> verifies horizon transitions & Stage-5 3-note chime
      for (let s = 0; s < 6; s++) {
        const nextStageBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
        nextStageBtn.click();
      }
      expect(horizonStates).toContain('intact');
      expect(horizonStates).toContain('rising');
      expect(horizonStates).toContain('fractured');
      expect(audio.playFractureThreeNoteChime).toHaveBeenCalledWith(FRACTURE_STAGE5_CHIME_PROOF_ID);

      // Now in Two-Group Freight Control Booth: ring bell disabled until berth held
      let ringBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
      expect(ringBtn.textContent).toContain('RING BRASS FREIGHT BELL');
      expect(ringBtn.disabled).toBe(true);

      // Place card in booth for Group 1, listen on radio, then reversibly return it and place Group 2
      const boothCards = Array.from(ctrl.root.querySelectorAll<HTMLElement>('.chud-booth-card'));
      expect(boothCards.length).toBe(2);
      const calls = ctrl.root.querySelectorAll<HTMLButtonElement>('.chud-replay-call');
      expect(calls.length).toBe(1);
      calls[0].click();
      expect(VOICE_LINE_BY_ID.has('voice:sunday:day12-making-room')).toBe(true);
      expect(audio.playBroadcastBeat).toHaveBeenCalledWith(expect.objectContaining({ id: 'landing-rustborn' }));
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

      ringBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
      expect(ringBtn.disabled).toBe(false);
      ringBtn.click();
      expect(audio.playCue).toHaveBeenCalledWith('comm:sfx:last-lift-lathe-brass-bell');

      // The selected passengers and the view from the landing precede the three codas.
      for (let e = 0; e < 5; e++) {
        if (e === 4) {
          expect(audio.playCue).not.toHaveBeenCalledWith('sfx:campaign/rustborn_closing_knock');
          ctrl.tick(120);
        }
        const epBtn = ctrl.root.querySelector<HTMLButtonElement>('.chud-finale-btn-primary')!;
        epBtn.click();
      }
      expect(audio.playCue).toHaveBeenCalledWith('sfx:campaign/rustborn_closing_knock');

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
    ['rustborn', 'kitchen', 'school', 'school'],
  ] as const) {
    for (const [index, option] of [first, second].entries()) {
      for (const saved of [true, false]) {
        const scenes = lastLiftScenes(id, id + '-lift-' + option, saved, saved);
        expect(scenes[0].id).toBe('lift-' + id + '-' + index);
        const alt = id === 'ironbloom' || id === 'glassbone' ? !saved : index === 1;
        expect(scenes.at(-1)?.id).toBe('after-' + id + (alt ? '-' + suffix : ''));
        expect(scenes.slice(1, 4).map((s) => s.id)).toEqual(['view', 'after-pool', 'after-hospital']);
      }
    }
  }
});
