import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AudioEngine,
  VOICE_CUES,
  VOICE_CATEGORY_COOLDOWNS,
  shouldVoiceAnnounceEvent,
  computeSpatialParams,
} from '../src/engine/audio.js';
import {
  AmbienceAudioEngine,
  SOUND_BED_URLS,
  AMBIENCE_ONESHOT_URLS,
  AMBIENCE_ONESHOT_GAIN_TRIM,
  AMBIENCE_ONESHOT_IDS,
  WEATHER_RAIN_AIR_FREQ,
  resolveSoundBedKind,
  resolveThemeAmbienceBed,
  resolveOneShotForBed,
  AMBIENCE_LOOP_CROSSFADE_SEC,
  selectAmbienceSlotAssignments,
} from '../src/engine/ambienceAudio.js';
import { mp3DurationSeconds } from './helpers.js';
import { MusicEngine } from '../src/engine/music.js';
import { VoiceCommander, parseVoiceCommand, SPEECH_BIASING_PHRASES } from '../src/game/voiceCommander.js';
import { HoloCommsController, FACTION_HOLO_PROFILES, getTransmissionMetaForCue } from '../src/ui/holoComms.js';
import { EXPANSION_SFX_MANIFEST, playExpansionSynthFallback } from '../src/engine/expansionAudio.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { FACTION_LORE, PLAYABLE_FACTIONS } from '../src/game/factionLore.js';

function createMockAudioParam(initial = 0) {
  return {
    value: initial,
    lastTarget: null,
    lastTau: null,
    cancelScheduledValues() {},
    setTargetAtTime(target, _t, tau) {
      this.value = target;
      this.lastTarget = target;
      this.lastTau = tau;
    },
    setValueAtTime(val) {
      this.value = val;
    },
    linearRampToValueAtTime(val) {
      this.value = val;
    },
    exponentialRampToValueAtTime(val) {
      this.value = val;
    },
  };
}

function createMockNode(extra = {}) {
  return {
    connect() {
      return this;
    },
    disconnect() {},
    ...extra,
  };
}

function createMockAudioContextClass({ rejectHardwareHint = false, playbackStats = null } = {}) {
  const calls = [];
  class MockAudioContext {
    constructor(opts) {
      calls.push(opts);
      if (rejectHardwareHint && opts && opts.renderSizeHint === 'hardware') {
        throw new TypeError('renderSizeHint hardware unsupported');
      }
      this.state = 'running';
      this.sampleRate = 48000;
      this.currentTime = 1.0;
      this.baseLatency = 0.005;
      this.outputLatency = 0.012;
      this.renderQuantumSize = opts?.renderSizeHint === 'hardware' ? 256 : 128;
      this.destination = createMockNode();
      if (playbackStats) {
        this.playbackStats = playbackStats;
      }
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      return createMockNode({ gain: createMockAudioParam(1) });
    }
    createAnalyser() {
      return createMockNode({
        fftSize: 256,
        smoothingTimeConstant: 0.7,
        frequencyBinCount: 128,
        getByteFrequencyData(arr) {
          arr.fill(64);
        },
      });
    }
    createBiquadFilter() {
      return createMockNode({
        type: 'lowpass',
        frequency: createMockAudioParam(1000),
        Q: createMockAudioParam(0.7),
        gain: createMockAudioParam(0),
      });
    }
    createDynamicsCompressor() {
      return createMockNode({
        threshold: createMockAudioParam(-12),
        knee: createMockAudioParam(15),
        ratio: createMockAudioParam(4),
        attack: createMockAudioParam(0.003),
        release: createMockAudioParam(0.1),
      });
    }
    createWaveShaper() {
      return createMockNode({ curve: null, oversample: 'none' });
    }
    createConvolver() {
      return createMockNode({ buffer: null });
    }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData(ch) {
          return data[ch];
        },
      };
    }
    createBufferSource() {
      return createMockNode({
        buffer: null,
        loop: false,
        playbackRate: createMockAudioParam(1),
        start() {},
        stop() {},
      });
    }
    createStereoPanner() {
      return createMockNode({
        pan: createMockAudioParam(0),
      });
    }
    createOscillator() {
      return createMockNode({
        type: 'sine',
        frequency: createMockAudioParam(440),
        start() {},
        stop() {},
      });
    }
    decodeAudioData() {
      return Promise.resolve(this.createBuffer(1, 128, 48000));
    }
  }
  MockAudioContext._calls = calls;
  return MockAudioContext;
}

function createMockElement(tagName = 'div') {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const styles = new Map();
  let innerHtml = '';
  let text = '';

  const el = {
    tagName: tagName.toUpperCase(),
    hidden: false,
    dataset: {},
    width: 156,
    height: 156,
    classList: {
      add(...names) {
        for (const n of names) classes.add(n);
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
      contains(name) {
        return classes.has(name);
      },
    },
    style: {
      setProperty(k, v) {
        styles.set(k, v);
      },
      getPropertyValue(k) {
        return styles.get(k) || '';
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
      return true;
    },
    getContext() {
      return new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
              return () => ({ addColorStop() {} });
            }
            if (prop === 'createImageData') {
              return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
            }
            if (prop === 'measureText') {
              return (s) => ({ width: String(s || '').length * 8 });
            }
            return () => {};
          },
          set() {
            return true;
          },
        }
      );
    },
    _children: new Map(),
    querySelector(sel) {
      return this._children.get(sel) || null;
    },
    get innerHTML() {
      return innerHtml;
    },
    set innerHTML(val) {
      innerHtml = String(val);
      if (innerHtml.includes('holo-comms-canvas')) {
        this._children.set('.holo-comms-canvas', createMockElement('canvas'));
        this._children.set('canvas', this._children.get('.holo-comms-canvas'));
        this._children.set('.holo-comms-title', createMockElement('div'));
        this._children.set('.holo-comms-subtitle', createMockElement('div'));
        this._children.set('.holo-comms-faction', createMockElement('span'));
        this._children.set('.holo-comms-signal', createMockElement('span'));
      }
      if (innerHtml.includes('defeat-static-canvas')) {
        this._children.set('.defeat-static-canvas', createMockElement('canvas'));
        this._children.set('canvas', this._children.get('.defeat-static-canvas'));
        this._children.set('.defeat-signal-label', createMockElement('div'));
      }
    },
    get textContent() {
      return text;
    },
    set textContent(v) {
      text = String(v ?? '');
    },
  };
  return el;
}

test('AudioEngine tries renderSizeHint: "hardware" and falls back cleanly when rejected', () => {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false });

  try {
    // 1. Hardware renderSizeHint supported
    const CtorHw = createMockAudioContextClass({ rejectHardwareHint: false });
    globalThis.window = { AudioContext: CtorHw };
    const engineHw = new AudioEngine();
    assert.equal(engineHw.unlock(), true);
    const telHw = engineHw.getAudioTelemetry();
    assert.equal(telHw.renderSizeHintActive, true);
    assert.equal(telHw.renderSizeHint, 'hardware');
    assert.equal(telHw.renderQuantumSize, 256);
    assert.deepEqual(CtorHw._calls[0], { latencyHint: 'interactive', renderSizeHint: 'hardware' });

    // 2. Hardware renderSizeHint rejected -> clean fallback to { latencyHint: 'interactive' }
    const CtorFb = createMockAudioContextClass({ rejectHardwareHint: true });
    globalThis.window = { AudioContext: CtorFb };
    const engineFb = new AudioEngine();
    assert.equal(engineFb.unlock(), true);
    const telFb = engineFb.getAudioTelemetry();
    assert.equal(telFb.renderSizeHintActive, false);
    assert.equal(telFb.renderSizeHint, 'default');
    assert.equal(telFb.renderQuantumSize, 128);
    assert.equal(CtorFb._calls.length, 2);
    assert.deepEqual(CtorFb._calls[1], { latencyHint: 'interactive' });
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('AudioEngine playbackStats underrun shedding/recovery and voice ducking with MusicEngine', () => {
  const prevWindow = globalThis.window;
  const prevAudio = globalThis.Audio;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false });

  const mockStats = {
    fallbackFramesEvents: 0,
    fallbackFramesDuration: 0,
    averageLatency: 0.014,
    minimumLatency: 0.01,
    maximumLatency: 0.022,
    renderCapacity: 0.35,
  };
  const Ctor = createMockAudioContextClass({ playbackStats: mockStats });
  globalThis.window = { AudioContext: Ctor };
  globalThis.Audio = class MockHtmlAudio {
    constructor() {
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
      this.readyState = 4;
      this.duration = 180;
    }
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };

  let music = null;
  try {
    music = new MusicEngine();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const audio = new AudioEngine({ music });
    audio.unlock();
    const baseMaxVoices = audio.maxGlobalVoices;

    // Initial clean state
    let tel = audio.getAudioTelemetry();
    assert.equal(tel.playbackStatsSupported, true);
    assert.equal(tel.shedLevel, 0);
    assert.equal(tel.maxGlobalVoices, baseMaxVoices);

    // 1 underrun event -> shedLevel 1 (maxGlobalVoices <= 8)
    audio.ctx.currentTime = 4.0;
    mockStats.fallbackFramesEvents = 1;
    mockStats.fallbackFramesDuration = 0.005;
    audio.pollPlaybackStats(true);
    tel = audio.getAudioTelemetry();
    assert.equal(tel.shedLevel, 1);
    assert.ok(tel.maxGlobalVoices <= 8);

    // Burst of >= 3 events -> shedLevel 2 (maxGlobalVoices <= 6) and drops rapid shot_tracer under load
    audio.ctx.currentTime = 7.0;
    mockStats.fallbackFramesEvents = 5;
    mockStats.fallbackFramesDuration = 0.035;
    audio.pollPlaybackStats(true);
    tel = audio.getAudioTelemetry();
    assert.equal(tel.shedLevel, 2);
    assert.ok(tel.maxGlobalVoices <= 6);
    audio._totalActiveVoices = Math.max(3, audio.getEffectiveMaxGlobalVoices() - 1);
    assert.equal(
      audio._admitVoice('shot_tracer', false, audio._effectiveGain('shot_tracer')),
      null,
      'Rapid non-critical tracer must shed at level 2'
    );
    assert.ok(
      audio._admitVoice('alert', false, audio._effectiveGain('alert')),
      'Critical alert cues must remain preserved under shedding'
    );

    // After 10s glitch-free -> step down 2 -> 1, then another 10s -> 0
    audio.ctx.currentTime = 17.5;
    audio.update(0.016);
    assert.equal(audio.getAudioTelemetry().shedLevel, 1);

    audio.ctx.currentTime = 28.0;
    audio.update(0.016);
    assert.equal(audio.getAudioTelemetry().shedLevel, 0);
    assert.equal(audio.getAudioTelemetry().maxGlobalVoices, baseMaxVoices);

    // Voice ducking synchronizes sfxGain and MusicEngine.setVoiceDucking
    audio.setVoiceDucking(true, { sfxFactor: 0.708, musicFactor: 0.56, attackSec: 0.04 });
    assert.equal(audio.getAudioTelemetry().voiceDucking, true);
    assert.equal(music.getState().voiceDucking, true);
    for (let i = 0; i < 12; i++) music.update(0.05);
    assert.ok(music.getState().voiceDuckFactor < 0.65, 'Music duck factor must smooth toward ~0.56');

    audio.setVoiceDucking(false, { releaseSec: 0.25 });
    assert.equal(audio.getAudioTelemetry().voiceDucking, false);
    assert.equal(music.getState().voiceDucking, false);
    for (let i = 0; i < 30; i++) music.update(0.05);
    assert.ok(music.getState().voiceDuckFactor > 0.95, 'Music duck factor must recover toward 1.0');

    // Input PTT ducking synchronizes AudioEngine and MusicEngine cleanly
    audio.setInputDucking(true, { sfxFactor: 0.35, musicFactor: 0.28, attackSec: 0.04 });
    assert.equal(audio.getAudioTelemetry().inputDucking, true);
    assert.equal(music.getState().inputDucking, true);
    for (let i = 0; i < 12; i++) music.update(0.05);
    assert.ok(music.getState().inputDuckFactor < 0.4, 'Music input duck factor must smooth toward ~0.28');

    audio.setInputDucking(false, { releaseSec: 0.2 });
    assert.equal(audio.getAudioTelemetry().inputDucking, false);
    assert.equal(music.getState().inputDucking, false);
    for (let i = 0; i < 30; i++) music.update(0.05);
    assert.ok(music.getState().inputDuckFactor > 0.95, 'Music input duck factor must recover toward 1.0');

    // playExpansionSfx non-critical shedding (repair_weld) respects global voice cap, per-cue cap, and distance culling
    audio.samples.set('repair_weld', [audio.ctx.createBuffer(1, 128, 48000)]);
    audio.ctx.currentTime = 35.0;
    mockStats.fallbackFramesEvents = 6;
    mockStats.fallbackFramesDuration = 0.01;
    audio.pollPlaybackStats(true);
    assert.equal(audio.getAudioTelemetry().shedLevel, 1);
    audio.setListener(0, 0);
    assert.equal(
      audio.playExpansionSfx('repair_weld', { wx: 220, wz: 220 }),
      false,
      'Distant non-critical repair_weld must cull beyond maxDist under shedding'
    );
    audio.ctx.currentTime += 0.25;
    audio._totalActiveVoices = audio.getEffectiveMaxGlobalVoices();
    assert.equal(
      audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }),
      false,
      'repair_weld must respect global voice cap instead of bypassing via ignoreGlobalCap'
    );
    audio._totalActiveVoices = 0;
    audio.ctx.currentTime += 0.25;
    assert.equal(audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }), true);
    audio.ctx.currentTime += 0.25;
    assert.equal(
      audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }),
      false,
      'repair_weld maxConcurrent must clamp to 1 at shedLevel >= 1'
    );
  } finally {
    music?._clearErrorRetryTimer?.();
    globalThis.window = prevWindow;
    globalThis.Audio = prevAudio;
    globalThis.fetch = prevFetch;
  }
});

test('VoiceCommander parseVoiceCommand parses all RTS categories and wraps SpeechRecognition with processLocally', async () => {
  assert.ok(SPEECH_BIASING_PHRASES.length >= 20);

  // Offline deterministic parser coverage across every command category
  assert.equal(parseVoiceCommand('select all army')?.action, 'selectAllArmy');
  assert.equal(parseVoiceCommand('find idle harvester')?.action, 'findIdleHarvester');
  assert.equal(parseVoiceCommand('idle combat units')?.action, 'findIdleCombat');
  assert.deepEqual(parseVoiceCommand('select group three')?.params, { group: 3 });
  assert.equal(parseVoiceCommand('jump to base')?.action, 'cameraHome');
  assert.equal(parseVoiceCommand('jump to alert')?.action, 'cameraAlert');
  assert.deepEqual(parseVoiceCommand('camera bookmark 2')?.params, { slot: 2 });
  assert.equal(parseVoiceCommand('attack move')?.action, 'attackMove');
  assert.equal(parseVoiceCommand('fall back')?.action, 'retreat');
  assert.equal(parseVoiceCommand('halt')?.action, 'stop');
  assert.equal(parseVoiceCommand('pack yard')?.action, 'packOrDeploy');
  assert.equal(parseVoiceCommand('upgrade yard')?.action, 'upgradeYard');
  assert.equal(parseVoiceCommand('cancel construction')?.action, 'cancelBuild');
  assert.deepEqual(parseVoiceCommand('build power plant')?.params, { buildingType: 'power' });
  assert.deepEqual(parseVoiceCommand('train four battle tank')?.params, { unitType: 'tank', count: 4 });
  assert.deepEqual(parseVoiceCommand('recon sweep')?.params, { powerType: 'recon_sweep' });
  assert.deepEqual(parseVoiceCommand('emp pulse')?.params, { powerType: 'emp_shockwave' });
  assert.deepEqual(parseVoiceCommand('orbital strike')?.params, { powerType: 'catalyst_strike' });
  // Faction-themed voice aliases (Ironbloom, Chitin, Glassbone, Aurelia, Rustborn)
  assert.deepEqual(parseVoiceCommand('train cybertruck')?.params, { unitType: 'scout', count: 1 });
  assert.deepEqual(parseVoiceCommand('train karkinos')?.params, { unitType: 'tank', count: 1 });
  assert.deepEqual(parseVoiceCommand('build brood nexus')?.params, { buildingType: 'yard' });
  assert.deepEqual(parseVoiceCommand('fire slag hammer')?.params, { powerType: 'catalyst_strike' });
  assert.equal(parseVoiceCommand('pause game')?.action, 'pause');
  assert.equal(parseVoiceCommand('resume game')?.action, 'resume');
  assert.equal(parseVoiceCommand('next track')?.action, 'nextTrack');
  assert.equal(parseVoiceCommand('toggle music')?.action, 'toggleMusic');
  assert.equal(parseVoiceCommand('completely unrelated poetry'), null);

  // Mock SpeechRecognition with processLocally = true & SpeechRecognitionPhrase biasing
  const prevPhrase = globalThis.SpeechRecognitionPhrase;
  let lastInstance = null;

  class MockPhrase {
    constructor(phrase, boost) {
      this.phrase = phrase;
      this.boost = boost;
    }
  }
  class MockSpeechRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.processLocally = false;
      this.phrases = [];
      this.started = false;
      lastInstance = this;
    }
    static async available({ processLocally }) {
      return processLocally ? 'available' : 'downloadable';
    }
    static async install() {
      return true;
    }
    start() {
      this.started = true;
      this.onstart?.();
    }
    stop() {
      this.started = false;
      this.onend?.();
    }
  }
  MockSpeechRecognition.prototype.processLocally = false;
  globalThis.SpeechRecognitionPhrase = MockPhrase;

  try {
    const received = [];
    const interim = [];
    const errors = [];
    const inputDuckCalls = [];
    const vc = new VoiceCommander({
      enabled: true,
      lang: 'en-US',
      processLocally: true,
      SpeechRecognitionCtor: MockSpeechRecognition,
      audio: {
        setInputDucking(active) {
          inputDuckCalls.push(Boolean(active));
        },
      },
      onCommand: (cmd, meta) => received.push({ cmd, meta }),
      onInterim: (txt) => interim.push(txt),
      onError: (err) => errors.push(err),
    });

    const avail = await vc.checkAvailability('en-US');
    assert.equal(avail.supported, true);
    assert.equal(avail.localAvailable, true);
    assert.equal(avail.status, 'available');

    const instRes = await vc.installLanguagePack('en-US');
    assert.equal(instRes.ok, true);

    assert.equal(vc.setPushToTalk(true), true);
    assert.equal(vc.isListening(), true);
    assert.deepEqual(inputDuckCalls, [true]);
    assert.ok(lastInstance, 'MockSpeechRecognition instance created');
    assert.equal(lastInstance.processLocally, true, 'Must enforce processLocally = true');
    assert.equal(lastInstance.phrases.length, SPEECH_BIASING_PHRASES.length);
    assert.equal(vc.getState().localActive, true);

    // Emit interim and final transcript
    lastInstance.onresult({
      resultIndex: 0,
      results: [Object.assign([{ transcript: 'build', confidence: 0.6 }], { isFinal: false })],
    });
    assert.deepEqual(interim, ['build']);

    lastInstance.onresult({
      resultIndex: 0,
      results: [Object.assign([{ transcript: 'commander train two tank', confidence: 0.94 }], { isFinal: true })],
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].cmd.action, 'train');
    assert.deepEqual(received[0].cmd.params, { unitType: 'tank', count: 2 });

    // Permission denial maps cleanly to 'permission-denied'
    lastInstance.onerror({ error: 'not-allowed', message: 'Mic denied' });
    assert.equal(vc.getState().status, 'permission-denied');
    assert.equal(errors[0].code, 'not-allowed');

    vc.setPushToTalk(false);
    assert.equal(vc.isListening(), false);
    assert.deepEqual(inputDuckCalls, [true, false]);
    vc.destroy();
  } finally {
    globalThis.SpeechRecognitionPhrase = prevPhrase;
  }
});

const VOICE_MASTER_PARSE = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'voiceMasterParse.json'), 'utf8')
);

function voiceResult(phrase) {
  const r = parseVoiceCommand(phrase);
  return r ? { action: r.action, params: r.params } : null;
}

test('Voice Commander: generic aliases (bare and after build / train / fire) and lore names in plain speech parse as recorded on master (#125)', () => {
  const phrases = Object.keys(VOICE_MASTER_PARSE);
  assert.ok(phrases.length > 2000, 'the recorded list covers the generic alias tables and every lore name / short');
  const drift = [];
  for (const phrase of phrases) {
    const got = voiceResult(phrase);
    if (JSON.stringify(got) !== JSON.stringify(VOICE_MASTER_PARSE[phrase])) {
      drift.push(`${phrase}: ${JSON.stringify(got)} (master ${JSON.stringify(VOICE_MASTER_PARSE[phrase])})`);
    }
  }
  assert.deepEqual(drift, []);
});

test('Voice Commander: ordinary speech with lore words does not trigger a command (#125)', () => {
  // Results recorded on master; the faction lore aliases must not change them.
  const cases = [
    ['harvest the vitrix', null],
    ['defend the vitrix', null],
    ['vitrix refinery', { action: 'build', params: { buildingType: 'refinery' } }],
    ['orbital cannon', { action: 'build', params: { buildingType: 'superweapon' } }],
    ['scout the orbital wreck', { action: 'train', params: { unitType: 'scout', count: 1 } }],
    ['go to optical', null],
    ['select executive', null],
    ['executive charter-rig', null],
    ['attack hostile', null],
    ['select chitin units', null],
    ['select all armored units', null],
    ['go to the convoy', null],
    ['move to vector', null],
    ['attack the obsidian tower', null],
    // "Nomad Land-Train" must not supply its own train verb.
    ['attack the land train', null],
    ['select the land train', null],
    ['obelisk', { action: 'build', params: { buildingType: 'obelisk' } }],
    ['build obelisk', { action: 'build', params: { buildingType: 'obelisk' } }],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(voiceResult(phrase), expected, phrase);
  }
  // With a train verb the full lore name is a train order (Aurelia's MCV), as the sweep below requires.
  assert.deepEqual(voiceResult('train executive charter-rig'), {
    action: 'train',
    params: { unitType: 'mcv', count: 1 },
  });
  assert.deepEqual(voiceResult('train k-9 striker'), { action: 'train', params: { unitType: 'droid', count: 1 } });
  assert.deepEqual(voiceResult('train three six-cell hive-truck'), {
    action: 'train',
    params: { unitType: 'swarmer', count: 3 },
  });
  assert.deepEqual(voiceResult('build sovereign spire'), { action: 'build', params: { buildingType: 'wonder' } });
  assert.deepEqual(voiceResult('build spire'), { action: 'build', params: { buildingType: 'wonder' } });
});

// Card shorts that a generic alias also uses, with what they resolve to: the generic alias keeps its
// master meaning (`obelisk` is the obelisk building; `catalyst` and `orbital` sit inside the generic
// power phrases, so "build catalyst" stays no command, as on master).
const VOICE_SHARED_SHORTS = {
  buildings: {
    'glassbone:wonder:OBELISK': 'obelisk',
    'chitin:superweapon:CATALYST': null,
    'aurelia:superweapon:ORBITAL': null,
  },
  units: {},
  powers: {},
};

test('Voice Commander: build / train / fire with every faction lore name and card short resolves to that id (#125)', () => {
  const verbs = { buildings: 'build', units: 'train', powers: 'fire' };
  const keyOf = { buildings: 'buildingType', units: 'unitType', powers: 'powerType' };
  const misses = [];
  for (const fid of PLAYABLE_FACTIONS) {
    for (const cat of ['buildings', 'units', 'powers']) {
      for (const [id, entry] of Object.entries(FACTION_LORE[fid][cat])) {
        for (const [kind, text] of [
          ['name', entry.name],
          ['short', entry.short],
        ]) {
          const sharedKey = `${fid}:${id}:${text}`;
          const expected =
            kind === 'short' && sharedKey in VOICE_SHARED_SHORTS[cat] ? VOICE_SHARED_SHORTS[cat][sharedKey] : id;
          const r = parseVoiceCommand(`${verbs[cat]} ${text}`);
          const got = r?.params?.[keyOf[cat]] ?? null;
          if (got !== expected || (cat === 'units' && r?.params?.count !== 1)) {
            misses.push(`${fid} ${cat} ${id} ${kind} "${text}" -> ${JSON.stringify(r?.params ?? null)}`);
          }
        }
      }
    }
  }
  assert.deepEqual(misses, []);
});

test('All 30 new ElevenLabs v4 MP3s + 10 victory/defeat signoff MP3s exist on disk and are > 10 KB each', () => {
  const newCues = [
    'voice_online',
    'voice_cmd_ack',
    'voice_cmd_denied',
    'yard_under_attack',
    'yard_critical',
    'yard_lost',
  ];
  const signoffCues = ['victory_signoff', 'defeat_signoff'];
  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  for (const cue of [...newCues, ...signoffCues]) {
    assert.ok(VOICE_CUES.includes(cue), `VOICE_CUES must include ${cue}`);
  }

  let verified = 0;
  for (const faction of factions) {
    for (const cue of newCues) {
      const rel = `assets/sfx/voices/${faction}/${cue}.mp3`;
      const abs = path.join(rootDir, rel);
      assert.ok(fs.existsSync(abs), `Missing ElevenLabs MP3: ${rel}`);
      const size = fs.statSync(abs).size;
      assert.ok(size > 10_000, `Expected ${rel} > 10 KB, got ${size} bytes`);
      verified++;
    }
  }
  assert.equal(verified, 30);

  let verifiedSignoffs = 0;
  for (const faction of factions) {
    for (const cue of signoffCues) {
      const rel = `assets/sfx/voices/${faction}/${cue}.mp3`;
      const abs = path.join(rootDir, rel);
      assert.ok(fs.existsSync(abs), `Missing signoff MP3: ${rel}`);
      const size = fs.statSync(abs).size;
      assert.ok(size > 10_000, `Expected ${rel} > 10 KB, got ${size} bytes`);
      verifiedSignoffs++;
    }
  }
  assert.equal(verifiedSignoffs, 10);
});

test('HoloCommsController handles 5 faction transmissions, Yard damage glitch states, double-RAF guard, and signal-loss defeat timing/skip/reset', async () => {
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  const docListeners = new Map();
  const rootEl = createMockElement('div');
  const overlayEl = createMockElement('div');
  let rafSeq = 0;
  const scheduledRafs = new Map();
  const canceledRafs = [];

  globalThis.requestAnimationFrame = (fn) => {
    const id = ++rafSeq;
    scheduledRafs.set(id, fn);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    canceledRafs.push(id);
    scheduledRafs.delete(id);
  };

  const mockDoc = {
    getElementById(id) {
      if (id === 'holo-comms-panel') return rootEl;
      if (id === 'defeat-signal-loss-overlay') return overlayEl;
      return null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
  };
  globalThis.document = mockDoc;

  const audioCalls = { staticBurst: 0, fadeOut: 0, resetMix: 0 };
  const mockAudio = {
    getVoiceAnalyser: () => null,
    getVoiceLevel: () => 0.4,
    playStaticBurst: () => {
      audioCalls.staticBurst++;
      return true;
    },
    fadeOutForDefeat: () => {
      audioCalls.fadeOut++;
    },
    resetMixAfterDefeat: () => {
      audioCalls.resetMix++;
    },
  };

  try {
    const holo = new HoloCommsController({ rootEl, overlayEl, audio: mockAudio, defaultFaction: 'ironbloom' });
    assert.equal(Object.keys(FACTION_HOLO_PROFILES).length, 5);
    assert.equal(getTransmissionMetaForCue('yard_critical').severity, 'critical');
    assert.equal(getTransmissionMetaForCue('yard_under_attack', 'chitin').title, 'BROOD NEXUS WOUNDED');
    assert.equal(getTransmissionMetaForCue('low_power', 'rustborn').title, 'DYNAMOS CHOKING');
    assert.equal(getTransmissionMetaForCue('relic_picked_up', 'chitin').subtitle, 'Escort carrier to Brood Nexus.');
    assert.equal(
      getTransmissionMetaForCue('relic_picked_up', 'aurelia').subtitle,
      'Escort carrier to Directorate Citadel.'
    );
    assert.equal(getTransmissionMetaForCue('relic_picked_up').subtitle, 'Escort carrier to Construction Yard.');

    for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
      holo.showTransmission({ faction: fac, cue: 'voice_online', durationMs: 1200 });
      assert.equal(rootEl.dataset.faction, fac);
      assert.equal(rootEl.classList.contains('is-active'), true);
      assert.equal(holo.getState().faction, fac);
    }

    // Yard damage glitch state escalation
    holo.notifyYardDamage(0.8);
    assert.equal(holo.getState().glitchLevel, 1);
    // The yard-damage transmission names the faction's yard (last faction shown: rustborn) (#125).
    assert.equal(holo.subtitle, 'Convoy Rig-Citadel under attack.');
    assert.equal(rootEl.classList.contains('is-glitch-light'), true);
    assert.equal(rootEl.dataset.signal, 'interference');

    holo.notifyYardDamage(0.45);
    assert.equal(holo.getState().glitchLevel, 2);
    assert.equal(holo.title, 'RIG-HUB TAKING HEAVY FIRE');
    assert.equal(rootEl.classList.contains('is-glitch-heavy'), true);
    assert.equal(rootEl.dataset.signal, 'degraded');

    holo.notifyYardDamage(0.2);
    assert.equal(holo.getState().glitchLevel, 3);
    assert.equal(holo.title, 'RIG-HUB FALLING APART');
    assert.equal(holo.subtitle, 'ALL CREWS BACK TO CAMP // DEFEND HQ!');
    assert.equal(rootEl.classList.contains('is-critical'), true);
    assert.equal(rootEl.dataset.signal, 'critical');

    holo.clearYardDamage();
    assert.equal(holo.getState().glitchLevel, 0);
    assert.equal(rootEl.classList.contains('is-critical'), false);

    // Double-RAF guard: renderFrame() cancels any pending internal RAF and prevents competing _startLoop() RAFs
    const drawCallsBefore = holo._phase;
    holo.renderFrame(0.016);
    assert.ok(holo._phase > drawCallsBefore, 'renderFrame draws when active and visible');
    const rafsBeforeShow = scheduledRafs.size;
    holo.showTransmission({ faction: 'ironbloom', cue: 'unit_ready', durationMs: 800 });
    assert.equal(
      scheduledRafs.size,
      rafsBeforeShow,
      'Internal _startLoop must not spawn a second RAF after renderFrame()'
    );
    holo.setExternalLoop(true);
    rootEl.hidden = true;
    const phaseWhileHidden = holo._phase;
    holo.renderFrame(0.05);
    assert.equal(holo._phase, phaseWhileHidden, 'renderFrame must skip drawing when rootEl.hidden is true');
    rootEl.hidden = false;

    // Signal-loss defeat sequence: is-signal-cut is false at t = 0 and true after t >= tCut
    let completedCount = 0;
    holo.playSignalLossDefeat({
      faction: 'aurelia',
      overlayEl,
      durationMs: 400,
      onComplete: () => {
        completedCount++;
      },
    });
    assert.equal(holo.getState().defeatActive, true);
    assert.equal(overlayEl.classList.contains('is-active'), true);
    assert.equal(overlayEl.classList.contains('is-signal-loss'), true);
    assert.equal(rootEl.classList.contains('is-signal-cut'), false, 'is-signal-cut must NOT be added at t = 0');
    assert.ok(audioCalls.staticBurst >= 1);
    assert.equal(audioCalls.fadeOut, 1);

    // Wait past tCut (0.38 * 400ms = 152ms) and verify signal cut engages
    await new Promise((r) => setTimeout(r, 185));
    assert.equal(rootEl.classList.contains('is-signal-cut'), true, 'is-signal-cut must engage at t >= tCut');
    assert.equal(rootEl.dataset.signal, 'lost');

    holo.skipSignalLossDefeat();
    assert.equal(completedCount, 1);
    assert.equal(holo.getState().defeatActive, false);
    assert.equal(overlayEl.classList.contains('is-fading-black'), true);

    holo.resetDefeatOverlay();
    assert.equal(overlayEl.hidden, true);
    assert.equal(overlayEl.classList.contains('is-active'), false);
    assert.equal(overlayEl.classList.contains('is-signal-loss'), false);
    assert.equal(rootEl.classList.contains('is-signal-cut'), false);
    assert.equal(audioCalls.resetMix, 1);

    // Also verify renderFrame skips drawing when inactive
    const phaseAfterReset = holo._phase;
    holo.renderFrame(0.05);
    assert.equal(holo._phase, phaseAfterReset, 'renderFrame must skip drawing when inactive and not in defeat');

    holo.destroy();
  } finally {
    globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
    if (prevCancelRaf === undefined) delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('Orbital Dreadnought cataclysm synth cues render multi-stage Web Audio graphs', () => {
  const MockCtx = createMockAudioContextClass();
  const ctx = new MockCtx();
  for (const cue of ['orbital_reentry', 'orbital_impact', 'orbital_aftershock']) {
    assert.equal(
      playExpansionSynthFallback(ctx, ctx.destination, cue, 1.0),
      true,
      `Expected playExpansionSynthFallback to synthesize ${cue}`
    );
  }
});

test('Share links: audio and music URLs resolve against the boot root after the address becomes /r/<id> (#123)', async () => {
  const { setAssetRoot, resolveAssetUrl } = await import('../src/engine/assetUrl.js');
  // A plain relative URL, read after the rewrite, lands under /r/ and 404s.
  assert.equal(
    new URL('./assets/music/x.mp3', 'https://malfuture.com/r/abc123').href,
    'https://malfuture.com/r/assets/music/x.mp3'
  );
  setAssetRoot('https://malfuture.com/?replay=abc123');
  const prevFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    return { ok: false, arrayBuffer: async () => null };
  };
  try {
    assert.equal(resolveAssetUrl('./assets/sfx/a.mp3'), 'https://malfuture.com/assets/sfx/a.mp3');
    assert.equal(resolveAssetUrl('/api/replays'), '/api/replays', 'only ./ URLs are rewritten');
    const engine = new AudioEngine();
    engine.ctx = { decodeAudioData: async () => null };
    await engine._fetchDecodeVoice('aurelia', 'victory_signoff');
    assert.deepEqual(fetched, [
      'https://malfuture.com/assets/sfx/voices/aurelia/victory_signoff.mp3',
      'https://malfuture.com/assets/sfx/voices/glassbone/victory_signoff.mp3',
    ]);
    for (const f of fetched) assert.ok(!f.includes('/r/'));
    const src = ['audio.ts', 'music.ts', 'ambienceAudio.ts']
      .map((f) => fs.readFileSync(path.resolve('src/engine', f), 'utf8'))
      .join('\n');
    assert.doesNotMatch(src, /fetch\(url\)|\.src = (track|spec)\.url/, 'every audio load goes through resolveAssetUrl');
  } finally {
    globalThis.fetch = prevFetch;
    setAssetRoot(null);
  }
});

test('AmbienceAudioEngine enforces 4..6 looping slot budget, prioritizes nearest on-screen emitters, and stays outside AudioEngine 12-voice cap', () => {
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 });

  try {
    // Clamp slot cap strictly inside 4..6
    const clampedLow = new AmbienceAudioEngine({ maxSlots: 2 });
    const clampedHigh = new AmbienceAudioEngine({ maxSlots: 12 });
    assert.equal(clampedLow.maxSlots, 4);
    assert.equal(clampedHigh.maxSlots, 6);

    const audio = new AudioEngine();
    audio.unlock();
    const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
    assert.equal(ambience.unlock(audio.ctx), true);

    // Camera frustum covers [70..124] x [70..124]; put 2 off-screen emitters behind frustum
    // and 5 on-screen emitters inside frustum at increasing distances.
    const camera = {
      targetX: 96,
      targetZ: 96,
      height: 48,
      yaw: 0,
      getFrustumGroundQuad: () => [
        [70, 70],
        [124, 70],
        [124, 124],
        [70, 124],
      ],
    };

    const map = {
      seed: 4242,
      mapTheme: { ambience: 'wind_dust' },
      ambientEmitters: [
        // Off-screen (outside frustum)
        { x: 52, z: 52, kind: 'flare', intensity: 1.0, sound: 'amb_refinery_flare' },
        { x: 46, z: 96, kind: 'mist', intensity: 1.0, sound: 'amb_harbor_wash' },
        // On-screen emitters
        { x: 98, z: 96, kind: 'steam', intensity: 0.9, sound: 'amb_tank_farm' }, // ~2m -> pipeline
        { x: 105, z: 96, kind: 'vent', intensity: 0.9, sound: 'amb_geo_flare' }, // ~9m -> geothermal
        { x: 112, z: 96, kind: 'hologram', intensity: 0.9, sound: 'amb_neon_buzz' }, // ~16m -> neon_crowd
        { x: 118, z: 96, kind: 'flare', intensity: 0.9, sound: 'amb_flare_roar' }, // ~22m -> flare
        { x: 122, z: 120, kind: 'mist', intensity: 0.9, sound: 'amb_relic_hum' }, // ~35m -> transformer
      ],
      urbanDistricts: [{ id: 'd0', kind: 'commercial', cx: 110, cz: 110, radius: 18 }],
    };

    ambience.update(0.05, { sim: { weather: { enabled: true, type: 'clear' } }, map, camera });

    assert.ok(ambience.getActiveLoopCount() <= 5, 'Must never exceed maxSlots (5)');
    assert.ok(ambience.getActiveLoopCount() >= 4, 'Should populate active beds + fallback within 4..6 budget');

    const slots = ambience.getSlotStates();
    const activeBeds = slots.filter((s) => s.active).map((s) => s.bedKind);
    assert.ok(activeBeds.includes('wind'), 'Default open-land wind fallback bed must remain active');
    assert.ok(activeBeds.includes('pipeline'), 'Nearest on-screen emitter (pipeline) must claim a slot');
    assert.ok(activeBeds.includes('geothermal'), 'Second nearest on-screen emitter (geothermal) must claim a slot');
    assert.ok(activeBeds.includes('neon_crowd'), 'Third nearest on-screen emitter (neon_crowd) must claim a slot');
    assert.ok(!activeBeds.includes('harbor'), 'Off-screen emitter must not displace closer on-screen emitters');

    // What reaches the audio graph: a few frames of gliding later, each active slot's gain node is
    // driven above zero, the nearest emitter louder than a farther one, and panned to its side.
    for (let i = 0; i < 20; i++) {
      ambience.update(0.05, { sim: { weather: { enabled: true, type: 'clear' } }, map, camera });
    }
    const graphSlot = (bed) => {
      const snap = ambience.getSlotStates().find((s) => s.active && s.bedKind === bed);
      assert.ok(snap, `${bed} holds a slot`);
      return ambience._slots[snap.index];
    };
    const near = graphSlot('pipeline');
    const far = graphSlot('neon_crowd');
    assert.ok(near.gainNode.gain.value > 0.01, 'the nearest bed is audible in the graph');
    assert.ok(near.gainNode.gain.value > far.gainNode.gain.value, 'a nearer emitter plays louder');
    assert.ok(far.panner.pan.value > near.panner.pan.value, 'an emitter to the right pans further right');
    for (const slot of ambience._slots) {
      if (!slot.bedKind) assert.equal(slot.gainNode.gain.value, 0, 'an idle slot stays silent');
    }

    // AudioEngine's 12-voice one-shot SFX cap must remain completely untouched
    assert.equal(audio.getAudioTelemetry().activeVoices, 0);

    // Open-land fallback check: away from all scenes, wind/theme bed still plays smoothly
    for (let i = 0; i < 12; i++) {
      ambience.update(0.1, {
        sim: { weather: { enabled: false, type: 'clear' } },
        map: { seed: 4242, mapTheme: { ambience: 'crystal_chime' }, ambientEmitters: [], sceneSites: [] },
        camera: { targetX: 20, targetZ: 20, height: 48, yaw: 0 },
      });
    }
    const openLandBeds = ambience.getSlotStates().filter((s) => s.active && s.targetGain > 0.05);
    assert.equal(openLandBeds.length, 1);
    assert.equal(openLandBeds[0].bedKind, 'wind', 'the crystal themes play the wind bed');

    // Verify all 9 beds & 3 one-shots URLs are exposed
    assert.equal(Object.keys(SOUND_BED_URLS).length, 9);
    assert.equal(Object.keys(AMBIENCE_ONESHOT_URLS).length, 3);

    ambience.destroy();
  } finally {
    globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

test('AmbienceAudioEngine spatial pan/zoom attenuation matches AudioEngine._spatialParams identically', () => {
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  globalThis.window = { AudioContext: MockCtx };
  try {
    const audio = new AudioEngine();
    // Expected values come from the pre-#90 AudioEngine._spatialParams, so the shared helper
    // cannot drift from the maths the one-shot SFX used before it was extracted.
    const cases = [
      {
        listener: { x: 96, z: 96, height: 24, yaw: 0 },
        wx: 114,
        wz: 96,
        want: { gain: 0.710249, pan: 0.76, airFreq: 11273, audible: true, dist: 18 },
      },
      {
        listener: { x: 96, z: 96, height: 72, yaw: 0 },
        wx: 72,
        wz: 110,
        want: { gain: 0.234663, pan: -0.537634, airFreq: 8723, audible: true, dist: 27.784888 },
      },
      {
        listener: { x: 50, z: 120, height: 48, yaw: Math.PI / 4 },
        wx: 85,
        wz: 92,
        want: { gain: 0.173186, pan: 0.166322, airFreq: 7300, audible: true, dist: 44.82187 },
      },
      {
        listener: { x: 100, z: 100, height: 36, yaw: -0.35 },
        wx: 100,
        wz: 170,
        want: { gain: 0.014773, pan: -0.76, airFreq: 4239, audible: false, dist: 70 },
      },
    ];

    for (const c of cases) {
      audio.setListener(c.listener.x, c.listener.z, c.listener.height, c.listener.yaw);
      const expected = audio._spatialParams(c.wx, c.wz, {
        maxDist: 78,
        minGain: 0,
        panScale: 0.76,
        heightInfluence: 1.0,
      });
      const shared = computeSpatialParams(c.listener, c.wx, c.wz, {
        maxDist: 78,
        minGain: 0,
        panScale: 0.76,
        heightInfluence: 1.0,
      });
      for (const field of ['gain', 'pan', 'dist']) {
        assert.ok(Math.abs(shared[field] - c.want[field]) < 1e-6, `${field}: ${shared[field]} vs ${c.want[field]}`);
        assert.ok(Math.abs(expected[field] - c.want[field]) < 1e-6, `AudioEngine ${field} drifted`);
      }
      assert.equal(shared.airFreq, c.want.airFreq);
      assert.equal(shared.audible, c.want.audible);

      const assignments = selectAmbienceSlotAssignments(
        {
          map: {
            mapTheme: { ambience: 'wind_dust' },
            ambientEmitters: [{ x: c.wx, z: c.wz, kind: 'flare', intensity: 1.0 }],
          },
          camera: {
            targetX: c.listener.x,
            targetZ: c.listener.z,
            height: c.listener.height,
            yaw: c.listener.yaw,
          },
        },
        5
      );
      const emCand = assignments.find((a) => a.sourceType === 'emitter');
      if (expected.audible) {
        assert.ok(emCand, 'Audible emitter must be selected');
        assert.ok(Math.abs(emCand.spatial.pan - expected.pan) < 1e-9);
        assert.ok(Math.abs(emCand.spatial.gain - expected.gain) < 1e-9);
        assert.equal(emCand.spatial.airFreq, expected.airFreq);
      }
    }
  } finally {
    globalThis.window = prevWindow;
  }
});

test('AmbienceAudioEngine crossfades smoothly with setTargetAtTime and zero sudden gain jumps on camera pan', () => {
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 });

  try {
    const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
    ambience.unlock();

    const map = {
      seed: 99,
      mapTheme: { ambience: 'wind_dust' },
      ambientEmitters: [
        { x: 40, z: 96, kind: 'flare', intensity: 1.0, sound: 'amb_refinery_flare' },
        { x: 160, z: 96, kind: 'steam', intensity: 1.0, sound: 'amb_tank_farm' },
      ],
    };

    // Start near flare emitter and warm up for ~0.8s
    const camLeft = { targetX: 40, targetZ: 96, height: 32, yaw: 0 };
    for (let i = 0; i < 20; i++) {
      ambience.update(0.04, { map, camera: camLeft });
    }
    const flareSlotBefore = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(flareSlotBefore && flareSlotBefore.currentGain > 0.35);

    // Suddenly pan camera far right across to the pipeline emitter; verify single-frame step never jumps instantaneously
    const camRight = { targetX: 160, targetZ: 96, height: 32, yaw: 0 };
    ambience.update(0.016, { map, camera: camRight });

    const flareSlotAfterStep = ambience.getSlotStates().find((s) => s.index === flareSlotBefore.index);
    const pipelineSlotAfterStep = ambience.getSlotStates().find((s) => s.bedKind === 'pipeline');
    assert.ok(flareSlotAfterStep);
    assert.ok(
      Math.abs(flareSlotAfterStep.currentGain - flareSlotBefore.currentGain) < 0.12,
      `Fade-out gain step too large: ${flareSlotBefore.currentGain} -> ${flareSlotAfterStep.currentGain}`
    );
    assert.ok(pipelineSlotAfterStep);
    assert.ok(
      pipelineSlotAfterStep.currentGain < 0.12,
      `Fade-in gain started too high in 16ms: ${pipelineSlotAfterStep.currentGain}`
    );

    // Verify AudioParam used smooth setTargetAtTime (tau >= 0.08s) rather than abrupt jump
    const internalSlot = ambience._slots[pipelineSlotAfterStep.index];
    assert.ok(internalSlot.gainNode.gain.lastTau >= 0.15, 'Slot gain ramp must use smooth time constant');

    // Sweep 1.5s more: flare fades cleanly to idle and pipeline settles up
    for (let i = 0; i < 30; i++) {
      ambience.update(0.05, { map, camera: camRight });
    }
    const pipelineSettled = ambience.getSlotStates().find((s) => s.bedKind === 'pipeline');
    const flareSettled = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(pipelineSettled && pipelineSettled.currentGain > 0.35);
    assert.equal(flareSettled, undefined, 'Off-range flare slot should cleanly retire after fading out');

    ambience.destroy();
  } finally {
    globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

test('AmbienceAudioEngine one-shot scheduler is seed-deterministic, handles 404 MP3s gracefully, and never mutates sim', () => {
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 });

  try {
    const runWithSeed = (seed) => {
      const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
      ambience.unlock();
      const sim = Object.freeze({
        tick: 100,
        time: 5.0,
        weather: Object.freeze({ enabled: true, type: 'rain', precipIntensity: 0.7 }),
        audioEvents: Object.freeze([]),
      });
      const map = Object.freeze({
        seed,
        mapTheme: Object.freeze({ ambience: 'urban_hum' }),
        ambientEmitters: Object.freeze([
          Object.freeze({ x: 92, z: 96, kind: 'hologram', intensity: 1.0, sound: 'amb_transit_chime' }),
          Object.freeze({ x: 108, z: 96, kind: 'mist', intensity: 1.0, sound: 'amb_harbor_wash' }),
        ]),
        sceneSites: Object.freeze([]),
        urbanDistricts: Object.freeze([]),
      });
      const camera = Object.freeze({ targetX: 96, targetZ: 96, height: 42, yaw: 0 });
      const simSnapshot = JSON.stringify(sim);
      const mapSnapshot = JSON.stringify(map);

      for (let i = 0; i < 200; i++) {
        ambience.update(0.2, { sim, map, camera });
      }
      assert.equal(JSON.stringify(sim), simSnapshot, 'AmbienceAudioEngine must never mutate sim');
      assert.equal(JSON.stringify(map), mapSnapshot, 'AmbienceAudioEngine must never mutate map');

      const history = ambience.getOneShotHistory().slice();
      ambience.destroy();
      return history;
    };

    const runA1 = runWithSeed(7777);
    const runA2 = runWithSeed(7777);
    const runB = runWithSeed(8888);

    assert.ok(runA1.length >= 3, `Expected multiple seeded one-shots over 40s, got ${runA1.length}`);
    assert.deepEqual(runA1, runA2, 'Same map seed must yield identical one-shot schedule');
    assert.notDeepEqual(runA1, runB, 'Different map seeds should yield distinct one-shot schedules');
  } finally {
    globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

test('ElevenLabs ambience beds & one-shots (#91): all 9 looping beds run 20 to 30 s and the 3 one-shots are short cues', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const bedEntries = Object.entries(SOUND_BED_URLS);
  const oneShotEntries = Object.entries(AMBIENCE_ONESHOT_URLS);
  assert.equal(bedEntries.length, 9, `Expected 9 ambience bed URLs, got ${bedEntries.length}`);
  assert.equal(oneShotEntries.length, 3, `Expected 3 ambience one-shot URLs, got ${oneShotEntries.length}`);

  // Lengths read from the MPEG frames: #91 asks for 20 to 30 s beds; one-shots are short cues.
  for (const [id, url] of bedEntries) {
    const abs = path.join(rootDir, url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing ElevenLabs ambience bed MP3 for ${id}: ${url}`);
    const seconds = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(seconds >= 20 && seconds <= 30, `Bed ${url} runs ${seconds.toFixed(2)} s, expected 20 to 30 s`);
    assert.ok(seconds > 4 * AMBIENCE_LOOP_CROSSFADE_SEC, `Bed ${url} is long enough for the loop crossfade`);
  }

  for (const [id, url] of oneShotEntries) {
    const abs = path.join(rootDir, url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing ElevenLabs ambience one-shot MP3 for ${id}: ${url}`);
    const seconds = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(seconds >= 1.5 && seconds <= 5, `One-shot ${url} runs ${seconds.toFixed(2)} s, expected 1.5 to 5 s`);
  }
});

test('the wobbling siren and creak one-shots are gone, and the beds that used them play none', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.deepEqual([...AMBIENCE_ONESHOT_IDS], ['chime', 'ship_horn', 'arc_pop']);
  for (const file of ['amb_oneshot_far_siren.mp3', 'amb_oneshot_gantry_creak.mp3']) {
    assert.ok(!fs.existsSync(path.join(rootDir, 'assets', 'sfx', file)), `${file} is deleted`);
  }
  for (const bed of ['wind', 'highway', 'flare', 'pipeline', 'neon_crowd', 'rain_metal']) {
    assert.equal(resolveOneShotForBed(bed), null, `${bed} plays no one-shot`);
  }
  for (const sound of ['amb_scrapyard_crane', 'amb_sign_creak', 'amb_highway_checkpoint', 'amb_precinct_hum']) {
    assert.equal(resolveOneShotForBed('highway', sound), null, `${sound} plays no one-shot`);
  }
  assert.equal(resolveOneShotForBed('harbor'), 'ship_horn');
  assert.equal(resolveOneShotForBed('wind', 'amb_transit_chime'), 'chime');

  // A street full of hologram and flare emitters, in the rain, plays no one-shot at all.
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 });
  try {
    const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
    ambience.unlock();
    const sim = { tick: 100, time: 5, weather: { enabled: true, type: 'rain', precipIntensity: 0.7 }, audioEvents: [] };
    const map = {
      seed: 7777,
      mapTheme: { ambience: 'urban_hum' },
      ambientEmitters: [
        { x: 92, z: 96, kind: 'hologram', intensity: 1.0 },
        { x: 100, z: 92, kind: 'flare', intensity: 1.0 },
        { x: 104, z: 100, kind: 'steam', intensity: 1.0, sound: 'amb_highway_checkpoint' },
      ],
      sceneSites: [],
      urbanDistricts: [],
    };
    const camera = { targetX: 96, targetZ: 96, height: 42, yaw: 0 };
    for (let i = 0; i < 300; i++) ambience.update(0.2, { sim, map, camera });
    assert.deepEqual(ambience.getOneShotHistory(), [], 'no one-shot in 60 s');
    ambience.destroy();
  } finally {
    globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

// Voice-queue test harness: a mock AudioContext complete enough for the robotic vocoder
// chain to build, buffer sources that fire onended at their end or stop time on a fake
// clock, and vitest fake timers advanced in step with ctx.currentTime.
function setupVoiceTestAudio({ clipSec = 2.0 } = {}) {
  vi.useFakeTimers();
  const allSources = [];
  const stoppedVoice = [];
  const voiceBufs = new Set();
  const baseClass = createMockAudioContextClass();
  class VoiceMockCtx extends baseClass {
    createGain() {
      const g = super.createGain();
      g.disconnected = false;
      g.disconnect = function () {
        this.disconnected = true;
      };
      g.gain.ramps = [];
      const ramp = g.gain.linearRampToValueAtTime;
      g.gain.linearRampToValueAtTime = function (val, t) {
        this.ramps.push([val, t]);
        return ramp.call(this, val, t);
      };
      return g;
    }
    createDelay() {
      return createMockNode({ delayTime: createMockAudioParam(0) });
    }
    createStereoPanner() {
      return createMockNode({ pan: createMockAudioParam(0) });
    }
    createBufferSource() {
      const ctx = this;
      const src = createMockNode({
        buffer: null,
        playbackRate: createMockAudioParam(1),
        onended: null,
        startAt: null,
        stopAt: null,
        ended: false,
        start(when) {
          this.startAt = typeof when === 'number' ? when : ctx.currentTime;
        },
        stop(when) {
          this.stopAt = typeof when === 'number' ? when : ctx.currentTime;
          if (voiceBufs.has(this.buffer)) stoppedVoice.push(this);
        },
      });
      allSources.push(src);
      return src;
    }
  }
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: VoiceMockCtx };
  // No voice file loads in these tests: every cue uses the injected buffers below.
  globalThis.fetch = () => Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
  const audio = new AudioEngine();
  audio.unlock();
  audio._voiceBuffers.clear();
  audio._voiceVariants.clear();
  // The voice queue runs on the wall clock (performance.now, faked here); the mock context's
  // clock follows it, so setting ctx.currentTime only moves the context's origin.
  let ctxOffset = audio.ctx.currentTime - performance.now() / 1000;
  Object.defineProperty(audio.ctx, 'currentTime', {
    configurable: true,
    get: () => performance.now() / 1000 + ctxOffset,
    set: (v) => {
      ctxOffset = v - performance.now() / 1000;
    },
  });
  const setClip = (cue, sec) => {
    const buf = audio.ctx.createBuffer(1, 48000, 48000);
    buf.duration = sec;
    voiceBufs.add(buf);
    audio._voiceBuffers.set(`ironbloom/${cue}`, buf);
    audio._voiceVariants.delete(`ironbloom/${cue}`);
    return buf;
  };
  for (const cue of VOICE_CUES) setClip(cue, clipSec);

  const starts = [];
  audio.onAnnouncement((ev) => starts.push({ cue: ev.cue, at: audio.ctx.currentTime }));

  const fireEnded = () => {
    const now = audio.ctx.currentTime;
    for (const src of allSources) {
      if (src.ended || src.startAt === null) continue;
      const dur = src.buffer?.duration;
      const endAt = typeof dur === 'number' ? src.startAt + dur / (src.playbackRate.value || 1) : Infinity;
      const at = Math.min(endAt, src.stopAt ?? Infinity);
      if (now + 1e-9 >= at) {
        src.ended = true;
        src.onended?.();
      }
    }
  };
  const tick = async (sec, step = 0.02) => {
    let left = sec;
    if (left <= 0) {
      await vi.advanceTimersByTimeAsync(0);
      return;
    }
    while (left > 1e-9) {
      const d = Math.min(step, left);
      await vi.advanceTimersByTimeAsync(d * 1000);
      fireEnded();
      left -= d;
    }
  };
  const tickTo = (t, step) => tick(t - audio.ctx.currentTime, step);
  const activeVoice = () => {
    const src = audio._activeVoiceSource;
    return src && voiceBufs.has(src.buffer) ? src : null;
  };
  const cleanup = () => {
    audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0, resetCooldowns: true });
    vi.clearAllTimers();
    vi.useRealTimers();
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  };
  return { audio, starts, stoppedVoice, setClip, tick, tickTo, activeVoice, cleanup };
}

// ironbloom: 0.075 s comms chirp, then the clip at playbackRate 0.96
const lineSec = (clip = 2.0) => 0.075 + clip / 0.96;

test('Announcer voice actually plays in the mock: vocoder chain builds, source starts and ends on the clock (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await h.tick(0);
    const src = h.activeVoice();
    assert.ok(src, 'a voice buffer source must be live');
    assert.ok(h.audio._voiceSafetyTimer !== null, 'a safety timer must be armed while the line plays');
    assert.ok(h.audio._activeVoiceEnvelope, 'the per-line envelope must exist');
    assert.equal(h.starts.length, 1);
    await h.tick(lineSec() + 0.05);
    assert.equal(src.ended, true);
    assert.equal(h.audio._voicePlaying, false);
    assert.equal(h.audio._activeVoiceSource, null);
    assert.equal(h.audio._voiceSafetyTimer, null, 'finishing must clear the safety timer');
  } finally {
    h.cleanup();
  }
});

test('Announcer breathing gap is 1.2 s before Tier 1-3 lines and 0.25 s before Tier 4 lines (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await h.tick(0.5);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true, 'Tier 3 queues behind the active line');
    await h.tick(lineSec() + 1.5);
    const first = h.starts.find((s) => s.cue === 'under_attack');
    const second = h.starts.find((s) => s.cue === 'ion_storm');
    assert.ok(first && second, 'both lines must play');
    const gap3 = second.at - (first.at + lineSec());
    assert.ok(gap3 >= 1.19 && gap3 <= 1.26, `Tier 3 gap must be 1.2 s, got ${gap3.toFixed(3)}`);

    await h.tick(lineSec() + 2.0);
    h.audio.clearAnnouncements({ resetCooldowns: true });
    const t0 = h.audio.ctx.currentTime;
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
    await h.tick(0.2);
    assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    assert.equal(h.audio._activeAnnouncement?.cue, 'relic_secured', 'Tier 4 must not preempt an active Tier 3 line');
    await h.tick(lineSec() + 0.6);
    const secured = h.starts.find((s) => s.cue === 'relic_secured' && s.at >= t0);
    const sw = h.starts.find((s) => s.cue === 'superweapon_ready');
    assert.ok(secured && sw);
    const gap4 = sw.at - (secured.at + lineSec());
    assert.ok(gap4 >= 0.24 && gap4 <= 0.31, `Tier 4 gap must be 0.25 s, got ${gap4.toFixed(3)}`);
  } finally {
    h.cleanup();
  }
});

test('Announcer Tier 1 is immediate-or-drop, Tier 2 queues only into an empty queue, and expired lines are pruned (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.setClip('relic_secured', 6.0);
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
    await h.tick(0.1);
    assert.equal(h.audio.playAnnouncement('unit_ready', 'ironbloom'), false, 'Tier 1 dropped while a line plays');
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true, 'Tier 3 queued into slot 1');
    assert.equal(
      h.audio.playAnnouncement('low_power', 'ironbloom'),
      false,
      'Tier 2 refused when the queue is not empty'
    );
    assert.equal(h.audio.playAnnouncement('voice_cmd_denied', 'ironbloom'), true, 'Tier 3 queued into slot 2');
    assert.equal(h.audio.playAnnouncement('harvester_under_attack', 'ironbloom'), false, 'queue is capped at 2');

    // Both Tier 3 lines expire (3.5 s TTL) long before the 6 s clip ends
    await h.tickTo(10.0 + lineSec(6.0) + 2.0);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['relic_secured'],
      'expired Tier 3 lines must never play'
    );
    assert.equal(h.audio._voiceQueue.length, 0);

    // Idle and past the gap: Tier 1 plays at once
    assert.equal(h.audio.playAnnouncement('unit_ready', 'ironbloom'), true);
    await h.tick(0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'unit_ready');
    assert.ok(h.activeVoice());
    await h.tick(lineSec() + 0.1);
    assert.equal(h.audio.playAnnouncement('research_complete', 'ironbloom'), true);
    await h.tick(0);
    assert.equal(h.audio._activeAnnouncement, null, 'Tier 2 waits out the 1.2 s gap');
    assert.equal(
      h.audio.playAnnouncement('construction_complete', 'ironbloom'),
      false,
      'Tier 1 dropped inside the gap'
    );
  } finally {
    h.cleanup();
  }
});

test('Announcer Tier 4 preempts an active Tier 2 line and Tier 5 stops the active source and flushes the queue (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('low_power', 'ironbloom'), true);
    await h.tick(0.3);
    const tier2Src = h.activeVoice();
    assert.ok(tier2Src);
    const stopsBefore = h.stoppedVoice.length;
    assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    assert.equal(h.stoppedVoice.length, stopsBefore + 1, 'Tier 4 must stop exactly the active Tier 2 source');
    assert.equal(h.stoppedVoice.at(-1), tier2Src);
    await h.tick(0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'superweapon_ready', 'Tier 4 starts without a gap');
    assert.notEqual(h.activeVoice(), tier2Src);

    // Tier 4 does not preempt Tier 4; queue a Tier 3 behind it, then Tier 5 arrives
    await h.tick(0.3);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    const tier4Src = h.activeVoice();
    const stops2 = h.stoppedVoice.length;
    assert.equal(h.audio.playAnnouncement('defeat_signoff', 'ironbloom'), true);
    assert.equal(h.stoppedVoice.length, stops2 + 1, 'Tier 5 must stop exactly the active source');
    assert.equal(h.stoppedVoice.at(-1), tier4Src);
    assert.equal(h.audio._voiceQueue.length, 0, 'Tier 5 flushes the queue');
    await h.tick(0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'defeat_signoff');
    await h.tick(lineSec() + 3.0);
    assert.equal(
      h.starts.some((s) => s.cue === 'ion_storm'),
      false,
      'a line flushed by Tier 5 never plays'
    );
  } finally {
    h.cleanup();
  }
});

test('Announcer preemption fades the envelope out before the chain is disconnected (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('low_power', 'ironbloom'), true);
    await h.tick(0.3);
    const env = h.audio._activeVoiceEnvelope;
    const src = h.activeVoice();
    assert.ok(env && src);
    const tCut = h.audio.ctx.currentTime;
    assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    const lastRamp = env.gain.ramps.at(-1);
    assert.ok(lastRamp && lastRamp[0] === 0, 'envelope must ramp to zero');
    assert.ok(Math.abs(lastRamp[1] - (tCut + 0.05)) < 1e-6, 'ramp must end at the fade time');
    assert.ok(Math.abs(src.stopAt - (tCut + 0.05)) < 1e-6, 'source must stop at the end of the fade');
    assert.equal(env.disconnected, false, 'envelope must stay connected while the fade runs');
    await h.tick(0.02);
    assert.equal(env.disconnected, false, 'still fading at 20 ms');
    await h.tick(0.06);
    assert.equal(env.disconnected, true, 'envelope is disconnected once the fade has run');
  } finally {
    h.cleanup();
  }
});

test('clearAnnouncements cancels the drain and safety timers, and nothing drains afterwards (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await h.tick(0.1);
    assert.ok(h.audio._voiceSafetyTimer !== null);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    // Let the first line end so the 1.2 s drain timer is pending
    await h.tick(lineSec() + 0.1);
    assert.equal(h.audio._voicePlaying, false);
    assert.ok(h.audio._voiceDrainTimer !== null, 'drain timer pending during the gap');
    h.audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0.06 });
    assert.equal(h.audio._voiceDrainTimer, null);
    assert.equal(h.audio._voiceSafetyTimer, null);

    // Same flush while a line is live (the defeat path): the safety timer goes too
    h.audio.clearAnnouncements({ resetCooldowns: true });
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
    await h.tick(0.1);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    assert.ok(h.audio._voiceSafetyTimer !== null);
    const startsBefore = h.starts.length;
    h.audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0.06 });
    assert.equal(h.audio._voiceSafetyTimer, null);
    assert.equal(h.audio._voiceDrainTimer, null);
    assert.equal(h.audio._voicePlaying, false);
    await h.tick(10.0, 0.05);
    assert.equal(h.starts.length, startsBefore, 'no queued line may start after the flush');
    assert.equal(h.audio._voicePlaying, false);
  } finally {
    h.cleanup();
  }
});

test('clearAnnouncements({ stopActive: false }) lets the active line finish and the queue keeps working (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await h.tick(0.1);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    const src = h.activeVoice();
    h.audio.clearAnnouncements({ stopActive: false });
    assert.equal(h.audio._voiceQueue.length, 0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'under_attack', 'active line keeps playing');
    await h.tick(lineSec());
    assert.equal(src.ended, true);
    assert.equal(h.audio._voicePlaying, false, 'the finished line must release the voice channel');
    await h.tick(1.3);
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
    await h.tick(0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'relic_secured');
    assert.ok(h.activeVoice(), 'a later Tier 3 line starts a source');
  } finally {
    h.cleanup();
  }
});

test('Announcer category buckets, escalation override and cross-category suppression (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('unit_under_attack', 'ironbloom'), true);
    await h.tick(0.1);
    assert.equal(h.audio.playAnnouncement('enemy_detected', 'ironbloom'), false, 'recon suppressed after combat');
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'higher combat rank overrides bucket');
    assert.equal(h.audio.playAnnouncement('harvester_under_attack', 'ironbloom'), true, 'further escalation');
    assert.deepEqual(
      h.audio._voiceQueue.map((q) => q.cue),
      ['harvester_under_attack'],
      'an escalation replaces the lower-rank alert still queued'
    );
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), false, 'lower rank than queued is refused');
    await h.tick(lineSec() + 1.3);
    assert.equal(h.audio._activeAnnouncement?.cue, 'harvester_under_attack');
    await h.tick(lineSec() + 0.1);
    assert.equal(h.audio.playAnnouncement('unit_under_attack', 'ironbloom'), false, 'combat bucket holds 14 s');
    assert.equal(
      h.audio.playAnnouncement('construction_complete', 'ironbloom'),
      false,
      'macro muted after Tier 3 combat'
    );

    h.audio.clearAnnouncements({ resetCooldowns: true });
    await h.tick(2.0);
    assert.equal(h.audio.playAnnouncement('relic_picked_up', 'ironbloom'), true);
    assert.equal(h.audio.playAnnouncement('relic_dropped', 'ironbloom'), false, 'relic_transit bucket shared');
    assert.equal(h.audio.playAnnouncement('enemy_relic', 'ironbloom'), false, 'relic_transit bucket shared');
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true, 'relic_milestone is its own bucket');
    assert.equal(VOICE_CATEGORY_COOLDOWNS.relic_transit, 20);
  } finally {
    h.cleanup();
  }
});

test('A queued cue that expires unplayed leaves no cooldown or suppression behind (#127)', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.setClip('relic_secured', 6.0);
    h.audio.ctx.currentTime = 10.0;
    assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
    await h.tick(0.5);
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'queued behind the long line');
    await h.tickTo(10.0 + lineSec(6.0) + 0.3);
    assert.equal(
      h.starts.some((s) => s.cue === 'under_attack'),
      false,
      'under_attack expired (3.5 s TTL) without playing'
    );
    assert.equal(h.audio.playAnnouncement('enemy_detected', 'ironbloom'), true, 'recon is not suppressed by it');
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'its cue cooldown was never spent');
    await h.tick(1.5);
    assert.equal(h.audio._activeAnnouncement?.cue, 'under_attack', 'and it plays once the breathing gap has run');
  } finally {
    h.cleanup();
  }
});

test('Fatigue backoff reaches 2.0x for combat_alert, recon and relic_transit and returns to 1.0x after 30 s calm (#127)', async () => {
  const buckets = [
    { cat: 'combat_alert', a: 'under_attack', refused: 'under_attack', b: 'under_attack', c: 'under_attack', wait: 14 },
    {
      cat: 'recon',
      a: 'enemy_detected',
      refused: 'enemy_detected',
      b: 'enemy_detected',
      c: 'enemy_detected',
      wait: 28,
    },
    {
      cat: 'relic_transit',
      a: 'relic_picked_up',
      refused: 'relic_dropped',
      b: 'enemy_relic',
      c: 'relic_dropped',
      wait: 20,
    },
  ];
  for (const bk of buckets) {
    const h = setupVoiceTestAudio();
    try {
      const base = VOICE_CATEGORY_COOLDOWNS[bk.cat];
      const t0 = 10.0;
      h.audio.ctx.currentTime = t0;
      assert.equal(h.audio.playAnnouncement(bk.a, 'ironbloom'), true, `${bk.cat}: first line`);
      await h.tick(0);
      assert.equal(h.audio._activeAnnouncement?.catCooldown, base, `${bk.cat}: first line at 1.0x`);
      await h.tick(3.0);
      assert.equal(h.audio.playAnnouncement(bk.refused, 'ironbloom'), false, `${bk.cat}: refused trigger`);

      // Third trigger, inside 30 s of the refused one: 2.0x
      const t1 = t0 + lineSec() + bk.wait + 1.0;
      await h.tickTo(t1, 0.1);
      assert.equal(h.audio.playAnnouncement(bk.b, 'ironbloom'), true, `${bk.cat}: line after the 1.0x cooldown`);
      await h.tick(0);
      assert.equal(h.audio._activeAnnouncement?.catCooldown, base * 2, `${bk.cat}: third trigger reaches 2.0x`);

      // A trigger after 1.0x but before 2.0x would have expired is refused
      await h.tickTo(t1 + lineSec() + base + 1.0, 0.1);
      const tRefused = h.audio.ctx.currentTime;
      assert.equal(h.audio.playAnnouncement(bk.c, 'ironbloom'), false, `${bk.cat}: held by the 2.0x cooldown`);

      // 30 s with no trigger at all, past the 2.0x cooldown: back to 1.0x
      await h.tickTo(Math.max(tRefused + 30.5, t1 + lineSec() + base * 2 + 0.5), 0.1);
      assert.equal(h.audio.playAnnouncement(bk.c, 'ironbloom'), true, `${bk.cat}: line after calm`);
      await h.tick(0);
      assert.equal(h.audio._activeAnnouncement?.catCooldown, base, `${bk.cat}: back to 1.0x after 30 s calm`);
    } finally {
      h.cleanup();
    }
  }
});

function relicTestSim(localTeam = 0) {
  const sim = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  sim.localTeam = localTeam;
  sim.drainAudioEvents();
  const relic = sim.relics.relics[0];
  assert.ok(relic, 'orbital_graveyard must spawn a Singularity Core');
  relic.cooldown = 0;
  const carrier = (team) => {
    const u = sim.spawnUnit(team, 'engineer', relic.x, relic.z);
    u.x = relic.x;
    u.z = relic.z;
    return u;
  };
  const announces = () => sim.drainAudioEvents().filter((e) => e.kind === 'announce');
  return { sim, relic, carrier, announces };
}

const voiceCtx = (localTeam, overrides = {}) => ({
  gameOver: false,
  isOwnOrAlly: (team) => team === localTeam,
  inViewport: () => false,
  ...overrides,
});

test('Relic tug-of-war: per-core voice throttle on swaps, own-team drops request a voice, events kept when not voiced (#127)', () => {
  const { sim, relic, carrier, announces } = relicTestSim(0);

  sim.time = 10.0;
  const enemy = carrier(1);
  assert.ok(sim.relics.tryPickup(enemy, relic.id));
  const pick1 = announces().find((e) => e.cue === 'enemy_relic');
  assert.ok(pick1, 'first enemy pickup emits enemy_relic');
  assert.notEqual(pick1.voiced, false, 'first pickup is voiced');
  assert.equal(shouldVoiceAnnounceEvent(pick1, voiceCtx(0)), true);
  assert.equal(relic.lastAlertTime, 10.0);

  // Enemy drop 2 s later: inside the 20 s window and not the viewer's team, so it goes through
  // the 12 s relic ping dedup (the pickup ping at this spot holds it); the drop SFX still plays
  sim.time = 12.0;
  assert.ok(sim.relics.dropFromCarrier(enemy));
  const dropEvents = sim.drainAudioEvents();
  assert.ok(
    dropEvents.some((e) => e.kind === 'relic_dropped'),
    'drop SFX still plays'
  );
  assert.equal(
    dropEvents.some((e) => e.kind === 'announce' && e.cue === 'relic_dropped'),
    false,
    'a throttled enemy drop adds no second relic ping'
  );
  assert.equal(relic.lastAlertTime, 10.0, 'a throttled drop does not move the stamp');

  // Rapid own pickup 3 s after the first: throttled (18 s), pickup SFX and popup still fire
  sim.time = 13.0;
  relic.cooldown = 0;
  const own = carrier(0);
  assert.ok(sim.relics.tryPickup(own, relic.id));
  const swapEvents = sim.drainAudioEvents();
  assert.ok(
    swapEvents.some((e) => e.kind === 'relic_pickup'),
    'pickup SFX still plays'
  );
  const swapAnnounce = swapEvents.find((e) => e.kind === 'announce' && e.cue === 'relic_picked_up');
  assert.ok(!swapAnnounce || swapAnnounce.voiced === false, 'a pickup inside 18 s is never voiced');

  // Own drop inside the window: delivered past the ping dedup and voiced for the own team
  sim.time = 14.0;
  assert.ok(sim.relics.dropFromCarrier(own));
  const ownDrop = announces().find((e) => e.cue === 'relic_dropped');
  assert.ok(ownDrop, 'an own-team drop is never swallowed by the 12 s relic ping dedup');
  assert.equal(ownDrop.voiceForTeam, 0);
  assert.equal(shouldVoiceAnnounceEvent(ownDrop, voiceCtx(0)), true, 'own-team drops pass the consumer voice check');
  assert.equal(shouldVoiceAnnounceEvent(ownDrop, voiceCtx(1)), false, 'the same drop is not voiced for the enemy');

  // 18 s after the last voiced alert, a pickup is voiced again
  sim.time = 28.5;
  relic.cooldown = 0;
  const enemy2 = carrier(1);
  assert.ok(sim.relics.tryPickup(enemy2, relic.id));
  const pick2 = announces().find((e) => e.cue === 'enemy_relic');
  assert.ok(pick2 && pick2.voiced !== false, 'pickup after 18 s is voiced');
  assert.equal(relic.lastAlertTime, 28.5);
});

function runRelicSwapScript(viewerTeam) {
  const { sim, relic, carrier } = relicTestSim(viewerTeam);
  const events = [];
  for (let i = 0; i < 6; i++) {
    const team = i % 2;
    sim.time = 100 + i * 2;
    relic.cooldown = 0;
    const u = carrier(team);
    assert.ok(sim.relics.tryPickup(u, relic.id), `swap ${i}: pickup`);
    events.push(...sim.drainAudioEvents());
    sim.time = 101 + i * 2;
    assert.ok(sim.relics.dropFromCarrier(u), `swap ${i}: drop`);
    events.push(...sim.drainAudioEvents());
  }
  return events.filter((e) => e.kind === 'announce' && e.pingKind === 'relic');
}

test('A bystander gets one relic ping from six quick swaps at one spot; the dropping team still gets its own drops (#127)', () => {
  const bystander = runRelicSwapScript(2);
  assert.equal(bystander.length, 1, 'viewer on a third team: throttled drops go through the 12 s relic ping dedup');
  assert.equal(bystander[0].cue, 'enemy_relic', 'the one ping is the first, voiced pickup');

  const team0View = runRelicSwapScript(0);
  const ownDrops = team0View.filter((e) => e.cue === 'relic_dropped' && e.voiceForTeam === 0);
  assert.equal(ownDrops.length, 3, 'each of the viewer team’s own drops arrives');
  assert.equal(
    team0View.filter((e) => e.cue === 'relic_dropped' && e.voiceForTeam === 1).length,
    0,
    'the enemy’s throttled drops are deduplicated'
  );
});

test('A core revealed and picked up 5 s later at the same spot still gets its pickup ping and a voiced event (#127)', () => {
  const { sim, announces } = relicTestSim(0);
  sim.time = 50.0;
  const fresh = sim.relics.spawnRelicAt(sim.relics.relics[0].x + 30, sim.relics.relics[0].z, { expose: true });
  assert.ok(fresh);
  assert.ok(
    announces().some((e) => e.cue === 'relic_detected'),
    'reveal ping fires first'
  );
  sim.time = 55.0;
  const u = sim.spawnUnit(1, 'engineer', fresh.x, fresh.z);
  u.x = fresh.x;
  u.z = fresh.z;
  fresh.cooldown = 0;
  assert.ok(sim.relics.tryPickup(u, fresh.id));
  const pick = announces().find((e) => e.cue === 'enemy_relic');
  assert.ok(pick, 'pickup ping is not eaten by the reveal ping dedup');
  assert.notEqual(pick.voiced, false);
  assert.ok(
    sim.alertPings.some((p) => p.cue === 'enemy_relic'),
    'the radar ping is on the map'
  );
  assert.equal(fresh.lastAlertTime, 55.0, 'the stamp is spent only on a delivered ping');
});

test('Relic voice-throttle state is the same whichever team is watching (#127)', () => {
  const run = (localTeam) => {
    const { sim, relic, carrier } = relicTestSim(localTeam);
    sim.time = 10.0;
    const a = carrier(1);
    sim.relics.tryPickup(a, relic.id);
    sim.time = 12.0;
    sim.relics.dropFromCarrier(a);
    sim.time = 13.0;
    relic.cooldown = 0;
    const b = carrier(0);
    sim.relics.tryPickup(b, relic.id);
    sim.time = 14.0;
    sim.relics.dropFromCarrier(b);
    sim.time = 33.0;
    relic.cooldown = 0;
    const c = carrier(1);
    sim.relics.tryPickup(c, relic.id);
    sim.time = 35.0;
    sim.relics.dropFromCarrier(c);
    // lastAlertTime round-trips through the net row and the save
    const viaNet = relicTestSim(localTeam).sim;
    viaNet.relics.applyNet(sim.relics.packNet());
    assert.equal(viaNet.relics.relics[0].lastAlertTime, relic.lastAlertTime, 'applyNet restores lastAlertTime');
    const viaSave = relicTestSim(localTeam).sim;
    viaSave.relics.restore(sim.relics.serialize());
    assert.equal(viaSave.relics.relics[0].lastAlertTime, relic.lastAlertTime, 'restore keeps lastAlertTime');
    assert.equal(relic.lastAlertTime, 33.0);
    return {
      net: JSON.stringify(sim.relics.packNet().relics),
      save: JSON.stringify(sim.relics.serialize().relics.map((r) => [r.id, r.lastAlertTime])),
    };
  };
  const asTeam0 = run(0);
  const asTeam1 = run(1);
  assert.equal(asTeam0.net, asTeam1.net, 'packNet relic rows must not depend on localTeam');
  assert.equal(asTeam0.save, asTeam1.save, 'saved lastAlertTime must not depend on localTeam');
  assert.ok(asTeam0.net.length > 2);
});

test('shouldVoiceAnnounceEvent skips the voice after gameOver, for unvoiced events and for on-screen Tier 2 cues (#127)', () => {
  const ctx = voiceCtx(0);
  assert.equal(shouldVoiceAnnounceEvent({ cue: 'under_attack' }, ctx), true);
  assert.equal(shouldVoiceAnnounceEvent({ cue: 'under_attack' }, { ...ctx, gameOver: true }), false, 'gameOver');
  assert.equal(
    shouldVoiceAnnounceEvent({ cue: 'path_blocked' }, ctx),
    false,
    'path_blocked plays an alert, not a voice'
  );
  assert.equal(shouldVoiceAnnounceEvent({ cue: null }, ctx), false);
  assert.equal(shouldVoiceAnnounceEvent({ cue: 'under_attack', voiced: false }, ctx), false, 'yard hit');
  assert.equal(shouldVoiceAnnounceEvent({ cue: 'relic_dropped', voiced: false, voiceForTeam: 0 }, ctx), true);
  const onScreen = { ...ctx, inViewport: () => true };
  assert.equal(shouldVoiceAnnounceEvent({ cue: 'enemy_detected', wx: 10, wz: 10 }, onScreen), false, 'on screen');
  assert.equal(
    shouldVoiceAnnounceEvent({ cue: 'under_attack', wx: 10, wz: 10 }, onScreen),
    true,
    'never for criticals'
  );
});

test('Simulation applies 15s fog hysteresis and emits each disaster announcement once', () => {
  // 2. Fog-edge 15s hysteresis & disaster single-emission
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.drainAudioEvents();
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const enemy = sim.spawnUnit(1, 'scout', yard.x + 6, yard.z);
  sim.step(SIM_DT);
  const det1 = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(det1.length, 1, 'First entry emits enemy_detected once');

  // Move enemy out of sight for < 15s and bring back -> must NOT re-fire enemy_detected
  enemy.x = 370;
  enemy.z = 370;
  sim.time += 5.0;
  sim._updateFog();
  enemy.x = yard.x + 6;
  enemy.z = yard.z;
  sim.time += 1.0;
  sim._updateFog();
  const detQuick = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(detQuick.length, 0, 'Fog-edge flicker (< 15s) must not re-fire enemy_detected');

  // Move out of sight for >= 15s + clear ping cooldown -> can re-detect
  enemy.x = 370;
  enemy.z = 370;
  sim.time += 16.0;
  sim._updateFog();
  enemy.x = yard.x + 6;
  enemy.z = yard.z;
  sim.time += 1.0;
  sim._updateFog();
  const detAfter15 = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(detAfter15.length, 1, 'Enemy re-appearing after >= 15s out of sight re-triggers detection');

  // Disaster single emission: triggerDisaster('ion_storm') emits ion_storm announce exactly once
  sim.drainAudioEvents();
  sim.disasters?.triggerDisaster?.('ion_storm');
  const ionEvs = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'ion_storm');
  assert.equal(ionEvs.length, 1, 'Ion storm disaster must emit ion_storm announcement exactly once');
});

test('rain plays once and quietly, the crystal tone is gone and horns sit low', () => {
  const camera = { targetX: 100, targetZ: 100, height: 48, yaw: 0 };
  const rainBeds = (list) => list.filter((c) => c.bedKind === 'rain_metal');
  const raining = { weather: { enabled: true, type: 'downpour', precipIntensity: 1 } };

  // A clear rain theme map plays one quiet rain bed as its open-land bed.
  const rainTheme = { seed: 7, mapTheme: { ambience: 'neon_downpour' }, ambientEmitters: [], sceneSites: [] };
  const dry = rainBeds(
    selectAmbienceSlotAssignments({ map: rainTheme, camera, sim: { weather: { type: 'clear' } } }, 6)
  );
  assert.equal(dry.length, 1, 'the rain theme plays its bed when dry');
  assert.ok(dry[0].targetGain <= 0.3, `the rain theme bed sits low (got ${dry[0].targetGain})`);
  assert.equal(dry[0].spatial.airFreq, WEATHER_RAIN_AIR_FREQ, 'the rain theme bed rolls off the hiss');

  // Rain over a rain theme still plays one rain bed, never the weather bed and the theme bed together.
  const wet = rainBeds(selectAmbienceSlotAssignments({ map: rainTheme, camera, sim: raining }, 6));
  assert.equal(wet.length, 1, 'rain over a rain theme plays one rain bed');
  assert.equal(wet[0].sourceType, 'weather');
  assert.ok(wet[0].targetGain <= 0.3, `downpour rain stays quiet (got ${wet[0].targetGain})`);

  // Rain over another theme adds the rain bed at a background level beside the theme bed.
  const windTheme = { seed: 7, mapTheme: { ambience: 'wind_dust' }, ambientEmitters: [], sceneSites: [] };
  const mixed = selectAmbienceSlotAssignments({ map: windTheme, camera, sim: raining }, 6);
  assert.equal(rainBeds(mixed).length, 1);
  assert.ok(rainBeds(mixed)[0].targetGain <= 0.3);
  assert.ok(
    mixed.some((c) => c.bedKind === 'wind'),
    'the theme bed still plays under the rain'
  );

  // The wobbling crystal bed is removed: no source resolves to it and its file is gone.
  assert.ok(!('crystal' in SOUND_BED_URLS));
  for (const raw of ['crystal_chime', 'spire_resonance']) {
    assert.equal(resolveThemeAmbienceBed(raw), 'wind', `${raw} theme plays the wind bed`);
  }
  for (const raw of ['amb_relic_hum', 'crystal', 'crystal_field', 'relic_vault', 'spire_glow']) {
    assert.ok(resolveSoundBedKind(raw, 'wind') in SOUND_BED_URLS, `${raw} resolves to a shipped bed`);
  }
  assert.equal(resolveSoundBedKind('amb_relic_hum', 'wind'), 'transformer');
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.ok(!fs.existsSync(path.join(rootDir, 'assets/sfx/amb_crystal.mp3')), 'the crystal bed file is removed');

  // Horns: the ambience ship horn and the maglev dock horn both play well under other sounds.
  assert.ok(AMBIENCE_ONESHOT_GAIN_TRIM.ship_horn <= 0.4);
  for (const [kind, trim] of Object.entries(AMBIENCE_ONESHOT_GAIN_TRIM)) {
    assert.ok(kind in AMBIENCE_ONESHOT_URLS && trim > 0 && trim <= 1, `${kind} trim is a cut, not a boost`);
  }
  assert.ok(EXPANSION_SFX_MANIFEST.maglev_horn.gain <= 0.3, 'the maglev horn sample plays at 0.3 or less');
});

test('the maglev horn is silent past its range instead of a quiet far-off call', () => {
  const audio = new AudioEngine();
  audio.listener = { x: 0, z: 0, height: 48, yaw: 0 };
  const played = [];
  audio._ready = () => true;
  audio.muted = false;
  audio.volume = 1;
  audio.masterVolume = 1;
  audio._playSample = (cue, opts) => {
    played.push({ cue, gain: opts.gain });
    return 'played';
  };
  assert.equal(audio.playExpansionSfx('maglev_horn', { wx: 400, wz: 400 }), false, 'a far train docks unheard');
  assert.equal(played.length, 0);
  assert.equal(audio.playExpansionSfx('maglev_horn', { wx: 10, wz: 0 }), true, 'a nearby train sounds its horn');
  assert.equal(played.length, 1);
  // Other expansion cues keep their floor and still reach the player from afar.
  assert.equal(audio.playExpansionSfx('crate_alarm', { wx: 400, wz: 400 }), true);
});

test('Muted caption decoupling (#176): captions emit when muted/unplayable, drain cleanly, and respect setCaptionsEnabled', async () => {
  const h = setupVoiceTestAudio();
  try {
    assert.equal(h.audio.captionsEnabled, true);
    h.audio.ctx.currentTime = 10.0;
    h.audio.setMuted(true);

    // Muted audio still emits onAnnouncement captions and stamps cooldowns
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    assert.equal(h.starts.length, 1);
    assert.equal(h.starts[0].cue, 'under_attack');

    // Cooldown & category anti-spam still gate cleanly while muted
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), false, 'duplicate active cue blocked');
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true, 'Tier 3 queues behind active caption');

    // Advance past the caption hold (the 2 s clip at rate 0.96) + 1200ms breathing gap -> queued
    // caption drains without getting stuck
    await h.tick(lineSec() - 0.075 + 0.05);
    assert.equal(h.audio._voicePlaying, false);
    await h.tick(1.3);
    assert.equal(h.starts.length, 2);
    assert.equal(h.starts[1].cue, 'ion_storm');

    // Also works when AudioContext is suspended or null
    await h.tick(2.5);
    h.audio.clearAnnouncements({ resetCooldowns: true });
    h.audio.ctx.state = 'suspended';
    assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    assert.equal(h.starts.length, 3);
    assert.equal(h.starts[2].cue, 'superweapon_ready');

    // Disabling captions refuses a muted line; an audible line still emits, flagged captions:false,
    // so the card and portrait show without caption text
    await h.tick(2.5);
    h.audio.clearAnnouncements({ resetCooldowns: true });
    h.audio.setCaptionsEnabled(false);
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), false, 'muted + captions off refuses');
    h.audio.setMuted(false);
    h.audio.ctx.state = 'running';
    const flags = [];
    h.audio.onAnnouncement((ev) => flags.push({ captions: ev.captions, audible: ev.audible }));
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'unmuted audio still plays');
    await h.tick(0);
    assert.equal(h.starts.length, 4, 'captionsEnabled=false still emits for an audible line');
    assert.deepEqual(flags, [{ captions: false, audible: true }]);
  } finally {
    h.cleanup();
  }
});

test('Priority SFX voice stealing, orbital/expansion global tracking & distance high-pass filter reuse (#178)', () => {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false });

  let filterCreateCount = 0;
  const createdFilters = [];
  const createdGains = [];
  const baseClass = createMockAudioContextClass();
  class StealMockCtx extends baseClass {
    createGain() {
      const g = super.createGain();
      g.gain.ramps = [];
      const origRamp = g.gain.linearRampToValueAtTime;
      g.gain.linearRampToValueAtTime = function (val, t) {
        this.ramps.push([val, t]);
        return origRamp.call(this, val, t);
      };
      createdGains.push(g);
      return g;
    }
    createBiquadFilter() {
      filterCreateCount++;
      const f = super.createBiquadFilter();
      createdFilters.push(f);
      return f;
    }
    createBufferSource() {
      const s = super.createBufferSource();
      s.stopCalls = [];
      s.stop = function (when) {
        this.stopCalls.push(when);
      };
      return s;
    }
  }
  globalThis.window = { AudioContext: StealMockCtx };

  try {
    const audio = new AudioEngine();
    audio.unlock();
    audio.maxGlobalVoices = 3;
    audio.setListener(0, 0, 42, 0);

    // Fill all 3 global voice slots:
    // 1. harvest (priority 1, quiet)
    // 2. shot_tracer (priority 2, distant/quiet)
    // 3. shot_rail (priority 3, medium)
    const buf = audio.ctx.createBuffer(1, 128, 48000);
    audio.samples.set('harvest', [buf]);
    audio.samples.set('wreckage_fire', [buf]);
    audio.samples.set('shot_tracer', [buf]);
    audio.samples.set('shot_rail', [buf]);
    audio.samples.set('explosion_big', [buf]);

    audio.ctx.currentTime = 2.0;
    assert.equal(audio._playSample('harvest', { gain: 0.4, airFreq: 14500 }), 'played');
    const harvestGain = createdGains.at(-1);

    audio.ctx.currentTime = 2.1;
    assert.equal(audio._playSample('shot_tracer', { gain: 0.25, airFreq: 3000 }), 'played');
    const quietTracerGain = createdGains.at(-1);

    audio.ctx.currentTime = 2.2;
    assert.equal(audio._playSample('shot_rail', { gain: 0.5, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);

    // A priority-1 wreckage_fire at lower gain cannot steal equal/higher-priority active voices
    audio.ctx.currentTime = 2.3;
    assert.equal(audio._playSample('wreckage_fire', { gain: 0.2, airFreq: 3000 }), 'blocked');

    // A high-priority explosion_big (priority 4) steals the lowest-priority voice (harvest, priority 1)
    // with a ~15 ms gain ramp-down
    audio.ctx.currentTime = 2.4;
    assert.equal(audio._playSample('explosion_big', { gain: 0.85, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);
    assert.ok(
      harvestGain.gain.ramps.some(([v, t]) => v <= 0.001 && Math.abs(t - 2.415) < 1e-6),
      'Evicted harvest voice must ramp gain down over 15 ms'
    );

    // Next, a loud/close shot_tracer (priority 2, gain 1.0) steals the remaining priority-2 quiet tracer
    audio.ctx.currentTime = 2.5;
    assert.equal(audio._playSample('shot_tracer', { gain: 1.0, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);
    assert.ok(
      quietTracerGain.gain.ramps.some(([v, t]) => v <= 0.001 && Math.abs(t - 2.515) < 1e-6),
      'Louder/closer shot_tracer must steal quieter shot_tracer with 15 ms ramp-down'
    );

    // Orbital SFX (playRocketLaunch, playMechazillaCatch) route through global voice tracking
    audio.ctx.currentTime = 10.0; // expire earlier synth voices if any, clear sample voices
    audio._activeVoices.clear();
    audio._activeVoiceMeta.clear();
    audio._totalActiveVoices = 0;
    audio.playRocketLaunch(0, 0, 'ironbloom');
    assert.equal(audio.getAudioTelemetry().activeVoices, 1, 'playRocketLaunch tracks a global voice');
    audio.ctx.currentTime = 10.5;
    audio.playMechazillaCatch(0, 0, 'ironbloom');
    assert.equal(audio.getAudioTelemetry().activeVoices, 2, 'playMechazillaCatch tracks a global voice');

    // Distance high-pass + lowpass filter bus binning and reuse in _routeGain
    const filtersBefore = filterCreateCount;
    const g1 = audio.ctx.createGain();
    audio._routeGain(g1, { airFreq: 6000 });
    const createdForFirstBin = filterCreateCount - filtersBefore;
    assert.equal(createdForFirstBin, 2, 'Distant sound creates one highpass + one lowpass bus filter');
    const hpFilter = createdFilters.slice(-2).find((f) => f.type === 'highpass');
    const lpFilter = createdFilters.slice(-2).find((f) => f.type === 'lowpass');
    assert.ok(hpFilter && hpFilter.frequency.value >= 100, 'Distant highpass trims sub-bass mud');
    assert.ok(lpFilter && lpFilter.frequency.value <= 6500, 'Distant lowpass rolls off highs');

    const g2 = audio.ctx.createGain();
    audio._routeGain(g2, { airFreq: 6100 });
    assert.equal(filterCreateCount, filtersBefore + 2, 'Subsequent shots in same distance bin reuse filter bus');
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('AmbienceAudioEngine smooths fog transitions with gain + low-pass ramp (#178)', () => {
  const MockCtx = createMockAudioContextClass();
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 });

  try {
    const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
    ambience.unlock();
    let explored = false;
    const isExplored = () => explored;
    const map = {
      seed: 123,
      mapTheme: { ambience: 'wind_dust' },
      ambientEmitters: [{ x: 96, z: 96, kind: 'flare', intensity: 1.0, sound: 'amb_flare_roar' }],
    };
    const camera = { targetX: 96, targetZ: 96, height: 40, yaw: 0 };

    // Unexplored: emitter absent
    ambience.update(0.05, { map, camera, isExplored });
    assert.equal(
      ambience.getSlotStates().some((s) => s.bedKind === 'flare'),
      false
    );

    // Reveal emitter through fog: slot starts muffled (<= 1600 Hz) and ramps gain + airFilter smoothly
    explored = true;
    ambience.update(0.06, { map, camera, isExplored });
    ambience.update(0.05, { map, camera, isExplored });
    const revealedSnap = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(revealedSnap);
    assert.ok(revealedSnap.currentGain < 0.2, 'Reveal starts with smooth gain fade-in');

    for (let i = 0; i < 20; i++) ambience.update(0.05, { map, camera, isExplored });
    const settledSnap = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(settledSnap && settledSnap.currentGain > 0.25);

    // Re-shroud behind fog: ramps both gain down and airFilter low-pass down smoothly (900 Hz)
    explored = false;
    ambience.update(0.11, { map, camera, isExplored });
    const fadingSlot = ambience._slots[settledSnap.index];
    assert.equal(fadingSlot.fadingOut, true);
    assert.equal(fadingSlot.fogFading, true);
    assert.equal(fadingSlot.targetAirFreq, 900);
    assert.ok(fadingSlot.airFilter.frequency.lastTarget === 900);

    ambience.destroy();
  } finally {
    globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  }
});

test('MusicEngine Web Audio routing, pause/defeat low-pass, fallback, and cataclysm combatHeat preservation (#178)', () => {
  const prevWindow = globalThis.window;
  const prevAudio = globalThis.Audio;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false });

  globalThis.Audio = class MockHtmlAudio {
    constructor() {
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
      this.readyState = 4;
      this.duration = 180;
      this.dataset = {};
    }
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };

  const baseClass = createMockAudioContextClass();
  class MediaMockCtx extends baseClass {
    createMediaElementSource(el) {
      return createMockNode({ mediaElement: el });
    }
  }

  let music = null;
  let fallbackMusic = null;
  try {
    globalThis.window = { AudioContext: MediaMockCtx };
    music = new MusicEngine();
    const audio = new AudioEngine({ music });
    audio.unlock();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    assert.equal(music._webAudioConnected, true, 'Decks connect via MediaElementAudioSourceNode when supported');
    assert.ok(audio.musicLowpass, 'AudioEngine creates musicLowpass filter on music bus');
    assert.equal(audio.musicLowpass.frequency.value, 20000);

    // Pause low-passes music instead of hard-muting
    music.setPauseMuted(true);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 520, 'setPauseMuted low-passes music bus');
    const pausedDeck = music._decks[music._activeIdx];
    assert.ok(pausedDeck._gainNode.gain.lastTarget > 0, 'Pause keeps attenuated muffled music instead of 0 cut');

    music.setPauseMuted(false);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 20000, 'Unpausing restores music low-pass');

    // Defeat low-passes both SFX and music, and reset restores
    audio.fadeOutForDefeat(1.2);
    assert.equal(audio.airLowpass.frequency.lastTarget, 420);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 420);
    assert.equal(audio.musicGain.gain.lastTarget, 0.5, 'music bus eases down; the low-pass carries the defeat');

    audio.resetMixAfterDefeat();
    assert.equal(audio.airLowpass.frequency.lastTarget, 14500);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 20000);
    assert.equal(audio.musicGain.gain.lastTarget, 1.0);

    // Combat heat preserved across cataclysm transitions: returns to battle when combat is active
    music.notifyCombat(8.0, true);
    music.update(0.1);
    assert.equal(music.getState().mode, 'battle');
    const heatBeforeCat = music.combatHeat;
    music.setContext({ mode: 'cataclysm' });
    assert.equal(music.getState().mode, 'cataclysm');
    assert.ok(music.combatHeat >= heatBeforeCat - 0.1, 'Entering cataclysm preserves combatHeat');

    music.notifyCombat(5.0, true);
    music.update(0.2);
    // The cataclysm exit in main.ts picks battle from the combat heat, as here
    const exitMode = music.sustainedCombatSec >= 1.6 || music.combatHeat >= 6.0 ? 'battle' : 'ambient';
    music.setContext({ mode: exitMode });
    assert.equal(
      music.getState().mode,
      'battle',
      'Ending cataclysm during active combat returns to battle intensity instead of ambient'
    );
    assert.ok(music.combatHeat >= 5.0);

    // Fallback cleanly to raw deck.volume when createMediaElementSource is unavailable
    globalThis.window = { AudioContext: baseClass };
    fallbackMusic = new MusicEngine();
    const fbAudio = new AudioEngine({ music: fallbackMusic });
    fbAudio.unlock();
    fallbackMusic.unlock();
    fallbackMusic.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    assert.equal(fallbackMusic._webAudioConnected, false);
    fallbackMusic.setPauseMuted(true);
    assert.equal(fallbackMusic._decks[fallbackMusic._activeIdx].volume, 0);
  } finally {
    music?._clearErrorRetryTimer?.();
    fallbackMusic?._clearErrorRetryTimer?.();
    globalThis.window = prevWindow;
    globalThis.Audio = prevAudio;
    globalThis.fetch = prevFetch;
  }
});

test('holo-comms portrait: procedural fallback without an image, transmission glitch while muted, Yard glitch unchanged, still under reduced motion', async () => {
  const { PORTRAIT_FLAVORS, syntheticVoiceEnvelope, portraitUrl } = await import('../src/ui/holoPortrait.js');
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const rootEl = createMockElement('div');
  // A document whose elements are plain objects (no Image): the deck must give up and fall back.
  globalThis.document = {
    getElementById: (id) => (id === 'holo-comms-panel' ? rootEl : null),
    addEventListener() {},
    removeEventListener() {},
    createElement: (tag) => (tag === 'img' ? {} : createMockElement(tag)),
  };
  // Muted session: no line plays, so the analyser is silent the whole time.
  const silentAnalyser = {
    frequencyBinCount: 128,
    getByteFrequencyData(buf) {
      buf.fill(0);
    },
  };
  try {
    assert.deepEqual(Object.keys(PORTRAIT_FLAVORS).sort(), ['aurelia', 'chitin', 'glassbone', 'ironbloom', 'rustborn']);
    assert.match(portraitUrl('chitin'), /assets\/portraits\/chitin\.webp$/);
    // The synthetic envelope is deterministic and has syllable onsets.
    const env = Array.from({ length: 40 }, (_, i) => syntheticVoiceEnvelope(i * 0.025, 4.2, 42));
    assert.deepEqual(
      env,
      Array.from({ length: 40 }, (_, i) => syntheticVoiceEnvelope(i * 0.025, 4.2, 42))
    );
    assert.ok(Math.max(...env) > 0.4 && Math.min(...env) < 0.1);

    const holo = new HoloCommsController({ rootEl, audio: { getVoiceAnalyser: () => silentAnalyser } });
    holo.setExternalLoop(true);
    holo._reducedMotion = false;
    holo.showTransmission({ faction: 'glassbone', cue: 'unit_ready', durationMs: 6000, transmitMs: 800 });
    assert.equal(holo.getState().avatar, 'procedural', 'no image: procedural face');
    assert.ok(holo.getState().transmitGlitch < 0.1, 'opens near zero');

    let peak = 0;
    let tears = 0;
    for (let i = 0; i < 40; i++) {
      holo.renderFrame(0.02);
      peak = Math.max(peak, holo.getState().transmitGlitch);
      if (holo._lastFx.tear > 0) tears++;
    }
    assert.ok(peak > 0.3, `transmission glitch rises while the line transmits, muted (peak ${peak})`);
    assert.ok(tears > 0, 'syllable onsets fire slice tears');
    assert.equal(holo.getState().avatar, 'procedural');

    // Past the transmit window the card stays up but the feed settles.
    for (let i = 0; i < 100; i++) holo.renderFrame(0.02);
    assert.ok(holo.getState().active);
    assert.ok(holo.getState().transmitGlitch < 0.01, 'transmission glitch settles after the line');

    // Yard damage keeps its own levels and stacks on top.
    holo.showTransmission({ faction: 'glassbone', cue: 'unit_ready', durationMs: 6000, transmitMs: 800 });
    holo.notifyYardDamage(0.45, { forceOpen: false });
    for (let i = 0; i < 10; i++) holo.renderFrame(0.02);
    assert.equal(holo.getState().glitchLevel, 2);
    assert.ok(holo.getState().transmitGlitch > 0);
    holo.clearYardDamage();
    assert.equal(holo.getState().glitchLevel, 0);
    holo.hideTransmission();
    assert.equal(holo.getState().transmitGlitch, 0);

    // Unmuted session: a voice analyser with signal drives the glitch on its own, and the
    // synthetic envelope is not added on top of it.
    let voiceByte = 0;
    const liveAnalyser = {
      frequencyBinCount: 128,
      getByteFrequencyData(buf) {
        buf.fill(voiceByte);
      },
    };
    const live = new HoloCommsController({ rootEl, audio: { getVoiceAnalyser: () => liveAnalyser } });
    live.setExternalLoop(true);
    live._reducedMotion = false;
    live.showTransmission({ faction: 'chitin', cue: 'unit_ready', durationMs: 6000, transmitMs: 1200 });
    // Byte 40 reads as level 40/255*1.8, and the drive is that times 1.35.
    voiceByte = 40;
    const steady = (40 / 255) * 1.8 * 1.35;
    for (let i = 0; i < 15; i++) live.renderFrame(0.02);
    for (let i = 0; i < 30; i++) {
      live.renderFrame(0.02);
      const g = live.getState().transmitGlitch;
      assert.ok(Math.abs(g - steady) < 0.02, `glitch follows the analyser, not the envelope (${g} vs ${steady})`);
    }
    // A loud line clamps at 1.
    voiceByte = 255;
    for (let i = 0; i < 20; i++) {
      live.renderFrame(0.02);
      const g = live.getState().transmitGlitch;
      assert.ok(g >= 0 && g <= 1, `glitch stays in 0..1 (${g})`);
    }
    assert.ok(live.getState().transmitGlitch > 0.95, 'a loud line drives the glitch near full');
    // The line ends: the analyser goes quiet and the feed settles.
    voiceByte = 0;
    for (let i = 0; i < 60; i++) live.renderFrame(0.02);
    assert.ok(live.getState().transmitGlitch < 0.01, 'glitch settles once the voice stops');
    live.destroy();

    // Reduced motion: phase frozen and every jitter input zero, frame after frame.
    holo._reducedMotion = true;
    holo.showTransmission({ faction: 'rustborn', cue: 'unit_ready', durationMs: 6000, transmitMs: 2000 });
    const phase = holo._phase;
    for (let i = 0; i < 30; i++) {
      holo.renderFrame(0.02);
      const fx = holo._lastFx;
      assert.equal(fx.still, true);
      assert.equal(fx.level, 0);
      assert.equal(fx.tear, 0);
      assert.equal(fx.burst, 0);
      assert.equal(fx.slip, 0);
      assert.equal(fx.hiccup, 0);
    }
    assert.equal(holo._phase, phase, 'phase holds still');
    holo.destroy();
  } finally {
    globalThis.document = prevDocument;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

/* ==========================================================================
 * Voice queue, captions and music bus fixes (#176 captions, #178 follow-up)
 * ========================================================================*/

/** A resume() that stays pending until the test settles it, like iOS after an interruption. */
function holdResume(ctx) {
  const calls = { count: 0, settle: null };
  ctx.resume = function () {
    calls.count++;
    return new Promise((resolve) => {
      calls.settle = () => {
        this.state = 'running';
        resolve();
      };
    });
  };
  return calls;
}

test('captions off: an audible line still emits its transmission, flagged captions:false (#176)', async () => {
  const h = setupVoiceTestAudio();
  const events = [];
  h.audio.onAnnouncement((ev) => events.push(ev));
  try {
    h.audio.ctx.currentTime = 10.0;
    h.audio.setCaptionsEnabled(false);
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await h.tick(0);
    assert.ok(h.activeVoice(), 'the voice plays');
    assert.equal(events.length, 1, 'the card still opens for an audible line');
    assert.equal(events[0].cue, 'under_attack');
    assert.equal(events[0].captions, false);
    assert.equal(events[0].audible, true);

    // Muted with captions off: nothing to hear and nothing to read, so the line is refused.
    await h.tick(lineSec() + 0.1);
    h.audio.clearAnnouncements({ resetCooldowns: true });
    h.audio.setMuted(true);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), false);
    assert.equal(events.length, 1);
  } finally {
    h.cleanup();
  }
});

test('HoloComms with captions off shows the card and portrait but no caption text and no log entry (#176)', () => {
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const rootEl = createMockElement('div');
  globalThis.document = {
    getElementById: (id) => (id === 'holo-comms-panel' ? rootEl : null),
    addEventListener() {},
    removeEventListener() {},
    createElement: (tag) => (tag === 'img' ? {} : createMockElement(tag)),
  };
  try {
    const holo = new HoloCommsController({ rootEl, audio: { getVoiceAnalyser: () => null } });
    holo.setExternalLoop(true);
    holo.setCaptionsEnabled(false);
    holo.showTransmission({ faction: 'chitin', cue: 'under_attack', transmitMs: 1500, captions: false });
    assert.equal(holo.getState().active, true, 'card opens');
    assert.equal(rootEl.hidden, false);
    assert.ok(rootEl.classList.contains('is-active'));
    const subtitleEl = rootEl.querySelector('.holo-comms-subtitle');
    assert.equal(subtitleEl.textContent, '', 'no caption text');
    assert.equal(holo.getCaptionHistory().length, 0, 'no caption log entry');
    holo._reducedMotion = false;
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      holo.renderFrame(0.02);
      peak = Math.max(peak, holo.getState().transmitGlitch);
    }
    assert.ok(peak > 0.1, `transmission glitch still runs (peak ${peak})`);

    // Captions back on: text and log return.
    holo.setCaptionsEnabled(true);
    holo.showTransmission({ faction: 'chitin', cue: 'under_attack', transmitMs: 1500, captions: true });
    assert.notEqual(subtitleEl.textContent, '');
    assert.equal(holo.getCaptionHistory().length, 1);
    holo.destroy();
  } finally {
    globalThis.document = prevDocument;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('voice queue runs on the wall clock: a frozen or missing AudioContext does not stall it (#178)', async () => {
  const h = setupVoiceTestAudio();
  try {
    // A suspended context's clock stands still.
    Object.defineProperty(h.audio.ctx, 'currentTime', { configurable: true, writable: true, value: 10.0 });
    h.audio.setMuted(true);
    h.audio.ctx.state = 'suspended';
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    // Only wall-clock time passes; the suspended context's clock stays at 10.0.
    await vi.advanceTimersByTimeAsync(8000);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['under_attack', 'ion_storm'],
      'the queued caption drains'
    );
    await vi.advanceTimersByTimeAsync(60000);
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'the cooldown expires');
  } finally {
    h.cleanup();
  }
});

test('voice cooldowns stamped before the AudioContext exists still expire after it is created (#178)', async () => {
  // First context creation: stamps taken before unlock must not hold cues after it.
  const g = setupVoiceTestAudio();
  const cues = [];
  g.audio.onAnnouncement((ev) => cues.push(ev.cue));
  try {
    const ctx = g.audio.ctx;
    await vi.advanceTimersByTimeAsync(60000);
    g.audio.ctx = null; // not unlocked yet
    assert.equal(g.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    assert.deepEqual(cues, ['under_attack'], 'caption before unlock');
    await vi.advanceTimersByTimeAsync(20000);
    g.audio.ctx = ctx;
    // A fresh context's clock starts near zero, far behind the wall clock.
    Object.defineProperty(ctx, 'currentTime', { configurable: true, writable: true, value: 0.05 });
    assert.equal(g.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'cooldown measured on one clock');
  } finally {
    g.cleanup();
  }
});

test('audible but suspended: the line waits for resume and then plays its voice (#178)', async () => {
  const h = setupVoiceTestAudio();
  const events = [];
  h.audio.onAnnouncement((ev) => events.push(ev));
  try {
    const resume = holdResume(h.audio.ctx);
    h.audio.ctx.currentTime = 10.0;
    h.audio.ctx.state = 'suspended';
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(events.length, 0, 'not consumed as a caption while resume is pending');
    assert.ok(resume.count >= 1, 'resume requested');
    resume.settle();
    await h.tick(0.2);
    assert.ok(h.activeVoice(), 'the voice clip plays after resume');
    assert.equal(events.length, 1);
    assert.equal(events[0].audible, true);
  } finally {
    h.cleanup();
  }
});

test('audible but suspended: when resume never settles, the line falls back to a caption (#178)', async () => {
  // Resume never settles: a caption after a short wait, not a lost line.
  const s = setupVoiceTestAudio();
  const sEvents = [];
  s.audio.onAnnouncement((ev) => sEvents.push(ev));
  try {
    holdResume(s.audio.ctx);
    s.audio.ctx.currentTime = 10.0;
    s.audio.ctx.state = 'suspended';
    assert.equal(s.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    await vi.advanceTimersByTimeAsync(500);
    assert.equal(sEvents.length, 0);
    await vi.advanceTimersByTimeAsync(1500);
    assert.equal(sEvents.length, 1, 'falls back to a caption');
    assert.equal(sEvents[0].audible, false);
    assert.equal(sEvents[0].captions, true);
  } finally {
    s.cleanup();
  }

  // Same with captions off: nothing is shown, and the line resumes if the context comes back in its TTL.
  const c = setupVoiceTestAudio();
  const cEvents = [];
  c.audio.onAnnouncement((ev) => cEvents.push(ev));
  try {
    const resume = holdResume(c.audio.ctx);
    c.audio.setCaptionsEnabled(false);
    c.audio.ctx.state = 'suspended';
    assert.equal(c.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    await vi.advanceTimersByTimeAsync(2000);
    assert.equal(cEvents.length, 0, 'no caption with captions off');
    assert.equal(c.audio._voiceQueue.length, 1, 'the Tier 4 line keeps its place until its TTL');
    resume.settle();
    await c.tick(0.2);
    assert.equal(cEvents.length, 1);
    assert.equal(cEvents[0].audible, true);
    assert.ok(c.activeVoice(), 'the voice plays once the context runs');
  } finally {
    c.cleanup();
  }
});

test('muted captions hold for the clip length, not 420 ms (#176)', async () => {
  const h = setupVoiceTestAudio({ clipSec: 2.0 });
  const events = [];
  h.audio.onAnnouncement((ev) => events.push(ev));
  try {
    h.audio.ctx.currentTime = 10.0;
    h.audio.setMuted(true);
    assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
    const clipLine = 2.0 / 0.96;
    assert.ok(Math.abs(events[0].durationSec - clipLine) < 0.01, `caption lasts the clip (${events[0].durationSec})`);
    await h.tick(clipLine - 0.05);
    assert.equal(h.audio._voicePlaying, true, 'first caption still holds');
    await h.tick(0.1 + 1.2);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['under_attack', 'ion_storm']
    );
  } finally {
    h.cleanup();
  }
});

test('UI clicks over the voice cap never evict alert pings or explosions; gains compare like with like (#178)', () => {
  const h = setupVoiceTestAudio();
  try {
    const audio = h.audio;
    audio.maxGlobalVoices = 3;
    const buf = audio.ctx.createBuffer(1, 128, 48000);
    for (const k of ['explosion_big', 'radar_ping_attack', 'click', 'select']) audio.samples.set(k, [buf]);
    audio.ctx.currentTime = 20;
    assert.equal(audio._playSample('explosion_big', { gain: 1 }), 'played');
    audio.ctx.currentTime = 20.01;
    assert.equal(audio._playSample('explosion_big', { gain: 0.9 }), 'played');
    audio.ctx.currentTime = 20.02;
    assert.equal(audio._playSample('radar_ping_attack', { gain: 1 }), 'played');
    const before = [...audio._activeVoiceMeta.values()].map((v) => v.key).sort();
    audio.ctx.currentTime = 20.1;
    audio.playClick();
    audio.ctx.currentTime = 20.2;
    audio.playSelect();
    const after = [...audio._activeVoiceMeta.values()].map((v) => v.key);
    for (const k of before) assert.ok(after.includes(k), `${k} survives the UI cue`);
    assert.ok(after.includes('click') && after.includes('select'), 'UI cues still play over the cap');
  } finally {
    h.cleanup();
  }
});

test('sample, synth and orbital voices record effectiveGain the same way: manifest gain x caller gain (#178)', () => {
  const h = setupVoiceTestAudio();
  try {
    const audio = h.audio;
    const buf = audio.ctx.createBuffer(1, 128, 48000);
    const metaFor = (key) => [...audio._activeVoiceMeta.values()].find((v) => v.key === key);
    const reset = () => {
      audio._activeVoices.clear();
      audio._activeVoiceMeta.clear();
      audio._synthExpiries.clear();
      audio._totalActiveVoices = 0;
    };
    // Off-screen orbital launch: caller gain 0.9. Sample path first, then the synth path.
    for (const [key, play] of [
      ['rocket_launch', () => audio.playRocketLaunch(null, null, 'ironbloom')],
      ['mechazilla_catch', () => audio.playMechazillaCatch(null, null, 'ironbloom')],
    ]) {
      const callGain = key === 'rocket_launch' ? 0.9 : 0.84;
      reset();
      audio.samples.set(key, [buf]);
      audio.ctx.currentTime += 5;
      assert.equal(audio._playSample(key, { gain: callGain }), 'played');
      const sampleGain = metaFor(key).effectiveGain;
      reset();
      audio.samples.delete(key);
      audio.ctx.currentTime += 5;
      play();
      const synth = metaFor(key);
      assert.ok(synth, `${key} synth voice tracked`);
      assert.ok(
        Math.abs(synth.effectiveGain - sampleGain) < 1e-9,
        `${key}: synth ${synth.effectiveGain} vs sample ${sampleGain}`
      );
    }
  } finally {
    h.cleanup();
  }
});

test('a voice is evicted only once the incoming sound will play; synth stop list is cleared (#178)', async () => {
  const h = setupVoiceTestAudio();
  try {
    const audio = h.audio;
    audio.maxGlobalVoices = 2;
    const buf = audio.ctx.createBuffer(1, 128, 48000);
    audio.samples.set('harvest', [buf]);
    audio.samples.set('shot_tracer', [buf]);
    audio.ctx.currentTime = 5;
    assert.equal(audio._playSample('harvest', { gain: 0.4 }), 'played');
    audio.ctx.currentTime = 5.01;
    assert.equal(audio._playSample('shot_tracer', { gain: 0.3 }), 'played');
    // An expansion cue with no sample and no synth fallback: nothing plays, nothing is evicted.
    audio.ctx.currentTime = 5.1;
    assert.equal(audio.playExpansionSfx('no_such_expansion_cue', { gain: 1 }), false);
    assert.deepEqual([...audio._activeVoiceMeta.values()].map((v) => v.key).sort(), ['harvest', 'shot_tracer']);
  } finally {
    h.cleanup();
  }
});

test('the synth stop list is released once a synth voice is built (#178)', async () => {
  const h = setupVoiceTestAudio();
  try {
    const audio = h.audio;
    audio.ctx.currentTime = 6;
    audio.playRocketLaunch(null, null, 'ironbloom');
    await Promise.resolve();
    assert.equal(audio._currentSynthStopFns, null, 'stop list released after the synth voice is built');
  } finally {
    h.cleanup();
  }
});

function setupMusicBus({ failDeckIndex = -1 } = {}) {
  const prevWindow = globalThis.window;
  const prevAudio = globalThis.Audio;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve({ ok: false });
  globalThis.Audio = class MockHtmlAudio {
    constructor() {
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
      this.readyState = 4;
      this.duration = 180;
      this.dataset = {};
    }
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };
  const baseClass = createMockAudioContextClass();
  let mediaCalls = 0;
  class MediaMockCtx extends baseClass {
    constructor(opts) {
      super(opts);
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    fire(type) {
      for (const fn of this.listeners.get(type) || []) fn({ type });
    }
    createMediaElementSource(el) {
      const idx = mediaCalls++;
      if (idx === failDeckIndex) throw new Error('media element already captured');
      return createMockNode({ mediaElement: el });
    }
  }
  globalThis.window = { AudioContext: MediaMockCtx };
  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  const restore = () => {
    music._clearErrorRetryTimer?.();
    globalThis.window = prevWindow;
    globalThis.Audio = prevAudio;
    globalThis.fetch = prevFetch;
  };
  return { music, audio, restore };
}

test('ending a match during a cataclysm settles on ambient music, even with combat heat (#178)', () => {
  const { music, audio, restore } = setupMusicBus();
  try {
    audio.unlock();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    music.setContext({ mode: 'cataclysm' });
    music.notifyCombat(8, true);
    music.setContext({ mode: 'ambient', matchOver: true });
    assert.equal(music.getState().mode, 'ambient', 'end screen is not battle music');
    for (let i = 0; i < 40; i++) music.update(0.1);
    assert.equal(music.getState().mode, 'ambient', 'and does not climb back to battle');
  } finally {
    restore();
  }
});

test('music mute, pause, unmute keeps the pause low-pass; defeat filters rather than silences (#178)', () => {
  const { music, audio, restore } = setupMusicBus();
  try {
    audio.unlock();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    music.setMuted(true);
    music.setPauseMuted(true);
    music.setMuted(false);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 520, 'paused music is low-passed after unmute');
    music.setPauseMuted(false);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 20000);
  } finally {
    restore();
  }
});

test('defeat low-passes the music bus without pulling it to near silence (#178)', () => {
  const { music, audio, restore } = setupMusicBus();
  try {
    audio.unlock();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    audio.fadeOutForDefeat(1.2);
    assert.equal(audio.musicLowpass.frequency.lastTarget, 420);
    assert.ok(
      audio.musicGain.gain.lastTarget >= 0.4,
      `defeat keeps the music audible (${audio.musicGain.gain.lastTarget})`
    );
  } finally {
    restore();
  }
});

test('music decks that attached keep playing when a later deck fails to attach (#178)', () => {
  const { music, audio, restore } = setupMusicBus({ failDeckIndex: 1 });
  try {
    audio.unlock();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    const attached = music._decks.find((d) => d && d._mediaSource);
    assert.ok(attached, 'deck 0 attached');
    // Point the active deck at the attached one and settle levels.
    music._activeIdx = music._decks.indexOf(attached);
    music._fade.active = false;
    music._applyDeckVolumes();
    assert.ok(attached._gainNode.gain.value > 0, `captured deck is not left silent (${attached._gainNode.gain.value})`);
  } finally {
    restore();
  }
});

test('the shared AudioContext resumes from gestures and state changes even with SFX muted (#178)', () => {
  const { music, audio, restore } = setupMusicBus();
  try {
    audio.unlock();
    music.unlock();
    audio.setMuted(true);
    const resume = holdResume(audio.ctx);
    audio.ctx.state = 'interrupted';
    audio.unlock(); // a later gesture
    assert.equal(resume.count, 1, 'a gesture resumes an interrupted context with SFX muted');
    resume.settle();
  } finally {
    restore();
  }
});

test('the shared AudioContext asks to resume when its state drops to suspended (#178)', () => {
  const { music, audio, restore } = setupMusicBus();
  try {
    audio.unlock();
    music.unlock();
    audio.setMuted(true);
    const resume2 = holdResume(audio.ctx);
    audio.ctx.state = 'suspended';
    audio.ctx.fire('statechange');
    assert.equal(resume2.count, 1, 'statechange to suspended asks to resume');
  } finally {
    restore();
  }
});

test('holo-comms has a narrow-window rule that keeps it right of the alert stack (#176)', () => {
  const css = fs.readFileSync(path.join(import.meta.dirname, '..', 'styles', 'hud', 'responsive.css'), 'utf8');
  assert.match(css, /#holo-comms-panel\s*\{[^}]*left:/, 'a responsive rule keeps holo-comms right of the alert stack');
  assert.match(
    css,
    /@container holo-comms \(max-width: 250px\)[\s\S]*?\.holo-comms-meter\s*\{\s*display: none;/,
    'the narrowed card drops the meter instead of clipping its header'
  );
  // holo-comms stays a polite live region: voiced lines without an alert chip must still be read.
  const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /id="holo-comms-panel"[^>]*aria-live="polite"/);
  const holo = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'ui', 'holoComms.ts'), 'utf8');
  assert.doesNotMatch(holo, /setAttribute\?\.\('aria-live'/);
});

test('a Tier 1 line starts even when the wall clock moves between enqueue and drain (#178)', async () => {
  const h = setupVoiceTestAudio();
  const realNow = performance.now;
  try {
    // A real clock moves a little on every read; fake timers hold it still.
    let drift = 0;
    performance.now = function () {
      drift += 0.5;
      return realNow.call(performance) + drift;
    };
    assert.equal(h.audio.playAnnouncement('unit_ready', 'ironbloom'), true);
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(h.audio._activeAnnouncement?.cue, 'unit_ready', 'the Tier 1 line is not pruned on its way in');
  } finally {
    performance.now = realNow;
    h.cleanup();
  }
});

test('a sample with no buffer evicts nothing at the voice cap (#178)', () => {
  const h = setupVoiceTestAudio();
  try {
    const audio = h.audio;
    audio.maxGlobalVoices = 1;
    const buf = audio.ctx.createBuffer(1, 128, 48000);
    audio.samples.set('harvest', [buf]);
    audio.samples.set('explosion_big', [undefined]);
    audio.ctx.currentTime = 5;
    assert.equal(audio._playSample('harvest', { gain: 0.4 }), 'played');
    audio.ctx.currentTime = 5.1;
    assert.equal(audio._playSample('explosion_big', { gain: 1 }), 'missing');
    assert.deepEqual(
      [...audio._activeVoiceMeta.values()].map((v) => v.key),
      ['harvest'],
      'the harvest voice keeps playing'
    );
  } finally {
    h.cleanup();
  }
});

test('Issue #223: VoiceCommander processLocally false-positive guard & make/deploy/queue building fallthrough', async () => {
  // 1. make/deploy/queue <building> falls through to building match, while strict train <building> stays null
  assert.deepEqual(voiceResult('make refinery'), { action: 'build', params: { buildingType: 'refinery' } });
  assert.deepEqual(voiceResult('deploy turret'), { action: 'build', params: { buildingType: 'turret' } });
  assert.deepEqual(voiceResult('queue barracks'), { action: 'build', params: { buildingType: 'droidbay' } });
  assert.deepEqual(voiceResult('make tank'), { action: 'train', params: { unitType: 'tank', count: 1 } });
  assert.equal(voiceResult('train power'), null);

  // 2. When SpeechRecognition does not expose processLocally on the instance, localActive must remain false
  class LegacySpeechRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
    }
    start() {
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
  }
  const prevSR = globalThis.SpeechRecognition;
  const prevWSR = globalThis.webkitSpeechRecognition;
  globalThis.SpeechRecognition = LegacySpeechRecognition;
  delete globalThis.webkitSpeechRecognition;
  try {
    const vc = new VoiceCommander({ enabled: true, processLocally: true });
    assert.equal(vc.start(), true);
    assert.equal(vc.getState().localActive, false, 'legacy SpeechRecognition must not report localActive: true');
    vc.destroy();
  } finally {
    globalThis.SpeechRecognition = prevSR;
    globalThis.webkitSpeechRecognition = prevWSR;
  }
});

test('Issue #222: Web Audio nodes disconnect onended without leaks and track true synth duration', async () => {
  const { SFX_MANIFEST, CORE_PRELOAD_KEYS } = await import('../src/engine/audio.js');
  for (const key of CORE_PRELOAD_KEYS) {
    assert.ok(SFX_MANIFEST[key], `CORE_PRELOAD_KEYS entry "${key}" must exist in SFX_MANIFEST`);
  }

  const baseClass = createMockAudioContextClass();
  let activeConnections = 0;
  const createdSources = [];
  const createdOscs = [];
  class LeakCheckAudioCtx extends baseClass {
    _track(node) {
      let connected = false;
      const origConnect = node.connect;
      const origDisconnect = node.disconnect;
      node.connect = function (...args) {
        if (!connected) {
          connected = true;
          activeConnections++;
        }
        return origConnect?.apply(this, args);
      };
      node.disconnect = function (...args) {
        if (connected) {
          connected = false;
          activeConnections--;
        }
        return origDisconnect?.apply(this, args);
      };
      return node;
    }
    createGain() {
      return this._track(super.createGain());
    }
    createBiquadFilter() {
      return this._track(super.createBiquadFilter());
    }
    createWaveShaper() {
      return this._track(super.createWaveShaper());
    }
    createStereoPanner() {
      return this._track(
        createMockNode({
          pan: createMockAudioParam(0),
        })
      );
    }
    createIIRFilter() {
      return this._track(createMockNode());
    }
    createOscillator() {
      const osc = this._track(
        createMockNode({
          type: 'sine',
          frequency: createMockAudioParam(440),
          onended: null,
          start() {},
          stop() {},
        })
      );
      createdOscs.push(osc);
      return osc;
    }
    createBufferSource() {
      const src = this._track(
        createMockNode({
          buffer: null,
          loop: false,
          playbackRate: createMockAudioParam(1),
          onended: null,
          start() {},
          stop() {},
        })
      );
      createdSources.push(src);
      return src;
    }
  }

  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: LeakCheckAudioCtx };
  globalThis.fetch = () => Promise.resolve({ ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
  try {
    const audio = new AudioEngine();
    audio.unlock();
    const baseline = activeConnections;
    const buf = audio.ctx.createBuffer(1, 256, 48000);
    audio.samples.set('explosion_small', [buf]);
    audio._noiseBuffer = buf;

    const flushEnded = () => {
      while (createdSources.length > 0) {
        createdSources.pop().onended?.();
      }
      while (createdOscs.length > 0) {
        createdOscs.pop().onended?.();
      }
    };

    for (let i = 0; i < 40; i++) {
      audio._playSample('explosion_small', { gain: 0.4, pan: 0.25 });
      audio.playStaticBurst(0.05, 0.2);
      audio._playVoiceChirp('ironbloom', false);
      flushEnded();
    }
    assert.equal(
      activeConnections,
      baseline,
      `Per-SFX transient nodes leaked across 40 plays (remaining=${activeConnections - baseline})`
    );

    // Warm persistent distance filter cache once, then assert repeated plays leak zero nodes
    audio.ctx.currentTime = 8.0;
    audio.playExpansionSfx('orbital_reentry', { wx: 20, wz: 20 });
    flushEnded();
    const afterWarm = activeConnections;

    // Expansion synth fallback tracks true > 0.35s duration and disconnects bus/shaper on end
    audio.maxGlobalVoices = 8;
    audio.ctx.currentTime = 10.0;
    audio.playExpansionSfx('orbital_reentry', { wx: 20, wz: 20 });
    const expiry = [...audio._synthExpiries.values()].find((v) => v.key === 'orbital_reentry');
    assert.ok(expiry && expiry.expiresAt - 10.0 > 1.0, 'orbital_reentry synth must track true duration > 1s');
    flushEnded();
    assert.equal(activeConnections, afterWarm, 'Expansion synth bus and nodes must disconnect when all sources end');
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
  }
});

test('Issue #222: silent cues reconnected, discovery stinger fixed, MusicEngine previewFaction & stinger volumes, Safari interrupted & Wave 2 audio', async () => {
  const { resolveDiscoveryStinger, SOUNDTRACK_CATALOG } = await import('../src/engine/music.js');
  const { DisasterSystem } = await import('../src/game/disasterSystem.js');

  // 1. DISCOVERY_STINGERS landfill_flare_pit
  assert.equal(resolveDiscoveryStinger('landfill_flare_pit')?.id, 'geothermal-flare');

  // 2. DisasterSystem emits wreckage_fire on hulk smoke tick
  const audioEvents = [];
  const ds = new DisasterSystem({
    seed: 1337,
    pushEffect: () => {},
    pushAudioEvent: (kind, data) => audioEvents.push({ kind, ...(data || {}) }),
  });
  ds.crashedHulks = [{ wx: 42, wy: 1, wz: 84 }];
  ds._wreckSmokeTimer = 0.01;
  ds.update(0.05);
  assert.equal(audioEvents[0]?.kind, 'wreckage_fire', 'DisasterSystem wreckage tick must emit wreckage_fire');

  // 3. main.ts dispatches sleeper_sprung, cryo_flash_boil, cryo_sealed, cache_drop, salvage_scrapped & yard_lost
  const mainSrc = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'main.ts'), 'utf8');
  for (const cue of [
    'sleeper_sprung',
    'cryo_flash_boil',
    'cryo_sealed',
    'cache_drop',
    'salvage_scrapped',
    'yard_lost',
  ]) {
    assert.ok(mainSrc.includes(`'${cue}'`), `main.ts must handle audio cue "${cue}"`);
  }

  // 4. MusicEngine.previewFaction selects faction ambient theme & _applyDeckVolumes syncs active stinger elements
  const { music, audio, restore } = setupMusicBus();
  try {
    music.unlock();
    for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
      music.previewFaction(fac);
      const bag = music._resetShuffleBag('menu');
      assert.equal(
        bag[0],
        SOUNDTRACK_CATALOG.factions[fac].ambient,
        `previewFaction(${fac}) must lead menu pool with faction theme`
      );
    }

    music.unlocked = true;
    music.muted = false;
    music.volume = 0.8;
    music.masterVolume = 1.0;
    music.playDiscoveryStinger('geothermal-flare');
    assert.ok(music._stingerEl && music._stingerEl.volume > 0.7);
    music.setMuted(true);
    assert.equal(music._stingerEl.volume, 0, 'Muting must silence an active discovery stinger');
    music.setMuted(false);
    music.setVolume(0.5);
    assert.ok(Math.abs(music._stingerEl.volume - 0.5 * 0.9) < 1e-6);

    music.playIntroStinger('ashfall_crater');
    assert.ok(music._introStingerEl && music._introStingerEl.volume > 0);
    music.setMuted(true);
    assert.equal(music._introStingerEl.volume, 0, 'Muting must silence an active intro stinger');

    // 5. AmbienceAudioEngine resumes Safari 'interrupted' context
    const ambience = new AmbienceAudioEngine();
    let resumed = 0;
    const fakeAmbCtx = {
      state: 'interrupted',
      currentTime: 0,
      destination: createMockNode(),
      createGain: () => createMockNode({ gain: createMockAudioParam(1) }),
      createBiquadFilter: () =>
        createMockNode({ type: 'lowpass', frequency: createMockAudioParam(1000), Q: createMockAudioParam(0.7) }),
      resume() {
        resumed++;
        this.state = 'running';
        return Promise.resolve();
      },
    };
    ambience.unlock(fakeAmbCtx);
    assert.equal(resumed, 1, 'AmbienceAudioEngine.unlock must resume an interrupted AudioContext');

    // 6. Wave 2 factions aurelia & rustborn have dedicated drone/accent/vocoder branches
    audio.unlock();
    const origFilter = audio.ctx.createBiquadFilter.bind(audio.ctx);
    const createdFilterTypes = [];
    audio.ctx.createBiquadFilter = () => {
      const f = origFilter();
      createdFilterTypes.push(f);
      return f;
    };
    audio.ctx.createDelay = () => createMockNode({ delayTime: createMockAudioParam(0) });
    audio.ctx.createWaveShaper = () => createMockNode({ curve: null, oversample: 'none' });
    audio.ctx.createOscillator = () =>
      createMockNode({ type: 'sine', frequency: createMockAudioParam(440), onended: null, start() {}, stop() {} });
    const dummySrc = createMockNode({ playbackRate: createMockAudioParam(1) });
    const dummyEnv = audio.ctx.createGain();
    audio._buildRoboticVocoderChain(dummySrc, 'aurelia', 2.0, dummyEnv);
    const aureliaFilters = createdFilterTypes.map((f) => f.type);
    assert.ok(aureliaFilters.includes('highpass'), 'aurelia vocoder branch adds shimmer highpass');

    createdFilterTypes.length = 0;
    audio._buildRoboticVocoderChain(dummySrc, 'rustborn', 2.0, dummyEnv);
    assert.doesNotThrow(() => {
      audio.playDroneLaunch('aurelia');
      audio.playDroneLaunch('rustborn');
      audio.playDroneReturn('aurelia');
      audio.playDroneReturn('rustborn');
      audio._playFactionAccent('aurelia', 0.4, 0, true);
      audio._playFactionAccent('rustborn', 0.4, 0, true);
    });
  } finally {
    restore();
  }
});
