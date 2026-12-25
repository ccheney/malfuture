import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  CAMPAIGN_AUDIO_SCENES,
  CAMPAIGN_COMMANDS,
  CAMPAIGN_MIX_DUCKING_CONTRACT,
  SHARED_ENDING_SCENE_ID,
} from '../src/engine/campaign/index.js';
import {
  CAMPAIGN_SCORE_CREDIT_LEDGER,
  CAMPAIGN_SCORE_MIX_ROLES,
  CAMPAIGN_SCORE_TRACKS,
  COMMAND_SCORE_MIX_PROFILES,
  CORE_CAMPAIGN_MIX_ROLES,
  NAMED_LIBRARY_SCORE_AUDIT,
  NAMED_LIBRARY_SCORE_MAP,
  NAMED_LIBRARY_STINGER_AUDIT,
  canPlayCompleteThreeNoteScore,
  dbToLinearGain,
  resolveCampaignScoreTrack,
  resolveCampaignScoreUrl,
  resolveScoreTrackForRole,
  resolveScoreTrackForScene,
  resolveScoreTransitionRule,
  validateCampaignScoreCatalog,
} from '../src/engine/campaign/scoreCatalog.js';
import {
  CampaignScoreController,
  type CampaignScoreControllerOptions,
  type CampaignScoreDeck,
  type ScoreTimerApi,
} from '../src/engine/campaign/scoreController.js';
import { DISCOVERY_STINGERS, TRACK_MAP } from '../src/engine/music.js';
import { getAssetRoot, setAssetRoot } from '../src/engine/assetUrl.js';
import { shouldCopyStaticAsset } from '../vite.config.js';
import { mp3DurationSeconds } from './helpers.js';

const ROOT = resolve(import.meta.dirname, '..');

function repoFileExists(relPath: string): boolean {
  return existsSync(join(ROOT, relPath));
}

interface MockDeck extends CampaignScoreDeck {
  playCalls: number;
  pauseCalls: number;
  loadCalls: number;
  listeners: Map<string, Set<() => void>>;
}

function createMockDeck(): MockDeck {
  const listeners = new Map<string, Set<() => void>>();
  const deck: MockDeck = {
    src: '',
    volume: 0,
    currentTime: 0,
    duration: 80,
    paused: true,
    ended: false,
    loop: true,
    preload: 'auto',
    readyState: 4,
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
    listeners,
    play() {
      deck.playCalls++;
      deck.paused = false;
      deck.ended = false;
      return Promise.resolve();
    },
    pause() {
      deck.pauseCalls++;
      deck.paused = true;
    },
    load() {
      deck.loadCalls++;
    },
    addEventListener(type: string, fn: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
  };
  return deck;
}

interface FakeTimerHarness {
  readonly api: ScoreTimerApi;
  readonly pendingCount: () => number;
  readonly fireNext: () => boolean;
  readonly fireAll: () => number;
}

function createFakeTimers(): FakeTimerHarness {
  let nextId = 1;
  const tasks = new Map<number, { fn: () => void; ms: number }>();
  return {
    api: {
      setTimeout(fn, ms) {
        const id = nextId++;
        tasks.set(id, { fn, ms });
        return id;
      },
      clearTimeout(handle) {
        if (typeof handle === 'number') tasks.delete(handle);
      },
    },
    pendingCount: () => tasks.size,
    fireNext() {
      const first = tasks.entries().next();
      if (first.done) return false;
      const [id, entry] = first.value;
      tasks.delete(id);
      entry.fn();
      return true;
    },
    fireAll() {
      let count = 0;
      while (tasks.size > 0) {
        const first = tasks.entries().next();
        if (first.done) break;
        const [id, entry] = first.value;
        tasks.delete(id);
        entry.fn();
        count++;
      }
      return count;
    },
  };
}

function createControllerHarness(opts: CampaignScoreControllerOptions = {}) {
  const decks: MockDeck[] = [];
  const timers = createFakeTimers();
  const controller = new CampaignScoreController({
    ...opts,
    createDeck: () => {
      const d = createMockDeck();
      decks.push(d);
      return d;
    },
    timers: timers.api,
  });
  return { controller, decks, timers };
}

test('named library track audit covers all 46 cue-sheet tracks and 3 stingers against assets/music/ and TRACK_MAP', () => {
  const cueDoc = readFileSync(join(ROOT, 'docs/campaign/audio-cue-sheet.md'), 'utf8');
  const docMusicIds = [...new Set([...cueDoc.matchAll(/`music:([a-z0-9-]+)`/g)].map((m) => m[1]))].sort();
  const docStingerIds = [...new Set([...cueDoc.matchAll(/`stinger:([a-z0-9-]+)`/g)].map((m) => m[1]))].sort();

  assert.equal(docMusicIds.length, 46, 'Expected 46 named library music tracks in docs/campaign/audio-cue-sheet.md');
  assert.equal(NAMED_LIBRARY_SCORE_AUDIT.length, 46);
  assert.deepEqual(
    NAMED_LIBRARY_SCORE_AUDIT.map((r) => r.id).sort(),
    docMusicIds,
    'Library audit table must match every music:<id> in docs/campaign/audio-cue-sheet.md'
  );

  for (const rec of NAMED_LIBRARY_SCORE_AUDIT) {
    const abs = join(ROOT, rec.assetPath.replace(/^\.\//, ''));
    assert.ok(existsSync(abs), `Missing audited library MP3 on disk: ${rec.assetPath}`);
    assert.ok(statSync(abs).size > 200_000, `Library MP3 unexpectedly small: ${rec.id}`);
    const tm = TRACK_MAP[rec.id];
    assert.ok(tm, `Audited library track "${rec.id}" missing from src/engine/music.ts TRACK_MAP`);
    assert.equal(tm.bpm, rec.bpm, `BPM mismatch vs TRACK_MAP for ${rec.id}`);
    assert.equal(tm.mood, rec.mood, `Mood mismatch vs TRACK_MAP for ${rec.id}`);
    assert.equal(Boolean(tm.beatless), rec.beatless, `Beatless flag mismatch vs TRACK_MAP for ${rec.id}`);
    if (rec.measuredLufs > -15.5) {
      assert.ok(
        rec.playbackGainTrimDb < 0,
        `Hot library track ${rec.id} (${rec.measuredLufs} LUFS) must apply negative trim`
      );
      assert.equal(rec.auditStatus, 'runtime_trim_applied');
    } else {
      assert.equal(rec.playbackGainTrimDb, 0, `In-budget library track ${rec.id} should not require trim`);
      assert.equal(rec.auditStatus, 'within_budget');
    }
  }

  assert.deepEqual(
    NAMED_LIBRARY_STINGER_AUDIT.map((s) => s.id).sort(),
    docStingerIds,
    'Stinger audit table must match every stinger:<id> in docs/campaign/audio-cue-sheet.md'
  );
  for (const st of NAMED_LIBRARY_STINGER_AUDIT) {
    assert.ok(repoFileExists(st.assetPath.replace(/^\.\//, '')), `Missing stinger on disk: ${st.assetPath}`);
    assert.ok(
      DISCOVERY_STINGERS.some((d) => d.url.endsWith(`/${st.id}.mp3`)),
      `Stinger ${st.id} missing from DISCOVERY_STINGERS`
    );
  }
});

test('all 11 packaged campaign score MP3s exist on disk, have valid MPEG headers, Suno provenance, and credit budget compliance', () => {
  const report = validateCampaignScoreCatalog({ fileExists: repoFileExists });
  assert.deepEqual(report.issues, [], `Unexpected score catalog issues: ${JSON.stringify(report.issues, null, 2)}`);
  assert.equal(report.ok, true);
  assert.equal(report.stats.campaignTracks, 11);
  assert.equal(report.stats.auditedLibraryTracks, 46);
  assert.equal(report.stats.commandsCovered, 5);
  assert.equal(report.stats.fractureOnlyScoreTracks, 1);

  const provPath = join(ROOT, 'assets/music/campaign/provenance.json');
  assert.ok(existsSync(provPath), 'Missing assets/music/campaign/provenance.json');
  const prov = JSON.parse(readFileSync(provPath, 'utf8')) as {
    issue: string;
    creditLedger: {
      downloadCreditsStart: number;
      downloadCreditsSpent: number;
      downloadCreditsRemaining: number;
      reusedFrom328Count: number;
    };
    tracks: Array<{
      id: string;
      file: string;
      sourceId: string;
      winningClipId: string;
      rejectedSiblingIds: string[];
      downloadCreditSpent: number;
      durationSec: number;
      sizeBytes: number;
      integratedLufs: number;
      truePeakDbfs: number;
      unlockGate: string;
      containsCompleteThreeNoteChime: boolean;
    }>;
  };

  assert.equal(prov.issue, '#346');
  assert.equal(prov.creditLedger.downloadCreditsStart, CAMPAIGN_SCORE_CREDIT_LEDGER.startingDownloadCredits);
  assert.equal(prov.creditLedger.downloadCreditsSpent, CAMPAIGN_SCORE_CREDIT_LEDGER.downloadCreditsSpent);
  assert.equal(prov.creditLedger.downloadCreditsRemaining, CAMPAIGN_SCORE_CREDIT_LEDGER.downloadCreditsRemaining);
  assert.ok(
    prov.creditLedger.downloadCreditsSpent <= CAMPAIGN_SCORE_CREDIT_LEDGER.maxAllowedDownloads,
    'Download credits spent must not exceed 10 (leaving >= 8 in reserve)'
  );
  assert.equal(prov.tracks.length, CAMPAIGN_SCORE_TRACKS.length);

  let summedCredits = 0;
  for (const tr of CAMPAIGN_SCORE_TRACKS) {
    summedCredits += tr.downloadCreditSpent;
    const pRow = prov.tracks.find((p) => p.id === tr.id);
    assert.ok(pRow, `Missing provenance entry for ${tr.id}`);
    assert.equal(pRow.sourceId, tr.sourceId);
    assert.equal(pRow.winningClipId, tr.winningClipId);
    assert.ok(pRow.rejectedSiblingIds.length >= 1, `${tr.id} must record rejected Suno sibling take(s)`);
    assert.equal(pRow.unlockGate, tr.unlockGate);
    assert.equal(pRow.containsCompleteThreeNoteChime, tr.containsCompleteThreeNoteChime);

    const abs = join(ROOT, pRow.file);
    assert.ok(existsSync(abs), `Missing packaged campaign score MP3: ${pRow.file}`);
    const stat = statSync(abs);
    assert.equal(stat.size, pRow.sizeBytes, `Byte size drift vs provenance.json for ${tr.id}`);
    assert.ok(stat.size >= 500_000 && stat.size <= 2_100_000, `Expected compact 128 kbps MP3 size for ${tr.id}`);

    const buf = readFileSync(abs);
    const parsedDur = mp3DurationSeconds(buf);
    assert.ok(
      Math.abs(parsedDur - tr.durationSec) <= 1.0,
      `${tr.id} parsed MP3 frame duration ${parsedDur.toFixed(2)}s differs from documented ${tr.durationSec}s`
    );
    assert.ok(
      tr.integratedLufs >= -19.0 && tr.integratedLufs <= -15.5,
      `${tr.id} LUFS ${tr.integratedLufs} out of target band`
    );
    assert.ok(tr.truePeakDbfs <= -1.5, `${tr.id} true peak ${tr.truePeakDbfs} exceeds -1.5 dBFS`);
  }
  assert.equal(summedCredits, 10, 'Exactly 10 paid Suno download credits should be accounted across all 11 tracks');
});

test('all 5 core mix roles plus opening and fracture are mapped across all 5 commands and all 83 scenes resolve cleanly', () => {
  for (const cmd of CAMPAIGN_COMMANDS) {
    const profile = COMMAND_SCORE_MIX_PROFILES[cmd];
    for (const role of CORE_CAMPAIGN_MIX_ROLES) {
      assert.ok(profile[role]?.primaryTrackId, `${cmd} missing core mix role "${role}"`);
      const res = resolveScoreTrackForRole(cmd, role);
      assert.equal(res.ok, true, `${cmd}/${role} failed to resolve`);
      if (res.ok) {
        assert.equal(res.track.unlockGate, 'campaign_open');
        assert.equal(res.track.containsCompleteThreeNoteChime, false);
      }
    }
    for (const role of CAMPAIGN_SCORE_MIX_ROLES) {
      assert.ok(profile[role]?.primaryTrackId, `${cmd} missing role "${role}"`);
    }
  }

  assert.equal(CAMPAIGN_AUDIO_SCENES.length, 83);
  for (const scene of CAMPAIGN_AUDIO_SCENES) {
    const cmd = scene.command ?? 'ironbloom';
    const res = resolveScoreTrackForScene(scene.sceneId, cmd, {
      fractureUnlocked: scene.sceneId === SHARED_ENDING_SCENE_ID,
    });
    assert.equal(res.ok, true, `Scene "${scene.sceneId}" failed to resolve score track`);
    if (res.ok) {
      if (scene.sceneId === SHARED_ENDING_SCENE_ID) {
        assert.equal(res.role, 'fracture');
        assert.equal(res.track.id, 'fracture-containment-coda');
        assert.equal(res.track.unlockGate, 'fracture_only');
        assert.equal(res.track.containsCompleteThreeNoteChime, true);
      } else {
        assert.notEqual(
          res.role,
          'fracture',
          `Pre-Fracture scene "${scene.sceneId}" must not resolve to fracture role`
        );
        assert.equal(res.track.unlockGate, 'campaign_open');
        assert.equal(res.track.containsCompleteThreeNoteChime, false);
      }
    }
  }
});

test('first complete three-note chime score is strictly reserved for the Fracture and rejected everywhere else', () => {
  const fractureTracks = CAMPAIGN_SCORE_TRACKS.filter(
    (t) => t.unlockGate === 'fracture_only' || t.containsCompleteThreeNoteChime
  );
  assert.deepEqual(
    fractureTracks.map((t) => t.id),
    ['fracture-containment-coda'],
    'Exactly one campaign score track may carry the Fracture-only three-note resolution'
  );

  // Pure gate checks
  for (const role of ['opening', 'briefing', 'quiet', 'battle', 'handoff', 'aftermath'] as const) {
    assert.equal(canPlayCompleteThreeNoteScore(role, SHARED_ENDING_SCENE_ID, true), false);
    assert.equal(canPlayCompleteThreeNoteScore(role, 'opening-film', true), false);
  }
  assert.equal(canPlayCompleteThreeNoteScore('fracture', 'ironbloom-09', true), false);
  assert.equal(canPlayCompleteThreeNoteScore('fracture', 'transfer-0455-ironbloom-to-joint-yard', true), false);
  assert.equal(canPlayCompleteThreeNoteScore('fracture', null, false), false);
  assert.equal(canPlayCompleteThreeNoteScore('fracture', SHARED_ENDING_SCENE_ID, false), true);
  assert.equal(canPlayCompleteThreeNoteScore('fracture', null, true), true);

  // Controller runtime enforcement
  const { controller } = createControllerHarness({ fractureUnlocked: false });
  assert.equal(controller.playRole('ironbloom', 'fracture').reason, 'FRACTURE_GATE_LOCKED');
  assert.equal(controller.playTrack('fracture-containment-coda').reason, 'FRACTURE_GATE_LOCKED');
  assert.equal(
    controller.playTrack('fracture-containment-coda', { sceneId: 'broadcast-1-missing-note', fractureUnlocked: true })
      .reason,
    'FRACTURE_GATE_LOCKED'
  );
  assert.equal(controller.skipToRole('glassbone', 'fracture').reason, 'FRACTURE_GATE_LOCKED');
  assert.equal(controller.getState().playing, false);

  // Unlocks cleanly at the Fracture scene
  const okFracture = controller.playScene(SHARED_ENDING_SCENE_ID, 'ironbloom');
  assert.equal(okFracture.ok, true);
  assert.equal(okFracture.trackId, 'fracture-containment-coda');
  assert.equal(controller.getState().playing, true);
  controller.dispose();
});

test('local playback, dual-deck equal-power & breath-cut crossfades, and hot-library gain trim work seamlessly', () => {
  const { controller, decks } = createControllerHarness({
    musicVolume: 0.8,
    masterVolume: 1.0,
    fractureUnlocked: true,
  });

  // Start opening film locally
  const start = controller.playRole('ironbloom', 'opening');
  assert.equal(start.ok, true);
  assert.equal(start.trackId, 'vesper-opening-nine');
  assert.equal(controller.getState().playing, true);
  assert.equal(controller.getState().activeDecksPlayingCount, 1);

  const deckA = decks[controller.getState().activeDeckIndex];
  assert.ok(deckA.src.endsWith('assets/music/campaign/vesper-opening-nine.mp3'));
  assert.ok(Math.abs(deckA.volume - 0.8) < 1e-4, `Expected opening volume 0.8, got ${deckA.volume}`);

  // Crossfade opening -> briefing (1.8s equal-power)
  const toBriefing = controller.playRole('ironbloom', 'briefing');
  assert.equal(toBriefing.ok, true);
  assert.equal(toBriefing.trackId, 'ironbloom-band-loop');
  assert.equal(controller.getState().crossfading, true);
  assert.equal(controller.getState().activeDecksPlayingCount, 2);

  const deckB = decks[controller.getState().activeDeckIndex];
  // Step halfway through 1.8s fade (0.9s = 9 steps of 0.1s)
  for (let i = 0; i < 9; i++) controller.update(0.1);
  const expectedMid = 0.8 * Math.SQRT1_2;
  assert.ok(
    Math.abs(deckA.volume - expectedMid) < 0.02,
    `Expected equal-power fade-out ~${expectedMid}, got ${deckA.volume}`
  );
  assert.ok(
    Math.abs(deckB.volume - expectedMid) < 0.02,
    `Expected equal-power fade-in ~${expectedMid}, got ${deckB.volume}`
  );

  // Finish crossfade -> outgoing deck must pause and silence cleanly
  for (let i = 0; i < 10; i++) controller.update(0.1);
  assert.equal(controller.getState().crossfading, false);
  assert.equal(deckA.paused, true);
  assert.equal(deckA.volume, 0);
  assert.equal(controller.getState().activeDecksPlayingCount, 1);
  assert.ok(Math.abs(deckB.volume - 0.8) < 1e-4);

  // Transition briefing -> battle -> handoff -> fracture (breath_cut) -> aftermath (3.0s dissolve)
  controller.playRole('rustborn', 'battle', { immediate: true });
  // Check hot library track gain trim: nomad-convoy (-11.1 LUFS -> -5.4 dB trim)
  const nomadRes = controller.playTrack('nomad-convoy', { immediate: true });
  assert.equal(nomadRes.ok, true);
  const nomadTrim = dbToLinearGain(NAMED_LIBRARY_SCORE_MAP.get('nomad-convoy')!.playbackGainTrimDb);
  const nomadDeck = decks[controller.getState().activeDeckIndex];
  assert.ok(
    Math.abs(nomadDeck.volume - 0.8 * nomadTrim) < 0.01,
    `Hot library track nomad-convoy must be trimmed to ~${(0.8 * nomadTrim).toFixed(3)}, got ${nomadDeck.volume}`
  );

  // Handoff -> Fracture uses 0.35s breath_cut (silent gap around t=0.45)
  controller.playRole('rustborn', 'handoff', { immediate: true });
  const handoffDeck = decks[controller.getState().activeDeckIndex];
  const rule = resolveScoreTransitionRule('handoff', 'fracture');
  assert.equal(rule.curve, 'breath_cut');
  assert.equal(rule.crossfadeSec, 0.35);

  const fracRes = controller.playScene(SHARED_ENDING_SCENE_ID, 'rustborn');
  assert.equal(fracRes.ok, true);
  const fracDeck = decks[controller.getState().activeDeckIndex];
  // At 0.16s (t = 0.457), outgoing is 0 and incoming is still 0 during the breath gap
  controller.update(0.16);
  assert.equal(handoffDeck.volume, 0, 'Outgoing handoff deck must drop cleanly before the breath gap');
  assert.equal(fracDeck.volume, 0, 'Incoming Fracture coda must hold silent during the breath gap');
  // Complete breath_cut into Fracture coda
  controller.update(0.25);
  assert.equal(controller.getState().crossfading, false);
  assert.equal(handoffDeck.paused, true);
  assert.ok(Math.abs(fracDeck.volume - 0.8) < 1e-4);

  // Fracture -> aftermath slow 3.0s dissolve
  const afterRule = resolveScoreTransitionRule('fracture', 'aftermath');
  assert.equal(afterRule.crossfadeSec, 3.0);
  const afterRes = controller.playRole('glassbone', 'aftermath');
  assert.equal(afterRes.ok, true);
  assert.equal(afterRes.trackId, 'glassbone-piano-lesson');
  assert.equal(controller.getState().crossfading, true);
  for (let i = 0; i < 15; i++) controller.update(0.22);
  assert.equal(controller.getState().crossfading, false);
  assert.equal(controller.getState().activeDecksPlayingCount, 1);
  controller.dispose();
});

test('skip behavior cuts or quick-fades cleanly without orphan decks or stale timers', () => {
  const { controller, decks, timers } = createControllerHarness({ musicVolume: 0.75, masterVolume: 1.0 });

  // Start opening film, engage a voice duck timer, and start a mid-flight crossfade to quiet
  controller.playScene('opening-film', 'aurelia');
  controller.setVoiceDucking(true, { factor: 0.45, holdMs: 4000, immediate: true });
  assert.equal(timers.pendingCount(), 1);
  controller.playRole('aurelia', 'quiet');
  assert.equal(controller.getState().crossfading, true);
  assert.equal(controller.getState().activeDecksPlayingCount, 2);

  // Skip immediately (hard cut) to briefing desk -> cancels duck timer, pauses old deck, restores full gain
  const hardSkip = controller.skipOpeningToBriefing('aurelia', { immediate: true });
  assert.equal(hardSkip.ok, true);
  assert.equal(hardSkip.trackId, 'aurelia-company-hymn');
  const stHard = controller.getState();
  assert.equal(stHard.crossfading, false);
  assert.equal(stHard.activeDecksPlayingCount, 1);
  assert.equal(stHard.pendingTimerCount, 0);
  assert.equal(timers.pendingCount(), 0);
  assert.equal(stHard.voiceDucking, false);
  assert.equal(stHard.voiceDuckFactor, 1);

  // Skip with default 0.15s quick-fade to Mission 1 battle
  const quickSkip = controller.skipToScene('aurelia-09', 'aurelia');
  assert.equal(quickSkip.ok, true);
  assert.equal(controller.getState().crossfading, true);
  controller.update(0.2);
  assert.equal(controller.getState().crossfading, false);
  assert.equal(controller.getState().activeDecksPlayingCount, 1);

  // Stop with fade-out -> cleans up both decks and all timers
  controller.stop({ fadeSec: 0.4 });
  assert.equal(controller.getState().fadingOut, true);
  controller.update(0.2);
  const activeDeck = decks[controller.getState().activeDeckIndex];
  assert.ok(activeDeck.volume > 0 && activeDeck.volume < 0.75);
  controller.update(0.25);
  assert.equal(controller.getState().playing, false);
  assert.equal(controller.getState().activeDecksPlayingCount, 0);
  assert.equal(
    decks.every((d) => d.paused && d.volume === 0),
    true
  );
  controller.dispose();
});

test('voice ducking, chime ducking, 2.35 kHz Web Audio notch, and independent music volume work cleanly', () => {
  const { controller, decks, timers } = createControllerHarness({
    musicVolume: 0.6,
    masterVolume: 0.8,
  });

  controller.playRole('glassbone', 'briefing', { immediate: true });
  const deck = decks[controller.getState().activeDeckIndex];
  const baseline = 0.6 * 0.8;
  assert.ok(Math.abs(deck.volume - baseline) < 1e-4);

  // Smooth voice duck with holdMs auto-release
  controller.setVoiceDucking(true, { factor: 0.5, attackSec: 0.04, releaseSec: 0.2, holdMs: 2500 });
  assert.equal(timers.pendingCount(), 1);
  for (let i = 0; i < 10; i++) controller.update(0.03);
  assert.ok(deck.volume < baseline * 0.55, `Expected music to duck smoothly near 50%, got ${deck.volume}`);

  // Overlapping chime duck (-5.5 dB ~ 0.531) + deeper voice duck (0.5) keeps the lower factor (0.5)
  controller.setChimeDucking(true, { immediate: true });
  const chimeGain = dbToLinearGain(CAMPAIGN_MIX_DUCKING_CONTRACT.chimeDucksMusicDb);
  assert.ok(Math.abs(controller.getState().chimeDuckFactor - chimeGain) < 0.002);
  assert.ok(controller.getState().combinedDuckFactor <= chimeGain + 0.002);

  // Voice timer fires and releases voice duck, while chime duck stays active until released
  assert.equal(timers.fireNext(), true);
  for (let i = 0; i < 20; i++) controller.update(0.08);
  assert.equal(controller.getState().voiceDucking, false);
  assert.equal(controller.getState().chimeDucking, true);
  assert.ok(Math.abs(controller.getState().combinedDuckFactor - chimeGain) < 0.005);

  // Releasing chime restores full baseline volume cleanly
  controller.setChimeDucking(false, { releaseSec: 0.12 });
  for (let i = 0; i < 20; i++) controller.update(0.08);
  assert.equal(controller.getState().combinedDuckFactor, 1);
  assert.ok(Math.abs(deck.volume - baseline) < 0.005);

  // Independent music volume & mute leave SFX and voice volumes untouched
  const before = controller.computeIndependentBusLevels(0.9, 1.0);
  assert.ok(Math.abs(before.music - 0.48) < 1e-4);
  assert.ok(Math.abs(before.sfx - 0.72) < 1e-4);
  assert.ok(Math.abs(before.voice - 0.8) < 1e-4);

  controller.setMusicMuted(true);
  assert.equal(deck.volume, 0);
  const muted = controller.computeIndependentBusLevels(0.9, 1.0);
  assert.equal(muted.music, 0);
  assert.ok(Math.abs(muted.sfx - 0.72) < 1e-4, 'Muting music must not alter SFX bus');
  assert.ok(Math.abs(muted.voice - 0.8) < 1e-4, 'Muting music must not alter voice bus');

  controller.setMusicMuted(false);
  controller.setMusicVolume(0.25);
  assert.ok(Math.abs(deck.volume - 0.25 * 0.8) < 1e-4);
  const lowered = controller.computeIndependentBusLevels(0.9, 1.0);
  assert.ok(Math.abs(lowered.sfx - 0.72) < 1e-4);
  assert.ok(Math.abs(lowered.voice - 0.8) < 1e-4);

  // Optional Web Audio routing engages the 2.35 kHz speech notch filter cleanly
  const notchFilter = {
    type: '' as BiquadFilterType,
    frequency: { value: 0 },
    Q: { value: 0 },
    gain: { value: 0 },
    connect() {},
  };
  const mockCtx = {
    currentTime: 0,
    createMediaElementSource: () => ({ connect() {} }),
    createGain: () => ({ gain: { value: 0 }, connect() {}, disconnect() {} }),
    createBiquadFilter: () => notchFilter,
  } as unknown as AudioContext;
  const mockDest = {} as AudioNode;
  assert.equal(controller.attachWebAudio(mockCtx, mockDest), true);
  assert.equal(notchFilter.frequency.value, CAMPAIGN_MIX_DUCKING_CONTRACT.speechDucksMusicNotchHz);
  assert.equal(notchFilter.gain.value, 0);
  controller.setVoiceDucking(true, { immediate: true });
  assert.equal(notchFilter.gain.value, -3.0);
  controller.setVoiceDucking(false, { immediate: true });
  assert.equal(notchFilter.gain.value, 0);

  controller.dispose();
  assert.equal(timers.pendingCount(), 0);
});

test('browser, share-link /r/:id, and offline desktop builds resolve local URLs with zero remote links and bundle every MP3', () => {
  const prevRoot = getAssetRoot();
  const assetsDir = join(ROOT, 'assets');
  try {
    // 1. Standard browser root
    setAssetRoot('https://malfuture.com/');
    for (const tr of CAMPAIGN_SCORE_TRACKS) {
      const url = resolveCampaignScoreUrl(tr.id);
      assert.equal(url, `https://malfuture.com/assets/music/campaign/${tr.id}.mp3`);
      assert.equal(/suno\.com|s3\.amazonaws\.com|cdn\d*\.suno\.ai/i.test(url), false);
    }

    // 2. Share-link /r/:id page (boot root captured as origin root before history.replaceState)
    setAssetRoot('https://malfuture.com/');
    const shareTrack = resolveCampaignScoreTrack('day12-core-relay');
    assert.equal(shareTrack?.url, 'https://malfuture.com/assets/music/campaign/day12-core-relay.mp3');

    // 3. Offline Tauri desktop protocol
    setAssetRoot('tauri://localhost/index.html');
    assert.equal(
      resolveCampaignScoreUrl('fracture-containment-coda'),
      'tauri://localhost/assets/music/campaign/fracture-containment-coda.mp3'
    );

    // 4. Offline file:// bundle
    setAssetRoot('file:///Applications/MALFUTURE.app/Contents/Resources/dist/index.html');
    assert.equal(
      resolveCampaignScoreUrl('vesper-opening-nine'),
      'file:///Applications/MALFUTURE.app/Contents/Resources/dist/assets/music/campaign/vesper-opening-nine.mp3'
    );

    // 5. Relative offline root (null document baseURI)
    setAssetRoot(null);
    assert.equal(resolveCampaignScoreUrl('ironbloom-hall-march'), './assets/music/campaign/ironbloom-hall-march.mp3');
    assert.equal(resolveCampaignScoreUrl('quiet-foundry'), './assets/music/quiet-foundry.mp3');

    // 6. Once the campaign is open, vite.config.ts copies every score MP3 into dist/assets/ for both web and slim Tauri builds
    for (const tr of CAMPAIGN_SCORE_TRACKS) {
      const abs = join(assetsDir, `music/campaign/${tr.id}.mp3`);
      assert.equal(shouldCopyStaticAsset(abs, assetsDir, null, false, true), true, `Web build must copy ${tr.id}.mp3`);
      assert.equal(
        shouldCopyStaticAsset(abs, assetsDir, 'en', false, true),
        true,
        `Slim Tauri build must copy ${tr.id}.mp3`
      );
    }
  } finally {
    setAssetRoot(prevRoot);
  }
});
