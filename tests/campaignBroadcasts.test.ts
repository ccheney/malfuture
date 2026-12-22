import { resolveObjectiveEventDispatch } from '../src/game/campaign/narrative/liveRadioFeed.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HORIZON_SPECS } from '../src/assets/campaign/horizons.js';
import { CAMPAIGN_AUDIO_CUE_MAP, isThreeNoteFractureCue } from '../src/engine/campaign/index.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  CAMPAIGN_BROADCAST_ORDER,
  CAMPAIGN_COMMAND_ORDER,
  type CampaignBroadcastId,
  type CampaignCommandId,
} from '../src/game/campaign/types.js';
import { CampaignScenarioEngine } from '../src/game/campaign/runtime/scenarioEngine.js';
import {
  CampaignBroadcastPlayer,
  FORBIDDEN_EARLY_CHIME_CUE_ID,
  buildBroadcastTranscript,
  formatBroadcastTranscriptText,
  resolveBroadcastScript,
  validateStagedBroadcasts,
  type BroadcastOrderDispatchRecord,
  type BroadcastStageResolutionOptions,
  type ResolvedBroadcastScript,
} from '../src/game/campaign/broadcasts/index.js';
import { storyArt, timedPictures } from '../src/ui/campaignPictures.js';
import sceneCuts from '../src/game/campaign/broadcasts/sceneCuts.json';
import pictureCuts from '../src/game/campaign/broadcasts/pictureCuts.json';
import installed from '../src/game/campaign/broadcasts/availableStills.json';
import { sceneTrack } from '../src/game/campaign/broadcasts/recordings.js';
import { mp3DurationSeconds } from './helpers.js';
import { createCampaignBroadcastStage } from '../src/ui/campaignBroadcast.js';
import { installGlobalFakeDom } from './testDom.js';

const ROOT = resolve(import.meta.dirname, '..');

function makeClockTestEngine(commandId: CampaignCommandId = 'ironbloom'): CampaignScenarioEngine {
  const engine = new CampaignScenarioEngine({
    id: `${commandId}-broadcast-clock-test`,
    title: 'Broadcast Clock Integration',
    commandId,
    objectives: [{ id: 'obj-1', title: 'Hold lane', priority: 'primary', kind: 'reach' }],
    timers: [{ id: 't-window', label: 'Window', durationSec: 60 }],
    triggers: [
      {
        id: `broadcast_1_handoff_${commandId}`,
        once: true,
        actions: [{ kind: 'increment_counter', counter: 'b1_fired', delta: 1 }],
      },
      {
        id: 'broadcast_3_opening_aurelia',
        once: true,
        actions: [{ kind: 'increment_counter', counter: 'b3_open', delta: 1 }],
      },
      {
        id: 'broadcast_3_aurelia_vote_restored',
        once: true,
        actions: [{ kind: 'increment_counter', counter: 'b3_vote', delta: 1 }],
      },
    ],
  });
  engine.startTimer('t-window');
  return engine;
}

function collectAllResolvedScripts(): ResolvedBroadcastScript[] {
  const out: ResolvedBroadcastScript[] = [];
  for (const broadcastId of CAMPAIGN_BROADCAST_ORDER) {
    for (const commandId of CAMPAIGN_COMMAND_ORDER) {
      if (broadcastId === 'broadcast-3-public-hearing' && commandId === 'aurelia') {
        out.push(resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 0 }));
        out.push(resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 3 }));
        out.push(
          resolveBroadcastScript(broadcastId, commandId, { aureliaSpireStage: 3, aureliaVisit2LimoDriven: true })
        );
      } else {
        out.push(resolveBroadcastScript(broadcastId, commandId));
      }
    }
  }
  return out;
}

test('all four staged pieces x five commands validate cleanly with zero early 3rd note, zero shattered sky, and 100% real audio cue IDs', () => {
  const report = validateStagedBroadcasts();
  assert.equal(report.ok, true, `Unexpected validation issues: ${JSON.stringify(report.issues, null, 2)}`);
  assert.deepEqual(report.issues, []);
  assert.equal(report.checkedScripts, 22); // 4*5 + 2 extra Aurelia B3 variants

  const catalogIds = CAMPAIGN_CATALOG.broadcasts.map((b) => b.id);
  assert.deepEqual(catalogIds, [...CAMPAIGN_BROADCAST_ORDER]);

  const forbiddenTags = new Set<string>(HORIZON_SPECS.intact.forbiddenElements);
  for (const script of collectAllResolvedScripts()) {
    assert.equal(script.horizonState, 'intact', `${script.id}:${script.commandId} must stay intact`);
    assert.equal(script.briefing.horizonState, 'intact');
    for (const beat of script.beats) {
      assert.equal(beat.horizonState, 'intact');
      assert.ok(beat.chimeNoteCount === 0 || beat.chimeNoteCount === 2);
      for (const tag of beat.visualTags) {
        assert.equal(forbiddenTags.has(tag), false, `${script.id}/${beat.id} leaked forbidden visual tag ${tag}`);
      }
      for (const cueId of beat.audioCueIds) {
        assert.notEqual(cueId, FORBIDDEN_EARLY_CHIME_CUE_ID);
        const cue = CAMPAIGN_AUDIO_CUE_MAP.get(cueId);
        assert.ok(cue, `Unknown audio cue ID "${cueId}" in ${script.id}/${beat.id}`);
        assert.equal(
          isThreeNoteFractureCue(cue),
          false,
          `Early 3-note chime leak "${cueId}" in ${script.id}/${beat.id}`
        );
      }
    }
  }

  // Negative audit: validator must reject shattered sky, starfield tag, or 3-note chime leaks.
  const base = resolveBroadcastScript('opening-film', 'ironbloom');
  const badScript = {
    ...base,
    horizonState: 'fractured' as unknown as 'intact',
    beats: [
      {
        ...base.beats[0],
        horizonState: 'rising' as unknown as 'intact',
        visualTags: ['starfield'],
        audioCueIds: [FORBIDDEN_EARLY_CHIME_CUE_ID],
        chimeNoteCount: 3 as unknown as 2,
      },
    ],
  };
  const badReport = validateStagedBroadcasts([badScript]);
  assert.equal(badReport.ok, false);
  const codes = new Set(badReport.issues.map((i) => i.code));
  assert.ok(codes.has('FORBIDDEN_HORIZON'));
  assert.ok(codes.has('FORBIDDEN_VISUAL_TAG'));
  assert.ok(codes.has('EARLY_THIRD_NOTE'));
});

test('opening film stages the Number Nine, red cap, yellow coat boy, pool high board, five vehicles, and intact Vesper with two notes only', () => {
  const script = resolveBroadcastScript('opening-film', 'glassbone');
  const text = formatBroadcastTranscriptText(buildBroadcastTranscript(script));

  for (const phrase of [
    'red bathing cap',
    'boy in a yellow raincoat',
    'Is somebody sitting here?',
    'diving board',
    'Anyone for the baths?',
    'kitchen chair',
    'The date on the ticket was tomorrow.',
    'five armies',
    'Singularity Core',
    'The foundry stamped a little bell on its case.',
    'Before long, everybody just called it the Bell.',
    'The Nine rang twice.',
  ]) {
    assert.ok(text.includes(phrase), `Opening film transcript missing canonical beat detail: "${phrase}"`);
  }

  assert.deepEqual(script.beats[4].visualTags, [
    'ironbloom_steel_wedge',
    'glassbone_bright_glass_courier',
    'chitin_drain_unfolding',
    'aurelia_floating_gold_coupe',
    'rustborn_kitchen_chair_truck',
  ]);
  const finalBeat = script.beats[script.beats.length - 1];
  assert.equal(finalBeat.horizonState, 'intact');
  assert.equal(finalBeat.chimeNoteCount, 2);
  assert.ok(finalBeat.audioCueIds.includes('chime:2note:glassbone'));
  assert.equal(finalBeat.audioCueIds.includes(FORBIDDEN_EARLY_CHIME_CUE_ID), false);
});

test('broadcast 1 stages Pentad Concourse and the five command two-note chime perspectives', () => {
  const expectedPerCommand: Record<CampaignCommandId, { cue: string; overlay: string; token: string }> = {
    ironbloom: { cue: 'chime:2note:ironbloom', overlay: 'none', token: 'casting' },
    glassbone: { cue: 'chime:2note:glassbone', overlay: 'none', token: 'missing interval' },
    chitin: { cue: 'chime:2note:chitin', overlay: 'none', token: 'teeth' },
    aurelia: { cue: 'chime:2note:aurelia', overlay: 'aurelia_level_meter', token: 'level meter' },
    rustborn: { cue: 'chime:2note:rustborn', overlay: 'rustborn_fan_shutoff', token: 'fan belt' },
  };

  for (const cmd of CAMPAIGN_COMMAND_ORDER) {
    const script = resolveBroadcastScript('broadcast-1-missing-note', cmd);
    const chimeBeat = script.beats.find((b) => b.id === 'b1-02-first-resonator');
    assert.ok(chimeBeat, `Missing first Resonator beat for ${cmd}`);
    assert.equal(chimeBeat.chimeNoteCount, 2);
    assert.ok(chimeBeat.audioCueIds.includes(expectedPerCommand[cmd].cue));
    assert.equal(chimeBeat.visualOverlay, expectedPerCommand[cmd].overlay);
    assert.ok(chimeBeat.audioDescription.toLowerCase().includes(expectedPerCommand[cmd].token));

    const transcriptText = formatBroadcastTranscriptText(buildBroadcastTranscript(script));
    assert.ok(transcriptText.includes('glove compartment'));
    assert.ok(transcriptText.includes('You listen for the Bell.'));
    assert.ok(transcriptText.includes("What's it sound like?"));
  }
});

test('broadcast 2 Night Service plays the active command reply first and all four others on the recording across all five commands', () => {
  const expectedFirstSpeaker: Record<CampaignCommandId, string> = {
    ironbloom: 'forge-marshal',
    glassbone: 'prism-tactician',
    chitin: 'swarm-oracle',
    aurelia: 'orbital-director',
    rustborn: 'scrapjack',
  };

  for (const cmd of CAMPAIGN_COMMAND_ORDER) {
    const script = resolveBroadcastScript('broadcast-2-after-four', cmd);
    const localBeat = script.beats.find((b) => b.id === 'b2-03-circuit-active-command');
    const recordingBeat = script.beats.find((b) => b.id === 'b2-04-circuit-recording');
    assert.ok(localBeat && recordingBeat);

    assert.equal(localBeat.turns.length, 1);
    assert.equal(localBeat.turns[0].speakerId, expectedFirstSpeaker[cmd]);
    assert.equal(localBeat.turns[0].channelTag, 'live');

    const recordingSpeakers = recordingBeat.turns.filter((t) => t.channelTag === 'recording').map((t) => t.speakerId);
    assert.equal(recordingSpeakers.length, 4);
    assert.equal(recordingSpeakers.includes(expectedFirstSpeaker[cmd]), false);
    assert.equal(new Set([localBeat.turns[0].speakerId, ...recordingSpeakers]).size, 5);
    assert.equal(recordingBeat.turns[recordingBeat.turns.length - 1].line, 'Since the first night.');

    const text = formatBroadcastTranscriptText(buildBroadcastTranscript(script));
    assert.ok(text.includes('Could you leave the brush behind?'));
    assert.ok(text.includes('Could you leave your face?'));
    assert.ok(text.includes('Give me the stop number.'));
    assert.ok(script.briefing.dispatchBoardNote?.includes('Day 7'));
    assert.ok(script.briefing.dispatchBoardNote?.includes('Day 10'));
  }
});

test('broadcast 3 public hearing models Aurelia delayed vote until Sovereign Spire Stage 3 and keeps Nim final turn sealed', () => {
  // Non-Aurelia commands receive the full hearing & vote immediately in Mission 7 briefing.
  for (const cmd of ['ironbloom', 'glassbone', 'chitin', 'rustborn'] as const) {
    const script = resolveBroadcastScript('broadcast-3-public-hearing', cmd);
    assert.equal(script.signalInterrupted, false);
    assert.equal(script.voteDelivered, true);
    assert.equal(script.requiredSpireStage, null);
    assert.ok(script.briefing.sealedSecretNote?.includes('Tik and Pell'));
    const text = formatBroadcastTranscriptText(buildBroadcastTranscript(script));
    assert.ok(text.includes('Madam Mayor, how many people live in Sunday?'));
    assert.ok(text.includes('Set your heel on Helios.'));
    assert.ok(text.includes('ticket six hundred and one'));
    assert.ok(text.includes('Somebody sent a very big car.'));
  }

  // Aurelia before Stage 3 breaks up right after Orris's 600-seat offer.
  for (const stage of [0, 1, 2]) {
    const broken = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', { aureliaSpireStage: stage });
    assert.equal(broken.signalInterrupted, true);
    assert.equal(broken.voteDelivered, false);
    assert.equal(broken.requiredSpireStage, 3);
    assert.equal(broken.briefing.voteDelivered, false);
    assert.equal(broken.briefing.delayedUntilSpireStage, 3);
    assert.ok(broken.beats.some((b) => b.segment === 'signal_break' && b.visualOverlay === 'signal_carrier_loss'));
    assert.equal(
      broken.beats.some((b) => b.id === 'b3-05-ticket-601-vote'),
      false
    );
  }

  // Aurelia at Stage 3 delivers the delayed vote cleanly without re-dispatching the opening Spire order!
  const engine = makeClockTestEngine('aurelia');
  const dispatches: BroadcastOrderDispatchRecord[] = [];
  const player = new CampaignBroadcastPlayer({
    defaultCommandId: 'aurelia',
    scenarioHost: engine,
    onDispatchOrder: (rec) => dispatches.push(rec),
  });

  // 1) Play opening segment at Spire stage 0 -> breaks up ('interrupted') and dispatches Spire build order once.
  const preStage3 = player.play('broadcast-3-public-hearing', { aureliaSpireStage: 0 });
  player.advance(preStage3.totalDurationMs);
  assert.equal(player.getState().status, 'interrupted');
  assert.equal(engine.briefingPaused, false);
  assert.deepEqual(
    dispatches.map((d) => d.orderId),
    ['order-m7-build-spire']
  );
  assert.equal(player.getBriefingRecord('broadcast-3-public-hearing', 'aurelia')?.voteDelivered, false);

  // 2) Spire Stage 3 completes -> play full delayed vote (with Visit 2 limousine variant).
  const postStage3 = player.play('broadcast-3-public-hearing', {
    aureliaSpireStage: 3,
    aureliaVisit2LimoDriven: true,
  });
  player.advance(postStage3.totalDurationMs);
  assert.equal(player.getState().status, 'completed');
  assert.deepEqual(
    dispatches.map((d) => d.orderId),
    ['order-m7-build-spire', 'order-m7-receivership-vote'],
    'Completing Aurelia Stage 3 must NOT re-dispatch the opening Spire order'
  );
  assert.equal(player.getBriefingRecord('broadcast-3-public-hearing', 'aurelia')?.voteDelivered, true);
  assert.equal(engine.serializeState().counters.b3_open, 1);
  assert.equal(engine.serializeState().counters.b3_vote, 1);

  const limoBeat = postStage3.beats[postStage3.beats.length - 1];
  assert.equal(limoBeat.turns.at(-1)?.speakerId, 'sweeper');
  assert.match(limoBeat.turns.at(-1)!.line, /Morning, Director/);

  // 3) Replaying the earlier stage-0 segment from archive never downgrades voteDelivered or re-dispatches orders.
  player.replay('broadcast-3-public-hearing', { aureliaSpireStage: 0 });
  player.skip();
  assert.equal(player.getBriefingRecord('broadcast-3-public-hearing', 'aurelia')?.voteDelivered, true);
  assert.equal(dispatches.length, 2);
});

test('skipping any film or broadcast leaves the exact same mandatory briefing record and orders as watching in full', () => {
  const cases: Array<{
    readonly id: CampaignBroadcastId;
    readonly cmd: CampaignCommandId;
    readonly opts?: BroadcastStageResolutionOptions;
  }> = [];

  for (const id of CAMPAIGN_BROADCAST_ORDER) {
    for (const cmd of CAMPAIGN_COMMAND_ORDER) {
      if (id === 'broadcast-3-public-hearing' && cmd === 'aurelia') {
        cases.push({ id, cmd, opts: { aureliaSpireStage: 0 } });
        cases.push({ id, cmd, opts: { aureliaSpireStage: 3 } });
      } else {
        cases.push({ id, cmd });
      }
    }
  }

  for (const c of cases) {
    const fullOrders: string[] = [];
    const skipOrders: string[] = [];

    const fullPlayer = new CampaignBroadcastPlayer({
      defaultCommandId: c.cmd,
      onDispatchOrder: (r) => fullOrders.push(r.orderId),
    });
    const fullScript = fullPlayer.play(c.id, c.opts);
    fullPlayer.advance(fullScript.totalDurationMs);

    const skipPlayer = new CampaignBroadcastPlayer({
      defaultCommandId: c.cmd,
      onDispatchOrder: (r) => skipOrders.push(r.orderId),
    });
    skipPlayer.play(c.id, c.opts);
    skipPlayer.skip();

    const fullBriefing = fullPlayer.getBriefingRecord(c.id, c.cmd);
    const skipBriefing = skipPlayer.getBriefingRecord(c.id, c.cmd);
    assert.ok(fullBriefing && skipBriefing);
    assert.deepEqual(skipBriefing, fullBriefing, `Briefing mismatch after skip for ${c.id}:${c.cmd}`);
    assert.deepEqual(skipOrders, fullOrders, `Order dispatch mismatch after skip for ${c.id}:${c.cmd}`);
  }
});

test('pause, resume, seek, replay, reduced motion, serialization restore, and scenario clock freeze never dispatch orders twice', () => {
  const engine = makeClockTestEngine('rustborn');
  const dispatches: BroadcastOrderDispatchRecord[] = [];
  const audioCues: string[][] = [];

  const player = new CampaignBroadcastPlayer({
    defaultCommandId: 'rustborn',
    reducedMotion: false,
    scenarioHost: engine,
    onDispatchOrder: (rec) => dispatches.push(rec),
    onAudioCue: (cues) => audioCues.push([...cues]),
  });

  // Advance scenario 1s before broadcast so timer is actively running.
  engine.step(20);
  const sceneSecBefore = engine.sceneClockSec;
  const timerRemBefore = engine.serializeState().timers['t-window']?.remainingMs ?? 0;

  const script = player.play('broadcast-1-missing-note');
  assert.equal(engine.briefingPaused, true);
  assert.equal(player.getState().holdingScenarioPause, true);
  assert.ok(audioCues.length >= 1);

  // While broadcast plays, scenario clock and timers stay frozen.
  engine.step(40);
  assert.equal(engine.sceneClockSec, sceneSecBefore);
  assert.equal(engine.serializeState().timers['t-window']?.remainingMs, timerRemBefore);

  // Pause mid-scene -> advance does nothing, scenario stays paused.
  player.advance(4000);
  assert.equal(player.pause(), true);
  const pausedElapsed = player.getState().elapsedMs;
  player.advance(10000);
  assert.equal(player.getState().elapsedMs, pausedElapsed);
  assert.equal(engine.briefingPaused, true);

  // Toggle reduced motion -> zero camera sweep/shake while subtitles remain complete.
  player.setReducedMotion(true);
  const reducedSub = player.getActiveSubtitle();
  assert.ok(reducedSub);
  assert.equal(reducedSub.effectiveMotion, 'static_crossfade');
  assert.equal(reducedSub.cameraSweepEnabled, false);
  assert.equal(reducedSub.cameraShakeEnabled, false);
  assert.equal(reducedSub.silentPlayParity, true);

  // Resume and finish full playback.
  assert.equal(player.resume(), true);
  player.advance(script.totalDurationMs);
  assert.equal(player.getState().status, 'completed');
  assert.equal(engine.briefingPaused, false);
  assert.equal(dispatches.length, 1);
  assert.equal(engine.serializeState().counters.b1_fired, 1);

  // Scenario clock and timer resume advancing cleanly after broadcast finishes.
  engine.step(20);
  assert.ok(engine.sceneClockSec > sceneSecBefore);
  assert.ok((engine.serializeState().timers['t-window']?.remainingMs ?? 0) < timerRemBefore);

  // Seek backward over the order beat, pause/resume, skip, and archive replay -> ZERO duplicate dispatches!
  player.seekBeat(0);
  player.seekBeat(script.beats.length - 1);
  player.replay('broadcast-1-missing-note');
  assert.equal(engine.briefingPaused, true);
  player.advance(script.totalDurationMs);
  assert.equal(engine.briefingPaused, false);
  assert.equal(dispatches.length, 1);
  assert.equal(engine.serializeState().counters.b1_fired, 1);
  assert.ok(player.getState().blockedDuplicateDispatchCount >= 1);

  // Bus received order.issued and order.broadcast_played exactly once.
  const busEvents = engine.bus.getHistory();
  assert.equal(busEvents.filter((e) => e.kind === 'order.issued').length, 1);
  assert.equal(busEvents.filter((e) => e.kind === 'order.broadcast_played').length, 1);

  // Snapshot round-trip preserves idempotent ledger across save/reload.
  const snap = player.serializeState();
  const restored = new CampaignBroadcastPlayer({
    defaultCommandId: 'rustborn',
    scenarioHost: engine,
    onDispatchOrder: (rec) => dispatches.push(rec),
  });
  restored.restoreState(snap);
  restored.play('broadcast-1-missing-note');
  restored.skip();
  assert.equal(dispatches.length, 1, 'Restored player must not dispatch an already-dispatched order');
  assert.deepEqual(
    restored.getBriefingRecord('broadcast-1-missing-note', 'rustborn'),
    player.getBriefingRecord('broadcast-1-missing-note', 'rustborn')
  );
});

function collectText(node: {
  textContent?: string | null;
  children?: ArrayLike<{ textContent?: string | null; children?: ArrayLike<unknown> }>;
}): string {
  const parts: string[] = [];
  if (node.textContent) parts.push(node.textContent);
  if (node.children) {
    for (let i = 0; i < node.children.length; i++) {
      parts.push(collectText(node.children[i] as typeof node));
    }
  }
  return parts.join(' ');
}

test('cinematics default to the current spoken phrase and honor subtitle and motion controls', () => {
  const dom = installGlobalFakeDom();
  try {
    const dispatches: BroadcastOrderDispatchRecord[] = [];
    const player = new CampaignBroadcastPlayer({
      defaultCommandId: 'aurelia',
      onDispatchOrder: (r) => dispatches.push(r),
    });
    let closedBriefingTitle: string | null = null;

    const stage = createCampaignBroadcastStage({
      player,
      parentEl: dom.body as unknown as HTMLElement,
      reducedMotion: false,
      autoTick: false,
      onClose: (b) => {
        closedBriefingTitle = b?.title ?? null;
      },
    });

    stage.open('broadcast-1-missing-note', { commandId: 'aurelia' });
    assert.equal(stage.root.hidden, false);
    assert.equal(stage.root.getAttribute('data-horizon'), 'intact');
    assert.equal(stage.root.style.getPropertyValue('--cb-sky-zenith'), HORIZON_SPECS.intact.skyPalette.zenithHex);
    assert.equal(stage.subtitleRegion.hidden, false);
    assert.equal(stage.btnSubtitles.getAttribute('aria-pressed'), 'true');
    assert.equal(new CampaignBroadcastPlayer({ subtitlesEnabled: false }).getState().subtitlesEnabled, false);
    const footprint = stage.btnPause.getAttribute('data-button-labels');
    assert.deepEqual(footprint?.split('\n'), ['PAUSE', 'RESUME']);
    stage.btnPause.click();
    assert.equal(stage.btnPause.textContent, 'RESUME');
    assert.equal(stage.btnPause.getAttribute('data-button-labels'), footprint);
    stage.btnPause.click();
    assert.equal(stage.btnPause.textContent, 'PAUSE');
    for (const selector of [
      '.cb-btn-reduced-motion',
      '.cb-btn-transcript',
      '.cb-transcript-drawer',
      '.cb-audio-desc',
      '.cb-beat-card',
    ]) {
      assert.equal(stage.root.querySelector(selector), null);
    }
    const script = player.getState().script!;
    const next = script.beats[1];
    const reply = next.recording.cues.find((line) => line.text.includes('You listen for the Bell.'))!;
    stage.advance(script.beats[0].durationMs + reply.startMs);
    assert.equal(stage.root.getAttribute('data-overlay'), 'aurelia_level_meter');
    const shown = collectText(stage.subtitleRegion);
    assert.ok(shown.includes('You listen for the Bell.'));
    assert.doesNotMatch(shown, /level meter|What do I do|\[|\]/);
    assert.ok(stage.liveRegion.textContent?.includes('You listen for the Bell.'));
    stage.btnSubtitles.click();
    assert.equal(stage.subtitleRegion.hidden, true);
    assert.equal(stage.btnSubtitles.getAttribute('aria-pressed'), 'false');
    stage.btnSubtitles.click();
    assert.equal(stage.subtitleRegion.hidden, false);
    player.setReducedMotion(true);
    stage.sync();
    assert.equal(stage.root.getAttribute('data-motion'), 'static_crossfade');

    // Direct-DOM control labels remain concise with zero instructional HUD copy.
    const buttonLabels = [
      stage.btnPause.textContent,
      stage.btnSkip.textContent,
      stage.btnReplay.textContent,
      stage.btnSubtitles.textContent,
      stage.btnContinue.textContent,
    ].join(' ');
    assert.equal(/press |click here|use this/i.test(buttonLabels), false);

    stage.btnSkip.click();
    assert.equal(stage.briefingCard.hidden, false);
    const briefingText = collectText(stage.briefingCard);
    assert.ok(briefingText.includes('Order:'));
    assert.ok(briefingText.includes('Sunken Harbor'));
    assert.equal(dispatches.length, 1);

    // Replay from briefing card -> returns to beat 1 and skips again with ZERO duplicate dispatches.
    stage.btnReplay.click();
    assert.equal(stage.briefingCard.hidden, true);
    assert.equal(player.getState().currentBeatIndex, 0);
    stage.btnSkip.click();
    assert.equal(dispatches.length, 1);

    stage.btnContinue.click();
    assert.equal(stage.root.hidden, true);
    assert.equal(closedBriefingTitle, 'The Missing Note');

    stage.dispose();
  } finally {
    dom.restore();
  }
});

test('campaignBroadcast.css enforces #06121a on cyan fills, reduced-motion overrides, and proper hud.css cascade position', () => {
  const hudCss = readFileSync(join(ROOT, 'styles/hud.css'), 'utf8');
  const cbIdx = hudCss.indexOf("@import './hud/campaignBroadcast.css';");
  const respIdx = hudCss.indexOf("@import './hud/responsive.css';");
  assert.ok(cbIdx > 0, 'styles/hud.css must import ./hud/campaignBroadcast.css');
  assert.ok(cbIdx < respIdx, 'campaignBroadcast.css must be imported before responsive.css');

  const css = readFileSync(join(ROOT, 'styles/hud/campaignBroadcast.css'), 'utf8');
  assert.ok(css.includes('#06121a'), 'campaignBroadcast.css must use #06121a text on cyan fills');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'campaignBroadcast.css must honor prefers-reduced-motion');
  assert.ok(css.includes('.is-reduced-motion'), 'campaignBroadcast.css must support explicit reduced-motion class');
});

test('every faction and hearing variant has a complete packaged voice track with clean, ordered captions', () => {
  const paths = new Set<string>();
  for (const script of collectAllResolvedScripts()) {
    assert.doesNotMatch(script.title, /opening film|mission|field order/i);
    for (const beat of script.beats) {
      const { recording } = beat;
      paths.add(recording.path);
      const world = /^(of|b1)-/.test(recording.id);
      const prefix = './assets/sfx/voices/en/campaign/broadcasts/';
      assert.equal(recording.path, prefix + (world ? '' : script.commandId + '/') + recording.id + '.mp3');
      assert.ok(beat.durationMs >= recording.durationMs + 850);
      assert.ok(readFileSync(join(ROOT, recording.path)).byteLength > 10_000);
      assert.ok(recording.cues.length > 0 && beat.narration.length > 0);
      let end = 0;
      for (const line of recording.cues) {
        assert.equal(line.startMs, end);
        assert.ok(line.endMs > line.startMs);
        assert.doesNotMatch(line.speaker + line.text, /[[\]()"]|opening film|mission four|stage 3/i);
        end = line.endMs;
      }
      assert.equal(end, recording.durationMs);
      assert.equal(
        recording.cues
          .filter((c) => c.speaker)
          .map((c) => c.text)
          .join(' '),
        beat.turns.map((t) => t.line).join(' '),
        beat.id
      );
    }
  }
  // 10 world beats, 25 Night Service edits, 29 hearing edits (including four Aurelia variants).
  assert.equal(paths.size, 64);
});

test('media time holds the image across buffering and pause. A finished or unavailable track releases it', () => {
  const dom = installGlobalFakeDom();
  let elapsed: number | null = 0;
  const tracks: string[] = [];
  const stage = createCampaignBroadcastStage({
    parentEl: dom.body as unknown as HTMLElement,
    autoTick: false,
    audioPlayer: {
      setPaused() {},
      stopBroadcast() {},
      playBroadcastBeat: (beat) => {
        tracks.push(beat.speechPath!);
      },
      getBroadcastTimeMs: () => elapsed,
    },
  });
  try {
    stage.open('opening-film', { commandId: 'rustborn' });
    const first = stage.player.getState().currentBeat!;
    assert.equal(stage.root.querySelector('.cb-title')?.textContent, 'The Number Nine');
    const fill = stage.root.querySelector<HTMLElement>('.cb-progress-fill')!;
    assert.equal(stage.advance(20000).currentBeatIndex, 0);
    assert.equal(fill.style.transform, 'scaleX(0)', 'buffering holds the bar at the speech position');
    for (elapsed of [16, 33, 50]) {
      const state = stage.advance(17);
      assert.equal(
        fill.style.transform,
        `scaleX(${elapsed / state.totalDurationMs})`,
        'each frame advances within the first percent'
      );
    }
    elapsed = 98;
    for (const displayedMs of [66, 82, 98, 98]) {
      const state = stage.advance(16);
      assert.equal(state.elapsedMs, elapsed, 'pictures and captions still follow the actual media time');
      assert.equal(fill.style.transform, `scaleX(${displayedMs / state.totalDurationMs})`);
    }
    elapsed = first.recording.durationMs - 300;
    assert.equal(stage.advance(50).elapsedMs, elapsed);
    stage.pause();
    const held = fill.style.transform;
    elapsed += 200;
    assert.equal(stage.advance(100).elapsedMs, elapsed - 200);
    assert.equal(fill.style.transform, held);
    stage.resume();
    assert.equal(stage.advance(1000).currentBeatIndex, 0);
    elapsed = null;
    assert.equal(stage.advance(1100).currentBeatIndex, 1);
    assert.equal(tracks.length, 2);
    stage.skip();
    assert.equal(stage.player.getState().status, 'skipped');
    stage.replay();
    assert.equal(fill.style.transform, 'scaleX(0)');
    assert.equal(tracks[2], tracks[0]);
    assert.equal(stage.advance(first.durationMs).currentBeatIndex, 1);
  } finally {
    stage.dispose();
    dom.restore();
  }
});

test('each route keeps its approved narrator, mix and cue times through both endings', () => {
  const cast = {
    ironbloom: ['cymHWdiF8WjUCg6vvFxx', 'foundry'],
    glassbone: ['mqyRCI8OeJTogXjYUGZ5', 'glass-harmony'],
    chitin: ['cfc7wVYq4gw4OpcEEAom', 'chitin-chorus'],
    aurelia: ['Oqy85UMasXzUjUxF0ta5', 'throat-mic-choir'],
    rustborn: ['9XNfIsDIvdnSURk8DW4z', 'cab-radio'],
    world: ['R3QJYqqioGZ3Zw1ia9En', undefined],
  } as const;
  const dir = join(ROOT, 'assets/sfx/voices/en/campaign/broadcasts');
  const narrators = new Set<string>();
  const files = new Set<string>();
  const performances = new Set<string>();
  for (const ledger of ['provenance.json', 'finale-provenance.json', 'chapter-provenance.json']) {
    const { takes, scenes } = JSON.parse(readFileSync(join(dir, ledger), 'utf8')) as {
      takes: {
        key: string;
        commandId?: CampaignCommandId;
        speaker: string;
        voiceId: string;
        direction: string;
        narrationMaster?: { ratio: number; pitchRatio: number };
        machineVoice?: { bands: number; send: number };
      }[];
      scenes: {
        file: string;
        durationMs: number;
        integratedLufs: number;
        truePeakDbfs: number;
        narratorEffect?: string;
        parts: string[];
        commandId?: CampaignCommandId;
        audioSha256?: string;
      }[];
    };
    assert.deepEqual(new Set(takes.map((t) => t.key)), new Set(scenes.flatMap((s) => s.parts)), ledger);
    for (const take of takes) {
      if (['nine-driver', 'sweeper', 'sunday', 'orris', 'june', 'tack', 'forge-marshal'].includes(take.speaker)) {
        assert.equal(take.machineVoice?.bands, 16, take.direction);
        assert.ok(take.machineVoice && take.machineVoice.send >= 0.2 && take.machineVoice.send <= 0.35);
      }
      if (take.speaker !== 'narrator') continue;
      assert.equal(take.machineVoice, undefined);
      narrators.add(take.voiceId);
      assert.equal(take.voiceId, cast[take.commandId ?? 'world'][0], take.key);
      // Summer's approved delivery is "quietly authoritative", at normal speaking volume.
      const direction = take.direction.replace('[poised, quietly authoritative]', '');
      assert.doesNotMatch(direction, /\[[^\]]*(whisper|softly|quietly|hushed)/i);
      // Limit time stretching itself. Short lines and long pauses make a
      // fixed WPM target distort the actor's natural cadence.
      assert.ok(take.narrationMaster);
      assert.ok(take.narrationMaster.ratio >= 1 && take.narrationMaster.ratio <= 1.13, take.direction);
      assert.ok(Math.abs(take.narrationMaster.pitchRatio - 1) < 0.05, take.direction);
    }
    for (const scene of scenes) {
      assert.ok(!files.has(scene.file), scene.file);
      files.add(scene.file);
      const owner = scene.commandId ?? 'world';
      const [voice, effect] = cast[owner];
      assert.equal(scene.narratorEffect, effect, scene.file);
      const readers = takes.filter((t) => scene.parts.includes(t.key) && t.speaker === 'narrator');
      if (scene.commandId) for (const t of readers) performances.add(t.key);
      assert.ok(readers.length && readers.every((t) => t.voiceId === voice), scene.file);
      const id = scene.file.split('/').at(-1)!.slice(0, -4);
      const track = sceneTrack(id, scene.commandId);
      assert.equal(track.path, './assets/sfx/voices/en/campaign/broadcasts/' + scene.file);
      const bytes = readFileSync(join(ROOT, track.path));
      if (scene.commandId)
        assert.equal(createHash('sha256').update(bytes).digest('hex'), scene.audioSha256, scene.file);
      const encodedMs = mp3DurationSeconds(bytes) * 1000;
      // Raw MP3 frame counts include the Info frame, encoder delay and final padding.
      const frameMs = (1152 * 1000) / 44100;
      const overhead = encodedMs - track.durationMs;
      assert.ok(overhead >= -1 && overhead <= frameMs * 3 + 1, scene.file);
      assert.equal(track.durationMs, scene.durationMs);
      assert.equal(track.cues.at(-1)?.endMs, scene.durationMs);
      assert.ok(Math.abs(scene.integratedLufs + 17.5) < 1 && scene.truePeakDbfs <= -1, scene.file);
    }
  }
  assert.equal(narrators.size, 6);
  assert.equal(performances.size, 258);
  assert.equal(files.size, 210);
  const packaged = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.mp3'))
    .map((name) => name.replaceAll('\\', '/'));
  assert.deepEqual(new Set(packaged), files, 'only referenced speech files should ship');
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    for (const id of [
      'clinic',
      'last-mile',
      ...Array.from({ length: 6 }, (_, n) => 'yard-' + (n + 1)),
      'view',
      'after-pool',
      'after-hospital',
    ]) {
      const track = sceneTrack(id, command);
      assert.ok(files.has(command + '/' + id + '.mp3'));
      assert.ok(track.path.endsWith('/' + command + '/' + id + '.mp3'));
      if (id === 'yard-5') assert.ok(track.chimeAtMs > 0 && track.cues.some((c) => c.startMs === track.chimeAtMs));
    }
  }
  for (const id of ['after-rustborn', 'after-rustborn-school']) {
    const ending = sceneTrack(id, 'rustborn');
    assert.match(ending.cues.find((c) => c.startMs === ending.knockAtMs)?.text ?? '', /front of the house/);
  }
  assert.throws(() => sceneTrack('yard-1'), /Missing narration/);
  assert.throws(() => sceneTrack('ironbloom-prologue', 'rustborn'), /Missing narration/);
});

test('each command has an English prologue, nine chapters, three outings and intact timed subtitles', () => {
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const story = [
      command + '-prologue',
      ...Array.from({ length: 9 }, (_, i) => command + '-0' + (i + 1)),
      ...[1, 2, 3].map((i) => command + '-visit-' + i),
    ];
    for (const id of story) {
      const scene = sceneTrack(id);
      assert.equal(scene.cues[0].startMs, 0);
      assert.equal(scene.cues.at(-1)?.endMs, scene.durationMs);
      assert.ok(scene.path.endsWith('/en/campaign/broadcasts/' + command + '/' + id + '.mp3'), id);
      assert.ok(
        scene.cues.every((c) => c.startMs < c.endMs && !/[[\]*]/.test(c.text)),
        id
      );
    }
    assert.ok(readFileSync(join(ROOT, 'assets/campaign/gallery', command + '-menu.webp')).length > 10000);
  }
});

test('briefings show both lists without disclosures and only a lost transmission gets a status badge', () => {
  const dom = installGlobalFakeDom();
  const stage = createCampaignBroadcastStage({
    parentEl: dom.body as unknown as HTMLElement,
    autoTick: false,
    audioPlayer: null,
  });
  try {
    for (const id of CAMPAIGN_BROADCAST_ORDER) {
      stage.open(id, { commandId: 'ironbloom' });
      stage.skip();
      const card = stage.briefingCard;
      assert.equal(card.querySelector('details'), null);
      assert.equal(card.querySelector('summary'), null);
      assert.equal(card.querySelector('.cb-briefing-status'), null);
      assert.ok(card.querySelector('.cb-place'));
      assert.ok(card.querySelector('.cb-district'));
      const record = stage.player.getState().script!.briefing;
      assert.equal(card.querySelector('.cb-briefing-clues')!.children.length, record.mandatoryClues.length);
      assert.equal(card.querySelector('.cb-briefing-addresses')!.children.length, record.knownAddresses.length);
    }
    stage.open('broadcast-3-public-hearing', { commandId: 'aurelia', aureliaSpireStage: 0 });
    stage.advance(stage.player.getState().script!.totalDurationMs);
    assert.equal(stage.briefingCard.querySelector('.cb-briefing-status')?.textContent, 'SIGNAL LOST');
    stage.open('opening-film', { commandId: 'aurelia' });
    stage.skip();
    assert.equal(stage.briefingCard.querySelector('.cb-briefing-status'), null);
  } finally {
    stage.dispose();
    dom.restore();
  }
});

test('all campaign still changes use speech cues, and missing art never interrupts the track', () => {
  const planned = new Set(Object.values(pictureCuts).flatMap((entries) => entries.map((entry) => String(entry[1]))));
  assert.equal(planned.size, installed.length);
  assert.deepEqual(planned, new Set(installed));
  for (const stem of installed) {
    assert.ok(planned.has(stem));
    assert.ok(readFileSync(join(ROOT, storyArt(stem))).length > 20000);
  }
  assert.equal(Object.keys(pictureCuts).length, 134);
  assert.deepEqual(Object.keys(sceneCuts).sort(), Object.keys(pictureCuts).sort());
  for (const [id, scene] of Object.entries(sceneCuts)) {
    for (const voice of Object.keys(scene.recordings)) {
      const track = sceneTrack(id, voice === 'world' ? undefined : (voice as CampaignCommandId));
      assert.equal(track.cues[0].startMs, 0, id);
      assert.ok(
        track.cues.every((c) => c.endMs > c.startMs),
        id
      );
      const shots = timedPictures(track, planned);
      assert.equal(shots[0].startMs, 0, id);
      assert.equal(new Set(shots.map((f) => f.art)).size, shots.length, id);
      assert.ok(
        shots.every((frame, n) => frame.startMs < track.durationMs && (!n || frame.startMs > shots[n - 1].startMs)),
        id
      );
      assert.ok(timedPictures(track).every((frame) => installed.includes(frame.art)));
    }
  }
  // The two broadcasts lead into The Twelve Days and then the chosen
  // prologue. Adjacent holds are one shot. Never return to the same still.
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    const journey = [
      ...Object.keys(pictureCuts).filter((id) => /^(of|b1)-/.test(id)),
      'twelve-days',
      command + '-prologue',
    ];
    const frames = journey.flatMap((id) => timedPictures(sceneTrack(id), planned).map((shot) => shot.art));
    const changes = frames.filter((art, i) => art !== frames[i - 1]);
    assert.equal(new Set(changes).size, changes.length, command);
    assert.equal(changes.filter((name) => name === 'nine-ticket').length, 1);
    if (command !== 'chitin') assert.ok(!changes.some((name) => name.startsWith('chitin')));
  }
  const opening = sceneTrack('of-01-red-bathing-cap');
  const frames = timedPictures(opening, planned);
  assert.equal(frames.length, 11);
  assert.deepEqual(
    frames.slice(0, 7).map((f) => f.art),
    ['nine-platform', 'nine-running', 'nine-hood', 'nine-brake', 'w-boarding', 'nine-evacuation', 'nine-chair']
  );
  assert.equal(frames[4].startMs, opening.cues.find((c) => c.text.includes('taking people off Vesper'))!.startMs);
  assert.equal(frames[5].startMs, opening.cues.find((c) => c.text.includes('ran down to the docks'))!.startMs);
  const inside = frames.find((f) => f.art === 'of-01-red-bathing-cap')!;
  assert.equal(inside.startMs, opening.cues.find((c) => c.speaker === 'Number Nine Driver')!.startMs);
  assert.equal(
    frames.find((f) => f.art === 'nine-chair')?.startMs,
    opening.cues.find((c) => c.text.includes('kitchen chairs'))?.startMs
  );
  assert.equal(timedPictures(opening, new Set(['of-01-red-bathing-cap'])).length, 1);
});

test('Night Service follows the actual order of speakers and each freight choice has its own pictures', () => {
  const artBySpeaker: Record<string, string> = {
    Ironbloom: 'marshal',
    Glassbone: 'prism',
    Chitin: 'oracle',
    Aurelia: 'director',
    Rustborn: 'jack',
    Dispatch: 'dispatch',
  };
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    for (const id of ['b2-03-circuit-active-command-', 'b2-04-circuit-recording-']) {
      const track = sceneTrack(id + command, command);
      const frames = timedPictures(track);
      for (const cue of track.cues) {
        if (artBySpeaker[cue.speaker])
          assert.equal(
            frames.findLast((shot) => shot.startMs <= cue.startMs)?.art,
            'w-' + command[0] + '-' + artBySpeaker[cue.speaker]
          );
      }
    }
    const shots = (i: number) => timedPictures(sceneTrack('lift-' + command + '-' + i, command)).map((s) => s.art);
    assert.notDeepEqual(shots(0), shots(1));
    assert.ok(!shots(0).includes('lift-car') && !shots(1).includes('lift-car'));
  }
});

test('recorded mission lines fire once on their own objective, irrespective of incidental words', () => {
  const ids = new Set<string>();
  for (const command of CAMPAIGN_COMMAND_ORDER) {
    for (const mission of CAMPAIGN_CATALOG.commands[command].missions) {
      for (const obj of mission.objectives) {
        const cue = resolveObjectiveEventDispatch(command, mission.id, obj.id, 'completed', obj.title).voiceCueId;
        const alternate = resolveObjectiveEventDispatch(
          command,
          mission.id,
          obj.id,
          'completed',
          'broadcast, gate, office, rod, spire, witness, relay and plate'
        ).voiceCueId;
        assert.equal(cue, alternate, obj.id);
        if (!cue) continue;
        assert.ok(!ids.has(cue), obj.id);
        ids.add(cue);
      }
    }
  }
  assert.equal(ids.size, 7);
});
