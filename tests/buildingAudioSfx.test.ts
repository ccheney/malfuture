import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AudioEngine, SFX_MANIFEST } from '../src/engine/audio.js';
import { WAVE2_SFX_MANIFEST, playWave2SynthFallback } from '../src/engine/wave2Audio.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { shouldPlaySimStrategyAudio } from '../src/game/visibilityHelpers.js';
import { placeNearSpawn } from './helpers.js';
import { overrideGlobals } from './uiBatchHelpers.js';

const BUILDING_SFX_KEYS = [
  'facility_upgrade_complete',
  'factory_bay_rollout',
  'refinery_cracker_pulse',
  'smelter_arc_pour',
  'launchpad_payload_lock',
] as const;

function createMockWebAudioContext() {
  const mkParam = (val = 0) => ({
    value: val,
    cancelScheduledValues() {},
    setTargetAtTime() {},
    setValueAtTime(v: number) {
      this.value = v;
    },
    linearRampToValueAtTime(v: number) {
      this.value = v;
    },
    exponentialRampToValueAtTime(v: number) {
      this.value = v;
    },
  });
  const mkNode = () => ({
    connect(dest: unknown) {
      return dest;
    },
    disconnect() {},
  });

  let oscCount = 0;
  let bufSrcCount = 0;
  const ctx = {
    state: 'running' as AudioContextState,
    sampleRate: 44100,
    currentTime: 10,
    destination: mkNode(),
    resume: () => Promise.resolve(),
    addEventListener() {},
    createGain: () => ({ ...mkNode(), gain: mkParam(1) }),
    createBiquadFilter: () => ({
      ...mkNode(),
      type: 'lowpass' as BiquadFilterType,
      frequency: mkParam(1000),
      Q: mkParam(1),
      gain: mkParam(0),
    }),
    createStereoPanner: () => ({ ...mkNode(), pan: mkParam(0) }),
    createDynamicsCompressor: () => ({
      ...mkNode(),
      threshold: mkParam(-12),
      knee: mkParam(12),
      ratio: mkParam(4),
      attack: mkParam(0.003),
      release: mkParam(0.15),
    }),
    createWaveShaper: () => ({ ...mkNode(), curve: null as Float32Array | null, oversample: 'none' as OverSampleType }),
    createConvolver: () => ({ ...mkNode(), buffer: null as unknown }),
    createAnalyser: () => ({
      ...mkNode(),
      fftSize: 256,
      frequencyBinCount: 128,
      smoothingTimeConstant: 0.7,
      getByteFrequencyData() {},
    }),
    createBuffer: (ch: number, len: number, rate: number) => {
      const channels = Array.from({ length: ch }, () => new Float32Array(len));
      return {
        numberOfChannels: ch,
        length: len,
        sampleRate: rate,
        duration: len / rate,
        getChannelData: (c: number) => channels[c],
      };
    },
    createOscillator: () => {
      oscCount++;
      return {
        ...mkNode(),
        type: 'sine' as OscillatorType,
        frequency: mkParam(440),
        onended: null as (() => void) | null,
        start() {},
        stop() {},
      };
    },
    createBufferSource: () => {
      bufSrcCount++;
      return {
        ...mkNode(),
        buffer: null as unknown,
        loop: false,
        playbackRate: mkParam(1),
        onended: null as (() => void) | null,
        start() {},
        stop() {},
      };
    },
    getOscCount: () => oscCount,
    getBufSrcCount: () => bufSrcCount,
  };
  return ctx;
}

test('WAVE2_SFX_MANIFEST and SFX_MANIFEST register all 5 building upgrade & active-work cues with procedural fallbacks', () => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const ctx = createMockWebAudioContext();
  const dest = ctx.createGain();

  for (const key of BUILDING_SFX_KEYS) {
    const entry = WAVE2_SFX_MANIFEST[key];
    assert.ok(entry, `Missing ${key} in WAVE2_SFX_MANIFEST`);
    assert.ok(SFX_MANIFEST[key], `Missing ${key} in merged SFX_MANIFEST`);
    assert.deepEqual(entry.urls, [`./assets/sfx/${key}.mp3`]);
    assert.ok(entry.gain > 0 && entry.gain <= 1, `${key} gain must be in (0, 1]`);
    assert.ok(entry.maxConcurrent >= 1, `${key} maxConcurrent must be >= 1`);

    const absMp3 = path.join(repoRoot, 'assets', 'sfx', `${key}.mp3`);
    assert.ok(fs.existsSync(absMp3), `Missing MP3 asset on disk: ${absMp3}`);
    const sz = fs.statSync(absMp3).size;
    assert.ok(sz > 10_000 && sz < 120_000, `${key}.mp3 size must be 10KB..120KB (got ${sz} bytes)`);

    const oscBefore = ctx.getOscCount();
    const bufBefore = ctx.getBufSrcCount();
    const meta = { durationSec: 0, stopFn: () => {} };
    const ok = playWave2SynthFallback(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, key, 0.7, {
      outMeta: meta,
    });
    assert.equal(ok, true, `playWave2SynthFallback must synthesize ${key}`);
    assert.ok(
      ctx.getOscCount() > oscBefore || ctx.getBufSrcCount() > bufBefore,
      `${key} synth fallback must schedule audio sources`
    );
    assert.ok(meta.durationSec > 0.1, `${key} synth fallback must report positive duration`);
  }
});

test('Every faction has an audible logistics lock and common flight shutdown', () => {
  const ctx = createMockWebAudioContext();
  const dest = ctx.createGain();
  for (const key of [
    'logistics_lock_ironbloom',
    'logistics_lock_glassbone',
    'logistics_lock_chitin',
    'logistics_lock_aurelia',
    'logistics_lock_rustborn',
    'logistics_down',
  ]) {
    const before = ctx.getOscCount();
    assert.ok(playWave2SynthFallback(ctx as unknown as BaseAudioContext, dest as unknown as AudioNode, key));
    assert.ok(ctx.getOscCount() > before);
  }
});

test('AudioEngine spatial culling, cooldown rate-limiting, and synth dispatch for building cues', () => {
  const ctx = createMockWebAudioContext();
  const MockAudioCtx = function () {
    return ctx;
  } as unknown as typeof AudioContext;
  const restore = overrideGlobals({
    window: { AudioContext: MockAudioCtx },
    fetch: undefined,
  });
  try {
    const audio = new AudioEngine();
    assert.equal(audio.unlock(), true);
    audio.setListener(40, 40, 36, 0);

    // Local-only active work & rollout cues are silent far away and audible near listener
    assert.equal(audio.playExpansionSfx('refinery_cracker_pulse', { wx: 200, wz: 200 }), false);
    assert.equal(audio.playExpansionSfx('smelter_arc_pour', { wx: 200, wz: 200 }), false);
    assert.equal(audio.playExpansionSfx('factory_bay_rollout', { wx: 200, wz: 200 }), false);

    assert.equal(audio.playExpansionSfx('refinery_cracker_pulse', { wx: 42, wz: 40 }), true);
    // Rate-limited anti-spam cooldown prevents rapid re-firing of active-work cues
    ctx.currentTime += 1.0;
    assert.equal(audio.playExpansionSfx('refinery_cracker_pulse', { wx: 42, wz: 40 }), false);
    ctx.currentTime += 3.0;
    assert.equal(audio.playExpansionSfx('refinery_cracker_pulse', { wx: 42, wz: 40 }), true);

    assert.equal(audio.playExpansionSfx('smelter_arc_pour', { wx: 44, wz: 40 }), true);
    ctx.currentTime += 1.0;
    assert.equal(audio.playExpansionSfx('smelter_arc_pour', { wx: 44, wz: 40 }), false);

    assert.equal(audio.playExpansionSfx('factory_bay_rollout', { wx: 45, wz: 40 }), true);

    // Milestone completions remain audible even further away (preserved strategic cues)
    assert.equal(audio.playWave2Sfx('facility_upgrade_complete', { wx: 200, wz: 200 }), true);
    assert.equal(audio.playWave2Sfx('launchpad_payload_lock', { wx: 200, wz: 200 }), true);
  } finally {
    restore();
  }
});

test('FoW & observer gating via shouldPlaySimStrategyAudio blocks fogged enemy building cues and allows visible/own/observer', () => {
  for (const cue of BUILDING_SFX_KEYS) {
    // Own building always allowed even if fog probe returns false
    assert.equal(
      shouldPlaySimStrategyAudio(cue, {
        evTeam: 0,
        localTeam: 0,
        ignoreFog: false,
        wx: 50,
        wz: 50,
        isPosVisible: () => false,
      }),
      true,
      `Own team ${cue} must play`
    );
    // Enemy building in fog must NEVER leak audio
    assert.equal(
      shouldPlaySimStrategyAudio(cue, {
        evTeam: 1,
        localTeam: 0,
        ignoreFog: false,
        wx: 180,
        wz: 180,
        isPosVisible: () => false,
      }),
      false,
      `Fogged enemy ${cue} must stay silent`
    );
    // Enemy building in active vision plays
    assert.equal(
      shouldPlaySimStrategyAudio(cue, {
        evTeam: 1,
        localTeam: 0,
        ignoreFog: false,
        wx: 180,
        wz: 180,
        isPosVisible: () => true,
      }),
      true,
      `Visible enemy ${cue} must play`
    );
    // Observer (ignoreFog or localTeam < 0) always hears it
    assert.equal(
      shouldPlaySimStrategyAudio(cue, {
        evTeam: 1,
        localTeam: -1,
        ignoreFog: false,
        wx: 180,
        wz: 180,
        isPosVisible: () => false,
      }),
      true,
      `Observer ${cue} must play`
    );
  }
});

test('Simulation emits facility_upgrade_complete, launchpad_payload_lock, factory_bay_rollout, and rate-limited refinery/smelter cues', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 77, enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected team 0 yard');

  // Fund team 0 generously and bring prereqs online
  sim.teams[0].credits = 30000;
  sim.teams[0].alloy = 30000;
  const pwr1 = placeNearSpawn(sim, 0, 'power');
  const pwr2 = placeNearSpawn(sim, 0, 'power');
  const ref = placeNearSpawn(sim, 0, 'refinery');
  const ext = placeNearSpawn(sim, 0, 'extractor');
  const factory = placeNearSpawn(sim, 0, 'factory');
  const droidbay = placeNearSpawn(sim, 0, 'droidbay');
  const radar = placeNearSpawn(sim, 0, 'radar');
  const pad = placeNearSpawn(sim, 0, 'launchpad');
  assert.ok(pwr1 && pwr2 && ref && ext && factory && droidbay && radar && pad, 'Expected base buildings placed');
  sim.recalculateEconomy();

  // 1. Yard and Facility tier upgrade completions emit facility_upgrade_complete
  sim.drainAudioEvents();
  assert.equal(sim.upgradeYard(0, yard.id), true);
  yard.upgradeProgress = 0.999;
  sim.step(SIM_DT);
  const yardUpgCue = sim.drainAudioEvents().find((e) => e.kind === 'facility_upgrade_complete');
  assert.ok(yardUpgCue, 'Yard tier upgrade completion must emit facility_upgrade_complete');
  assert.equal(yardUpgCue.team, 0);
  assert.equal(yardUpgCue.buildingType, 'yard');
  assert.equal(yardUpgCue.yardTier, 2);

  assert.equal(sim.upgradeFacility(0, ref.id), true);
  ref.upgradeProgress = 0.999;
  sim.step(SIM_DT);
  const refUpgCue = sim.drainAudioEvents().find((e) => e.kind === 'facility_upgrade_complete');
  assert.ok(refUpgCue, 'Refinery tier upgrade completion must emit facility_upgrade_complete');
  assert.equal(refUpgCue.buildingType, 'refinery');
  assert.equal(refUpgCue.yardTier, 2);

  // 2. Launchpad building_sat -> ready_to_launch emits launchpad_payload_lock
  pad.rocketStage = 'building_sat';
  pad.rocketDuration = 1.0;
  pad.rocketTimer = 0.99;
  pad.rocketProgress = 0.99;
  sim.drainAudioEvents();
  sim.step(SIM_DT);
  assert.equal(pad.rocketStage, 'ready_to_launch');
  const padCue = sim.drainAudioEvents().find((e) => e.kind === 'launchpad_payload_lock');
  assert.ok(padCue, 'Launchpad building_sat -> ready_to_launch must emit launchpad_payload_lock');
  assert.equal(padCue.team, 0);

  // 3. Factory and Droid Bay unit completions emit factory_bay_rollout
  sim.drainAudioEvents();
  sim.teams[0].queues.vehicle.push({ type: 'tank', progress: 999, buildTime: 10 });
  sim.step(SIM_DT);
  const factoryRollout = sim.drainAudioEvents().find((e) => e.kind === 'factory_bay_rollout');
  assert.ok(factoryRollout, 'Factory unit rollout must emit factory_bay_rollout');
  assert.equal(factoryRollout.team, 0);

  // Advance past rollout cooldown and test Droid Bay rollout
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  sim.drainAudioEvents();
  sim.teams[0].queues.droid.push({ type: 'droid', progress: 999, buildTime: 5 });
  sim.step(SIM_DT);
  const droidRollout = sim.drainAudioEvents().find((e) => e.kind === 'factory_bay_rollout');
  assert.ok(droidRollout, 'Droid Bay unit rollout must emit factory_bay_rollout');
  assert.equal(droidRollout.team, 0);

  // 4. Active upgraded Refinery (T2) and active Scrap Smelter (extractor) emit rate-limited cues without spam
  let crackerCount = 0;
  let smelterCount = 0;
  sim.drainAudioEvents();
  for (let i = 0; i < 240; i++) {
    sim.teams[0].rawVtx = 5000;
    sim.teams[0].rawScrap = 5000;
    sim.teams[0].credits = 0;
    sim.teams[0].alloy = 0;
    sim.step(SIM_DT);
    for (const ev of sim.drainAudioEvents()) {
      if (ev.kind === 'refinery_cracker_pulse') crackerCount++;
      if (ev.kind === 'smelter_arc_pour') smelterCount++;
    }
  }
  assert.ok(
    crackerCount >= 1 && crackerCount <= 3,
    `Expected 1..3 refinery_cracker_pulse over 12s, got ${crackerCount}`
  );
  assert.ok(smelterCount >= 1 && smelterCount <= 3, `Expected 1..3 smelter_arc_pour over 12s, got ${smelterCount}`);

  // Powered-off refinery/extractor must emit zero active-work cues
  ref.poweredOff = true;
  ext.poweredOff = true;
  let idleCount = 0;
  for (let i = 0; i < 200; i++) {
    sim.step(SIM_DT);
    for (const ev of sim.drainAudioEvents()) {
      if (ev.kind === 'refinery_cracker_pulse' || ev.kind === 'smelter_arc_pour') idleCount++;
    }
  }
  assert.equal(idleCount, 0, 'Powered-off refinery/extractor must not emit active-work cues');
});
