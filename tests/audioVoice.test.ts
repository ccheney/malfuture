import { appSource } from './appSource.js';
import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AudioEngine,
  FACTION_AUDIO_PROFILES,
  VOICE_CUES,
  VOICE_COOLDOWNS,
  VOICE_PRIORITY,
  VOICE_CATEGORY,
  VOICE_CATEGORY_COOLDOWNS,
  VOICE_MULTI_VARIANT_CUES,
  getVoiceFallbackUrls,
  tuneVocoderForLocale,
  shouldVoiceAnnounceEvent,
  computeSpatialParams,
  type AnnouncementEvent,
  type VoiceCategory,
  type VocoderProfile,
} from '../src/engine/audio.js';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../src/i18n/types.js';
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
  SILENT_AMBIENCE_SOUNDS,
  collectMapAmbienceBeds,
  selectAmbienceSlotAssignments,
  type AmbienceCandidate,
  type AmbienceUpdateInput,
} from '../src/engine/ambienceAudio.js';
import { mp3DurationSeconds } from './helpers.js';
import { createFakeElement, type FakeElement } from './testDom.js';
import { createProxyCanvas2dCtx, overrideGlobals } from './uiBatchHelpers.js';
import { MusicEngine } from '../src/engine/music.js';
import {
  VoiceCommander,
  parseVoiceCommand,
  SPEECH_BIASING_PHRASES,
  type SpeechRecognitionCtorLike,
  type VoiceCommandResult,
} from '../src/game/voiceCommander.js';
import type { RelicSystem } from '../src/game/relicSystem.js';
import { HoloCommsController, FACTION_HOLO_PROFILES, getTransmissionMetaForCue } from '../src/ui/holoComms.js';
import { EXPANSION_SFX_MANIFEST, playExpansionSynthFallback } from '../src/engine/expansionAudio.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { FACTION_LORE, PLAYABLE_FACTIONS } from '../src/game/factionLore.js';
import type { FactionId } from '../src/game/types.js';

interface MockAudioParam {
  value: number;
  lastTarget: number | null;
  lastTau: number | null;
  ramps: Array<[number, number]>;
  cancelScheduledValues(cancelTime?: number): void;
  setTargetAtTime(target: number, startTime: number, tau: number): void;
  setValueAtTime(val: number, startTime?: number): void;
  linearRampToValueAtTime(val: number, endTime?: number): void;
  exponentialRampToValueAtTime(val: number, endTime?: number): void;
}

interface MockAudioNode {
  connect(dest?: unknown): MockAudioNode;
  disconnect(): void;
}

type MockGainNode = MockAudioNode & {
  gain: MockAudioParam;
  disconnected?: boolean;
};

type MockBiquadFilterNode = MockAudioNode & {
  type: BiquadFilterType;
  frequency: MockAudioParam;
  Q: MockAudioParam;
  gain: MockAudioParam;
};

interface MockAudioBuffer {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  duration: number;
  getChannelData(ch: number): Float32Array;
}

type MockBufferSourceNode = MockAudioNode & {
  buffer: MockAudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  onended: (() => void) | null;
  startAt?: number | null;
  stopAt?: number | null;
  ended?: boolean;
  stopCalls?: Array<number | undefined>;
  start(when?: number): void;
  stop(when?: number): void;
};

type MockOscillatorNode = MockAudioNode & {
  type: OscillatorType;
  frequency: MockAudioParam;
  onended: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
};

interface MockAudioContextOpts {
  latencyHint?: string;
  renderSizeHint?: string;
}

interface MockAudioContextLike {
  state: AudioContextState | 'interrupted';
  sampleRate: number;
  currentTime: number;
  baseLatency: number;
  outputLatency: number;
  renderQuantumSize: number;
  destination: MockAudioNode;
  playbackStats?: Record<string, number>;
  resume(): Promise<void>;
  createGain(): MockGainNode;
  createAnalyser(): MockAudioNode & {
    fftSize: number;
    smoothingTimeConstant: number;
    frequencyBinCount: number;
    getByteFrequencyData(arr: Uint8Array): void;
  };
  createBiquadFilter(): MockBiquadFilterNode;
  createDynamicsCompressor(): MockAudioNode & {
    threshold: MockAudioParam;
    knee: MockAudioParam;
    ratio: MockAudioParam;
    attack: MockAudioParam;
    release: MockAudioParam;
  };
  createWaveShaper(): MockAudioNode & { curve: Float32Array | null; oversample: OverSampleType };
  createConvolver(): MockAudioNode & { buffer: MockAudioBuffer | null };
  createDelay?(): MockAudioNode & { delayTime: MockAudioParam };
  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer;
  createBufferSource(): MockBufferSourceNode;
  createStereoPanner(): MockAudioNode & { pan: MockAudioParam };
  createOscillator(): MockOscillatorNode;
  decodeAudioData(): Promise<MockAudioBuffer>;
  fire?(type: string): void;
}

interface AudioEngineInternals {
  ctx: MockAudioContextLike | null;
  samples: Map<string, Array<AudioBuffer | undefined>>;
  listener: { x: number; z: number; height: number; yaw: number };
  muted: boolean;
  volume: number;
  masterVolume: number;
  maxGlobalVoices: number;
  airLowpass: { frequency: MockAudioParam } | null;
  musicLowpass: { frequency: MockAudioParam } | null;
  musicGain: { gain: MockAudioParam } | null;
  _totalActiveVoices: number;
  _activeVoices: Map<string, number>;
  _activeVoiceMeta: Map<number, { key: string; effectiveGain: number }>;
  _synthExpiries: Map<number, { key: string; expiresAt: number }>;
  _currentSynthStopFns: Array<() => void> | null;
  _noiseBuffer: AudioBuffer | null;
  _voiceBuffers: Map<string, AudioBuffer>;
  _voiceVariants: Map<string, AudioBuffer[]>;
  _voicePlaying: boolean;
  _activeVoiceSource: MockBufferSourceNode | null;
  _activeVoiceEnvelope: MockGainNode | null;
  _activeAnnouncement: { cue: string; catCooldown: number } | null;
  _voiceQueue: Array<{ cue: string }>;
  _voiceSafetyTimer: ReturnType<typeof setTimeout> | null;
  _voiceDrainTimer: ReturnType<typeof setTimeout> | null;
  _admitVoice(key: string, ignoreGlobalCap: boolean, effectiveGain: number): unknown;
  _effectiveGain(key: string): number;
  _spatialParams(
    wx: number,
    wz: number,
    opts?: Record<string, unknown>
  ): { gain: number; pan: number; airFreq: number; audible: boolean; dist: number };
  _fetchDecodeVoice(faction: string, cue: string, locale?: SupportedLocale): Promise<AudioBuffer | null>;
  _loadVoiceBuffer(faction: string, cue: string, locale?: SupportedLocale): Promise<AudioBuffer | null>;
  _ready: () => boolean;
  _playSample: (cue: string, opts?: Record<string, unknown>) => string;
  _routeGain(node: unknown, opts?: Record<string, unknown>): void;
  _playVoiceChirp(faction: string): number;
  _buildRoboticVocoderChain(
    src: unknown,
    faction: string,
    stopAt: number,
    env: unknown,
    locale?: SupportedLocale
  ): () => void;
  _playFactionAccent(
    category: 'ui' | 'select' | 'weapon' | 'explosion' | 'build',
    faction: string,
    sp?: { gain: number; pan: number; airFreq: number }
  ): void;
}

interface AmbienceSlotInternal {
  bedKind: string | null;
  gainNode: MockGainNode;
  panner: { pan: MockAudioParam };
  airFilter: { frequency: MockAudioParam };
  fadingOut: boolean;
  fogFading: boolean;
  targetAirFreq: number;
}

interface AmbienceInternals {
  _slots: AmbienceSlotInternal[];
}

interface MusicDeckInternal extends MockHtmlAudio {
  _gainNode: MockGainNode;
  _mediaSource?: unknown;
}

interface MusicEngineInternals {
  _webAudioConnected: boolean;
  _decks: MusicDeckInternal[];
  _activeIdx: number;
  _fade: { active: boolean };
  _stingerEl: MockHtmlAudio | null;
  _introStingerEl: MockHtmlAudio | null;
  _clearErrorRetryTimer(): void;
  _applyDeckVolumes(): void;
  _resetShuffleBag(mode: string): string[];
}

interface HoloInternals {
  _phase: number;
  _reducedMotion: boolean;
  _lastFx: { still: boolean; level: number; tear: number; burst: number; slip: number; hiccup: number };
}

interface HoloMockElement extends FakeElement {
  _children: Map<string, HoloMockElement>;
}

const audioInternals = (audio: AudioEngine): AudioEngineInternals => audio as unknown as AudioEngineInternals;
const ambienceInternals = (ambience: AmbienceAudioEngine): AmbienceInternals =>
  ambience as unknown as AmbienceInternals;
const musicInternals = (music: MusicEngine): MusicEngineInternals => music as unknown as MusicEngineInternals;
const holoInternals = (holo: HoloCommsController): HoloInternals => holo as unknown as HoloInternals;

class MockHtmlAudio {
  volume = 1;
  currentTime = 0;
  paused = true;
  readyState = 4;
  duration = 180;
  dataset: Record<string, string> = {};
  addEventListener(): void {}
  removeEventListener(): void {}
  load(): void {}
  pause(): void {
    this.paused = true;
  }
  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
}

function createMockAudioParam(initial = 0): MockAudioParam {
  return {
    value: initial,
    lastTarget: null,
    lastTau: null,
    ramps: [],
    cancelScheduledValues() {},
    setTargetAtTime(target: number, _t: number, tau: number) {
      this.value = target;
      this.lastTarget = target;
      this.lastTau = tau;
    },
    setValueAtTime(val: number) {
      this.value = val;
    },
    linearRampToValueAtTime(val: number, endTime?: number) {
      this.value = val;
      if (typeof endTime === 'number') this.ramps.push([val, endTime]);
    },
    exponentialRampToValueAtTime(val: number) {
      this.value = val;
    },
  };
}

function createMockNode(): MockAudioNode;
function createMockNode<T extends Record<string, unknown>>(extra: T): MockAudioNode & T;
function createMockNode<T extends Record<string, unknown>>(extra?: T): MockAudioNode & Partial<T> {
  return {
    connect() {
      return this;
    },
    disconnect() {},
    ...(extra || {}),
  } as unknown as MockAudioNode & Partial<T>;
}

function createMockAudioContextClass({
  rejectHardwareHint = false,
  playbackStats = null,
}: {
  rejectHardwareHint?: boolean;
  playbackStats?: Record<string, number> | null;
} = {}) {
  const calls: Array<MockAudioContextOpts | undefined> = [];
  class MockAudioContext implements MockAudioContextLike {
    static _calls = calls;
    state: AudioContextState | 'interrupted';
    sampleRate: number;
    currentTime: number;
    baseLatency: number;
    outputLatency: number;
    renderQuantumSize: number;
    destination: MockAudioNode;
    playbackStats?: Record<string, number>;

    constructor(opts?: MockAudioContextOpts) {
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
    resume(): Promise<void> {
      this.state = 'running';
      return Promise.resolve();
    }
    createGain(): MockGainNode {
      return createMockNode({ gain: createMockAudioParam(1) });
    }
    createAnalyser() {
      return createMockNode({
        fftSize: 256,
        smoothingTimeConstant: 0.7,
        frequencyBinCount: 128,
        getByteFrequencyData(arr: Uint8Array) {
          arr.fill(64);
        },
      });
    }
    createBiquadFilter(): MockBiquadFilterNode {
      return createMockNode({
        type: 'lowpass' as BiquadFilterType,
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
      return createMockNode({ curve: null as Float32Array | null, oversample: 'none' as OverSampleType });
    }
    createConvolver() {
      return createMockNode({ buffer: null as MockAudioBuffer | null });
    }
    createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(ch: number) {
          return data[ch];
        },
      };
    }
    createBufferSource(): MockBufferSourceNode {
      return createMockNode({
        buffer: null as MockAudioBuffer | null,
        loop: false,
        playbackRate: createMockAudioParam(1),
        onended: null as (() => void) | null,
        start() {},
        stop() {},
      });
    }
    createStereoPanner() {
      return createMockNode({
        pan: createMockAudioParam(0),
      });
    }
    createOscillator(): MockOscillatorNode {
      return createMockNode({
        type: 'sine' as OscillatorType,
        frequency: createMockAudioParam(440),
        onended: null as (() => void) | null,
        start() {},
        stop() {},
      });
    }
    decodeAudioData(): Promise<MockAudioBuffer> {
      return Promise.resolve(this.createBuffer(1, 128, 48000));
    }
  }
  return MockAudioContext;
}

function createMockElement(tagName = 'div'): HoloMockElement {
  const el = createFakeElement(tagName) as HoloMockElement;
  el.width = 156;
  el.height = 156;
  el._children = new Map<string, HoloMockElement>();
  let innerHtml = '';
  el.getContext = () => createProxyCanvas2dCtx() as unknown as ReturnType<FakeElement['getContext']>;
  el.querySelector = (sel: string) => el._children.get(sel) || null;
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    enumerable: true,
    get: () => innerHtml,
    set: (val: string) => {
      innerHtml = String(val);
      if (innerHtml.includes('holo-comms-canvas')) {
        const canvas = createMockElement('canvas');
        el._children.set('.holo-comms-canvas', canvas);
        el._children.set('canvas', canvas);
        el._children.set('.holo-comms-title', createMockElement('div'));
        el._children.set('.holo-comms-subtitle', createMockElement('div'));
        el._children.set('.holo-comms-faction', createMockElement('span'));
        el._children.set('.holo-comms-signal', createMockElement('span'));
      }
      if (innerHtml.includes('defeat-static-canvas')) {
        const canvas = createMockElement('canvas');
        el._children.set('.defeat-static-canvas', canvas);
        el._children.set('canvas', canvas);
        el._children.set('.defeat-signal-label', createMockElement('div'));
      }
    },
  });
  return el;
}

function installMockAudioGlobals(
  AudioContextCtor: unknown = createMockAudioContextClass(),
  extra: Record<string, unknown> = {}
): () => void {
  return overrideGlobals({
    window: { AudioContext: AudioContextCtor },
    fetch: () => Promise.resolve({ ok: false, status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }),
    ...extra,
  });
}

function createUnlockedAmbience(maxSlots = 5) {
  const restore = installMockAudioGlobals();
  const ambience = new AmbienceAudioEngine({ maxSlots });
  ambience.unlock();
  return {
    ambience,
    cleanup() {
      ambience.destroy();
      restore();
    },
  };
}

function installHoloDocEnv({ trackRaf = false }: { trackRaf?: boolean } = {}) {
  const rootEl = createMockElement('div');
  const overlayEl = createMockElement('div');
  const listenerHost = createFakeElement('document');
  let rafSeq = 0;
  const scheduledRafs = new Map<number, FrameRequestCallback>();
  const canceledRafs: number[] = [];

  const restore = overrideGlobals({
    requestAnimationFrame: trackRaf
      ? (fn: FrameRequestCallback) => {
          const id = ++rafSeq;
          scheduledRafs.set(id, fn);
          return id;
        }
      : () => 0,
    cancelAnimationFrame: trackRaf
      ? (id: number) => {
          canceledRafs.push(id);
          scheduledRafs.delete(id);
        }
      : () => {},
    document: {
      getElementById(id: string) {
        if (id === 'holo-comms-panel') return rootEl;
        if (id === 'defeat-signal-loss-overlay') return overlayEl;
        return null;
      },
      addEventListener: listenerHost.addEventListener.bind(listenerHost),
      removeEventListener: listenerHost.removeEventListener.bind(listenerHost),
      createElement: (tag: string) => (tag === 'img' ? {} : createMockElement(tag)),
    },
  });

  return { rootEl, overlayEl, scheduledRafs, canceledRafs, restore };
}

function setupMusicBus({ failDeckIndex = -1 }: { failDeckIndex?: number } = {}) {
  const baseClass = createMockAudioContextClass();
  let mediaCalls = 0;
  class MediaMockCtx extends baseClass {
    listeners = new Map<string, Set<(ev: { type: string }) => void>>();
    addEventListener(type: string, fn: (ev: { type: string }) => void): void {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)?.add(fn);
    }
    removeEventListener(type: string, fn: (ev: { type: string }) => void): void {
      this.listeners.get(type)?.delete(fn);
    }
    fire(type: string): void {
      for (const fn of this.listeners.get(type) || []) fn({ type });
    }
    createMediaElementSource(el: unknown) {
      const idx = mediaCalls++;
      if (idx === failDeckIndex) throw new Error('media element already captured');
      return createMockNode({ mediaElement: el });
    }
  }
  const restoreGlobals = installMockAudioGlobals(MediaMockCtx, { Audio: MockHtmlAudio });
  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  const restore = () => {
    musicInternals(music)._clearErrorRetryTimer();
    restoreGlobals();
  };
  return { music, audio, baseClass, restore };
}

function withUnlockedMusicBus(
  fn: (ctx: {
    music: MusicEngine;
    audio: AudioEngine;
    baseClass: ReturnType<typeof createMockAudioContextClass>;
  }) => void,
  opts: { failDeckIndex?: number; initAmbient?: boolean } = {}
): void {
  const { music, audio, baseClass, restore } = setupMusicBus({ failDeckIndex: opts.failDeckIndex });
  try {
    audio.unlock();
    music.unlock();
    if (opts.initAmbient !== false) {
      music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    }
    fn({ music, audio, baseClass });
  } finally {
    restore();
  }
}

test('AudioEngine tries renderSizeHint: "hardware" and falls back cleanly when rejected', () => {
  const CtorHw = createMockAudioContextClass({ rejectHardwareHint: false });
  const restoreHw = installMockAudioGlobals(CtorHw);
  try {
    // 1. Hardware renderSizeHint supported
    const engineHw = new AudioEngine();
    assert.equal(engineHw.unlock(), true);
    const telHw = engineHw.getAudioTelemetry();
    assert.equal(telHw.renderSizeHintActive, true);
    assert.equal(telHw.renderSizeHint, 'hardware');
    assert.equal(telHw.renderQuantumSize, 256);
    assert.deepEqual(CtorHw._calls[0], { latencyHint: 'interactive', renderSizeHint: 'hardware' });

    // 2. Hardware renderSizeHint rejected -> clean fallback to { latencyHint: 'interactive' }
    const CtorFb = createMockAudioContextClass({ rejectHardwareHint: true });
    const restoreFb = overrideGlobals({ window: { AudioContext: CtorFb } });
    try {
      const engineFb = new AudioEngine();
      assert.equal(engineFb.unlock(), true);
      const telFb = engineFb.getAudioTelemetry();
      assert.equal(telFb.renderSizeHintActive, false);
      assert.equal(telFb.renderSizeHint, 'default');
      assert.equal(telFb.renderQuantumSize, 128);
      assert.equal(CtorFb._calls.length, 2);
      assert.deepEqual(CtorFb._calls[1], { latencyHint: 'interactive' });
    } finally {
      restoreFb();
    }
  } finally {
    restoreHw();
  }
});

test('AudioEngine playbackStats underrun shedding/recovery and voice ducking with MusicEngine', () => {
  const mockStats = {
    fallbackFramesEvents: 0,
    fallbackFramesDuration: 0,
    averageLatency: 0.014,
    minimumLatency: 0.01,
    maximumLatency: 0.022,
    renderCapacity: 0.35,
  };
  const Ctor = createMockAudioContextClass({ playbackStats: mockStats });
  const restore = installMockAudioGlobals(Ctor, { Audio: MockHtmlAudio });

  let music: MusicEngine | null = null;
  try {
    music = new MusicEngine();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const audio = new AudioEngine({ music });
    const ai = audioInternals(audio);
    audio.unlock();
    assert.ok(ai.ctx, 'AudioContext initialized');
    const baseMaxVoices = audio.maxGlobalVoices;

    // Initial clean state
    let tel = audio.getAudioTelemetry();
    assert.equal(tel.playbackStatsSupported, true);
    assert.equal(tel.shedLevel, 0);
    assert.equal(tel.maxGlobalVoices, baseMaxVoices);

    // 1 underrun event -> shedLevel 1 (maxGlobalVoices <= 8)
    ai.ctx.currentTime = 4.0;
    mockStats.fallbackFramesEvents = 1;
    mockStats.fallbackFramesDuration = 0.005;
    audio.pollPlaybackStats(true);
    tel = audio.getAudioTelemetry();
    assert.equal(tel.shedLevel, 1);
    assert.ok(tel.maxGlobalVoices <= 8);

    // Burst of >= 3 events -> shedLevel 2 (maxGlobalVoices <= 6) and drops rapid shot_tracer under load
    ai.ctx.currentTime = 7.0;
    mockStats.fallbackFramesEvents = 5;
    mockStats.fallbackFramesDuration = 0.035;
    audio.pollPlaybackStats(true);
    tel = audio.getAudioTelemetry();
    assert.equal(tel.shedLevel, 2);
    assert.ok(tel.maxGlobalVoices <= 6);
    ai._totalActiveVoices = Math.max(3, audio.getEffectiveMaxGlobalVoices() - 1);
    assert.equal(
      ai._admitVoice('shot_tracer', false, ai._effectiveGain('shot_tracer')),
      null,
      'Rapid non-critical tracer must shed at level 2'
    );
    assert.ok(
      ai._admitVoice('alert', false, ai._effectiveGain('alert')),
      'Critical alert cues must remain preserved under shedding'
    );

    // After 10s glitch-free -> step down 2 -> 1, then another 10s -> 0
    ai.ctx.currentTime = 17.5;
    audio.update(0.016);
    assert.equal(audio.getAudioTelemetry().shedLevel, 1);

    ai.ctx.currentTime = 28.0;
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
    ai.samples.set('repair_weld', [ai.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer]);
    ai.ctx.currentTime = 35.0;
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
    ai.ctx.currentTime += 0.25;
    ai._totalActiveVoices = audio.getEffectiveMaxGlobalVoices();
    assert.equal(
      audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }),
      false,
      'repair_weld must respect global voice cap instead of bypassing via ignoreGlobalCap'
    );
    ai._totalActiveVoices = 0;
    ai.ctx.currentTime += 0.25;
    assert.equal(audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }), true);
    ai.ctx.currentTime += 0.25;
    assert.equal(
      audio.playExpansionSfx('repair_weld', { wx: 0, wz: 0 }),
      false,
      'repair_weld maxConcurrent must clamp to 1 at shedLevel >= 1'
    );
  } finally {
    if (music) musicInternals(music)._clearErrorRetryTimer();
    restore();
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
  assert.deepEqual(parseVoiceCommand('train four battle tank')?.params, {
    unitType: 'tank',
    count: 4,
  });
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
  let lastInstance: MockSpeechRecognition | null = null;

  class MockPhrase {
    phrase: string;
    boost: number;
    constructor(phrase: string, boost: number) {
      this.phrase = phrase;
      this.boost = boost;
    }
  }
  class MockSpeechRecognition {
    lang = '';
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    processLocally = false;
    phrases: unknown[] = [];
    started = false;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onresult: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    constructor() {
      lastInstance = this;
    }
    static async available({ processLocally }: { processLocally?: boolean }) {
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
  const restorePhrase = overrideGlobals({ SpeechRecognitionPhrase: MockPhrase });

  try {
    const received: Array<{ cmd: VoiceCommandResult; meta: unknown }> = [];
    const interim: string[] = [];
    const errors: Array<{ code?: string }> = [];
    const inputDuckCalls: boolean[] = [];
    const vc = new VoiceCommander({
      enabled: true,
      lang: 'en-US',
      processLocally: true,
      SpeechRecognitionCtor: MockSpeechRecognition as unknown as SpeechRecognitionCtorLike,
      audio: {
        setInputDucking(active: boolean) {
          inputDuckCalls.push(Boolean(active));
        },
      },
      onCommand: (cmd, meta) => {
        received.push({ cmd, meta });
      },
      onInterim: (txt) => {
        interim.push(txt);
      },
      onError: (err) => {
        errors.push(err);
      },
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
    const rec = lastInstance as MockSpeechRecognition;
    assert.equal(rec.processLocally, true, 'Must enforce processLocally = true');
    assert.equal(rec.phrases.length, SPEECH_BIASING_PHRASES.length);
    assert.equal(vc.getState().localActive, true);

    // Emit interim and final transcript
    rec.onresult?.({
      resultIndex: 0,
      results: [Object.assign([{ transcript: 'build', confidence: 0.6 }], { isFinal: false })],
    });
    assert.deepEqual(interim, ['build']);

    rec.onresult?.({
      resultIndex: 0,
      results: [
        Object.assign([{ transcript: 'commander train two tank', confidence: 0.94 }], {
          isFinal: true,
        }),
      ],
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].cmd.action, 'train');
    assert.deepEqual(received[0].cmd.params, { unitType: 'tank', count: 2 });

    // Permission denial maps cleanly to 'permission-denied'
    rec.onerror?.({ error: 'not-allowed', message: 'Mic denied' });
    assert.equal(vc.getState().status, 'permission-denied');
    assert.equal(errors[0].code, 'not-allowed');

    vc.setPushToTalk(false);
    assert.equal(vc.isListening(), false);
    assert.deepEqual(inputDuckCalls, [true, false]);
    vc.destroy();
  } finally {
    restorePhrase();
  }
});

type VoiceParseResult = { action: string; params: Record<string, unknown> } | null;

const VOICE_MASTER_PARSE = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'voiceMasterParse.json'), 'utf8')
) as Record<string, VoiceParseResult>;

function voiceResult(phrase: string): VoiceParseResult {
  const r = parseVoiceCommand(phrase);
  return r ? { action: r.action, params: r.params as Record<string, unknown> } : null;
}

test('Voice Commander: generic aliases (bare and after build / train / fire) and lore names in plain speech parse as recorded on master (#125)', () => {
  const phrases = Object.keys(VOICE_MASTER_PARSE);
  assert.ok(phrases.length > 2000, 'the recorded list covers the generic alias tables and every lore name / short');
  const drift: string[] = [];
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
  const cases: ReadonlyArray<readonly [string, VoiceParseResult]> = [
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
  assert.deepEqual(voiceResult('train k-9 striker'), {
    action: 'train',
    params: { unitType: 'droid', count: 1 },
  });
  assert.deepEqual(voiceResult('train three six-cell hive-truck'), {
    action: 'train',
    params: { unitType: 'swarmer', count: 3 },
  });
  assert.deepEqual(voiceResult('build sovereign spire'), {
    action: 'build',
    params: { buildingType: 'wonder' },
  });
  assert.deepEqual(voiceResult('build spire'), {
    action: 'build',
    params: { buildingType: 'wonder' },
  });
});

// Card shorts that a generic alias also uses, with what they resolve to: the generic alias keeps its
// master meaning (`obelisk` is the obelisk building; `catalyst` and `orbital` sit inside the generic
// power phrases, so "build catalyst" stays no command, as on master).
const VOICE_SHARED_SHORTS: Record<'buildings' | 'units' | 'powers', Record<string, string | null>> = {
  buildings: {
    'glassbone:wonder:OBELISK': 'obelisk',
    'chitin:superweapon:CATALYST': null,
    'aurelia:superweapon:ORBITAL': null,
  },
  units: {},
  powers: {},
};

test('Voice Commander: build / train / fire with every faction lore name and card short resolves to that id (#125)', () => {
  const verbs = { buildings: 'build', units: 'train', powers: 'fire' } as const;
  const keyOf = { buildings: 'buildingType', units: 'unitType', powers: 'powerType' } as const;
  const misses: string[] = [];
  for (const fid of PLAYABLE_FACTIONS) {
    for (const cat of ['buildings', 'units', 'powers'] as const) {
      for (const [id, entry] of Object.entries(FACTION_LORE[fid][cat])) {
        for (const [kind, text] of [
          ['name', entry.name],
          ['short', entry.short],
        ] as const) {
          const sharedKey = `${fid}:${id}:${text}`;
          const expected =
            kind === 'short' && sharedKey in VOICE_SHARED_SHORTS[cat] ? VOICE_SHARED_SHORTS[cat][sharedKey] : id;
          const r = parseVoiceCommand(`${verbs[cat]} ${text}`);
          const params = r?.params as Record<string, unknown> | undefined;
          const got = params?.[keyOf[cat]] ?? null;
          if (got !== expected || (cat === 'units' && params?.count !== 1)) {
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
      const rel = `assets/sfx/voices/en/${faction}/${cue}.mp3`;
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
      const rel = `assets/sfx/voices/en/${faction}/${cue}.mp3`;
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
  const { rootEl, overlayEl, scheduledRafs, restore } = installHoloDocEnv({ trackRaf: true });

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
    const holo = new HoloCommsController({
      rootEl: rootEl as unknown as HTMLElement,
      overlayEl: overlayEl as unknown as HTMLElement,
      audio: mockAudio,
      defaultFaction: 'ironbloom',
    });
    const hi = holoInternals(holo);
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
    const drawCallsBefore = hi._phase;
    holo.renderFrame(0.016);
    assert.ok(hi._phase > drawCallsBefore, 'renderFrame draws when active and visible');
    const rafsBeforeShow = scheduledRafs.size;
    holo.showTransmission({ faction: 'ironbloom', cue: 'unit_ready', durationMs: 800 });
    assert.equal(
      scheduledRafs.size,
      rafsBeforeShow,
      'Internal _startLoop must not spawn a second RAF after renderFrame()'
    );
    holo.setExternalLoop(true);
    rootEl.hidden = true;
    const phaseWhileHidden = hi._phase;
    holo.renderFrame(0.05);
    assert.equal(hi._phase, phaseWhileHidden, 'renderFrame must skip drawing when rootEl.hidden is true');
    rootEl.hidden = false;

    // Signal-loss defeat sequence: is-signal-cut is false at t = 0 and true after t >= tCut
    let completedCount = 0;
    holo.playSignalLossDefeat({
      faction: 'aurelia',
      overlayEl: overlayEl as unknown as HTMLElement,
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
    const phaseAfterReset = hi._phase;
    holo.renderFrame(0.05);
    assert.equal(hi._phase, phaseAfterReset, 'renderFrame must skip drawing when inactive and not in defeat');

    holo.destroy();
  } finally {
    restore();
  }
});

test('Orbital Dreadnought cataclysm synth cues render multi-stage Web Audio graphs', () => {
  const MockCtx = createMockAudioContextClass();
  const ctx = new MockCtx();
  for (const cue of ['orbital_reentry', 'orbital_impact', 'orbital_aftershock']) {
    assert.equal(
      playExpansionSynthFallback(ctx as unknown as AudioContext, ctx.destination as unknown as AudioNode, cue, 1.0),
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
  const fetched: string[] = [];
  const restoreFetch = overrideGlobals({
    fetch: async (url: unknown) => {
      fetched.push(String(url));
      return { ok: false, arrayBuffer: async () => null };
    },
  });
  try {
    assert.equal(resolveAssetUrl('./assets/sfx/a.mp3'), 'https://malfuture.com/assets/sfx/a.mp3');
    assert.equal(resolveAssetUrl('/api/replays'), '/api/replays', 'only ./ URLs are rewritten');
    const engine = new AudioEngine();
    const ei = audioInternals(engine);
    ei.ctx = { decodeAudioData: async () => null } as unknown as MockAudioContextLike;
    await ei._fetchDecodeVoice('aurelia', 'victory_signoff');
    assert.deepEqual(fetched, [
      'https://malfuture.com/assets/sfx/voices/en/aurelia/victory_signoff.mp3',
      'https://malfuture.com/assets/sfx/voices/en/glassbone/victory_signoff.mp3',
    ]);
    for (const f of fetched) assert.ok(!f.includes('/r/'));
    const src = ['audio.ts', 'music.ts', 'ambienceAudio.ts']
      .map((f) => fs.readFileSync(path.resolve('src/engine', f), 'utf8'))
      .join('\n');
    assert.doesNotMatch(src, /fetch\(url\)|\.src = (track|spec)\.url/, 'every audio load goes through resolveAssetUrl');
  } finally {
    restoreFetch();
    setAssetRoot(null);
  }
});

test('AmbienceAudioEngine enforces 4..6 looping slot budget, prioritizes nearest on-screen emitters, and stays outside AudioEngine 12-voice cap', () => {
  const restore = installMockAudioGlobals();

  try {
    // Clamp slot cap strictly inside 4..6
    const clampedLow = new AmbienceAudioEngine({ maxSlots: 2 });
    const clampedHigh = new AmbienceAudioEngine({ maxSlots: 12 });
    assert.equal(clampedLow.maxSlots, 4);
    assert.equal(clampedHigh.maxSlots, 6);

    const audio = new AudioEngine();
    audio.unlock();
    const ambience = new AmbienceAudioEngine({ maxSlots: 5 });
    const ambi = ambienceInternals(ambience);
    assert.equal(ambience.unlock(audio.ctx), true);

    // Camera frustum covers [70..124] x [70..124]; put 2 off-screen emitters behind frustum
    // and 5 on-screen emitters inside frustum at increasing distances.
    const camera = {
      targetX: 96,
      targetZ: 96,
      height: 48,
      yaw: 0,
      getFrustumGroundQuad: (): [number, number][] => [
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
        { x: 98, z: 96, kind: 'vent', intensity: 0.9, sound: 'amb_container_yard' }, // ~2m -> highway
        { x: 105, z: 96, kind: 'vent', intensity: 0.9, sound: 'amb_geo_flare' }, // ~9m -> geothermal
        { x: 112, z: 96, kind: 'flare', intensity: 0.9, sound: 'amb_flare_roar' }, // ~16m -> flare
        { x: 118, z: 96, kind: 'vent', intensity: 0.9, sound: 'amb_harbor_wash' }, // ~22m -> harbor
      ],
      urbanDistricts: [{ id: 'd0', kind: 'highway', cx: 110, cz: 110, radius: 18 }],
    };

    ambience.update(0.05, { sim: { weather: { enabled: true, type: 'clear' } }, map, camera });

    assert.ok(ambience.getActiveLoopCount() <= 5, 'Must never exceed maxSlots (5)');
    assert.ok(ambience.getActiveLoopCount() >= 4, 'Should populate active beds + fallback within 4..6 budget');

    const slots = ambience.getSlotStates();
    const activeBeds = slots.filter((s) => s.active).map((s) => s.bedKind);
    assert.ok(activeBeds.includes('wind'), 'Default open-land wind fallback bed must remain active');
    assert.ok(activeBeds.includes('highway'), 'Nearest on-screen emitter (highway) must claim a slot');
    assert.ok(activeBeds.includes('geothermal'), 'Second nearest on-screen emitter (geothermal) must claim a slot');
    assert.ok(activeBeds.includes('flare'), 'Third nearest on-screen emitter (flare) must claim a slot');
    assert.ok(
      !slots.some((s) => s.active && s.candidateKey?.includes('460:960')),
      'Off-screen emitter must not displace closer on-screen emitters'
    );

    // What reaches the audio graph: a few frames of gliding later, each active slot's gain node is
    // driven above zero, the nearest emitter louder than a farther one, and panned to its side.
    for (let i = 0; i < 20; i++) {
      ambience.update(0.05, { sim: { weather: { enabled: true, type: 'clear' } }, map, camera });
    }
    const graphSlot = (bed: string) => {
      const snap = ambience.getSlotStates().find((s) => s.active && s.bedKind === bed);
      assert.ok(snap, `${bed} holds a slot`);
      return ambi._slots[snap.index];
    };
    const near = graphSlot('highway');
    const far = graphSlot('flare');
    assert.ok(near.gainNode.gain.value > 0.01, 'the nearest bed is audible in the graph');
    assert.ok(near.gainNode.gain.value > far.gainNode.gain.value, 'a nearer emitter plays louder');
    assert.ok(far.panner.pan.value > near.panner.pan.value, 'an emitter to the right pans further right');
    for (const slot of ambi._slots) {
      if (!slot.bedKind) assert.equal(slot.gainNode.gain.value, 0, 'an idle slot stays silent');
    }

    // AudioEngine's 12-voice one-shot SFX cap must remain completely untouched
    assert.equal(audio.getAudioTelemetry().activeVoices, 0);

    // Open-land fallback check: away from all scenes, wind/theme bed still plays smoothly
    for (let i = 0; i < 12; i++) {
      ambience.update(0.1, {
        sim: { weather: { enabled: false, type: 'clear' } },
        map: {
          seed: 4242,
          mapTheme: { ambience: 'crystal_chime' },
          ambientEmitters: [],
          sceneSites: [],
        },
        camera: { targetX: 20, targetZ: 20, height: 48, yaw: 0 },
      });
    }
    const openLandBeds = ambience.getSlotStates().filter((s) => s.active && s.targetGain > 0.05);
    assert.equal(openLandBeds.length, 1);
    assert.equal(openLandBeds[0].bedKind, 'wind', 'the crystal themes play the wind bed');

    // Verify all 10 beds (6 base + 4 Solarpunk) & 5 one-shots (3 base + 2 Solarpunk) URLs are exposed
    assert.equal(Object.keys(SOUND_BED_URLS).length, 10);
    assert.equal(Object.keys(AMBIENCE_ONESHOT_URLS).length, 5);

    ambience.destroy();
  } finally {
    restore();
  }
});

test('AmbienceAudioEngine spatial pan/zoom attenuation matches AudioEngine._spatialParams identically', () => {
  const restore = overrideGlobals({ window: { AudioContext: createMockAudioContextClass() } });
  try {
    const audio = new AudioEngine();
    const ai = audioInternals(audio);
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
      const expected = ai._spatialParams(c.wx, c.wz, {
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
      for (const field of ['gain', 'pan', 'dist'] as const) {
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
    restore();
  }
});

test('AmbienceAudioEngine crossfades smoothly with setTargetAtTime and zero sudden gain jumps on camera pan', () => {
  const { ambience, cleanup } = createUnlockedAmbience(5);

  try {
    const map = {
      seed: 99,
      mapTheme: { ambience: 'wind_dust' },
      ambientEmitters: [
        { x: 40, z: 96, kind: 'flare', intensity: 1.0, sound: 'amb_refinery_flare' },
        { x: 160, z: 96, kind: 'vent', intensity: 1.0, sound: 'amb_container_yard' },
      ],
    };

    // Start near flare emitter and warm up for ~0.8s
    const camLeft = { targetX: 40, targetZ: 96, height: 32, yaw: 0 };
    for (let i = 0; i < 20; i++) {
      ambience.update(0.04, { map, camera: camLeft });
    }
    const flareSlotBefore = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(flareSlotBefore && flareSlotBefore.currentGain > 0.35);

    // Suddenly pan camera far right across to the highway emitter; verify single-frame step never jumps instantaneously
    const camRight = { targetX: 160, targetZ: 96, height: 32, yaw: 0 };
    ambience.update(0.016, { map, camera: camRight });

    const flareSlotAfterStep = ambience.getSlotStates().find((s) => s.index === flareSlotBefore.index);
    const highwaySlotAfterStep = ambience.getSlotStates().find((s) => s.bedKind === 'highway');
    assert.ok(flareSlotAfterStep);
    assert.ok(
      Math.abs(flareSlotAfterStep.currentGain - flareSlotBefore.currentGain) < 0.12,
      `Fade-out gain step too large: ${flareSlotBefore.currentGain} -> ${flareSlotAfterStep.currentGain}`
    );
    assert.ok(highwaySlotAfterStep);
    assert.ok(
      highwaySlotAfterStep.currentGain < 0.12,
      `Fade-in gain started too high in 16ms: ${highwaySlotAfterStep.currentGain}`
    );

    // Verify AudioParam used smooth setTargetAtTime (tau >= 0.08s) rather than abrupt jump
    const internalSlot = ambienceInternals(ambience)._slots[highwaySlotAfterStep.index];
    assert.ok(
      internalSlot.gainNode.gain.lastTau !== null && internalSlot.gainNode.gain.lastTau >= 0.15,
      'Slot gain ramp must use smooth time constant'
    );

    // Sweep 1.5s more: flare fades cleanly to idle and highway settles up
    for (let i = 0; i < 30; i++) {
      ambience.update(0.05, { map, camera: camRight });
    }
    const highwaySettled = ambience.getSlotStates().find((s) => s.bedKind === 'highway');
    const flareSettled = ambience.getSlotStates().find((s) => s.bedKind === 'flare');
    assert.ok(highwaySettled && highwaySettled.currentGain > 0.35);
    assert.equal(flareSettled, undefined, 'Off-range flare slot should cleanly retire after fading out');
  } finally {
    cleanup();
  }
});

test('AmbienceAudioEngine one-shot scheduler is seed-deterministic, handles 404 MP3s gracefully, and never mutates sim', () => {
  const restore = installMockAudioGlobals();

  try {
    const runWithSeed = (seed: number) => {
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
          Object.freeze({
            x: 92,
            z: 96,
            kind: 'vent',
            intensity: 1.0,
            sound: 'amb_geo_flare',
          }),
          Object.freeze({ x: 108, z: 96, kind: 'mist', intensity: 1.0, sound: 'amb_harbor_wash' }),
        ]),
        sceneSites: Object.freeze([]),
        urbanDistricts: Object.freeze([]),
      });
      const camera = Object.freeze({ targetX: 96, targetZ: 96, height: 42, yaw: 0 });
      const simSnapshot = JSON.stringify(sim);
      const mapSnapshot = JSON.stringify(map);

      for (let i = 0; i < 200; i++) {
        ambience.update(0.2, { sim, map, camera } as unknown as AmbienceUpdateInput);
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
    restore();
  }
});

test('ElevenLabs ambience beds & one-shots (#91 + Solarpunk): all 10 looping beds run 20 to 30 s and the 5 one-shots are short cues', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const bedEntries = Object.entries(SOUND_BED_URLS);
  const oneShotEntries = Object.entries(AMBIENCE_ONESHOT_URLS);
  assert.equal(bedEntries.length, 10, `Expected 10 ambience bed URLs, got ${bedEntries.length}`);
  assert.equal(oneShotEntries.length, 5, `Expected 5 ambience one-shot URLs, got ${oneShotEntries.length}`);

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
  assert.deepEqual([...AMBIENCE_ONESHOT_IDS], ['chime', 'ship_horn', 'arc_pop', 'sp_chime', 'sp_bird']);
  for (const file of ['amb_oneshot_far_siren.mp3', 'amb_oneshot_gantry_creak.mp3']) {
    assert.ok(!fs.existsSync(path.join(rootDir, 'assets', 'sfx', file)), `${file} is deleted`);
  }
  for (const bed of ['wind', 'highway', 'flare', 'rain_metal'] as const) {
    assert.equal(resolveOneShotForBed(bed), null, `${bed} plays no one-shot`);
  }
  for (const sound of ['amb_scrapyard_crane', 'amb_sign_creak', 'amb_highway_checkpoint', 'amb_precinct_hum']) {
    assert.equal(resolveOneShotForBed('highway', sound), null, `${sound} plays no one-shot`);
  }
  assert.equal(resolveOneShotForBed('harbor'), 'ship_horn');
  assert.equal(resolveOneShotForBed('wind', 'amb_transit_chime'), 'chime');

  // A street full of hologram and flare emitters, in the rain, plays no one-shot at all.
  const { ambience, cleanup } = createUnlockedAmbience(5);
  try {
    const sim = {
      tick: 100,
      time: 5,
      weather: { enabled: true, type: 'rain', precipIntensity: 0.7 },
      audioEvents: [],
    };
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
  } finally {
    cleanup();
  }
});

// Voice-queue test harness: a mock AudioContext complete enough for the robotic vocoder
// chain to build, buffer sources that fire onended at their end or stop time on a fake
// clock, and vitest fake timers advanced in step with ctx.currentTime.
interface VoiceTestHarness {
  audio: AudioEngine;
  ai: AudioEngineInternals;
  ctx: MockAudioContextLike;
  starts: Array<{ cue: string; at: number }>;
  stoppedVoice: MockBufferSourceNode[];
  setClip: (cue: string, sec: number) => MockAudioBuffer;
  tick: (sec: number, step?: number) => Promise<void>;
  tickTo: (t: number, step?: number) => Promise<void>;
  activeVoice: () => MockBufferSourceNode | null;
  cleanup: () => void;
}

function setupVoiceTestAudio({ clipSec = 2.0 }: { clipSec?: number } = {}): VoiceTestHarness {
  vi.useFakeTimers();
  const allSources: MockBufferSourceNode[] = [];
  const stoppedVoice: MockBufferSourceNode[] = [];
  const voiceBufs = new Set<MockAudioBuffer | null>();
  const baseClass = createMockAudioContextClass();
  class VoiceMockCtx extends baseClass {
    override createGain(): MockGainNode {
      const g = super.createGain();
      g.disconnected = false;
      g.disconnect = function () {
        this.disconnected = true;
      };
      return g;
    }
    createDelay() {
      return createMockNode({ delayTime: createMockAudioParam(0) });
    }
    override createBufferSource(): MockBufferSourceNode {
      const ctx = this;
      const src: MockBufferSourceNode = createMockNode({
        buffer: null as MockAudioBuffer | null,
        loop: false,
        playbackRate: createMockAudioParam(1),
        onended: null as (() => void) | null,
        startAt: null as number | null,
        stopAt: null as number | null,
        ended: false,
        start(when?: number) {
          this.startAt = typeof when === 'number' ? when : ctx.currentTime;
        },
        stop(when?: number) {
          src.stopAt = typeof when === 'number' ? when : ctx.currentTime;
          if (voiceBufs.has(src.buffer)) stoppedVoice.push(src);
        },
      });
      allSources.push(src);
      return src;
    }
  }
  const restoreGlobals = installMockAudioGlobals(VoiceMockCtx);
  const audio = new AudioEngine();
  const ai = audioInternals(audio);
  audio.unlock();
  assert.ok(ai.ctx, 'Voice test AudioContext initialized');
  const ctx = ai.ctx;
  ai._voiceBuffers.clear();
  ai._voiceVariants.clear();
  // The voice queue runs on the wall clock (performance.now, faked here); the mock context's
  // clock follows it, so setting ctx.currentTime only moves the context's origin.
  let ctxOffset = ctx.currentTime - performance.now() / 1000;
  Object.defineProperty(ctx, 'currentTime', {
    configurable: true,
    get: () => performance.now() / 1000 + ctxOffset,
    set: (v: number) => {
      ctxOffset = v - performance.now() / 1000;
    },
  });
  const setClip = (cue: string, sec: number): MockAudioBuffer => {
    const buf = ctx.createBuffer(1, 48000, 48000);
    buf.duration = sec;
    voiceBufs.add(buf);
    const cacheKey = `${audio.getLocale()}/ironbloom/${cue}`;
    ai._voiceBuffers.set(cacheKey, buf as unknown as AudioBuffer);
    ai._voiceVariants.delete(cacheKey);
    return buf;
  };
  for (const cue of VOICE_CUES) setClip(cue, clipSec);

  const starts: Array<{ cue: string; at: number }> = [];
  audio.onAnnouncement((ev) => starts.push({ cue: ev.cue, at: ctx.currentTime }));

  const fireEnded = () => {
    const now = ctx.currentTime;
    for (const src of allSources) {
      if (src.ended || src.startAt === null || src.startAt === undefined) continue;
      const dur = src.buffer?.duration;
      const endAt = typeof dur === 'number' ? src.startAt + dur / (src.playbackRate.value || 1) : Infinity;
      const at = Math.min(endAt, src.stopAt ?? Infinity);
      if (now + 1e-9 >= at) {
        src.ended = true;
        src.onended?.();
      }
    }
  };
  const tick = async (sec: number, step = 0.02): Promise<void> => {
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
  const tickTo = (t: number, step?: number) => tick(t - ctx.currentTime, step);
  const activeVoice = (): MockBufferSourceNode | null => {
    const src = ai._activeVoiceSource;
    return src && voiceBufs.has(src.buffer) ? src : null;
  };
  const cleanup = () => {
    audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0, resetCooldowns: true });
    vi.clearAllTimers();
    vi.useRealTimers();
    restoreGlobals();
  };
  return { audio, ai, ctx, starts, stoppedVoice, setClip, tick, tickTo, activeVoice, cleanup };
}

async function withVoiceTestAudio(
  fn: (h: VoiceTestHarness) => Promise<void> | void,
  opts: {
    clipSec?: number;
    startTime?: number;
    initialCue?: string;
    initialClipSec?: number;
    initialTick?: number;
  } = {}
): Promise<void> {
  const h = setupVoiceTestAudio({ clipSec: opts.clipSec });
  try {
    if (opts.initialClipSec !== undefined && opts.initialCue) {
      h.setClip(opts.initialCue, opts.initialClipSec);
    }
    if (opts.startTime !== undefined) h.ctx.currentTime = opts.startTime;
    if (opts.initialCue) {
      assert.equal(h.audio.playAnnouncement(opts.initialCue, 'ironbloom'), true);
    }
    if (opts.initialTick !== undefined) {
      await h.tick(opts.initialTick);
    }
    await fn(h);
  } finally {
    h.cleanup();
  }
}

// ironbloom: 0.075 s comms chirp, then the clip at playbackRate 0.96
const lineSec = (clip = 2.0) => 0.075 + clip / 0.96;

test('Announcer voice actually plays in the mock: vocoder chain builds, source starts and ends on the clock (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const src = h.activeVoice();
      assert.ok(src, 'a voice buffer source must be live');
      assert.ok(h.ai._voiceSafetyTimer !== null, 'a safety timer must be armed while the line plays');
      assert.ok(h.ai._activeVoiceEnvelope, 'the per-line envelope must exist');
      assert.equal(h.starts.length, 1);
      await h.tick(lineSec() + 0.05);
      assert.equal(src.ended, true);
      assert.equal(h.ai._voicePlaying, false);
      assert.equal(h.ai._activeVoiceSource, null);
      assert.equal(h.ai._voiceSafetyTimer, null, 'finishing must clear the safety timer');
    },
    { startTime: 10.0, initialCue: 'under_attack', initialTick: 0 }
  );
});

test('mission radio defers routine reports, permits urgent alerts and releases the shared voice gain', async () => {
  await withVoiceTestAudio(
    async (h) => {
      h.audio.setFieldVoiceActive(true);
      assert.ok(h.audio.announcing);
      assert.equal(h.audio.playAnnouncement('unit_ready', 'ironbloom'), false);
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      await h.tick(0.2);
      assert.equal(h.starts.length, 0);
      h.audio.setFieldVoiceActive(false);
      await h.tick(0.1);
      assert.equal(h.starts[0]?.cue, 'ion_storm');
      h.audio.setFieldVoiceActive(true);
      assert.equal(h.ai._voicePlaying, false);
      assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
      await h.tick(0.1);
      assert.equal(h.starts.at(-1)?.cue, 'superweapon_ready');
      await h.tick(lineSec() + 1.3);
      h.audio.setFieldVoiceActive(false);
      assert.equal(h.audio.announcing, false);
    },
    { startTime: 10 }
  );
});

test('Announcer breathing gap is 1.2 s before Tier 1-3 lines and 0.25 s before Tier 4 lines (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true, 'Tier 3 queues behind the active line');
      await h.tick(lineSec() + 1.5);
      const first = h.starts.find((s) => s.cue === 'under_attack');
      const second = h.starts.find((s) => s.cue === 'ion_storm');
      assert.ok(first && second, 'both lines must play');
      const gap3 = second.at - (first.at + lineSec());
      assert.ok(gap3 >= 1.19 && gap3 <= 1.26, `Tier 3 gap must be 1.2 s, got ${gap3.toFixed(3)}`);

      await h.tick(lineSec() + 2.0);
      h.audio.clearAnnouncements({ resetCooldowns: true });
      const t0 = h.ctx.currentTime;
      assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
      await h.tick(0.2);
      assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
      assert.equal(h.ai._activeAnnouncement?.cue, 'relic_secured', 'Tier 4 must not preempt an active Tier 3 line');
      await h.tick(lineSec() + 0.6);
      const secured = h.starts.find((s) => s.cue === 'relic_secured' && s.at >= t0);
      const sw = h.starts.find((s) => s.cue === 'superweapon_ready');
      assert.ok(secured && sw);
      const gap4 = sw.at - (secured.at + lineSec());
      assert.ok(gap4 >= 0.24 && gap4 <= 0.31, `Tier 4 gap must be 0.25 s, got ${gap4.toFixed(3)}`);
    },
    { startTime: 10.0, initialCue: 'under_attack', initialTick: 0.5 }
  );
});

test('Announcer Tier 1 is immediate-or-drop, Tier 2 queues only into an empty queue, and expired lines are pruned (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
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
      assert.equal(h.ai._voiceQueue.length, 0);

      // Idle and past the gap: Tier 1 plays at once
      assert.equal(h.audio.playAnnouncement('unit_ready', 'ironbloom'), true);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.cue, 'unit_ready');
      assert.ok(h.activeVoice());
      await h.tick(lineSec() + 0.1);
      assert.equal(h.audio.playAnnouncement('research_complete', 'ironbloom'), true);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement, null, 'Tier 2 waits out the 1.2 s gap');
      assert.equal(
        h.audio.playAnnouncement('construction_complete', 'ironbloom'),
        false,
        'Tier 1 dropped inside the gap'
      );
    },
    { startTime: 10.0, initialCue: 'relic_secured', initialClipSec: 6.0, initialTick: 0.1 }
  );
});

test('Announcer Tier 4 preempts an active Tier 2 line and Tier 5 stops the active source and flushes the queue (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const tier2Src = h.activeVoice();
      assert.ok(tier2Src);
      const stopsBefore = h.stoppedVoice.length;
      assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
      assert.equal(h.stoppedVoice.length, stopsBefore + 1, 'Tier 4 must stop exactly the active Tier 2 source');
      assert.equal(h.stoppedVoice.at(-1), tier2Src);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.cue, 'superweapon_ready', 'Tier 4 starts without a gap');
      assert.notEqual(h.activeVoice(), tier2Src);

      // Tier 4 does not preempt Tier 4; queue a Tier 3 behind it, then Tier 5 arrives
      await h.tick(0.3);
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      const tier4Src = h.activeVoice();
      const stops2 = h.stoppedVoice.length;
      assert.equal(h.audio.playAnnouncement('defeat_signoff', 'ironbloom'), true);
      assert.equal(h.stoppedVoice.length, stops2 + 1, 'Tier 5 must stop exactly the active source');
      assert.equal(h.stoppedVoice.at(-1), tier4Src);
      assert.equal(h.ai._voiceQueue.length, 0, 'Tier 5 flushes the queue');
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.cue, 'defeat_signoff');
      await h.tick(lineSec() + 3.0);
      assert.equal(
        h.starts.some((s) => s.cue === 'ion_storm'),
        false,
        'a line flushed by Tier 5 never plays'
      );
    },
    { startTime: 10.0, initialCue: 'low_power', initialTick: 0.3 }
  );
});

test('Announcer preemption fades the envelope out before the chain is disconnected (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const env = h.ai._activeVoiceEnvelope;
      const src = h.activeVoice();
      assert.ok(env && src);
      const tCut = h.ctx.currentTime;
      assert.equal(h.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
      const lastRamp = env.gain.ramps.at(-1);
      assert.ok(lastRamp && lastRamp[0] === 0, 'envelope must ramp to zero');
      assert.ok(Math.abs(lastRamp[1] - (tCut + 0.05)) < 1e-6, 'ramp must end at the fade time');
      assert.ok(
        src.stopAt !== null && src.stopAt !== undefined && Math.abs(src.stopAt - (tCut + 0.05)) < 1e-6,
        'source must stop at the end of the fade'
      );
      assert.equal(env.disconnected, false, 'envelope must stay connected while the fade runs');
      await h.tick(0.02);
      assert.equal(env.disconnected, false, 'still fading at 20 ms');
      await h.tick(0.06);
      assert.equal(env.disconnected, true, 'envelope is disconnected once the fade has run');
    },
    { startTime: 10.0, initialCue: 'low_power', initialTick: 0.3 }
  );
});

test('clearAnnouncements cancels the drain and safety timers, and nothing drains afterwards (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      assert.ok(h.ai._voiceSafetyTimer !== null);
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      // Let the first line end so the 1.2 s drain timer is pending
      await h.tick(lineSec() + 0.1);
      assert.equal(h.ai._voicePlaying, false);
      assert.ok(h.ai._voiceDrainTimer !== null, 'drain timer pending during the gap');
      h.audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0.06 });
      assert.equal(h.ai._voiceDrainTimer, null);
      assert.equal(h.ai._voiceSafetyTimer, null);

      // Same flush while a line is live (the defeat path): the safety timer goes too
      h.audio.clearAnnouncements({ resetCooldowns: true });
      assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
      await h.tick(0.1);
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      assert.ok(h.ai._voiceSafetyTimer !== null);
      const startsBefore = h.starts.length;
      h.audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0.06 });
      assert.equal(h.ai._voiceSafetyTimer, null);
      assert.equal(h.ai._voiceDrainTimer, null);
      assert.equal(h.ai._voicePlaying, false);
      await h.tick(10.0, 0.05);
      assert.equal(h.starts.length, startsBefore, 'no queued line may start after the flush');
      assert.equal(h.ai._voicePlaying, false);
    },
    { startTime: 10.0, initialCue: 'under_attack', initialTick: 0.1 }
  );
});

test('clearAnnouncements({ stopActive: false }) lets the active line finish and the queue keeps working (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      const src = h.activeVoice();
      assert.ok(src);
      h.audio.clearAnnouncements({ stopActive: false });
      assert.equal(h.ai._voiceQueue.length, 0);
      assert.equal(h.ai._activeAnnouncement?.cue, 'under_attack', 'active line keeps playing');
      await h.tick(lineSec());
      assert.equal(src.ended, true);
      assert.equal(h.ai._voicePlaying, false, 'the finished line must release the voice channel');
      await h.tick(1.3);
      assert.equal(h.audio.playAnnouncement('relic_secured', 'ironbloom'), true);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.cue, 'relic_secured');
      assert.ok(h.activeVoice(), 'a later Tier 3 line starts a source');
    },
    { startTime: 10.0, initialCue: 'under_attack', initialTick: 0.1 }
  );
});

test('Announcer category buckets, escalation override and cross-category suppression (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      assert.equal(h.audio.playAnnouncement('enemy_detected', 'ironbloom'), false, 'recon suppressed after combat');
      assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'higher combat rank overrides bucket');
      assert.equal(h.audio.playAnnouncement('harvester_under_attack', 'ironbloom'), true, 'further escalation');
      assert.deepEqual(
        h.ai._voiceQueue.map((q) => q.cue),
        ['harvester_under_attack'],
        'an escalation replaces the lower-rank alert still queued'
      );
      assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), false, 'lower rank than queued is refused');
      await h.tick(lineSec() + 1.3);
      assert.equal(h.ai._activeAnnouncement?.cue, 'harvester_under_attack');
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
    },
    { startTime: 10.0, initialCue: 'unit_under_attack', initialTick: 0.1 }
  );
});

test('A queued cue that expires unplayed leaves no cooldown or suppression behind (#127)', async () => {
  await withVoiceTestAudio(
    async (h) => {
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
      assert.equal(h.ai._activeAnnouncement?.cue, 'under_attack', 'and it plays once the breathing gap has run');
    },
    { startTime: 10.0, initialCue: 'relic_secured', initialClipSec: 6.0, initialTick: 0.5 }
  );
});

test('core swaps stay quiet until the fighting stops, even across teams and suppressed map pings', async () => {
  await withVoiceTestAudio(async (h) => {
    h.ai._playSample = () => 'played';
    assert.equal(h.audio.playExpansionSfx('relic_pickup'), true);
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true);
    await h.tick(1);
    assert.equal(h.audio.playExpansionSfx('relic_dropped'), false, 'pickup and drop effects share a gap');
    // In this fight only every fourth exchange gets a voiced map ping.
    // The intervening sound events must keep the announcer quiet too.
    for (let i = 0; i < 16; i++) {
      await h.tick(6, 0.2);
      assert.equal(h.audio.playExpansionSfx(i % 2 ? 'relic_dropped' : 'relic_pickup'), true);
      if (i % 4 === 3) assert.equal(h.audio.playAnnouncement('relic_dropped'), false);
    }
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['enemy_relic']
    );
    assert.equal(h.audio.playAnnouncement('relic_secured'), true, 'securing the prize still gets a callout');
    await h.tick(21, 0.2);
    assert.equal(h.audio.playAnnouncement('relic_picked_up'), true, 'a fresh fight can be announced');
    await h.tick(0);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['enemy_relic', 'relic_secured', 'relic_picked_up']
    );
  });
});

test('a core changing hands invalidates a pending report and releases the music duck', async () => {
  await withVoiceTestAudio(async (h) => {
    assert.equal(h.audio.playAnnouncement('under_attack'), true);
    await h.tick(0.5);
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true);
    await h.tick(lineSec() - 0.3);
    assert.equal(h.ai._voiceQueue.length, 1);
    h.audio.playExpansionSfx('relic_dropped');
    await h.tick(2);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['under_attack']
    );
    assert.equal(h.audio.getAudioTelemetry().voiceDucking, false);
  });
});

test('a drop before the pickup clip finishes loading cancels the obsolete line', async () => {
  await withVoiceTestAudio(async (h) => {
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true);
    h.audio.playExpansionSfx('relic_dropped');
    assert.equal(h.audio.playAnnouncement('relic_secured'), true);
    await h.tick(5);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['relic_secured']
    );
  });
});

test('mixed routine chatter has a shared limit while combat escalations and signoffs still get through', async () => {
  await withVoiceTestAudio(async (h) => {
    assert.equal(h.audio.playAnnouncement('construction_complete'), true);
    await h.tick(4);
    assert.equal(h.audio.playAnnouncement('unit_ready'), false, 'production cues share their cooldown');
    assert.equal(h.audio.playAnnouncement('silos_full'), true);
    await h.tick(5);
    assert.equal(h.audio.playAnnouncement('research_complete'), false, 'mixed chatter limited');
    assert.equal(h.audio.playAnnouncement('voice_cmd_ack'), false);
    assert.equal(h.audio.playAnnouncement('harvester_under_attack'), true);
    await h.tick(6.5);
    assert.equal(h.audio.playAnnouncement('insufficient_funds'), false, 'resources share their cooldown');
    assert.equal(h.audio.playAnnouncement('research_complete'), true, 'a routine slot opened');
    await h.tick(0.5);
    assert.equal(h.audio.playAnnouncement('victory_signoff'), true);
    await h.tick(0);
    assert.deepEqual(
      h.starts.map((s) => s.cue),
      ['construction_complete', 'silos_full', 'harvester_under_attack', 'research_complete', 'victory_signoff']
    );
  });
});

test('disabling voices stops the active announcement and queue while effects and push-to-talk stay independent', async () => {
  await withVoiceTestAudio(async (h) => {
    h.audio.setInputDucking(true);
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true, 'speech defaults to enabled');
    await h.tick(0.3);
    const active = h.activeVoice();
    assert.ok(active);
    assert.equal(h.audio.playAnnouncement('ion_storm'), true);
    assert.equal(h.audio.getAudioTelemetry().voiceDucking, true);
    h.audio.setVoicesDisabled(true);
    assert.equal(h.ai._voiceQueue.length, 0);
    assert.equal(h.ai._voiceSafetyTimer, null);
    assert.equal(h.audio.getAudioTelemetry().voiceDucking, false);
    assert.equal(h.audio.getAudioTelemetry().inputDucking, true);
    assert.equal(h.audio.isMuted(), false);
    assert.equal(h.audio.isCaptionsEnabled(), true);
    assert.equal(h.audio.playAnnouncement('yard_lost'), false, 'even signoffs use the HUD instead');
    h.ai._playSample = () => 'played';
    assert.equal(h.audio.playExpansionSfx('relic_dropped'), true, 'effects still play');
    await h.tick(6);
    assert.equal(active.ended, true);
    assert.equal(h.starts.length, 1);
    h.audio.setCaptionsEnabled(false);
    h.audio.resetMixAfterDefeat();
    assert.equal(h.audio.playAnnouncement('enemy_relic'), false, 'match reset keeps the preference');
    h.audio.setVoicesDisabled(false);
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true);
    await h.tick(0);
    assert.ok(h.activeVoice());
    assert.equal(h.starts.length, 2);
  });
});

test('muting a loading voice prevents late playback or a fallback chirp after re-enabling', async () => {
  await withVoiceTestAudio(async (h) => {
    let finishLoad!: (clip: AudioBuffer | null) => void;
    const clip = new Promise<AudioBuffer | null>((resolve) => {
      finishLoad = resolve;
    });
    h.ai._loadVoiceBuffer = () => clip;
    const chirp = vi.spyOn(h.ai, '_playVoiceChirp');
    assert.equal(h.audio.playAnnouncement('enemy_relic'), true);
    h.audio.setVoicesDisabled(true);
    assert.equal(h.audio.playAnnouncement('relic_dropped'), false);
    h.audio.setVoicesDisabled(false);
    finishLoad(null);
    await h.tick(1);
    assert.equal(chirp.mock.calls.length, 0);
    assert.deepEqual(h.starts, []);
    assert.equal(h.audio.getAudioTelemetry().voiceDucking, false);
  });
});

test('launching with voices disabled skips the voice pack while still preloading effects', async () => {
  const urls: string[] = [];
  const restore = installMockAudioGlobals(undefined, {
    fetch: async (url: string) => {
      urls.push(String(url));
      return { ok: false };
    },
  });
  try {
    const audio = new AudioEngine();
    audio.setVoicesDisabled(true);
    audio.unlock();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(urls.some((url) => url.endsWith('sfx/alert.mp3')));
    assert.ok(!urls.some((url) => url.includes('/voices/')));
    audio.setVoicesDisabled(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(urls.some((url) => url.includes('/voices/')));
  } finally {
    restore();
  }
});

test('Fatigue backoff reaches 2.0x for combat_alert, recon and relic_transit and returns to 1.0x after 30 s calm (#127)', async () => {
  const buckets: ReadonlyArray<{
    cat: VoiceCategory;
    a: string;
    refused: string;
    b: string;
    c: string;
    wait: number;
  }> = [
    {
      cat: 'combat_alert',
      a: 'under_attack',
      refused: 'under_attack',
      b: 'under_attack',
      c: 'under_attack',
      wait: 14,
    },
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
    await withVoiceTestAudio(async (h) => {
      const base = VOICE_CATEGORY_COOLDOWNS[bk.cat];
      const t0 = 10.0;
      h.ctx.currentTime = t0;
      assert.equal(h.audio.playAnnouncement(bk.a, 'ironbloom'), true, `${bk.cat}: first line`);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.catCooldown, base, `${bk.cat}: first line at 1.0x`);
      await h.tick(3.0);
      assert.equal(h.audio.playAnnouncement(bk.refused, 'ironbloom'), false, `${bk.cat}: refused trigger`);

      // Third trigger, inside 30 s of the refused one: 2.0x
      const t1 = t0 + lineSec() + bk.wait + 1.0;
      await h.tickTo(t1, 0.1);
      assert.equal(h.audio.playAnnouncement(bk.b, 'ironbloom'), true, `${bk.cat}: line after the 1.0x cooldown`);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.catCooldown, base * 2, `${bk.cat}: third trigger reaches 2.0x`);

      // A trigger after 1.0x but before 2.0x would have expired is refused
      await h.tickTo(t1 + lineSec() + base + 1.0, 0.1);
      const tRefused = h.ctx.currentTime;
      assert.equal(h.audio.playAnnouncement(bk.c, 'ironbloom'), false, `${bk.cat}: held by the 2.0x cooldown`);

      // 30 s with no trigger at all, past the 2.0x cooldown: back to 1.0x
      await h.tickTo(Math.max(tRefused + 30.5, t1 + lineSec() + base * 2 + 0.5), 0.1);
      assert.equal(h.audio.playAnnouncement(bk.c, 'ironbloom'), true, `${bk.cat}: line after calm`);
      await h.tick(0);
      assert.equal(h.ai._activeAnnouncement?.catCooldown, base, `${bk.cat}: back to 1.0x after 30 s calm`);
    });
  }
});

function relicTestSim(localTeam = 0) {
  const sim = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  sim.localTeam = localTeam;
  sim.drainAudioEvents();
  const relics = sim.relics as unknown as RelicSystem;
  const relic = relics.relics[0];
  assert.ok(relic, 'orbital_graveyard must spawn a Singularity Core');
  relic.cooldown = 0;
  const carrier = (team: number) => {
    const u = sim.spawnUnit(team, 'engineer', relic.x, relic.z);
    assert.ok(u, 'carrier unit spawned');
    u.x = relic.x;
    u.z = relic.z;
    return u;
  };
  const announces = () => sim.drainAudioEvents().filter((e) => e.kind === 'announce');
  return { sim, relics, relic, carrier, announces };
}

const voiceCtx = (
  localTeam: number,
  overrides: Partial<{ gameOver: boolean; isOwnOrAlly: (team: number) => boolean; inViewport: () => boolean }> = {}
) => ({
  gameOver: false,
  isOwnOrAlly: (team: number) => team === localTeam,
  inViewport: () => false,
  ...overrides,
});

test('Relic tug-of-war: per-core voice throttle on swaps, own-team drops request a voice, events kept when not voiced (#127)', () => {
  const { sim, relics, relic, carrier, announces } = relicTestSim(0);

  sim.time = 10.0;
  const enemy = carrier(1);
  assert.ok(relics.tryPickup(enemy, relic.id));
  const pick1 = announces().find((e) => e.cue === 'enemy_relic');
  assert.ok(pick1, 'first enemy pickup emits enemy_relic');
  assert.notEqual(pick1.voiced, false, 'first pickup is voiced');
  assert.equal(shouldVoiceAnnounceEvent(pick1, voiceCtx(0)), true);
  assert.equal(relic.lastAlertTime, 10.0);

  // Enemy drop 2 s later: inside the 20 s window and not the viewer's team, so it goes through
  // the 12 s relic ping dedup (the pickup ping at this spot holds it); the drop SFX still plays
  sim.time = 12.0;
  assert.ok(relics.dropFromCarrier(enemy));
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
  assert.ok(relics.tryPickup(own, relic.id));
  const swapEvents = sim.drainAudioEvents();
  assert.ok(
    swapEvents.some((e) => e.kind === 'relic_pickup'),
    'pickup SFX still plays'
  );
  const swapAnnounce = swapEvents.find((e) => e.kind === 'announce' && e.cue === 'relic_picked_up');
  assert.ok(!swapAnnounce || swapAnnounce.voiced === false, 'a pickup inside 18 s is never voiced');

  // Own drop inside the window: delivered past the ping dedup and voiced for the own team
  sim.time = 14.0;
  assert.ok(relics.dropFromCarrier(own));
  const ownDrop = announces().find((e) => e.cue === 'relic_dropped');
  assert.ok(ownDrop, 'an own-team drop is never swallowed by the 12 s relic ping dedup');
  assert.equal(ownDrop.voiceForTeam, 0);
  assert.equal(shouldVoiceAnnounceEvent(ownDrop, voiceCtx(0)), true, 'own-team drops pass the consumer voice check');
  assert.equal(shouldVoiceAnnounceEvent(ownDrop, voiceCtx(1)), false, 'the same drop is not voiced for the enemy');

  // 18 s after the last voiced alert, a pickup is voiced again
  sim.time = 28.5;
  relic.cooldown = 0;
  const enemy2 = carrier(1);
  assert.ok(relics.tryPickup(enemy2, relic.id));
  const pick2 = announces().find((e) => e.cue === 'enemy_relic');
  assert.ok(pick2 && pick2.voiced !== false, 'pickup after 18 s is voiced');
  assert.equal(relic.lastAlertTime, 28.5);
});

function runRelicSwapScript(viewerTeam: number) {
  const { sim, relics, relic, carrier } = relicTestSim(viewerTeam);
  const events: ReturnType<Simulation['drainAudioEvents']> = [];
  for (let i = 0; i < 6; i++) {
    const team = i % 2;
    sim.time = 100 + i * 2;
    relic.cooldown = 0;
    const u = carrier(team);
    assert.ok(relics.tryPickup(u, relic.id), `swap ${i}: pickup`);
    events.push(...sim.drainAudioEvents());
    sim.time = 101 + i * 2;
    assert.ok(relics.dropFromCarrier(u), `swap ${i}: drop`);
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
  const { sim, relics, announces } = relicTestSim(0);
  sim.time = 50.0;
  const fresh = relics.spawnRelicAt(relics.relics[0].x + 30, relics.relics[0].z, {
    expose: true,
  });
  assert.ok(fresh);
  assert.ok(
    announces().some((e) => e.cue === 'relic_detected'),
    'reveal ping fires first'
  );
  sim.time = 55.0;
  const u = sim.spawnUnit(1, 'engineer', fresh.x, fresh.z);
  assert.ok(u);
  u.x = fresh.x;
  u.z = fresh.z;
  fresh.cooldown = 0;
  assert.ok(relics.tryPickup(u, fresh.id));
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
  const run = (localTeam: number) => {
    const { sim, relics, relic, carrier } = relicTestSim(localTeam);
    sim.time = 10.0;
    const a = carrier(1);
    relics.tryPickup(a, relic.id);
    sim.time = 12.0;
    relics.dropFromCarrier(a);
    sim.time = 13.0;
    relic.cooldown = 0;
    const b = carrier(0);
    relics.tryPickup(b, relic.id);
    sim.time = 14.0;
    relics.dropFromCarrier(b);
    sim.time = 33.0;
    relic.cooldown = 0;
    const c = carrier(1);
    relics.tryPickup(c, relic.id);
    sim.time = 35.0;
    relics.dropFromCarrier(c);
    // lastAlertTime round-trips through the net row and the save
    const viaNet = relicTestSim(localTeam).relics;
    viaNet.applyNet(relics.packNet());
    assert.equal(viaNet.relics[0].lastAlertTime, relic.lastAlertTime, 'applyNet restores lastAlertTime');
    const viaSave = relicTestSim(localTeam).relics;
    viaSave.restore(relics.serialize());
    assert.equal(viaSave.relics[0].lastAlertTime, relic.lastAlertTime, 'restore keeps lastAlertTime');
    assert.equal(relic.lastAlertTime, 33.0);
    return {
      net: JSON.stringify(relics.packNet().relics),
      save: JSON.stringify(relics.serialize().relics.map((r) => [r.id, r.lastAlertTime])),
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

function setupFogHysteresisScenario() {
  const sim = new Simulation({ enableAI: false, mapId: 'rustbasin' });
  sim.drainAudioEvents();
  const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === 0);
  assert.ok(yard, 'player yard must exist');
  const enemy = sim.spawnUnit(1, 'scout', yard.x + 6, yard.z);
  assert.ok(enemy, 'enemy scout must spawn');
  return { sim, yard, enemy };
}

test('Simulation applies 15s fog hysteresis and emits each disaster announcement once', () => {
  // 2. Fog-edge 15s hysteresis & disaster single-emission
  const { sim, yard, enemy } = setupFogHysteresisScenario();
  const simPriv = sim as unknown as { _updateFog(): void };
  sim.step(SIM_DT);
  const det1 = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(det1.length, 1, 'First entry emits enemy_detected once');

  // Move enemy out of sight for < 15s and bring back -> must NOT re-fire enemy_detected
  enemy.x = 370;
  enemy.z = 370;
  sim.time += 5.0;
  simPriv._updateFog();
  enemy.x = yard.x + 6;
  enemy.z = yard.z;
  sim.time += 1.0;
  simPriv._updateFog();
  const detQuick = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(detQuick.length, 0, 'Fog-edge flicker (< 15s) must not re-fire enemy_detected');

  // Move out of sight for >= 15s + clear ping cooldown -> can re-detect
  enemy.x = 370;
  enemy.z = 370;
  sim.time += 16.0;
  simPriv._updateFog();
  enemy.x = yard.x + 6;
  enemy.z = yard.z;
  sim.time += 1.0;
  simPriv._updateFog();
  const detAfter15 = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'enemy_detected');
  assert.equal(detAfter15.length, 1, 'Enemy re-appearing after >= 15s out of sight re-triggers detection');

  // Disaster single emission: triggerDisaster('ion_storm') emits ion_storm announce exactly once
  sim.drainAudioEvents();
  sim.disasters?.triggerDisaster?.('ion_storm');
  const ionEvs = sim.drainAudioEvents().filter((e) => e.kind === 'announce' && e.cue === 'ion_storm');
  assert.equal(ionEvs.length, 1, 'Ion storm disaster must emit ion_storm announcement exactly once');
});

/** A map whose only sources are silenced loads and plays just its wind theme bed. */
function assertOnlyWindThemeBedPlays(map: Parameters<typeof collectMapAmbienceBeds>[0]): void {
  const camera = { targetX: 100, targetZ: 100, height: 40, yaw: 0 };
  assert.deepEqual(collectMapAmbienceBeds(map), ['wind'], 'only the theme bed is loaded');
  const picked = selectAmbienceSlotAssignments(
    { map, camera, sim: { weather: { type: 'clear' } } } as Parameters<typeof selectAmbienceSlotAssignments>[0],
    6
  );
  assert.deepEqual(
    picked.map((c) => [c.sourceType, c.bedKind]),
    [['fallback', 'wind']],
    'no slot plays for a silenced source'
  );
}

test('the hissing pipeline bed is gone and the sources that played it are silent', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.ok(!('pipeline' in SOUND_BED_URLS), 'no pipeline bed URL');
  assert.ok(!fs.existsSync(path.join(rootDir, 'assets/sfx/amb_pipeline.mp3')), 'the pipeline bed file is removed');

  // Every source that played the pipeline loop, and any pipe, pump, steam, industrial or foundry label,
  // resolves to no bed instead of falling through to rain, flare, wind or the crowd bed.
  for (const raw of [...SILENT_AMBIENCE_SOUNDS, 'amb_sluice_drain', 'steam', 'mist', 'pump_house', 'industrial_hub']) {
    assert.equal(resolveSoundBedKind(raw, 'flare'), null, `${raw} plays no bed`);
  }
  assert.equal(resolveThemeAmbienceBed('foundry_press'), 'wind', 'the foundry theme plays the wind bed');
  assert.equal(resolveSoundBedKind('amb_harbor_wash', 'wind'), 'harbor', 'harbour kits keep the harbour bed');

  // A map whose only sources are steam vents, a tank farm and an industrial district plays only its theme bed.
  const quietMap = {
    seed: 11,
    mapTheme: { ambience: 'foundry_press' },
    ambientEmitters: [
      { x: 100, z: 100, kind: 'steam', intensity: 1, sound: 'amb_tank_farm' },
      { x: 104, z: 98, kind: 'steam', intensity: 1 },
      { x: 96, z: 102, kind: 'mist', intensity: 1, sound: 'amb_greenhouse_mist' },
    ],
    sceneSites: [{ x: 102, z: 104, sound: 'amb_pump_station', state: 'intact' }],
    urbanDistricts: [{ id: 'd0', kind: 'industrial_hub', cx: 100, cz: 100, radius: 18 }],
  };
  assertOnlyWindThemeBedPlays(quietMap);
});

test('the whining transformer bed is gone and the sources that played it are silent', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.ok(!('transformer' in SOUND_BED_URLS), 'no transformer bed URL');
  assert.ok(
    !fs.existsSync(path.join(rootDir, 'assets/sfx/amb_transformer.mp3')),
    'the transformer bed file is removed'
  );

  // Every kit sound that played the transformer loop, and any power, grid, radar or arc label, plays no bed.
  const silenced = [
    'amb_substation_hum',
    'amb_solar_hum',
    'amb_radar_sweep',
    'amb_depot_beacon',
    'amb_helipad_beacon',
    'amb_precinct_hum',
    'amb_monorail_hum',
    'amb_portal_hum',
    'amb_refuel_hum',
    'amb_gantry_weld',
    'amb_relic_hum',
    'amb_transformer',
    'transformer',
    'power_district',
    'grid_substation',
    'radar_site',
    'arc_lamp',
    'solar_array',
    'transform_yard',
    'xformer_bank',
  ];
  for (const raw of silenced) assert.equal(resolveSoundBedKind(raw, 'flare'), null, `${raw} plays no bed`);
  for (const theme of ['voltaic_arc', 'grid_hum', 'trench_static']) {
    assert.equal(resolveThemeAmbienceBed(theme), 'wind', `the ${theme} theme plays the wind bed`);
  }

  // A power-grid map whose only sources are a substation, solar field and relic site plays only its theme bed.
  const gridMap = {
    seed: 12,
    mapTheme: { ambience: 'grid_hum' },
    ambientEmitters: [{ x: 100, z: 100, kind: 'mist', intensity: 1, sound: 'amb_relic_hum' }],
    sceneSites: [
      { x: 102, z: 104, sound: 'amb_substation_hum', state: 'intact' },
      { x: 96, z: 98, sound: 'amb_solar_hum', state: 'intact' },
    ],
    urbanDistricts: [{ id: 'd0', kind: 'power', cx: 100, cz: 100, radius: 18 }],
  };
  assertOnlyWindThemeBedPlays(gridMap);
});

test('the whining neon_crowd bed is gone and the sources that played it are silent', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.ok(!('neon_crowd' in SOUND_BED_URLS), 'no neon_crowd bed URL');
  assert.ok(!fs.existsSync(path.join(rootDir, 'assets/sfx/amb_neon_crowd.mp3')), 'the neon_crowd bed file is removed');

  const silenced = [
    'neon_crowd',
    'amb_neon_crowd',
    'amb_shanty_market',
    'amb_neon_buzz',
    'amb_transit_chime',
    'hologram',
    'commercial',
    'civic',
    'urban_plaza',
    'neon_sign',
    'market_row',
    'crowd_hub',
  ];
  for (const raw of silenced) assert.equal(resolveSoundBedKind(raw, 'flare'), null, `${raw} plays no bed`);
  for (const theme of ['urban_hum', 'metro_ring']) {
    assert.equal(resolveThemeAmbienceBed(theme), 'wind', `the ${theme} theme plays the wind bed`);
  }

  const urbanMap = {
    seed: 13,
    mapTheme: { ambience: 'urban_hum' },
    ambientEmitters: [{ x: 100, z: 100, kind: 'hologram', intensity: 1, sound: 'amb_neon_buzz' }],
    sceneSites: [
      { x: 102, z: 104, sound: 'amb_shanty_market', state: 'intact' },
      { x: 96, z: 98, sound: 'amb_transit_chime', state: 'intact' },
    ],
    urbanDistricts: [{ id: 'd0', kind: 'commercial', cx: 100, cz: 100, radius: 18 }],
  };
  assertOnlyWindThemeBedPlays(urbanMap);
});

test('rain plays once and quietly, the crystal tone is gone and horns sit low', () => {
  const camera = { targetX: 100, targetZ: 100, height: 48, yaw: 0 };
  const rainBeds = (list: AmbienceCandidate[]) => list.filter((c) => c.bedKind === 'rain_metal');
  const raining = { weather: { enabled: true, type: 'downpour', precipIntensity: 1 } };

  // A clear rain theme map plays one quiet rain bed as its open-land bed.
  const rainTheme = {
    seed: 7,
    mapTheme: { ambience: 'neon_downpour' },
    ambientEmitters: [],
    sceneSites: [],
  };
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
  const windTheme = {
    seed: 7,
    mapTheme: { ambience: 'wind_dust' },
    ambientEmitters: [],
    sceneSites: [],
  };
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
  for (const raw of ['crystal', 'crystal_field', 'relic_vault', 'spire_glow']) {
    const bed = resolveSoundBedKind(raw, 'wind');
    assert.ok(bed !== null && bed in SOUND_BED_URLS, `${raw} resolves to a shipped bed`);
  }
  assert.equal(
    resolveSoundBedKind('amb_relic_hum', 'wind'),
    null,
    'relic sites lost their bed with the transformer loop'
  );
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
  const ai = audioInternals(audio);
  ai.listener = { x: 0, z: 0, height: 48, yaw: 0 };
  const played: Array<{ cue: string; gain: unknown }> = [];
  ai._ready = () => true;
  ai.muted = false;
  ai.volume = 1;
  ai.masterVolume = 1;
  ai._playSample = (cue: string, opts?: Record<string, unknown>) => {
    played.push({ cue, gain: opts?.gain });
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
  await withVoiceTestAudio(
    async (h) => {
      assert.equal(h.audio.captionsEnabled, true);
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
      assert.equal(h.ai._voicePlaying, false);
      await h.tick(1.3);
      assert.equal(h.starts.length, 2);
      assert.equal(h.starts[1].cue, 'ion_storm');

      // Also works when AudioContext is suspended or null
      await h.tick(2.5);
      h.audio.clearAnnouncements({ resetCooldowns: true });
      h.ctx.state = 'suspended';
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
      h.ctx.state = 'running';
      const flags: Array<{ captions: boolean; audible: boolean }> = [];
      h.audio.onAnnouncement((ev) => flags.push({ captions: ev.captions, audible: ev.audible }));
      assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'unmuted audio still plays');
      await h.tick(0);
      assert.equal(h.starts.length, 4, 'captionsEnabled=false still emits for an audible line');
      assert.deepEqual(flags, [{ captions: false, audible: true }]);
    },
    { startTime: 10.0 }
  );
});

test('Priority SFX voice stealing, orbital/expansion global tracking & distance high-pass filter reuse (#178)', () => {
  let filterCreateCount = 0;
  const createdFilters: MockBiquadFilterNode[] = [];
  const createdGains: MockGainNode[] = [];
  const baseClass = createMockAudioContextClass();
  class StealMockCtx extends baseClass {
    override createGain(): MockGainNode {
      const g = super.createGain();
      createdGains.push(g);
      return g;
    }
    override createBiquadFilter(): MockBiquadFilterNode {
      filterCreateCount++;
      const f = super.createBiquadFilter();
      createdFilters.push(f);
      return f;
    }
    override createBufferSource(): MockBufferSourceNode {
      const s = super.createBufferSource();
      s.stopCalls = [];
      s.stop = function (when?: number) {
        this.stopCalls?.push(when);
      };
      return s;
    }
  }
  const restore = installMockAudioGlobals(StealMockCtx);

  try {
    const audio = new AudioEngine();
    const ai = audioInternals(audio);
    audio.unlock();
    assert.ok(ai.ctx);
    audio.maxGlobalVoices = 3;
    audio.setListener(0, 0, 42, 0);

    // Fill all 3 global voice slots:
    // 1. harvest (priority 1, quiet)
    // 2. shot_tracer (priority 2, distant/quiet)
    // 3. shot_rail (priority 3, medium)
    const buf = ai.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer;
    ai.samples.set('harvest', [buf]);
    ai.samples.set('wreckage_fire', [buf]);
    ai.samples.set('shot_tracer', [buf]);
    ai.samples.set('shot_rail', [buf]);
    ai.samples.set('explosion_big', [buf]);

    ai.ctx.currentTime = 2.0;
    assert.equal(ai._playSample('harvest', { gain: 0.4, airFreq: 14500 }), 'played');
    const harvestGain = createdGains.at(-1);
    assert.ok(harvestGain);

    ai.ctx.currentTime = 2.1;
    assert.equal(ai._playSample('shot_tracer', { gain: 0.25, airFreq: 3000 }), 'played');
    const quietTracerGain = createdGains.at(-1);
    assert.ok(quietTracerGain);

    ai.ctx.currentTime = 2.2;
    assert.equal(ai._playSample('shot_rail', { gain: 0.5, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);

    // A priority-1 wreckage_fire at lower gain cannot steal equal/higher-priority active voices
    ai.ctx.currentTime = 2.3;
    assert.equal(ai._playSample('wreckage_fire', { gain: 0.2, airFreq: 3000 }), 'blocked');

    // A high-priority explosion_big (priority 4) steals the lowest-priority voice (harvest, priority 1)
    // with a ~15 ms gain ramp-down
    ai.ctx.currentTime = 2.4;
    assert.equal(ai._playSample('explosion_big', { gain: 0.85, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);
    assert.ok(
      harvestGain.gain.ramps.some(([v, t]) => v <= 0.001 && Math.abs(t - 2.415) < 1e-6),
      'Evicted harvest voice must ramp gain down over 15 ms'
    );

    // Next, a loud/close shot_tracer (priority 2, gain 1.0) steals the remaining priority-2 quiet tracer
    ai.ctx.currentTime = 2.5;
    assert.equal(ai._playSample('shot_tracer', { gain: 1.0, airFreq: 14500 }), 'played');
    assert.equal(audio.getAudioTelemetry().activeVoices, 3);
    assert.ok(
      quietTracerGain.gain.ramps.some(([v, t]) => v <= 0.001 && Math.abs(t - 2.515) < 1e-6),
      'Louder/closer shot_tracer must steal quieter shot_tracer with 15 ms ramp-down'
    );

    // Orbital SFX (playRocketLaunch, playMechazillaCatch) route through global voice tracking
    ai.ctx.currentTime = 10.0; // expire earlier synth voices if any, clear sample voices
    ai._activeVoices.clear();
    ai._activeVoiceMeta.clear();
    ai._totalActiveVoices = 0;
    audio.playRocketLaunch(0, 0, 'ironbloom');
    assert.equal(audio.getAudioTelemetry().activeVoices, 1, 'playRocketLaunch tracks a global voice');
    ai.ctx.currentTime = 10.5;
    audio.playMechazillaCatch(0, 0, 'ironbloom');
    assert.equal(audio.getAudioTelemetry().activeVoices, 2, 'playMechazillaCatch tracks a global voice');

    // Distance high-pass + lowpass filter bus binning and reuse in _routeGain
    const filtersBefore = filterCreateCount;
    const g1 = ai.ctx.createGain();
    ai._routeGain(g1, { airFreq: 6000 });
    const createdForFirstBin = filterCreateCount - filtersBefore;
    assert.equal(createdForFirstBin, 2, 'Distant sound creates one highpass + one lowpass bus filter');
    const hpFilter = createdFilters.slice(-2).find((f) => f.type === 'highpass');
    const lpFilter = createdFilters.slice(-2).find((f) => f.type === 'lowpass');
    assert.ok(hpFilter && hpFilter.frequency.value >= 100, 'Distant highpass trims sub-bass mud');
    assert.ok(lpFilter && lpFilter.frequency.value <= 6500, 'Distant lowpass rolls off highs');

    const g2 = ai.ctx.createGain();
    ai._routeGain(g2, { airFreq: 6100 });
    assert.equal(filterCreateCount, filtersBefore + 2, 'Subsequent shots in same distance bin reuse filter bus');
  } finally {
    restore();
  }
});

test('AmbienceAudioEngine smooths fog transitions with gain + low-pass ramp (#178)', () => {
  const { ambience, cleanup } = createUnlockedAmbience(5);

  try {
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
    const fadingSlot = ambienceInternals(ambience)._slots[settledSnap.index];
    assert.equal(fadingSlot.fadingOut, true);
    assert.equal(fadingSlot.fogFading, true);
    assert.equal(fadingSlot.targetAirFreq, 900);
    assert.ok(fadingSlot.airFilter.frequency.lastTarget === 900);
  } finally {
    cleanup();
  }
});

test('MusicEngine Web Audio routing, pause/defeat low-pass, fallback, and cataclysm combatHeat preservation (#178)', () => {
  withUnlockedMusicBus(({ music, audio, baseClass }) => {
    const ai = audioInternals(audio);
    const mi = musicInternals(music);
    assert.equal(mi._webAudioConnected, true, 'Decks connect via MediaElementAudioSourceNode when supported');
    assert.ok(ai.musicLowpass && ai.airLowpass && ai.musicGain, 'AudioEngine creates music bus filters');
    assert.equal(ai.musicLowpass.frequency.value, 20000);

    // Pause low-passes music instead of hard-muting
    music.setPauseMuted(true);
    assert.equal(ai.musicLowpass.frequency.lastTarget, 520, 'setPauseMuted low-passes music bus');
    const pausedDeck = mi._decks[mi._activeIdx];
    assert.ok(
      pausedDeck._gainNode.gain.lastTarget !== null && pausedDeck._gainNode.gain.lastTarget > 0,
      'Pause keeps attenuated muffled music instead of 0 cut'
    );

    music.setPauseMuted(false);
    assert.equal(ai.musicLowpass.frequency.lastTarget, 20000, 'Unpausing restores music low-pass');

    // Defeat low-passes both SFX and music, and reset restores
    audio.fadeOutForDefeat(1.2);
    assert.equal(ai.airLowpass.frequency.lastTarget, 420);
    assert.equal(ai.musicLowpass.frequency.lastTarget, 420);
    assert.equal(ai.musicGain.gain.lastTarget, 0.5, 'music bus eases down; the low-pass carries the defeat');

    audio.resetMixAfterDefeat();
    assert.equal(ai.airLowpass.frequency.lastTarget, 14500);
    assert.equal(ai.musicLowpass.frequency.lastTarget, 20000);
    assert.equal(ai.musicGain.gain.lastTarget, 1.0);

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
    const restoreFb = overrideGlobals({ window: { AudioContext: baseClass } });
    const fallbackMusic = new MusicEngine();
    try {
      const fbAudio = new AudioEngine({ music: fallbackMusic });
      fbAudio.unlock();
      fallbackMusic.unlock();
      fallbackMusic.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
      const fbMi = musicInternals(fallbackMusic);
      assert.equal(fbMi._webAudioConnected, false);
      fallbackMusic.setPauseMuted(true);
      assert.equal(fbMi._decks[fbMi._activeIdx].volume, 0);
    } finally {
      musicInternals(fallbackMusic)._clearErrorRetryTimer();
      restoreFb();
    }
  });
});

test('holo-comms portrait: procedural fallback without an image, transmission glitch while muted, Yard glitch unchanged, still under reduced motion', async () => {
  const { PORTRAIT_FLAVORS, syntheticVoiceEnvelope, portraitUrl } = await import('../src/ui/holoPortrait.js');
  const { rootEl, restore } = installHoloDocEnv();
  // Muted session: no line plays, so the analyser is silent the whole time.
  const silentAnalyser = {
    frequencyBinCount: 128,
    getByteFrequencyData(buf: Uint8Array) {
      buf.fill(0);
    },
  } as unknown as AnalyserNode;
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

    const holo = new HoloCommsController({
      rootEl: rootEl as unknown as HTMLElement,
      audio: { getVoiceAnalyser: () => silentAnalyser },
    });
    const hi = holoInternals(holo);
    holo.setExternalLoop(true);
    hi._reducedMotion = false;
    holo.showTransmission({
      faction: 'glassbone',
      cue: 'unit_ready',
      durationMs: 6000,
      transmitMs: 800,
    });
    assert.equal(holo.getState().avatar, 'procedural', 'no image: procedural face');
    assert.ok(holo.getState().transmitGlitch < 0.1, 'opens near zero');

    let peak = 0;
    let tears = 0;
    for (let i = 0; i < 40; i++) {
      holo.renderFrame(0.02);
      peak = Math.max(peak, holo.getState().transmitGlitch);
      if (hi._lastFx.tear > 0) tears++;
    }
    assert.ok(peak > 0.3, `transmission glitch rises while the line transmits, muted (peak ${peak})`);
    assert.ok(tears > 0, 'syllable onsets fire slice tears');
    assert.equal(holo.getState().avatar, 'procedural');

    // Past the transmit window the card stays up but the feed settles.
    for (let i = 0; i < 100; i++) holo.renderFrame(0.02);
    assert.ok(holo.getState().active);
    assert.ok(holo.getState().transmitGlitch < 0.01, 'transmission glitch settles after the line');

    // Yard damage keeps its own levels and stacks on top.
    holo.showTransmission({
      faction: 'glassbone',
      cue: 'unit_ready',
      durationMs: 6000,
      transmitMs: 800,
    });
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
      getByteFrequencyData(buf: Uint8Array) {
        buf.fill(voiceByte);
      },
    } as unknown as AnalyserNode;
    const live = new HoloCommsController({
      rootEl: rootEl as unknown as HTMLElement,
      audio: { getVoiceAnalyser: () => liveAnalyser },
    });
    live.setExternalLoop(true);
    holoInternals(live)._reducedMotion = false;
    live.showTransmission({
      faction: 'chitin',
      cue: 'unit_ready',
      durationMs: 6000,
      transmitMs: 1200,
    });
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
    hi._reducedMotion = true;
    holo.showTransmission({
      faction: 'rustborn',
      cue: 'unit_ready',
      durationMs: 6000,
      transmitMs: 2000,
    });
    const phase = hi._phase;
    for (let i = 0; i < 30; i++) {
      holo.renderFrame(0.02);
      const fx = hi._lastFx;
      assert.equal(fx.still, true);
      assert.equal(fx.level, 0);
      assert.equal(fx.tear, 0);
      assert.equal(fx.burst, 0);
      assert.equal(fx.slip, 0);
      assert.equal(fx.hiccup, 0);
    }
    assert.equal(hi._phase, phase, 'phase holds still');
    holo.destroy();
  } finally {
    restore();
  }
});

/* ==========================================================================
 * Voice queue, captions and music bus fixes (#176 captions, #178 follow-up)
 * ========================================================================*/

/** A resume() that stays pending until the test settles it, like iOS after an interruption. */
function holdResume(ctx: MockAudioContextLike): { count: number; settle: (() => void) | null } {
  const calls: { count: number; settle: (() => void) | null } = { count: 0, settle: null };
  ctx.resume = function () {
    calls.count++;
    return new Promise<void>((resolve) => {
      calls.settle = () => {
        this.state = 'running';
        resolve();
      };
    });
  };
  return calls;
}

test('captions off: an audible line still emits its transmission, flagged captions:false (#176)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const events: AnnouncementEvent[] = [];
      h.audio.onAnnouncement((ev) => events.push(ev));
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
    },
    { startTime: 10.0 }
  );
});

test('HoloComms with captions off shows the card and portrait but no caption text and no log entry (#176)', () => {
  const { rootEl, restore } = installHoloDocEnv();
  try {
    const holo = new HoloCommsController({
      rootEl: rootEl as unknown as HTMLElement,
      audio: { getVoiceAnalyser: () => null },
    });
    holo.setExternalLoop(true);
    holo.setCaptionsEnabled(false);
    holo.showTransmission({
      faction: 'chitin',
      cue: 'under_attack',
      transmitMs: 1500,
      captions: false,
    });
    assert.equal(holo.getState().active, true, 'card opens');
    assert.equal(rootEl.hidden, false);
    assert.ok(rootEl.classList.contains('is-active'));
    const subtitleEl = rootEl.querySelector('.holo-comms-subtitle');
    assert.ok(subtitleEl);
    assert.equal(subtitleEl.textContent, '', 'no caption text');
    assert.equal(holo.getCaptionHistory().length, 0, 'no caption log entry');
    holoInternals(holo)._reducedMotion = false;
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      holo.renderFrame(0.02);
      peak = Math.max(peak, holo.getState().transmitGlitch);
    }
    assert.ok(peak > 0.1, `transmission glitch still runs (peak ${peak})`);

    // Captions back on: text and log return.
    holo.setCaptionsEnabled(true);
    holo.showTransmission({
      faction: 'chitin',
      cue: 'under_attack',
      transmitMs: 1500,
      captions: true,
    });
    assert.notEqual(subtitleEl.textContent, '');
    assert.equal(holo.getCaptionHistory().length, 1);
    holo.destroy();
  } finally {
    restore();
  }
});

test('voice queue runs on the wall clock: a frozen or missing AudioContext does not stall it (#178)', async () => {
  await withVoiceTestAudio(async (h) => {
    // A suspended context's clock stands still.
    Object.defineProperty(h.ctx, 'currentTime', {
      configurable: true,
      writable: true,
      value: 10.0,
    });
    h.audio.setMuted(true);
    h.ctx.state = 'suspended';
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
  });
});

test('voice cooldowns stamped before the AudioContext exists still expire after it is created (#178)', async () => {
  // First context creation: stamps taken before unlock must not hold cues after it.
  await withVoiceTestAudio(async (g) => {
    const cues: string[] = [];
    g.audio.onAnnouncement((ev) => cues.push(ev.cue));
    const ctx = g.ctx;
    await vi.advanceTimersByTimeAsync(60000);
    g.ai.ctx = null; // not unlocked yet
    assert.equal(g.audio.playAnnouncement('under_attack', 'ironbloom'), true);
    assert.deepEqual(cues, ['under_attack'], 'caption before unlock');
    await vi.advanceTimersByTimeAsync(20000);
    g.ai.ctx = ctx;
    // A fresh context's clock starts near zero, far behind the wall clock.
    Object.defineProperty(ctx, 'currentTime', { configurable: true, writable: true, value: 0.05 });
    assert.equal(g.audio.playAnnouncement('under_attack', 'ironbloom'), true, 'cooldown measured on one clock');
  });
});

test('audible but suspended: the line waits for resume and then plays its voice (#178)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const events: AnnouncementEvent[] = [];
      h.audio.onAnnouncement((ev) => events.push(ev));
      const resume = holdResume(h.ctx);
      h.ctx.state = 'suspended';
      assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
      await vi.advanceTimersByTimeAsync(0);
      assert.equal(events.length, 0, 'not consumed as a caption while resume is pending');
      assert.ok(resume.count >= 1, 'resume requested');
      resume.settle?.();
      await h.tick(0.2);
      assert.ok(h.activeVoice(), 'the voice clip plays after resume');
      assert.equal(events.length, 1);
      assert.equal(events[0].audible, true);
    },
    { startTime: 10.0 }
  );
});

test('audible but suspended: when resume never settles, the line falls back to a caption (#178)', async () => {
  // Resume never settles: a caption after a short wait, not a lost line.
  await withVoiceTestAudio(
    async (s) => {
      const sEvents: AnnouncementEvent[] = [];
      s.audio.onAnnouncement((ev) => sEvents.push(ev));
      holdResume(s.ctx);
      s.ctx.state = 'suspended';
      assert.equal(s.audio.playAnnouncement('under_attack', 'ironbloom'), true);
      await vi.advanceTimersByTimeAsync(500);
      assert.equal(sEvents.length, 0);
      await vi.advanceTimersByTimeAsync(1500);
      assert.equal(sEvents.length, 1, 'falls back to a caption');
      assert.equal(sEvents[0].audible, false);
      assert.equal(sEvents[0].captions, true);
    },
    { startTime: 10.0 }
  );

  // Same with captions off: nothing is shown, and the line resumes if the context comes back in its TTL.
  await withVoiceTestAudio(async (c) => {
    const cEvents: AnnouncementEvent[] = [];
    c.audio.onAnnouncement((ev) => cEvents.push(ev));
    const resume = holdResume(c.ctx);
    c.audio.setCaptionsEnabled(false);
    c.ctx.state = 'suspended';
    assert.equal(c.audio.playAnnouncement('superweapon_ready', 'ironbloom'), true);
    await vi.advanceTimersByTimeAsync(2000);
    assert.equal(cEvents.length, 0, 'no caption with captions off');
    assert.equal(c.ai._voiceQueue.length, 1, 'the Tier 4 line keeps its place until its TTL');
    resume.settle?.();
    await c.tick(0.2);
    assert.equal(cEvents.length, 1);
    assert.equal(cEvents[0].audible, true);
    assert.ok(c.activeVoice(), 'the voice plays once the context runs');
  });
});

test('muted captions hold for the clip length, not 420 ms (#176)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      const events: AnnouncementEvent[] = [];
      h.audio.onAnnouncement((ev) => events.push(ev));
      h.audio.setMuted(true);
      assert.equal(h.audio.playAnnouncement('under_attack', 'ironbloom'), true);
      assert.equal(h.audio.playAnnouncement('ion_storm', 'ironbloom'), true);
      const clipLine = 2.0 / 0.96;
      assert.ok(Math.abs(events[0].durationSec - clipLine) < 0.01, `caption lasts the clip (${events[0].durationSec})`);
      await h.tick(clipLine - 0.05);
      assert.equal(h.ai._voicePlaying, true, 'first caption still holds');
      await h.tick(0.1 + 1.2);
      assert.deepEqual(
        h.starts.map((s) => s.cue),
        ['under_attack', 'ion_storm']
      );
    },
    { clipSec: 2.0, startTime: 10.0 }
  );
});

test('UI clicks over the voice cap never evict alert pings or explosions; gains compare like with like (#178)', async () => {
  await withVoiceTestAudio((h) => {
    const audio = h.audio;
    audio.maxGlobalVoices = 3;
    const buf = h.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer;
    for (const k of ['explosion_big', 'radar_ping_attack', 'click', 'select']) h.ai.samples.set(k, [buf]);
    h.ctx.currentTime = 20;
    assert.equal(h.ai._playSample('explosion_big', { gain: 1 }), 'played');
    h.ctx.currentTime = 20.01;
    assert.equal(h.ai._playSample('explosion_big', { gain: 0.9 }), 'played');
    h.ctx.currentTime = 20.02;
    assert.equal(h.ai._playSample('radar_ping_attack', { gain: 1 }), 'played');
    const before = [...h.ai._activeVoiceMeta.values()].map((v) => v.key).sort();
    h.ctx.currentTime = 20.1;
    audio.playClick();
    h.ctx.currentTime = 20.2;
    audio.playSelect();
    const after = [...h.ai._activeVoiceMeta.values()].map((v) => v.key);
    for (const k of before) assert.ok(after.includes(k), `${k} survives the UI cue`);
    assert.ok(after.includes('click') && after.includes('select'), 'UI cues still play over the cap');
  });
});

test('sample, synth and orbital voices record effectiveGain the same way: manifest gain x caller gain (#178)', async () => {
  await withVoiceTestAudio((h) => {
    const audio = h.audio;
    const buf = h.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer;
    const metaFor = (key: string) => [...h.ai._activeVoiceMeta.values()].find((v) => v.key === key);
    const reset = () => {
      h.ai._activeVoices.clear();
      h.ai._activeVoiceMeta.clear();
      h.ai._synthExpiries.clear();
      h.ai._totalActiveVoices = 0;
    };
    // Off-screen orbital launch: caller gain 0.9. Sample path first, then the synth path.
    const orbitalCues: ReadonlyArray<readonly [string, () => void]> = [
      ['rocket_launch', () => audio.playRocketLaunch(null, null, 'ironbloom')],
      ['mechazilla_catch', () => audio.playMechazillaCatch(null, null, 'ironbloom')],
    ];
    for (const [key, play] of orbitalCues) {
      const callGain = key === 'rocket_launch' ? 0.9 : 0.84;
      reset();
      h.ai.samples.set(key, [buf]);
      h.ctx.currentTime += 5;
      assert.equal(h.ai._playSample(key, { gain: callGain }), 'played');
      const sampleMeta = metaFor(key);
      assert.ok(sampleMeta);
      const sampleGain = sampleMeta.effectiveGain;
      reset();
      h.ai.samples.delete(key);
      h.ctx.currentTime += 5;
      play();
      const synth = metaFor(key);
      assert.ok(synth, `${key} synth voice tracked`);
      assert.ok(
        Math.abs(synth.effectiveGain - sampleGain) < 1e-9,
        `${key}: synth ${synth.effectiveGain} vs sample ${sampleGain}`
      );
    }
  });
});

test('Air combat cues share sample voice budgets and preserve spatial gain on synth fallback', async () => {
  const shots = {
    sam: 'shot_missile',
    interceptor: 'shot_missile',
    gunship: 'shot_tracer',
    airburst: 'explosion_small',
  };
  for (const [kind, key] of Object.entries(shots)) {
    await withVoiceTestAudio(async ({ ai, audio, ctx, tick }) => {
      const active = () => [...ai._activeVoiceMeta.values()].find((v) => v.key === key);
      const play = () => audio.playWeapon(kind, ai.listener.x + 7, ai.listener.z, 'ironbloom');
      ai.samples.set(key, [ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer]);
      ctx.currentTime = 3;
      play();
      const sample = active();
      assert.ok(sample && sample.effectiveGain > 0, kind);
      await tick(1);
      assert.equal(active(), undefined);
      ai.samples.delete(key);
      play();
      assert.equal(active()?.effectiveGain, sample.effectiveGain, kind);
      assert.ok(
        [...ai._synthExpiries.values()].some((v) => v.key === key),
        kind
      );
    });
  }
});

test('a voice is evicted only once the incoming sound will play; synth stop list is cleared (#178)', async () => {
  await withVoiceTestAudio((h) => {
    const audio = h.audio;
    audio.maxGlobalVoices = 2;
    const buf = h.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer;
    h.ai.samples.set('harvest', [buf]);
    h.ai.samples.set('shot_tracer', [buf]);
    h.ctx.currentTime = 5;
    assert.equal(h.ai._playSample('harvest', { gain: 0.4 }), 'played');
    h.ctx.currentTime = 5.01;
    assert.equal(h.ai._playSample('shot_tracer', { gain: 0.3 }), 'played');
    // An expansion cue with no sample and no synth fallback: nothing plays, nothing is evicted.
    h.ctx.currentTime = 5.1;
    assert.equal(audio.playExpansionSfx('no_such_expansion_cue', { gain: 1 }), false);
    assert.deepEqual([...h.ai._activeVoiceMeta.values()].map((v) => v.key).sort(), ['harvest', 'shot_tracer']);
  });
});

test('the synth stop list is released once a synth voice is built (#178)', async () => {
  await withVoiceTestAudio(
    async (h) => {
      h.audio.playRocketLaunch(null, null, 'ironbloom');
      await Promise.resolve();
      assert.equal(h.ai._currentSynthStopFns, null, 'stop list released after the synth voice is built');
    },
    { startTime: 6 }
  );
});

test('ending a match during a cataclysm settles on ambient music, even with combat heat (#178)', () => {
  withUnlockedMusicBus(({ music }) => {
    music.setContext({ mode: 'cataclysm' });
    music.notifyCombat(8, true);
    music.setContext({ mode: 'ambient', matchOver: true });
    assert.equal(music.getState().mode, 'ambient', 'end screen is not battle music');
    for (let i = 0; i < 40; i++) music.update(0.1);
    assert.equal(music.getState().mode, 'ambient', 'and does not climb back to battle');
  });
});

test('music mute, pause, unmute keeps the pause low-pass; defeat filters rather than silences (#178)', () => {
  withUnlockedMusicBus(({ music, audio }) => {
    const ai = audioInternals(audio);
    music.setMuted(true);
    music.setPauseMuted(true);
    music.setMuted(false);
    assert.equal(ai.musicLowpass?.frequency.lastTarget, 520, 'paused music is low-passed after unmute');
    music.setPauseMuted(false);
    assert.equal(ai.musicLowpass?.frequency.lastTarget, 20000);
  });
});

test('defeat low-passes the music bus without pulling it to near silence (#178)', () => {
  withUnlockedMusicBus(({ audio }) => {
    const ai = audioInternals(audio);
    audio.fadeOutForDefeat(1.2);
    assert.equal(ai.musicLowpass?.frequency.lastTarget, 420);
    assert.ok(
      ai.musicGain && ai.musicGain.gain.lastTarget !== null && ai.musicGain.gain.lastTarget >= 0.4,
      `defeat keeps the music audible (${ai.musicGain?.gain.lastTarget})`
    );
  });
});

test('music decks that attached keep playing when a later deck fails to attach (#178)', () => {
  withUnlockedMusicBus(
    ({ music }) => {
      const mi = musicInternals(music);
      const attached = mi._decks.find((d) => d && d._mediaSource);
      assert.ok(attached, 'deck 0 attached');
      // Point the active deck at the attached one and settle levels.
      mi._activeIdx = mi._decks.indexOf(attached);
      mi._fade.active = false;
      mi._applyDeckVolumes();
      assert.ok(
        attached._gainNode.gain.value > 0,
        `captured deck is not left silent (${attached._gainNode.gain.value})`
      );
    },
    { failDeckIndex: 1 }
  );
});

test('the shared AudioContext resumes from gestures and state changes even with SFX muted (#178)', () => {
  withUnlockedMusicBus(
    ({ audio }) => {
      const ai = audioInternals(audio);
      assert.ok(ai.ctx);
      audio.setMuted(true);
      const resume = holdResume(ai.ctx);
      ai.ctx.state = 'interrupted';
      audio.unlock(); // a later gesture
      assert.equal(resume.count, 1, 'a gesture resumes an interrupted context with SFX muted');
      resume.settle?.();
    },
    { initAmbient: false }
  );
});

test('the shared AudioContext asks to resume when its state drops to suspended (#178)', () => {
  withUnlockedMusicBus(
    ({ audio }) => {
      const ai = audioInternals(audio);
      assert.ok(ai.ctx);
      audio.setMuted(true);
      const resume2 = holdResume(ai.ctx);
      ai.ctx.state = 'suspended';
      ai.ctx.fire?.('statechange');
      assert.equal(resume2.count, 1, 'statechange to suspended asks to resume');
    },
    { initAmbient: false }
  );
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
  await withVoiceTestAudio(async (h) => {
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
      assert.equal(h.ai._activeAnnouncement?.cue, 'unit_ready', 'the Tier 1 line is not pruned on its way in');
    } finally {
      performance.now = realNow;
    }
  });
});

test('a sample with no buffer evicts nothing at the voice cap (#178)', async () => {
  await withVoiceTestAudio(
    (h) => {
      h.audio.maxGlobalVoices = 1;
      const buf = h.ctx.createBuffer(1, 128, 48000) as unknown as AudioBuffer;
      h.ai.samples.set('harvest', [buf]);
      h.ai.samples.set('explosion_big', [undefined]);
      assert.equal(h.ai._playSample('harvest', { gain: 0.4 }), 'played');
      h.ctx.currentTime = 5.1;
      assert.equal(h.ai._playSample('explosion_big', { gain: 1 }), 'missing');
      assert.deepEqual(
        [...h.ai._activeVoiceMeta.values()].map((v) => v.key),
        ['harvest'],
        'the harvest voice keeps playing'
      );
    },
    { startTime: 5 }
  );
});

test('Issue #223: VoiceCommander processLocally false-positive guard & make/deploy/queue building fallthrough', async () => {
  // 1. make/deploy/queue <building> falls through to building match, while strict train <building> stays null
  assert.deepEqual(voiceResult('make refinery'), {
    action: 'build',
    params: { buildingType: 'refinery' },
  });
  assert.deepEqual(voiceResult('deploy turret'), {
    action: 'build',
    params: { buildingType: 'turret' },
  });
  assert.deepEqual(voiceResult('queue barracks'), {
    action: 'build',
    params: { buildingType: 'droidbay' },
  });
  assert.deepEqual(voiceResult('make tank'), {
    action: 'train',
    params: { unitType: 'tank', count: 1 },
  });
  assert.equal(voiceResult('train power'), null);

  // 2. When SpeechRecognition does not expose processLocally on the instance, localActive must remain false
  class LegacySpeechRecognition {
    lang = '';
    continuous = false;
    interimResults = false;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
  }
  const restoreSr = overrideGlobals({
    SpeechRecognition: LegacySpeechRecognition,
    webkitSpeechRecognition: undefined,
  });
  try {
    const vc = new VoiceCommander({ enabled: true, processLocally: true });
    assert.equal(vc.start(), true);
    assert.equal(vc.getState().localActive, false, 'legacy SpeechRecognition must not report localActive: true');
    vc.destroy();
  } finally {
    restoreSr();
  }
});

test('Issue #222: Web Audio nodes disconnect onended without leaks and track true synth duration', async () => {
  const { SFX_MANIFEST, CORE_PRELOAD_KEYS } = await import('../src/engine/audio.js');
  for (const key of CORE_PRELOAD_KEYS) {
    assert.ok(SFX_MANIFEST[key], `CORE_PRELOAD_KEYS entry "${key}" must exist in SFX_MANIFEST`);
  }

  const baseClass = createMockAudioContextClass();
  let activeConnections = 0;
  const createdSources: MockBufferSourceNode[] = [];
  const createdOscs: MockOscillatorNode[] = [];
  class LeakCheckAudioCtx extends baseClass {
    _track<T extends MockAudioNode>(node: T): T {
      let connected = false;
      const origConnect = node.connect;
      const origDisconnect = node.disconnect;
      node.connect = function (...args: unknown[]) {
        if (!connected) {
          connected = true;
          activeConnections++;
        }
        return origConnect?.apply(this, args as [unknown]);
      };
      node.disconnect = function () {
        if (connected) {
          connected = false;
          activeConnections--;
        }
        return origDisconnect?.apply(this);
      };
      return node;
    }
    override createGain(): MockGainNode {
      return this._track(super.createGain());
    }
    override createBiquadFilter(): MockBiquadFilterNode {
      return this._track(super.createBiquadFilter());
    }
    override createWaveShaper() {
      return this._track(super.createWaveShaper());
    }
    override createStereoPanner() {
      return this._track(super.createStereoPanner());
    }
    createIIRFilter() {
      return this._track(createMockNode());
    }
    override createOscillator(): MockOscillatorNode {
      const osc = this._track(super.createOscillator());
      createdOscs.push(osc);
      return osc;
    }
    override createBufferSource(): MockBufferSourceNode {
      const src = this._track(super.createBufferSource());
      createdSources.push(src);
      return src;
    }
  }

  const restore = installMockAudioGlobals(LeakCheckAudioCtx);
  try {
    const audio = new AudioEngine();
    const ai = audioInternals(audio);
    audio.unlock();
    assert.ok(ai.ctx);
    const buf = ai.ctx.createBuffer(1, 256, 48000) as unknown as AudioBuffer;
    ai.samples.set('explosion_small', [buf]);
    ai._noiseBuffer = buf;

    const flushEnded = () => {
      while (createdSources.length > 0) {
        createdSources.pop()?.onended?.();
      }
      while (createdOscs.length > 0) {
        createdOscs.pop()?.onended?.();
      }
    };

    // The comms chirp oscillators are shared for the lifetime of this context.
    ai._playVoiceChirp('ironbloom');
    flushEnded();
    const baseline = activeConnections;
    for (let i = 0; i < 40; i++) {
      ai._playSample('explosion_small', { gain: 0.4, pan: 0.25 });
      audio.playStaticBurst(0.05, 0.2);
      ai._playVoiceChirp('ironbloom');
      flushEnded();
    }
    assert.equal(
      activeConnections,
      baseline,
      `Per-SFX transient nodes leaked across 40 plays (remaining=${activeConnections - baseline})`
    );

    // Warm persistent distance filter cache once, then assert repeated plays leak zero nodes
    ai.ctx.currentTime = 8.0;
    audio.playExpansionSfx('orbital_reentry', { wx: 20, wz: 20 });
    flushEnded();
    const afterWarm = activeConnections;

    // Expansion synth fallback tracks true > 0.35s duration and disconnects bus/shaper on end
    audio.maxGlobalVoices = 8;
    ai.ctx.currentTime = 10.0;
    audio.playExpansionSfx('orbital_reentry', { wx: 20, wz: 20 });
    const expiry = [...ai._synthExpiries.values()].find((v) => v.key === 'orbital_reentry');
    assert.ok(expiry && expiry.expiresAt - 10.0 > 1.0, 'orbital_reentry synth must track true duration > 1s');
    flushEnded();
    assert.equal(activeConnections, afterWarm, 'Expansion synth bus and nodes must disconnect when all sources end');
  } finally {
    restore();
  }
});

test('Issue #222: silent cues reconnected, discovery stinger fixed, MusicEngine previewFaction & stinger volumes, Safari interrupted & Wave 2 audio', async () => {
  const { resolveDiscoveryStinger, SOUNDTRACK_CATALOG } = await import('../src/engine/music.js');
  const { DisasterSystem } = await import('../src/game/disasterSystem.js');

  // 1. DISCOVERY_STINGERS landfill_flare_pit
  assert.equal(resolveDiscoveryStinger('landfill_flare_pit')?.id, 'geothermal-flare');

  // 2. DisasterSystem emits wreckage_fire on hulk smoke tick
  const audioEvents: Array<Record<string, unknown>> = [];
  const ds = new DisasterSystem({
    seed: 1337,
    pushEffect: () => {},
    pushAudioEvent: (kind: string, data?: Record<string, unknown>) => audioEvents.push({ kind, ...(data || {}) }),
  } as unknown as ConstructorParameters<typeof DisasterSystem>[0]);
  const dsPriv = ds as unknown as {
    crashedHulks: Array<{ wx: number; wy: number; wz: number }>;
    _wreckSmokeTimer: number;
  };
  dsPriv.crashedHulks = [{ wx: 42, wy: 1, wz: 84 }];
  dsPriv._wreckSmokeTimer = 0.01;
  ds.update(0.05);
  assert.equal(audioEvents[0]?.kind, 'wreckage_fire', 'DisasterSystem wreckage tick must emit wreckage_fire');

  // 3. main.ts dispatches sleeper_sprung, cryo_flash_boil, cryo_sealed, cache_drop, salvage_scrapped & yard_lost
  const mainSrc = appSource;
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
    const mi = musicInternals(music);
    const ai = audioInternals(audio);
    music.unlock();
    const waveFactions: readonly FactionId[] = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
    for (const fac of waveFactions) {
      music.previewFaction(fac);
      const bag = mi._resetShuffleBag('menu');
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
    assert.ok(mi._stingerEl && mi._stingerEl.volume > 0.7);
    music.setMuted(true);
    assert.equal(mi._stingerEl.volume, 0, 'Muting must silence an active discovery stinger');
    music.setMuted(false);
    music.setVolume(0.5);
    assert.ok(Math.abs(mi._stingerEl.volume - 0.5 * 0.9) < 1e-6);

    music.playIntroStinger('ashfall_crater');
    assert.ok(mi._introStingerEl && mi._introStingerEl.volume > 0);
    music.setMuted(true);
    assert.equal(mi._introStingerEl.volume, 0, 'Muting must silence an active intro stinger');

    // 5. AmbienceAudioEngine resumes Safari 'interrupted' context
    const ambience = new AmbienceAudioEngine();
    let resumed = 0;
    const fakeAmbCtx = {
      state: 'interrupted',
      currentTime: 0,
      destination: createMockNode(),
      createGain: () => createMockNode({ gain: createMockAudioParam(1) }),
      createBiquadFilter: () =>
        createMockNode({
          type: 'lowpass',
          frequency: createMockAudioParam(1000),
          Q: createMockAudioParam(0.7),
        }),
      resume() {
        resumed++;
        this.state = 'running';
        return Promise.resolve();
      },
    };
    ambience.unlock(fakeAmbCtx as unknown as AudioContext);
    assert.equal(resumed, 1, 'AmbienceAudioEngine.unlock must resume an interrupted AudioContext');

    // 6. Wave 2 factions aurelia & rustborn have dedicated drone/accent/vocoder branches
    audio.unlock();
    assert.ok(ai.ctx);
    const origFilter = ai.ctx.createBiquadFilter.bind(ai.ctx);
    const createdFilterTypes: MockBiquadFilterNode[] = [];
    ai.ctx.createBiquadFilter = () => {
      const f = origFilter();
      createdFilterTypes.push(f);
      return f;
    };
    ai.ctx.createDelay = () => createMockNode({ delayTime: createMockAudioParam(0) });
    const dummySrc = createMockNode({ playbackRate: createMockAudioParam(1) });
    const dummyEnv = ai.ctx.createGain();
    ai._buildRoboticVocoderChain(dummySrc, 'aurelia', 2.0, dummyEnv);
    const aureliaFilters = createdFilterTypes.map((f) => f.type);
    assert.ok(aureliaFilters.includes('highpass'), 'aurelia vocoder branch adds shimmer highpass');

    createdFilterTypes.length = 0;
    ai._buildRoboticVocoderChain(dummySrc, 'rustborn', 2.0, dummyEnv);
    assert.doesNotThrow(() => {
      audio.playDroneLaunch('aurelia');
      audio.playDroneLaunch('rustborn');
      audio.playDroneReturn('aurelia');
      audio.playDroneReturn('rustborn');
      ai._playFactionAccent('ui', 'aurelia', { gain: 0.4, pan: 0, airFreq: 14500 });
      ai._playFactionAccent('ui', 'rustborn', { gain: 0.4, pan: 0, airFreq: 14500 });
    });
  } finally {
    restore();
  }
});

const NEW_HOLO_VOICED_CUES = [
  'doomsday_built',
  'doomsday_ready',
  'doomsday_launch',
  'wonder_stage',
  'wave_telegraph',
  'wave_start',
  'wave_boss',
  'wave_event',
  'wave_cleared',
] as const;

test('i18n voices: 9 newly voiced Holo-Comms cues are registered across VOICE_CUES, VOICE_COOLDOWNS, VOICE_PRIORITY, and VOICE_CATEGORY', () => {
  for (const cue of NEW_HOLO_VOICED_CUES) {
    assert.ok(VOICE_CUES.includes(cue), `VOICE_CUES must include ${cue}`);
    assert.equal(typeof VOICE_COOLDOWNS[cue], 'number', `VOICE_COOLDOWNS must define ${cue}`);
    assert.ok(VOICE_COOLDOWNS[cue] > 0, `VOICE_COOLDOWNS.${cue} must be positive`);
    assert.equal(typeof VOICE_PRIORITY[cue], 'number', `VOICE_PRIORITY must define ${cue}`);
    assert.ok(VOICE_PRIORITY[cue] >= 1 && VOICE_PRIORITY[cue] <= 5, `VOICE_PRIORITY.${cue} must be in 1..5`);
    const cat = VOICE_CATEGORY[cue];
    assert.ok(cat, `VOICE_CATEGORY must define ${cue}`);
    assert.equal(typeof VOICE_CATEGORY_COOLDOWNS[cat], 'number', `VOICE_CATEGORY_COOLDOWNS must cover ${cat}`);
  }
});

test('Aurelia and Glassbone keep separate female casts through every locale and fallback', () => {
  const scripts = new URL('../tools/voice-scripts/', import.meta.url);
  const { voices } = JSON.parse(fs.readFileSync(new URL('voice-cast.json', scripts), 'utf8'));
  for (const locale of SUPPORTED_LOCALES) {
    const script = JSON.parse(fs.readFileSync(new URL(`${locale}.json`, scripts), 'utf8'));
    const cast = voices[locale];
    assert.notEqual(cast.aurelia.voiceId, cast.glassbone.voiceId, locale);
    for (const faction of ['aurelia', 'glassbone']) {
      const id = script.factions?.[faction]?.voiceId;
      if (id) assert.equal(id, cast[faction].voiceId, `${locale}/${faction} voice script disagrees with cast`);
      for (const url of getVoiceFallbackUrls(locale, faction, 'voice_online')) {
        const [, , , , language, speaker] = url.split('/');
        assert.equal(voices[language][speaker].gender, 'female', url);
      }
    }
  }
});

test('i18n voices: all 1,880 voice MP3s across 8 locales x 5 factions x 47 clips exist and pass duration bounds', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const voicesRoot = path.join(rootDir, 'assets', 'sfx', 'voices');
  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const;

  // Old unlocalized faction directories must be fully migrated under en/
  for (const faction of factions) {
    assert.equal(
      fs.existsSync(path.join(voicesRoot, faction)),
      false,
      `Legacy unlocalized directory assets/sfx/voices/${faction} must be removed`
    );
  }

  let totalVerified = 0;
  for (const locale of SUPPORTED_LOCALES) {
    for (const faction of factions) {
      for (const cue of VOICE_CUES) {
        const abs = path.join(voicesRoot, locale, faction, `${cue}.mp3`);
        assert.ok(fs.existsSync(abs), `Missing voice MP3: assets/sfx/voices/${locale}/${faction}/${cue}.mp3`);
        const bytes = fs.readFileSync(abs);
        assert.ok(bytes.length > 10_000, `Expected ${locale}/${faction}/${cue}.mp3 > 10 KB`);
        const dur = mp3DurationSeconds(bytes);
        assert.ok(
          dur >= 0.4 && dur <= 12.0,
          `Voice ${locale}/${faction}/${cue}.mp3 duration ${dur.toFixed(2)}s out of bounds`
        );
        totalVerified++;
      }
      for (const cue of VOICE_MULTI_VARIANT_CUES) {
        const abs = path.join(voicesRoot, locale, faction, `${cue}_v2.mp3`);
        assert.ok(fs.existsSync(abs), `Missing voice v2 MP3: assets/sfx/voices/${locale}/${faction}/${cue}_v2.mp3`);
        const bytes = fs.readFileSync(abs);
        assert.ok(bytes.length > 10_000, `Expected ${locale}/${faction}/${cue}_v2.mp3 > 10 KB`);
        const dur = mp3DurationSeconds(bytes);
        assert.ok(
          dur >= 0.4 && dur <= 12.0,
          `Voice ${locale}/${faction}/${cue}_v2.mp3 duration ${dur.toFixed(2)}s out of bounds`
        );
        totalVerified++;
      }
    }
  }
  assert.equal(totalVerified, 1880, 'All 1,880 multilingual ElevenLabs voice MP3s verified (8 x 5 x 47)');
});

test('i18n voices: tuneVocoderForLocale trims wet/rate/lpFreq for CJK locales and leaves non-CJK locales unchanged', () => {
  const cjkLocales: readonly SupportedLocale[] = ['zh-CN', 'ko', 'ja'];
  const nonCjkLocales: readonly SupportedLocale[] = ['en', 'ru', 'de', 'es', 'uk'];

  for (const fac of Object.values(FACTION_AUDIO_PROFILES)) {
    const base = fac.vocoder;
    for (const loc of nonCjkLocales) {
      assert.equal(tuneVocoderForLocale(base, loc), base, `${fac.id}/${loc} must return vocoder unchanged`);
    }
    for (const loc of cjkLocales) {
      const tuned = tuneVocoderForLocale(base, loc);
      assert.ok(
        Math.abs(tuned.wet - base.wet * 0.65) < 1e-9,
        `${fac.id}/${loc} wet must be scaled by 0.65 (${tuned.wet} vs ${base.wet * 0.65})`
      );
      assert.ok(
        tuned.playbackRate >= 0.92 && tuned.playbackRate <= 1.04,
        `${fac.id}/${loc} playbackRate ${tuned.playbackRate} must be clamped to [0.92, 1.04]`
      );
      assert.ok(
        (tuned.lpFreq ?? 0) >= 3800,
        `${fac.id}/${loc} lpFreq ${String(tuned.lpFreq)} must be at least 3800 Hz`
      );
    }
  }

  // Edge clamping: low rate (chitin 0.84 -> 0.92), high rate (1.15 -> 1.04), high lpFreq (4400 preserved)
  assert.equal(tuneVocoderForLocale(FACTION_AUDIO_PROFILES.chitin.vocoder, 'zh-CN').playbackRate, 0.92);
  const syntheticHigh: VocoderProfile = { level: 'test', playbackRate: 1.15, wet: 0.5, lpFreq: 4400 };
  const tunedHigh = tuneVocoderForLocale(syntheticHigh, 'ja');
  assert.equal(tunedHigh.playbackRate, 1.04);
  assert.equal(tunedHigh.lpFreq, 4400);
  assert.ok(Math.abs(tunedHigh.wet - 0.325) < 1e-9);

  // Verify AudioEngine playback chain applies CJK vocoder trim live
  const restore = installMockAudioGlobals();
  try {
    const audio = new AudioEngine();
    const ai = audioInternals(audio);
    audio.unlock();
    assert.ok(ai.ctx);
    const createdFilters: MockBiquadFilterNode[] = [];
    const origFilter = ai.ctx.createBiquadFilter.bind(ai.ctx);
    ai.ctx.createBiquadFilter = () => {
      const f = origFilter();
      createdFilters.push(f);
      return f;
    };
    ai.ctx.createDelay = () => createMockNode({ delayTime: createMockAudioParam(0) });

    audio.setLocale('zh-CN');
    const chitinSrc = createMockNode({ playbackRate: createMockAudioParam(1) });
    ai._buildRoboticVocoderChain(chitinSrc, 'chitin', 2.0, ai.ctx.createGain());
    assert.equal(chitinSrc.playbackRate.value, 0.92, 'Chitin playbackRate clamped to 0.92 in zh-CN');

    createdFilters.length = 0;
    const ironSrc = createMockNode({ playbackRate: createMockAudioParam(1) });
    ai._buildRoboticVocoderChain(ironSrc, 'ironbloom', 2.0, ai.ctx.createGain());
    const lowpasses = createdFilters.filter((f) => f.type === 'lowpass');
    assert.ok(lowpasses.length >= 2, 'Ironbloom vocoder builds pre and post lowpass filters');
    for (const lp of lowpasses) {
      assert.ok(lp.frequency.value >= 3800, `Ironbloom CJK lowpass ${lp.frequency.value} Hz must be >= 3800 Hz`);
    }
  } finally {
    restore();
  }
});

test('i18n voices: setLocale updates cache keys and follows 3-step URL fallback chain to en', async () => {
  const { setAssetRoot } = await import('../src/engine/assetUrl.js');
  assert.deepEqual(getVoiceFallbackUrls('ja', 'aurelia', 'under_attack'), [
    './assets/sfx/voices/ja/aurelia/under_attack.mp3',
    './assets/sfx/voices/ja/glassbone/under_attack.mp3',
    './assets/sfx/voices/en/aurelia/under_attack.mp3',
    './assets/sfx/voices/en/glassbone/under_attack.mp3',
  ]);
  assert.deepEqual(getVoiceFallbackUrls('zh-CN', 'ironbloom', 'wave_boss'), [
    './assets/sfx/voices/zh-CN/ironbloom/wave_boss.mp3',
    './assets/sfx/voices/en/ironbloom/wave_boss.mp3',
  ]);
  assert.deepEqual(getVoiceFallbackUrls('en', 'rustborn', 'doomsday_launch'), [
    './assets/sfx/voices/en/rustborn/doomsday_launch.mp3',
    './assets/sfx/voices/en/ironbloom/doomsday_launch.mp3',
  ]);

  setAssetRoot('https://malfuture.com/?replay=abc123');
  const fetched: string[] = [];
  const okUrls = new Set<string>([
    'https://malfuture.com/assets/sfx/voices/en/aurelia/doomsday_launch.mp3',
    'https://malfuture.com/assets/sfx/voices/ko/ironbloom/doomsday_launch.mp3',
  ]);
  const restore = overrideGlobals({
    fetch: async (url: unknown) => {
      const s = String(url);
      fetched.push(s);
      return {
        ok: okUrls.has(s),
        arrayBuffer: async () => new ArrayBuffer(16),
      };
    },
  });
  try {
    const engine = new AudioEngine();
    const ei = audioInternals(engine);
    let decodeSeq = 0;
    ei.ctx = {
      decodeAudioData: async () =>
        ({
          duration: ++decodeSeq,
          numberOfChannels: 1,
          length: 128,
          sampleRate: 48000,
          getChannelData: () => new Float32Array(128),
        }) as unknown as MockAudioBuffer,
      createBuffer: () => ({ getChannelData: () => new Float32Array(128) }),
    } as unknown as MockAudioContextLike;
    const preloadCalls: Array<[string | undefined, SupportedLocale | undefined]> = [];
    engine.preloadVoices = (fac?: string, loc?: SupportedLocale) => {
      preloadCalls.push([fac, loc]);
    };
    const forCue = (cue: string) => fetched.filter((u) => u.endsWith(`/${cue}.mp3`));

    assert.equal(engine.getLocale(), 'en');
    engine.setLocale('ja');
    assert.equal(engine.getLocale(), 'ja');
    assert.deepEqual(preloadCalls, [['ironbloom', 'ja']], 'setLocale triggers voice preload for new locale');

    // ja/aurelia 404 -> ja/glassbone 404 -> en/aurelia 200 -> cached under ja/aurelia/doomsday_launch
    const jaBuf = await ei._loadVoiceBuffer('aurelia', 'doomsday_launch');
    assert.ok(jaBuf, 'Fallback to en/aurelia must succeed');
    assert.deepEqual(forCue('doomsday_launch'), [
      'https://malfuture.com/assets/sfx/voices/ja/aurelia/doomsday_launch.mp3',
      'https://malfuture.com/assets/sfx/voices/ja/glassbone/doomsday_launch.mp3',
      'https://malfuture.com/assets/sfx/voices/en/aurelia/doomsday_launch.mp3',
    ]);
    assert.equal(ei._voiceBuffers.get('ja/aurelia/doomsday_launch'), jaBuf);
    assert.equal(ei._voiceBuffers.has('en/aurelia/doomsday_launch'), false);

    // Switching to en does not serve ja's cache entry
    fetched.length = 0;
    engine.setLocale('en');
    const enBuf = await ei._loadVoiceBuffer('aurelia', 'doomsday_launch');
    assert.ok(enBuf && enBuf !== jaBuf, 'Switching locale must load into distinct locale cache key');
    assert.deepEqual(forCue('doomsday_launch'), [
      'https://malfuture.com/assets/sfx/voices/en/aurelia/doomsday_launch.mp3',
    ]);
    assert.equal(ei._voiceBuffers.get('en/aurelia/doomsday_launch'), enBuf);

    // Switching to ko hits ko directly without falling back to en
    fetched.length = 0;
    engine.setLocale('ko');
    const koBuf = await ei._loadVoiceBuffer('ironbloom', 'doomsday_launch');
    assert.ok(koBuf);
    assert.deepEqual(forCue('doomsday_launch'), [
      'https://malfuture.com/assets/sfx/voices/ko/ironbloom/doomsday_launch.mp3',
    ]);
    assert.equal(ei._voiceBuffers.get('ko/ironbloom/doomsday_launch'), koBuf);

    // Total miss across all fallback URLs returns null (so _drainVoiceQueue plays procedural chirp fallback)
    fetched.length = 0;
    const missing = await ei._loadVoiceBuffer('rustborn', 'wave_boss');
    assert.equal(missing, null);
    assert.deepEqual(forCue('wave_boss'), [
      'https://malfuture.com/assets/sfx/voices/ko/rustborn/wave_boss.mp3',
      'https://malfuture.com/assets/sfx/voices/ko/ironbloom/wave_boss.mp3',
      'https://malfuture.com/assets/sfx/voices/en/rustborn/wave_boss.mp3',
      'https://malfuture.com/assets/sfx/voices/en/ironbloom/wave_boss.mp3',
    ]);
  } finally {
    restore();
    setAssetRoot(null);
  }
});

test('positional audio schedules the entire sound later, releases loops, and leaves UI immediate', async () => {
  await withVoiceTestAudio(async ({ audio, ai, ctx, tick }) => {
    const nodes: MockBufferSourceNode[] = [];
    const create = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const src = create();
      nodes.push(src);
      return src;
    };
    const clip = ctx.createBuffer(1, 48000, 48000) as unknown as AudioBuffer;
    for (const key of ['explosion_big', 'horizon', 'click', 'convoy']) ai.samples.set(key, [clip]);
    audio.setListener(10, 10, 30, 0);
    const now = ctx.currentTime;
    audio.playExplosion(true, 110, 10);
    assert.equal(nodes.length, 2);
    assert.ok((nodes[0].startAt ?? 0) > now + 0.3);
    assert.ok((nodes[1].startAt ?? 0) > (nodes[0].startAt ?? 0));
    audio.playClick();
    assert.equal(nodes[2].startAt, now);
    const motor = { id: 1, key: 'convoy' as const, x: 15, z: 10, elevation: 0, level: 1, rate: 1.04 };
    audio.setMotors([motor]);
    const loop = nodes.find((n) => n.loop);
    assert.ok(loop);
    const before = loop.playbackRate.value;
    audio.setMotors([{ ...motor, x: 17, rate: 0.96 }]);
    assert.ok(loop.playbackRate.value < before);
    assert.equal(nodes.filter((n) => n.loop).length, 1);
    audio.setMotors([]);
    assert.ok(loop.stopAt && loop.stopAt > now);
    await tick(2);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 0);
    assert.equal(audio.getAudioTelemetry().activeVoices, 0);
    audio.setVoiceDucking(true);
    assert.equal(audio.presenceDip?.gain.value, -5.5);
    audio.setVoiceDucking(false);
    assert.equal(audio.presenceDip?.gain.value, -1.5);
  });
});

test('changing viewpoint drops pending spatial voices while preserving immediate feedback', async () => {
  await withVoiceTestAudio(async ({ audio, ai, ctx, tick }) => {
    audio.setListener(10, 10, 28, 0);
    const clip = ctx.createBuffer(1, 48000, 48000) as unknown as AudioBuffer;
    for (const key of ['shot_shell', 'click', 'explosion_big', 'horizon']) ai.samples.set(key, [clip]);
    audio.playShot('shell', 100, 10);
    audio.playExplosion(true, 120, 10);
    audio.playClick();
    const active = () => [...ai._activeVoiceMeta.values()].map((v) => v.key);
    assert.deepEqual(active(), ['shot_shell', 'explosion_big', 'click']);
    audio.update(0.016, null, true);
    assert.deepEqual(active(), ['click']);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 0);
    await tick(0.2);
    audio.playShot('shell', 9, 10);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 1);
    await tick(2);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 0);
  });
});

test('crew work is local and sparse during a full minute of gathering', async () => {
  await withVoiceTestAudio(async ({ audio, ai, ctx, tick }) => {
    audio.setListener(50, 50, 25, 0);
    const buf = ctx.createBuffer(1, 24000, 48000) as unknown as AudioBuffer;
    const samples = ['harvest', 'unload', 'repair_weld', 'scrap_sift', 'vehicle_move'];
    for (const key of samples) ai.samples.set(key, [buf]);
    const played: Record<string, number> = {};
    const raw = ai._playSample.bind(ai);
    ai._playSample = (key, opts) => {
      const result = raw(key, opts);
      if (result === 'played') played[key] = (played[key] ?? 0) + 1;
      return result;
    };
    const work = (wx: number) => {
      audio.playHarvestCrunch(wx, 50);
      audio.playUnload(wx, 50);
      for (const cue of samples.slice(2)) audio.playExpansionSfx(cue, { wx, wz: 50 });
    };
    work(95);
    assert.deepEqual(played, {});
    for (let i = 0; i < 150; i++) {
      work(52);
      work(54);
      await tick(0.4, 0.1);
    }
    for (const [k, max] of Object.entries({
      harvest: 14,
      unload: 19,
      repair_weld: 16,
      scrap_sift: 10,
      vehicle_move: 10,
    })) {
      assert.ok(played[k] > 1 && played[k] <= max, k + ' played ' + played[k] + ' times');
    }
  });
});

test('battle ambience has one centered shroud channel, no point emitters, and resets on pause or viewpoint change', async () => {
  await withVoiceTestAudio(async ({ ctx, audio, ai, tick }) => {
    const sources: MockBufferSourceNode[] = [];
    let panners = 0;
    const create = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const source = create();
      sources.push(source);
      return source;
    };
    const stereo = ctx.createStereoPanner.bind(ctx);
    ctx.createStereoPanner = () => {
      panners++;
      return stereo();
    };
    for (const key of ['battle_rumble', 'battle_reports'])
      ai.samples.set(key, [ctx.createBuffer(1, 48000 * 4, 48000) as unknown as AudioBuffer]);
    const view = { localTeam: 0, map: { size: 192 }, fog: { isWorldVisible: () => false } } as unknown as Simulation;
    audio.update(0.05, view);
    for (let i = 0; i < 30; i++) {
      audio.observeBattle({ shroud: 2, visible: 0, fog: 0, direction: 0 });
      await tick(0.05);
      audio.update(0.05, view);
    }
    assert.equal(sources.length, 1);
    assert.ok(sources[0].loop);
    assert.equal(panners, 0);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 0);
    assert.equal(audio.getAudioTelemetry().spatial?.probes, 0);
    audio.update(0.05, view, false, true);
    assert.ok((sources[0].stopAt ?? Infinity) < ctx.currentTime + 0.1);
    await tick(0.25);
    audio.update(0.05, view);
    assert.equal(sources.length, 1);
    audio.observeBattle({ shroud: 0, visible: 0, fog: 3, direction: 3 });
    await tick(0.25);
    audio.update(0.05, view);
    assert.equal(panners, 1);
    assert.equal(sources.length, 3);
    audio.update(0.05, { ...view, localTeam: 1 });
    assert.ok(sources.every((s) => (s.stopAt ?? Infinity) < ctx.currentTime + 0.1));
    await tick(1);
    audio.update(0.05, view);
    assert.equal(sources.length, 3);
  });
});

test('a motor stays alive across a fresh position and fades on the audio clock if game frames stop', async () => {
  await withVoiceTestAudio(async ({ ctx, audio, ai, tick }) => {
    const sample = ctx.createBuffer(1, 48000 * 4, 48000);
    ai.samples.set('turbine', [sample as unknown as AudioBuffer]);
    const motor = { key: 'turbine' as const, id: 11, x: 90, z: 91, rate: 1, level: 1, elevation: 6 };
    audio.setListener(90, 90, 22, 0);
    audio.setMotors([motor]);
    const voices = () => audio.getAudioTelemetry().activeVoices;
    assert.equal(voices(), 1);
    await tick(0.45);
    audio.setMotors([{ ...motor, x: 95 }]);
    await tick(0.95);
    assert.equal(voices(), 1, 'new position extended the active loop');
    await tick(0.45);
    assert.equal(voices(), 0);
    assert.equal(audio.getAudioTelemetry().spatial?.objects, 0);
  });
});

test('#475: twenty announcements after warming five faction buses create no more DSP or carrier nodes', async () => {
  const h = setupVoiceTestAudio({ clipSec: 0.12 });
  try {
    const factions = ['ironbloom', 'rustborn', 'chitin', 'aurelia', 'glassbone'];
    const play = async (faction: string) => {
      h.audio.clearAnnouncements({ stopActive: true, fadeOutSec: 0, resetCooldowns: true });
      h.ai._voiceBuffers.set(
        h.audio.getLocale() + '/' + faction + '/ion_storm',
        h.setClip('ion_storm', 0.12) as unknown as AudioBuffer
      );
      assert.ok(h.audio.playAnnouncement('ion_storm', faction));
      await h.tick(0.38);
    };
    for (const faction of factions) await play(faction);
    assert.equal(h.starts.length, 5);
    const shapers = vi.spyOn(h.ctx, 'createWaveShaper');
    const delays = vi.spyOn(h.ctx, 'createDelay');
    const carriers = vi.spyOn(h.ctx, 'createOscillator');
    for (let i = 0; i < 20; i++) await play(factions[i % 5]);
    assert.equal(h.starts.length, 25);
    for (const spy of [shapers, delays, carriers]) assert.equal(spy.mock.calls.length, 0);
    const close = vi.fn(async () => {});
    Object.assign(h.ctx, { close });
    assert.ok(h.audio.playAnnouncement('defeat_signoff', 'ironbloom'));
    await h.tick(0.01);
    h.audio.clearAnnouncements({ fadeOutSec: 0.4 });
    h.audio.dispose();
    h.audio.dispose();
    assert.equal(h.ai._voiceBuffers.size + h.ai._voiceVariants.size + h.ai.samples.size, 0);
    assert.equal(close.mock.calls.length, 1);
    assert.equal(h.audio.unlock(), false);
    assert.equal(h.audio.playAnnouncement('ion_storm'), false);
    await h.tick(0.01);
    assert.equal(vi.getTimerCount(), 0);
  } finally {
    h.cleanup();
  }
});

test('#475: telemetry prunes an expired procedural fallback in a quiet scene', async () => {
  const h = setupVoiceTestAudio();
  try {
    h.audio.playClick();
    assert.equal(h.audio.getTelemetry().activeVoices, 1);
    await h.tick(0.5);
    assert.equal(h.audio.getTelemetry().activeVoices, 0);
    assert.equal(h.ai._synthExpiries.size, 0);
    h.audio.dispose();
  } finally {
    h.cleanup();
  }
});

test('#475: locale and faction switches evict both takes together and retain a recently played cue', async () => {
  const h = setupVoiceTestAudio();
  try {
    await h.tick(0.1);
    h.ai._voiceBuffers.clear();
    h.ai._voiceVariants.clear();
    vi.spyOn(h.ai, '_fetchDecodeVoice').mockResolvedValue(h.ctx.createBuffer(1, 256, 48000) as unknown as AudioBuffer);
    for (const locale of ['en', 'ja'] as const) {
      for (const cue of VOICE_CUES) await h.ai._loadVoiceBuffer('aurelia', cue, locale);
    }
    const key = (i: number) => 'en/aurelia/' + VOICE_CUES[i];
    await h.ai._loadVoiceBuffer('aurelia', VOICE_CUES[0], 'en');
    await h.ai._loadVoiceBuffer('aurelia', VOICE_CUES[0], 'ko');
    for (const cache of [h.ai._voiceBuffers, h.ai._voiceVariants]) {
      assert.equal(cache.size, 2 * VOICE_CUES.length);
      assert.ok(cache.has(key(0)));
      assert.equal(cache.has(key(1)), false);
    }
    h.audio.dispose();
  } finally {
    h.cleanup();
  }
});

test('#475: music disposal stops both decks and timers without closing the shared audio context', () => {
  vi.useFakeTimers();
  try {
    withUnlockedMusicBus(({ music, audio }) => {
      const close = vi.fn(async () => {});
      Object.assign(audio.ctx!, { close });
      const decks = musicInternals(music)._decks;
      const disconnected = decks.map((deck) => vi.spyOn(deck._gainNode, 'disconnect'));
      music.setVoiceDucking(true, { holdMs: 500 });
      music.dispose();
      music.dispose();
      assert.equal(close.mock.calls.length, 0);
      assert.ok(decks.every((deck) => deck.paused));
      assert.ok(disconnected.every((spy) => spy.mock.calls.length === 1));
      assert.equal(musicInternals(music)._webAudioConnected, false);
      music.unlock();
      assert.equal(music.unlocked, false);
      audio.dispose();
      assert.equal(close.mock.calls.length, 1);
    });
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
  }
});

test('#475: global reverb shares open space with world sounds, reduced acoustics disconnects city reflections', () => {
  const Base = createMockAudioContextClass();
  let live = 0;
  class MeteredContext extends Base {
    override createConvolver() {
      const node = super.createConvolver();
      const connected = new Set<unknown>();
      node.connect = (dest: unknown) => {
        if (!connected.size) live++;
        connected.add(dest);
        return node;
      };
      node.disconnect = () => {
        if (connected.size) live--;
        connected.clear();
      };
      return node;
    }
  }
  const restore = installMockAudioGlobals(MeteredContext);
  try {
    const audio = new AudioEngine();
    audio.unlock();
    assert.equal(live, 1);
    audio.setListener(8, 8);
    audio.playExplosion(false, 10, 10);
    assert.equal(live, 2);
    audioInternals(audio).ctx!.playbackStats = { fallbackFramesEvents: 1 };
    audio.pollPlaybackStats(true);
    assert.equal(live, 1);
    audio.dispose();
    assert.equal(live, 0);
  } finally {
    restore();
  }
});
