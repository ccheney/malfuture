import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AudioEngine, VOICE_CUES, computeSpatialParams } from '../src/engine/audio.js';
import {
  AmbienceAudioEngine,
  SOUND_BED_URLS,
  AMBIENCE_ONESHOT_URLS,
  selectAmbienceSlotAssignments,
} from '../src/engine/ambienceAudio.js';
import { MusicEngine } from '../src/engine/music.js';
import { VoiceCommander, parseVoiceCommand, SPEECH_BIASING_PHRASES } from '../src/game/voiceCommander.js';
import { HoloCommsController, FACTION_HOLO_PROFILES, getTransmissionMetaForCue } from '../src/ui/holoComms.js';
import { playExpansionSynthFallback } from '../src/engine/expansionAudio.js';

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
    assert.equal(audio._canPlayVoice('shot_tracer'), false, 'Rapid non-critical tracer must shed at level 2');
    assert.equal(audio._canPlayVoice('alert'), true, 'Critical alert cues must remain preserved under shedding');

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

    for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
      holo.showTransmission({ faction: fac, cue: 'voice_online', durationMs: 1200 });
      assert.equal(rootEl.dataset.faction, fac);
      assert.equal(rootEl.classList.contains('is-active'), true);
      assert.equal(holo.getState().faction, fac);
    }

    // Yard damage glitch state escalation
    holo.notifyYardDamage(0.8);
    assert.equal(holo.getState().glitchLevel, 1);
    assert.equal(rootEl.classList.contains('is-glitch-light'), true);
    assert.equal(rootEl.dataset.signal, 'interference');

    holo.notifyYardDamage(0.45);
    assert.equal(holo.getState().glitchLevel, 2);
    assert.equal(rootEl.classList.contains('is-glitch-heavy'), true);
    assert.equal(rootEl.dataset.signal, 'degraded');

    holo.notifyYardDamage(0.2);
    assert.equal(holo.getState().glitchLevel, 3);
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
        { x: 122, z: 120, kind: 'mist', intensity: 0.9, sound: 'amb_relic_hum' }, // ~35m -> crystal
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
    assert.equal(openLandBeds[0].bedKind, 'crystal');

    // Verify all 10 beds & 5 one-shots URLs are exposed
    assert.equal(Object.keys(SOUND_BED_URLS).length, 10);
    assert.equal(Object.keys(AMBIENCE_ONESHOT_URLS).length, 5);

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

test('ElevenLabs ambience beds & one-shots (#91): all 10 looping beds and 5 one-shots exist as non-empty MP3s', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const bedEntries = Object.entries(SOUND_BED_URLS);
  const oneShotEntries = Object.entries(AMBIENCE_ONESHOT_URLS);
  assert.equal(bedEntries.length, 10, `Expected 10 ambience bed URLs, got ${bedEntries.length}`);
  assert.equal(oneShotEntries.length, 5, `Expected 5 ambience one-shot URLs, got ${oneShotEntries.length}`);

  for (const [id, url] of bedEntries) {
    const abs = path.join(rootDir, url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing ElevenLabs ambience bed MP3 for ${id}: ${url}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 200_000, `Expected 22s loop bed ${url} > 200 KB, got ${stat.size} bytes`);
  }

  for (const [id, url] of oneShotEntries) {
    const abs = path.join(rootDir, url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing ElevenLabs ambience one-shot MP3 for ${id}: ${url}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 40_000, `Expected one-shot ${url} > 40 KB, got ${stat.size} bytes`);
  }
});
