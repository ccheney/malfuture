import { ProceduralSynth } from './audio/synth.js';
import {
  SFX_PRIORITY,
  SFX_MANIFEST,
  VOICE_MULTI_VARIANT_CUES,
  VOICE_CUES,
  VOICE_CUES_SET,
  CORE_PRELOAD_KEYS,
  VOICE_COOLDOWNS,
  VOICE_PRIORITY,
  VOICE_TTL,
  VOICE_CATEGORY,
  VOICE_CATEGORY_COOLDOWNS,
  ROUTINE_WINDOW_SEC,
  ROUTINE_LIMIT,
  isRoutineVoice,
  COMBAT_ALERT_RANK,
  FATIGUE_CATEGORIES,
  NON_CRITICAL_RAPID_CUES,
  PRESERVED_CRITICAL_CUES,
  FACTION_AUDIO_PROFILES,
  normalizeVoiceLocale,
  tuneVocoderForLocale,
  getVoiceFallbackUrls,
  voiceClipSeconds,
  normalizeFaction,
} from './audio/manifest.js';
export {
  SFX_MANIFEST,
  VOICE_MULTI_VARIANT_CUES,
  VOICE_CUES,
  CORE_PRELOAD_KEYS,
  VOICE_COOLDOWNS,
  VOICE_PRIORITY,
  VOICE_TTL,
  VOICE_CATEGORY,
  VOICE_CATEGORY_COOLDOWNS,
  VIEWPORT_SUPPRESSIBLE_CUES,
  type AnnounceVoiceEvent,
  type AnnounceVoiceContext,
  shouldVoiceAnnounceEvent,
  FACTION_AUDIO_PROFILES,
  tuneVocoderForLocale,
  getVoiceFallbackUrls,
  voiceClipSeconds,
} from './audio/manifest.js';
import { VoiceChirps, createVocoderBus } from './audio/vocoder.js';
/**
 * Hybrid Studio Sample + Procedural Web Audio Synthesizer & 3-Level Robotic
 * Vocoder Announcer for MALFUTURE.
 * - Preloads the studio effects and environmental textures (assets/sfx/*.mp3) with
 *   automatic procedural synthesis fallback and 3D camera-relative spatialization.
 * - Preloads/lazy-loads ElevenLabs faction voice lines
 *   (assets/sfx/voices/<locale>/<faction>/<cue>.mp3) routed through 3 distinct Web Audio
 *   robotic vocoder chains (Ironbloom heavy industrial ring-mod + metallic comb,
 *   Glassbone crisp dual-carrier harmonic AI vocoder, Chitin deep biomechanical
 *   dual-carrier formant + stereo chorus vocoder) with strict single-voice queue
 *   and anti-spam cooldowns.
 * - Shapes all weapons, explosions, UI, construction, tech, drone swarms,
 *   collapses, craters, and radar pings through per-faction acoustic profiles.
 */
import { resolveAssetUrl } from './assetUrl.js';
import { getContentLocale } from '../i18n/format.js';
import { CJK_LOCALES, type SupportedLocale } from '../i18n/types.js';
import type { Motor } from './movementAudio.js';
import type { BattleActivity } from './acoustics/battle.js';
import { BattleBeds } from './acoustics/battleBeds.js';
import type { Flyby } from './acoustics/flyby.js';
import { doppler } from './acoustics/propagation.js';
import { measureTake, type Take } from './acoustics/transients.js';
import { WorldMixer, type Connection, type WorldSound } from './acoustics/mixer.js';
import type { AcousticView } from './acoustics/field.js';
import { WORLD_SIZE } from './math.js';
import { createProceduralNoiseBuffer, getWindowAudioContextCtor } from './synthAudio.js';
import { AUDIBLE_LEVEL, AudioConnectionError, AudioLoadQueue, fetchAudioFile } from './audioLoading.js';
import { decodedTake, headOf, PackedClip, PackedClips, staysDecoded, type Clip } from './packedClips.js';

export interface SfxManifestEntry {
  urls: readonly string[];
  gain: number;
  jitter: number;
  maxConcurrent: number;
  postEndGapSec?: number;
}

export interface VocoderCarrier {
  freq: number;
  type: OscillatorType;
  amp: number;
}

export interface VocoderFormant {
  freq: number;
  gain: number;
  q: number;
}

export interface VocoderProfile {
  level: string;
  playbackRate: number;
  hpFreq?: number;
  lpFreq?: number;
  shelfFreq?: number;
  shelfGain?: number;
  carrierFreq?: number;
  carrierType?: OscillatorType;
  carriers?: readonly VocoderCarrier[];
  wet: number;
  combDelaySec?: number;
  combFeedback?: number;
  gritAmount?: number;
  formants?: readonly VocoderFormant[];
  chorusDelaysSec?: readonly number[];
  chorusFeedback?: number;
  shimmerMix?: number;
  shimmerFreq?: number;
  subHarmonicFreq?: number;
  subHarmonicGain?: number;
}

export interface FactionAudioProfile {
  id: string;
  pitchMult: number;
  pitchRange: readonly [number, number];
  eqType?: BiquadFilterType;
  eqFreq?: number;
  eqGain?: number;
  eqQ?: number;
  formants?: readonly VocoderFormant[];
  driveDefault: boolean;
  vocoder: VocoderProfile;
}

export interface AudioStatsSnapshot {
  underrunCount: number;
  fallbackDurationSec: number;
  lastEvents: number;
  lastDurationSec: number;
  averageLatencyMs: number | null;
  minimumLatencyMs: number | null;
  maximumLatencyMs: number | null;
  renderCapacity: number | null;
}

export interface AudioTelemetry {
  spatial?: WorldMixer['stats'];
  supported: boolean;
  state: AudioContextState | 'uninitialized';
  sampleRate: number;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  renderSizeHintActive: boolean;
  renderSizeHint: 'hardware' | 'default';
  renderQuantumSize: number | null;
  playbackStatsSupported: boolean;
  underrunCount: number;
  fallbackDurationMs: number;
  averageLatencyMs: number | null;
  minimumLatencyMs: number | null;
  maximumLatencyMs: number | null;
  renderCapacity: number | null;
  shedLevel: number;
  activeVoices: number;
  maxGlobalVoices: number;
  voiceDucking: boolean;
  inputDucking: boolean;
  voiceLevel: number;
}

export interface AnnouncementEvent {
  cue: string;
  faction: string;
  priority: number;
  durationSec: number;
  /** The player's captions setting when the line started: false means show the card, not the text. */
  captions: boolean;
  /** True when the voice (or its fallback ping) is heard; false for a caption-only line. */
  audible: boolean;
}

/** How long a queued line waits for a suspended AudioContext to resume before it becomes a caption. */
export const VOICE_RESUME_WAIT_SEC = 1.2;
/** Caption-only hold when the line's clip length is not known. */
export const CAPTION_ONLY_HOLD_SEC = 2.0;
/** Music bus level during the defeat mix, on top of the 0.16 voice duck (about -22 dB in all). */
export const DEFEAT_MUSIC_BUS_GAIN = 0.5;
/** Fallback manifest gain for a key with no SFX_MANIFEST entry (sample and synth paths alike). */
const DEFAULT_SFX_GAIN = 0.6;

export interface MusicEngineDuckTarget {
  setVoiceDucking?: (
    active: boolean,
    opts?: { factor?: number; attackSec?: number; releaseSec?: number; holdMs?: number; immediate?: boolean }
  ) => void;
  setInputDucking?: (
    active: boolean,
    opts?: { factor?: number; attackSec?: number; releaseSec?: number; holdMs?: number; immediate?: boolean }
  ) => void;
  attachWebAudio?: (
    ctx: AudioContext | null,
    destination: AudioNode | null,
    lowpass?: BiquadFilterNode | null
  ) => boolean;
  setDefeatMixActive?: (active: boolean) => void;
}

export interface AudioEngineOptions {
  music?: MusicEngineDuckTarget | null;
}

export interface AudioVoiceDuckOptions {
  sfxFactor?: number;
  musicFactor?: number;
  attackSec?: number;
  releaseSec?: number;
}

export interface ExpansionSfxOptions {
  wx?: number | null;
  wz?: number | null;
  faction?: string | null;
  gain?: number;
}

export interface ClearAnnouncementsOptions {
  stopActive?: boolean;
  fadeOutSec?: number;
  resetCooldowns?: boolean;
}

export type VoiceCategory =
  | 'combat_alert'
  | 'recon'
  | 'relic_transit'
  | 'relic_milestone'
  | 'resources'
  | 'command'
  | 'strategic'
  | 'wave'
  | 'macro';

interface QueuedAnnouncement {
  cue: string;
  faction: string;
  priority: number;
  category: VoiceCategory | null;
  catCooldown: number;
  enqueuedAt: number;
  expiresAt: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export interface SpatialListener {
  x: number;
  z: number;
  height: number;
  yaw: number;
}

export interface SpatialParams {
  world?: WorldSound;
  gain: number;
  pan: number;
  airFreq: number;
  audible: boolean;
  dist: number;
}

export interface SpatialArgsOpts {
  maxDist?: number;
  minGain?: number;
  panScale?: number;
  heightInfluence?: number;
  nonCritical?: boolean;
}

export function computeSpatialParams(
  listener: SpatialListener,
  wx: number | null | undefined,
  wz: number | null | undefined,
  {
    maxDist = 78,
    minGain = 0.0,
    panScale = 0.76,
    heightInfluence = 1.0,
    nonCritical = false,
    shedLevel = 0,
  }: SpatialArgsOpts & { shedLevel?: number } = {}
): SpatialParams {
  if (typeof wx !== 'number' || typeof wz !== 'number' || !Number.isFinite(wx) || !Number.isFinite(wz)) {
    return { gain: 1, pan: 0, airFreq: 14500, audible: true, dist: 0 };
  }
  const dx = wx - listener.x;
  const dz = wz - listener.z;
  const horizDist = Math.hypot(dx, dz);

  const effectiveMaxDist =
    nonCritical && shedLevel >= 2 ? maxDist * 0.62 : nonCritical && shedLevel === 1 ? maxDist * 0.8 : maxDist;

  if (horizDist > effectiveMaxDist && (minGain <= 0 || (nonCritical && shedLevel >= 1))) {
    return { gain: 0, pan: 0, airFreq: 1600, audible: false, dist: horizDist };
  }

  const zoomNorm = clamp((listener.height - 22) / 50, 0, 1);
  const zoomGain = 1.18 - 0.65 * zoomNorm * heightInfluence;
  const altOffset = Math.max(0, listener.height - 22) * 0.45;
  const dist3D = Math.hypot(horizDist, altOffset);

  const horizNorm = clamp(horizDist / Math.max(1, effectiveMaxDist), 0, 1);
  const att = Math.pow(1 - horizNorm, 1.85);
  const gain = clamp((minGain + (1 - minGain) * att) * zoomGain, 0, 1.25);

  const normDist3D = clamp(dist3D / (effectiveMaxDist + 14), 0, 1);
  const airFreq = clamp(Math.round(14500 - 12900 * Math.pow(normDist3D, 0.85)), 1600, 14500);

  // Project onto camera right vector scaled to visible screen width at current height
  const yaw = listener.yaw || 0;
  const rightDot = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const panWidth = Math.max(18, listener.height * 0.62);
  const pan = clamp(rightDot / panWidth, -panScale, panScale);

  return { gain, pan, airFreq, audible: gain > 0.02, dist: horizDist };
}

export interface PlaySampleOpts {
  flyby?: Flyby;
  world?: WorldSound;
  gain?: number;
  pan?: number;
  airFreq?: number;
  rate?: number;
  rateJitter?: number | null;
  reverb?: number;
  drive?: boolean;
  faction?: string | null;
  ignoreGlobalCap?: boolean;
}

export interface RouteGainOpts {
  world?: WorldSound;
  drive?: boolean;
  reverb?: number;
  pan?: number;
  airFreq?: number;
  faction?: string | null;
  detune?: number;
  attack?: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterEnd?: number;
  q?: number;
  carrierType?: OscillatorType;
  modType?: OscillatorType;
  warm?: boolean;
  brown?: boolean;
}

interface ExtendedAudioContext extends AudioContext {
  renderCapacity?: number;
  renderSizeHint?: string;
}

interface SynthVoiceExpiry {
  key: string;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface ActiveSfxVoice {
  world?: WorldSound;
  key: string;
  token: object;
  priority: number;
  effectiveGain: number;
  startTime: number;
  stopFn: (() => void) | null;
}

interface DistanceFilterBin {
  maxAirFreq: number;
  lpFreq: number;
  hpFreq: number;
}

const DISTANCE_FILTER_BINS: readonly DistanceFilterBin[] = [
  { maxAirFreq: 12000, lpFreq: 10500, hpFreq: 45 },
  { maxAirFreq: 9500, lpFreq: 8200, hpFreq: 80 },
  { maxAirFreq: 7500, lpFreq: 6200, hpFreq: 115 },
  { maxAirFreq: 5500, lpFreq: 4500, hpFreq: 155 },
  { maxAirFreq: 3800, lpFreq: 3000, hpFreq: 195 },
  { maxAirFreq: 2400, lpFreq: 1800, hpFreq: 235 },
];

interface ExtendedPlaybackStats {
  fallbackFramesEvents?: number;
  underrunCount?: number;
  fallbackFramesDuration?: number;
  averageLatency?: number;
  latency?: number;
  minimumLatency?: number;
  maximumLatency?: number;
  renderCapacity?: number;
}

export class AudioEngine extends ProceduralSynth {
  private readonly _vocoderBuses = new Map<string, ReturnType<typeof createVocoderBus>>();
  private readonly _chirps = new VoiceChirps();
  private readonly _voiceFades = new Set<() => void>();
  private readonly _lifetime = new AbortController();

  get legendVoiceEnabled() {
    return !this._voicesDisabled && this._effectsAudible();
  }
  private fieldVoiceActive = false;
  get announcing() {
    return this.fieldVoiceActive || this._voicePlaying || this._voiceQueue.length > 0;
  }
  // Leave combat, Core and critical warnings under their usual priority rules.
  // Routine acknowledgements wait behind mission radio and still expire on time.
  setFieldVoiceActive(active: boolean) {
    if (active === this.fieldVoiceActive) return;
    this.fieldVoiceActive = active;
    const current = this._activeAnnouncement;
    if (active && current && isRoutineVoice(current.priority, current.category)) {
      this._voiceGeneration++;
      this._stopActiveVoice(0.05);
    }
    if (this._voicePlaying) return;
    this.setVoiceDucking(active, { sfxFactor: 0.78 });
    if (!active && this._voiceQueue.length) this._scheduleDrain(0);
  }
  protected _world?: WorldMixer;
  private readonly _takes = new WeakMap<Clip, Take>();
  private readonly _packed = new PackedClips();
  private _battle?: BattleBeds;
  private _ambienceInput?: BiquadFilterNode;
  private _musicPresence?: BiquadFilterNode;
  private readonly _motors = new Map<number, { token: object; steer: (m: Motor) => void }>();
  private _motorsUpdatedAt = -Infinity;
  ctx: ExtendedAudioContext | null;
  master: GainNode | null;
  sfxGain: GainNode | null;
  voiceGain: GainNode | null;
  musicGain: GainNode | null;
  musicLowpass: BiquadFilterNode | null;
  voiceAnalyser: AnalyserNode | null;
  private _voiceFreqData: Uint8Array<ArrayBuffer> | null;
  warmShelf: BiquadFilterNode | null;
  presenceDip: BiquadFilterNode | null;
  airLowpass: BiquadFilterNode | null;
  compressor: DynamicsCompressorNode | null;
  outputLimiter: WaveShaperNode | null;
  driveNode: WaveShaperNode | null;
  reverbSend: GainNode | null;
  noiseBuffer: AudioBuffer | null;
  warmNoiseBuffer: AudioBuffer | null;
  brownNoiseBuffer: AudioBuffer | null;
  localFaction: string;
  private voiceLocale: SupportedLocale;
  private _musicEngine: MusicEngineDuckTarget | null;
  samples: Map<string, Clip[]>;
  private _samplesStarted: boolean;
  private _lastVariantIdx: Map<string, number>;
  private _activeVoices: Map<string, Set<object>>;
  private _activeVoiceMeta: Map<object, ActiveSfxVoice>;
  private _synthExpiries: Map<object, SynthVoiceExpiry>;
  protected _currentSynthStopFns: Array<() => void> | null;
  private _resumeWaitSince: number | null;
  private _stateChangeCtx: AudioContext | null;
  private _blockedUntil: Map<string, number>;
  private _totalActiveVoices: number;
  maxGlobalVoices: number;
  private _renderSizeHintActive: boolean;
  protected _shedLevel: number;
  private _lastStatsPollSec: number;
  private _lastUnderrunAtSec: number;
  private _audioStats: AudioStatsSnapshot;
  private _voiceDuckActive: boolean;
  private _voiceDuckSfxFactor: number;
  private _voiceDuckMusicFactor: number;
  private _inputDuckActive: boolean;
  private _inputDuckSfxFactor: number;
  private _inputDuckMusicFactor: number;
  private _sfxDuckFactor: number;
  private _defeatMixActive: boolean;
  private _announcementListeners: Set<(payload: AnnouncementEvent) => void>;
  private _voiceBuffers: Map<string, Clip>;
  private _voiceVariants: Map<string, Clip[]>;
  private _voiceLoading: Map<string, Promise<Clip | null>>;
  private _voicesDisabled = false;
  private _voiceQueue: QueuedAnnouncement[];
  private _voicePlaying: boolean;
  private _activeAnnouncement: QueuedAnnouncement | null;
  private _activeVoiceSource: AudioBufferSourceNode | null;
  private _activeVoiceEnvelope: GainNode | null;
  private _activeVoiceCleanup: (() => void) | null;
  private _voiceDrainTimer: ReturnType<typeof setTimeout> | null;
  private _voiceSafetyTimer: ReturnType<typeof setTimeout> | null;
  private _voiceGeneration: number;
  private readonly _routineStarts: number[] = [];
  private _lastCueReadyAt: Map<string, number>;
  private _lastCategoryReadyAt: Map<VoiceCategory, number>;
  private _categoryHistory: Map<VoiceCategory, number[]>;
  private _lastCombatAlertAt: number;
  private _lastCombatAlertRank: number;
  private _lastTier3CombatAt: number;
  private _lastVoiceEndedAt: number;
  private _factionDryBus: Map<string, AudioNode>;
  private _factionDriveBus: Map<string, AudioNode>;
  private _distanceBusCache: WeakMap<AudioNode, AudioNode[]>;
  private _driveCurveCache: Map<number, Float32Array<ArrayBuffer>>;
  /** Every effect, voice and ambience file loads through here, and only while effects are audible. */
  private readonly _loads = new AudioLoadQueue(() => Boolean(this.ctx) && this._effectsAudible());
  private _asleep = false;
  private _voicePreloadedFactions: Set<string>;
  muted: boolean;
  captionsEnabled: boolean;
  volume: number;
  masterVolume: number;
  listener: { x: number; z: number; height: number; yaw: number };
  private _lastPlayed: Map<string, number>;

  constructor({ music = null }: AudioEngineOptions = {}) {
    super();
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.musicGain = null;
    this.musicLowpass = null;
    this.voiceAnalyser = null;
    this._voiceFreqData = null;
    this.warmShelf = null;
    this.presenceDip = null;
    this.airLowpass = null;
    this.compressor = null;
    this.outputLimiter = null;
    this.driveNode = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.warmNoiseBuffer = null;
    this.brownNoiseBuffer = null;

    this.localFaction = 'ironbloom';
    this.voiceLocale = normalizeVoiceLocale(getContentLocale());
    this._musicEngine = music || null;

    this.samples = new Map();
    this._samplesStarted = false;
    this._lastVariantIdx = new Map();
    this._activeVoices = new Map();
    this._activeVoiceMeta = new Map();
    this._synthExpiries = new Map();
    this._currentSynthStopFns = null;
    this._resumeWaitSince = null;
    this._stateChangeCtx = null;
    this._blockedUntil = new Map();
    this._totalActiveVoices = 0;
    this.maxGlobalVoices = 12;

    // Hardware render quantum & playbackStats glitch telemetry
    this._renderSizeHintActive = false;
    this._shedLevel = 0;
    this._lastStatsPollSec = -999;
    this._lastUnderrunAtSec = -999;
    this._audioStats = {
      underrunCount: 0,
      fallbackDurationSec: 0,
      lastEvents: 0,
      lastDurationSec: 0,
      averageLatencyMs: null,
      minimumLatencyMs: null,
      maximumLatencyMs: null,
      renderCapacity: null,
    };

    // Automatic voice & PTT input ducking state
    this._voiceDuckActive = false;
    this._voiceDuckSfxFactor = 1.0;
    this._voiceDuckMusicFactor = 0.56;
    this._inputDuckActive = false;
    this._inputDuckSfxFactor = 1.0;
    this._inputDuckMusicFactor = 0.28;
    this._sfxDuckFactor = 1.0;
    this._defeatMixActive = false;
    this._announcementListeners = new Set();

    // Robotic vocoder announcer state
    this._voiceBuffers = new Map();
    this._voiceVariants = new Map();
    this._voiceLoading = new Map();
    this._voiceQueue = [];
    this._voicePlaying = false;
    this._activeAnnouncement = null;
    this._activeVoiceSource = null;
    this._activeVoiceEnvelope = null;
    this._activeVoiceCleanup = null;
    this._voiceDrainTimer = null;
    this._voiceSafetyTimer = null;
    this._voiceGeneration = 0;
    this._lastCueReadyAt = new Map();
    this._lastCategoryReadyAt = new Map();
    this._categoryHistory = new Map();
    this._lastCombatAlertAt = -999;
    this._lastCombatAlertRank = 0;
    this._lastTier3CombatAt = -999;
    this._lastVoiceEndedAt = -999;
    this._factionDryBus = new Map();
    this._factionDriveBus = new Map();
    this._distanceBusCache = new WeakMap();
    this._driveCurveCache = new Map();
    this._voicePreloadedFactions = new Set();

    this.muted = false;
    this.captionsEnabled = true;
    this.volume = 0.72; // SFX & voice bus volume (0..1)
    this.masterVolume = 0.85; // Global master volume (0..1)
    this.listener = { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5, height: 42, yaw: 0 };
    this._lastPlayed = new Map();
  }

  attachMusicEngine(musicEngine: MusicEngineDuckTarget | null): void {
    this._musicEngine = musicEngine || null;
    if (this._musicEngine && this.ctx && this.musicGain) {
      this._musicEngine.attachWebAudio?.(this.ctx, this.musicGain, this.musicLowpass);
    }
  }

  /**
   * Ask a suspended or interrupted context to run again. Music shares this context, so this runs
   * whatever the SFX mute says. Called from user gestures, page visibility and state changes.
   */
  resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx || this._asleep) return;
    const state = String(ctx.state);
    if (state === 'running' || state === 'closed') return;
    let pending: Promise<void> | undefined;
    try {
      pending = ctx.resume();
    } catch {
      return;
    }
    Promise.resolve(pending)
      .then(() => this._onContextRunning())
      .catch(() => {});
  }

  /** The browser says the connection is back: ask again now for whatever failed. */
  retryLoads(): void {
    this._loads.retryNow();
  }

  /** Stop the shared context while nobody can hear it (see syncAudioSleep in main.ts), and start it again. */
  setAsleep(asleep: boolean): void {
    if (this._asleep === asleep) return;
    this._asleep = asleep;
    const ctx = this.ctx;
    if (!ctx || String(ctx.state) === 'closed') return;
    // Woken before it has finished suspending, the context still reports 'running', so always ask.
    const settled = asleep ? ctx.suspend() : ctx.resume().then(() => this._onContextRunning());
    settled.catch(() => {});
  }

  private _onContextRunning(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._resumeWaitSince = null;
    this._drainVoiceQueue();
  }

  private _watchContextState(ctx: AudioContext): void {
    if (this._stateChangeCtx === ctx || typeof ctx.addEventListener !== 'function') return;
    this._stateChangeCtx = ctx;
    ctx.addEventListener(
      'statechange',
      () => {
        if (this.ctx !== ctx) return;
        const state = String(ctx.state);
        if (state === 'running') {
          this._onContextRunning();
          return;
        }
        if (state === 'closed') return;
        // Suspended or interrupted by the system: try again while the page is on screen. Browsers
        // that need a gesture refuse here; the next gesture resumes it.
        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
        if (visible) this.resumeContext();
      },
      { signal: this._lifetime.signal }
    );
  }

  onAnnouncement(cb: (payload: AnnouncementEvent) => void): () => void {
    if (typeof cb !== 'function') return () => {};
    this._announcementListeners.add(cb);
    return () => {
      this._announcementListeners.delete(cb);
    };
  }

  private _emitAnnouncement(payload: AnnouncementEvent): void {
    for (const cb of this._announcementListeners) {
      try {
        cb(payload);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  setLocalFaction(faction: string): string {
    const next = normalizeFaction(faction, this.localFaction);
    this.localFaction = next;
    if (this.ctx) {
      this.preloadVoices(next);
    }
    return this.localFaction;
  }

  getLocalFaction(): string {
    return this.localFaction;
  }

  setLocale(locale: SupportedLocale): SupportedLocale {
    const next = normalizeVoiceLocale(locale);
    if (next === this.voiceLocale) return this.voiceLocale;
    this.voiceLocale = next;
    if (this.ctx) {
      this.preloadVoices(this.localFaction, next);
    }
    return this.voiceLocale;
  }

  getLocale(): SupportedLocale {
    return this.voiceLocale;
  }

  private _createAudioContext(AudioCtx: typeof AudioContext): ExtendedAudioContext {
    try {
      const ctx = new AudioCtx({ latencyHint: 'interactive', renderSizeHint: 'hardware' });
      this._renderSizeHintActive = true;
      return ctx;
    } catch {
      this._renderSizeHintActive = false;
      try {
        return new AudioCtx({ latencyHint: 'interactive' });
      } catch {
        return new AudioCtx();
      }
    }
  }

  dispose(): void {
    if (this._lifetime.signal.aborted) return;
    this._lifetime.abort();
    this._loads.dispose();
    this._packed.dispose();
    this.clearAnnouncements({ stopActive: true, fadeOutSec: 0, resetCooldowns: true });
    for (const teardown of this._voiceFades) teardown();
    for (const voice of this._activeVoiceMeta.values()) this._evictVoice(voice);
    for (const bus of this._vocoderBuses.values()) bus.dispose();
    this._chirps.dispose();
    this._battle?.reset();
    this._battle = undefined;
    this._world?.dispose();
    this._world = undefined;
    for (const bus of [this._factionDryBus, this._factionDriveBus]) {
      for (const node of bus.values()) node.disconnect();
      bus.clear();
    }
    for (const key of [
      'master',
      'sfxGain',
      'voiceGain',
      'musicGain',
      'musicLowpass',
      'voiceAnalyser',
      'warmShelf',
      'presenceDip',
      'airLowpass',
      'compressor',
      'outputLimiter',
      'driveNode',
      'reverbSend',
    ] as const) {
      this[key]?.disconnect();
      this[key] = null;
    }
    this._ambienceInput?.disconnect();
    this._ambienceInput = undefined;
    this._musicPresence?.disconnect();
    this._musicPresence = undefined;
    this._totalActiveVoices = 0;
    this._voiceFreqData = null;
    this._stateChangeCtx = null;
    this._musicEngine = null;
    this.noiseBuffer = this.warmNoiseBuffer = this.brownNoiseBuffer = null;
    this._distanceBusCache = new WeakMap();
    for (const cache of [
      this._motors,
      this._vocoderBuses,
      this._activeVoices,
      this._synthExpiries,
      this._voiceBuffers,
      this._voiceVariants,
      this._voiceLoading,
      this._voicePreloadedFactions,
      this.samples,
      this._announcementListeners,
      this._driveCurveCache,
      this._lastVariantIdx,
      this._blockedUntil,
      this._lastPlayed,
    ])
      cache.clear();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') void ctx.close?.()?.catch(() => {});
  }

  unlock(): boolean {
    if (this._lifetime.signal.aborted) return false;
    const AudioCtx = getWindowAudioContextCtor();
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = this._createAudioContext(AudioCtx);

      // Mastering bus: sfxGain -> warmShelf -> presenceDip -> airLowpass -> compressor -> outputLimiter -> master -> out
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.muted ? 0 : this.volume * this._sfxDuckFactor;

      // Dedicated announcer bus routed directly to mastering compressor + voiceAnalyser tap
      this.voiceGain = this.ctx.createGain();
      this.voiceGain.gain.value = this.muted || this._voicesDisabled ? 0 : clamp(this.volume * 1.18, 0, 1.25);

      if (typeof this.ctx.createAnalyser === 'function') {
        try {
          this.voiceAnalyser = this.ctx.createAnalyser();
          this.voiceAnalyser.fftSize = 256;
          this.voiceAnalyser.smoothingTimeConstant = 0.72;
          this._voiceFreqData = new Uint8Array(this.voiceAnalyser.frequencyBinCount || 128);
          this.voiceGain.connect(this.voiceAnalyser);
        } catch {
          this.voiceAnalyser = null;
          this._voiceFreqData = null;
        }
      }

      this.warmShelf = this.ctx.createBiquadFilter();
      this.warmShelf.type = 'lowshelf';
      this.warmShelf.frequency.value = 95;
      this.warmShelf.gain.value = 1.8;

      this.presenceDip = this.ctx.createBiquadFilter();
      this.presenceDip.type = 'peaking';
      this.presenceDip.frequency.value = 2700;
      this.presenceDip.Q.value = 1.0;
      this.presenceDip.gain.value = -1.5;

      this.airLowpass = this.ctx.createBiquadFilter();
      this.airLowpass.type = 'lowpass';
      this.airLowpass.frequency.value = 14500;
      this.airLowpass.Q.value = 0.7;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -11;
      this.compressor.knee.value = 15;
      this.compressor.ratio.value = 5.5;
      this.compressor.attack.value = 0.0025;
      this.compressor.release.value = 0.13;

      if (typeof this.ctx.createWaveShaper === 'function') {
        this.outputLimiter = this.ctx.createWaveShaper();
        this.outputLimiter.curve = this._createDriveCurve(1.08);
        this.outputLimiter.oversample = 'none';
      }

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.masterVolume;

      // Dedicated music Web Audio bus (independent of SFX mute on `this.master`, low-passed on pause/defeat)
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 1.0;
      if (typeof this.ctx.createBiquadFilter === 'function') {
        this.musicLowpass = this.ctx.createBiquadFilter();
        this.musicLowpass.type = 'lowpass';
        this.musicLowpass.frequency.value = 20000;
        this.musicLowpass.Q.value = 0.7;
        this.musicGain.connect(this.musicLowpass);
        this._musicPresence = this.ctx.createBiquadFilter();
        this._musicPresence.type = 'peaking';
        this._musicPresence.frequency.value = 2350;
        this._musicPresence.Q.value = 0.88;
        this._musicPresence.gain.value = 0;
        this.musicLowpass.connect(this._musicPresence);
        this._musicPresence.connect(this.ctx.destination);
      } else {
        this.musicLowpass = null;
        this.musicGain.connect(this.ctx.destination);
      }

      // Gentle soft-clipping tape drive bus
      this.driveNode = this.ctx.createWaveShaper();
      this.driveNode.curve = this._createDriveCurve(1.45);
      this.driveNode.oversample = '2x';
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.24;

      this._world = new WorldMixer(this.ctx, this.sfxGain);
      this.driveNode.connect(this.sfxGain);
      this._world.connectReverb(this.reverbSend);
      // Keep subsonic wind and stacked impacts out of the compressor's detector.
      this._ambienceInput = this.ctx.createBiquadFilter();
      this._ambienceInput.type = 'highpass';
      this._ambienceInput.frequency.value = 38;
      this._ambienceInput.Q.value = -3;
      this._ambienceInput.connect(this.compressor);
      const subsonic = this.ctx.createBiquadFilter();
      subsonic.type = 'highpass';
      subsonic.frequency.value = 29;
      subsonic.Q.value = -3;
      this.sfxGain.connect(subsonic);
      subsonic.connect(this.warmShelf);
      this.warmShelf.connect(this.presenceDip);
      this.presenceDip.connect(this.airLowpass);
      this.airLowpass.connect(this.compressor);
      this.voiceGain.connect(this.compressor);
      if (this.outputLimiter) {
        this.compressor.connect(this.outputLimiter);
        this.outputLimiter.connect(this.master);
      } else {
        this.compressor.connect(this.master);
      }
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(1.8, 'white');
      this.warmNoiseBuffer = this._createNoiseBuffer(1.8, 'pink');
      this.brownNoiseBuffer = this._createNoiseBuffer(1.8, 'brown');
      this._battle = new BattleBeds(this.ctx, this.sfxGain, this.samples, this.brownNoiseBuffer);

      (this.ctx as ExtendedAudioContext & { __mfSharedAudioRes?: unknown }).__mfSharedAudioRes = {
        whiteNoise: this.noiseBuffer,
        warmNoise: this.warmNoiseBuffer,
        brownNoise: this.brownNoiseBuffer,
        driveCurve: this._createDriveCurve(1.85),
        driveByDest: new WeakMap(),
      };

      // Pre-build 5 static per-faction EQ sub-buses (dry & driven) to avoid per-sound BiquadFilter allocations
      this._factionDryBus.clear();
      this._factionDriveBus.clear();
      if (typeof this.ctx.createBiquadFilter === 'function') {
        for (const facKey of Object.keys(FACTION_AUDIO_PROFILES)) {
          const prof = FACTION_AUDIO_PROFILES[facKey];
          const buildChain = (dest: AudioNode): AudioNode => {
            if (prof?.formants && prof.formants.length > 0) {
              let head: AudioNode | null = null;
              let prev: AudioNode | null = null;
              for (const f of prof.formants) {
                const eq = this.ctx!.createBiquadFilter();
                eq.type = 'peaking';
                eq.frequency.value = f.freq;
                eq.Q.value = f.q;
                eq.gain.value = f.gain;
                if (!head) head = eq;
                if (prev) prev.connect(eq);
                prev = eq;
              }
              if (prev) prev.connect(dest);
              return head || dest;
            }
            if (prof?.eqType) {
              const eq = this.ctx!.createBiquadFilter();
              eq.type = prof.eqType;
              eq.frequency.value = prof.eqFreq ?? 1000;
              eq.Q.value = prof.eqQ ?? 1.0;
              eq.gain.value = prof.eqGain ?? 0;
              eq.connect(dest);
              return eq;
            }
            return dest;
          };
          if (this.sfxGain) this._factionDryBus.set(facKey, buildChain(this.sfxGain));
          if (this.driveNode) this._factionDriveBus.set(facKey, buildChain(this.driveNode));
        }
      }
    }

    this._watchContextState(this.ctx);
    this.resumeContext();

    if (!this._samplesStarted) {
      this._preloadSamples();
    }
    this.preloadVoices(this.localFaction);
    if (this._musicEngine && this.ctx && this.musicGain) {
      this._musicEngine.attachWebAudio?.(this.ctx, this.musicGain, this.musicLowpass);
    }
    return true;
  }

  setPreloadsDeferred(defer: boolean): void {
    this._loads.setPreloadsDeferred(defer);
  }

  private _preloadSamples(): void {
    if (!this.ctx || typeof fetch !== 'function' || this._samplesStarted) return;
    this._samplesStarted = true;
    for (const [key, entry] of Object.entries(SFX_MANIFEST)) {
      const list: Clip[] = [];
      this.samples.set(key, list);
      const priority = CORE_PRELOAD_KEYS.has(key) ? 0 : 1;
      for (const [take, url] of entry.urls.entries()) {
        // Procedural synthesis stands in for a sample that is missing or not here yet.
        this._loads.add(
          // One take of every sound first, then the variations.
          priority + (take ? 0.5 : 0),
          async () => {
            const arr = await fetchAudioFile(resolveAssetUrl(url), this._lifetime.signal);
            if (!arr || !this.ctx) return;
            const file = arr.slice(0);
            const buf = await this.ctx.decodeAudioData(arr);
            if (!buf || !this.ctx) return;
            const measured = measureTake(key, buf);
            const clip = staysDecoded(key, buf)
              ? buf
              : new PackedClip(file, buf.duration, headOf(this.ctx, buf, measured));
            if (measured) this._takes.set(clip, measured);
            list.push(clip);
          },
          key
        );
      }
    }
  }

  preloadVoices(faction = this.localFaction, locale: SupportedLocale = this.voiceLocale): void {
    if (this._voicesDisabled || !this.ctx || !this._effectsAudible() || typeof fetch !== 'function') return;
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = normalizeVoiceLocale(locale);
    const preloadKey = `${loc}/${fac}`;
    if (this._voicePreloadedFactions.has(preloadKey)) return;
    this._voicePreloadedFactions.add(preloadKey);
    for (const cue of VOICE_CUES) {
      const cacheKey = `${loc}/${fac}/${cue}`;
      if (this._voiceBuffers.has(cacheKey) || this._voiceLoading.has(cacheKey)) continue;
      this._loads.add(2, () => this._requestVoiceBuffer(fac, cue, loc).then(() => {}));
    }
  }

  private async _fetchDecodeVoice(
    fac: string,
    fileCue: string,
    locale: SupportedLocale = this.voiceLocale
  ): Promise<Clip | null> {
    const candidates = getVoiceFallbackUrls(locale, fac, fileCue);
    for (const relUrl of candidates) {
      if (this._voicesDisabled) return null;
      try {
        const arr = await fetchAudioFile(resolveAssetUrl(relUrl), this._lifetime.signal);
        if (!arr) continue;
        if (!this.ctx) return null;
        const file = arr.slice(0);
        const buf = await this.ctx.decodeAudioData(arr);
        if (!this.ctx) return null;
        return buf && new PackedClip(file, buf.duration, headOf(this.ctx, buf));
      } catch (err) {
        if (err instanceof AudioConnectionError) throw err;
        // Continue to next locale/faction fallback candidate
      }
    }
    return null;
  }

  /** The clip for a line about to play, or null: a line never waits for the connection to come back. */
  private _loadVoiceBuffer(
    faction: string,
    cue: string,
    locale: SupportedLocale = this.voiceLocale
  ): Promise<Clip | null> {
    return this._requestVoiceBuffer(faction, cue, locale).catch(() => null);
  }

  private _requestVoiceBuffer(faction: string, cue: string, locale: SupportedLocale): Promise<Clip | null> {
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = normalizeVoiceLocale(locale);
    const cacheKey = `${loc}/${fac}/${cue}`;
    const cached = this._voiceBuffers.get(cacheKey);
    if (cached) {
      this._voiceBuffers.delete(cacheKey);
      this._voiceBuffers.set(cacheKey, cached);
      return Promise.resolve(cached);
    }
    const existingPromise = this._voiceLoading.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }
    if (!this.ctx || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }
    const p = this._fetchDecodeVoice(fac, cue, loc)
      .then((buf) => {
        if (buf && !this._lifetime.signal.aborted) {
          this._voiceBuffers.set(cacheKey, buf);
          // Keep at most two complete locale/faction voice sets. Both takes share one eviction key.
          while (this._voiceBuffers.size > VOICE_CUES.length * 2) {
            const oldest = this._voiceBuffers.keys().next().value!;
            this._voiceBuffers.delete(oldest);
            this._voiceVariants.delete(oldest);
            this._lastVariantIdx.delete('voice_' + oldest);
            this._voicePreloadedFactions.delete(oldest.slice(0, oldest.lastIndexOf('/')));
          }
          const list = this._voiceVariants.get(cacheKey) || [];
          if (!list.includes(buf)) list.unshift(buf);
          this._voiceVariants.set(cacheKey, list);
          if (VOICE_MULTI_VARIANT_CUES.has(cue) && list.length < 2) {
            const loadSecondTake = async (): Promise<void> => {
              const v2 = await this._fetchDecodeVoice(fac, `${cue}_v2`, loc);
              if (v2 && !list.includes(v2)) list.push(v2);
            };
            void loadSecondTake().catch(() => this._loads.add(2, loadSecondTake));
          }
        }
        return buf || null;
      })
      .finally(() => this._voiceLoading.delete(cacheKey));
    this._voiceLoading.set(cacheKey, p);
    return p;
  }

  private _decoded(key: string): AudioBuffer | undefined {
    return decodedTake(this.samples.get(key));
  }

  getLoadedSampleCount(): number {
    let total = 0;
    for (const list of this.samples.values()) {
      total += list.length;
    }
    return total;
  }

  getLoadedKeyCount(): number {
    let keys = 0;
    for (const list of this.samples.values()) {
      if (list.length > 0) keys += 1;
    }
    return keys;
  }

  getLoadedVoiceCount(): number {
    return this._voiceBuffers.size;
  }

  private _pickVariant<T>(key: string, list: readonly T[] | null | undefined): number {
    if (!list || list.length <= 1) return 0;
    const prev = this._lastVariantIdx.get(key);
    // Random starting take, then exhaust all variants before repeating.
    const idx = prev == null ? Math.floor(Math.random() * list.length) : (prev + 1) % list.length;
    this._lastVariantIdx.set(key, idx);
    return idx;
  }

  getEffectiveMaxGlobalVoices(): number {
    if (this._shedLevel >= 2) return Math.min(this.maxGlobalVoices, 6);
    if (this._shedLevel === 1) return Math.min(this.maxGlobalVoices, 8);
    return this.maxGlobalVoices;
  }

  pollPlaybackStats(force = false): AudioStatsSnapshot | null {
    if (!this.ctx) return null;
    const nowSec = this._nowSec();
    if (!force && nowSec - this._lastStatsPollSec < 2.0) {
      return this._audioStats;
    }
    this._lastStatsPollSec = nowSec;

    let stats: ExtendedPlaybackStats | null = null;
    try {
      if ('playbackStats' in this.ctx && this.ctx.playbackStats) {
        stats = this.ctx.playbackStats as ExtendedPlaybackStats;
      }
    } catch {
      stats = null;
    }
    if (!stats) return this._audioStats;

    const eventsRaw =
      typeof stats.fallbackFramesEvents === 'number' && Number.isFinite(stats.fallbackFramesEvents)
        ? stats.fallbackFramesEvents
        : typeof stats.underrunCount === 'number' && Number.isFinite(stats.underrunCount)
          ? stats.underrunCount
          : 0;
    const durRaw =
      typeof stats.fallbackFramesDuration === 'number' && Number.isFinite(stats.fallbackFramesDuration)
        ? stats.fallbackFramesDuration
        : 0;
    const avgLat =
      typeof stats.averageLatency === 'number' && Number.isFinite(stats.averageLatency)
        ? stats.averageLatency
        : typeof stats.latency === 'number' && Number.isFinite(stats.latency)
          ? stats.latency
          : null;
    const minLat =
      typeof stats.minimumLatency === 'number' && Number.isFinite(stats.minimumLatency) ? stats.minimumLatency : null;
    const maxLat =
      typeof stats.maximumLatency === 'number' && Number.isFinite(stats.maximumLatency) ? stats.maximumLatency : null;
    const renderCap =
      typeof stats.renderCapacity === 'number' && Number.isFinite(stats.renderCapacity)
        ? stats.renderCapacity
        : typeof this.ctx.renderCapacity === 'number' && Number.isFinite(this.ctx.renderCapacity)
          ? this.ctx.renderCapacity
          : null;

    const deltaEvents = Math.max(0, eventsRaw - this._audioStats.lastEvents);
    const deltaDur = Math.max(0, durRaw - this._audioStats.lastDurationSec);

    this._audioStats.underrunCount = eventsRaw;
    this._audioStats.fallbackDurationSec = durRaw;
    this._audioStats.lastEvents = eventsRaw;
    this._audioStats.lastDurationSec = durRaw;
    this._audioStats.averageLatencyMs = avgLat !== null ? Number((avgLat * 1000).toFixed(2)) : null;
    this._audioStats.minimumLatencyMs = minLat !== null ? Number((minLat * 1000).toFixed(2)) : null;
    this._audioStats.maximumLatencyMs = maxLat !== null ? Number((maxLat * 1000).toFixed(2)) : null;
    this._audioStats.renderCapacity = renderCap !== null ? Number(renderCap.toFixed(3)) : null;

    if (deltaEvents > 0 || deltaDur > 0.002) {
      this._lastUnderrunAtSec = nowSec;
      if (deltaEvents >= 3 || deltaDur >= 0.02) {
        this._shedLevel = 2;
      } else {
        this._shedLevel = Math.min(2, this._shedLevel + 1);
      }
      this._syncReverbMix();
    } else if (this._shedLevel > 0 && nowSec - this._lastUnderrunAtSec >= 10.0) {
      this._shedLevel = Math.max(0, this._shedLevel - 1);
      this._lastUnderrunAtSec = nowSec;
      this._syncReverbMix();
    }

    return this._audioStats;
  }

  observeBattle(activity: BattleActivity): void {
    if (
      !this._battle ||
      !this._world ||
      !this._effectsAudible() ||
      this._defeatMixActive ||
      this.ctx?.state !== 'running'
    )
      return;
    this._battle.add(activity, this.listener);
    this._world.pressure = this._battle.pressure;
  }

  update(_dt = 0, view: AcousticView | null = null, fullVision = false, paused = false): void {
    this.pollPlaybackStats(false);
    const changed = this._world?.update(view, fullVision, this.listener, this._shedLevel);
    if (changed) {
      // A pending event from another POV must neither play nor occupy a voice in this one.
      for (const voice of this._activeVoiceMeta.values()) if (voice.world) this._evictVoice(voice);
    }
    const quiet = paused || !view || !this._effectsAudible() || this._defeatMixActive || this.ctx?.state !== 'running';
    if (changed || quiet) this._battle?.reset();
    if (!quiet) this._battle?.update(this.listener, this._shedLevel);
    if (this._world) this._world.pressure = this._battle?.pressure ?? 0;
    if (this._motors.size && (changed || quiet || !this.ctx || this.ctx.currentTime - this._motorsUpdatedAt > 0.55))
      this.setMotors([]);
  }

  playFlyby(pass: Flyby): void {
    if (
      this._shedLevel ||
      !this._world ||
      this._totalActiveVoices >= this.getEffectiveMaxGlobalVoices() - 1 ||
      !this._ready('airRush', 2.7)
    )
      return;
    const world = this._world.locate(this.listener, { x: pass.x, z: pass.z, elevation: pass.elevation, range: 23 });
    if (!world.initial.audible) return;
    this._playSample('air_rush', { world, gain: pass.level * world.initial.gain, flyby: pass });
  }

  /** Loops share the same cap and eviction path as transients. Restore their phase when promoted again. */
  setMotors(targets: readonly Motor[]): void {
    const ctx = this.ctx;
    if (!ctx || !this._world || !this.sfxGain) return;
    const now = ctx.currentTime;
    this._motorsUpdatedAt = now;
    const limit =
      this.muted || !this.volume || !this.masterVolume || this._shedLevel >= 2 || ctx.state !== 'running'
        ? 0
        : this._shedLevel
          ? 1
          : 3;
    const audible = targets.slice(0, limit);
    for (const [id, loop] of this._motors) {
      if (audible.some((m) => m.id === id)) continue;
      const voice = this._activeVoiceMeta.get(loop.token);
      if (voice) this._evictVoice(voice);
    }
    for (const motor of audible) {
      const existing = this._motors.get(motor.id);
      if (existing) {
        existing.steer(motor);
        continue;
      }
      const { key, id, x, z, elevation } = motor;
      const buffer = this._decoded(key);
      if (!buffer) this._loads.hurry(key);
      if (!buffer || this._totalActiveVoices >= this.getEffectiveMaxGlobalVoices() - 2) continue;
      const world = this._world.locate(this.listener, {
        x,
        z,
        range: motor.worker ? 28 : 55,
        elevation,
        work: motor.worker,
      });
      if (!world.initial.audible) continue;
      const cfg = SFX_MANIFEST[key];
      const level = cfg.gain * world.initial.gain;
      const admission = this._admitVoice(key, false, level * motor.level);
      if (!admission) continue;
      this._commitAdmission(admission);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const env = ctx.createGain();
      env.gain.value = 0;
      src.connect(env);
      const route = this._world.connect(world, env, this.sfxGain);
      const pitch = 1 + cfg.jitter * Math.sin(id * 31);
      src.playbackRate.value = pitch * motor.rate;
      const steer = (m: Motor) => {
        this._world?.move(world, m.x, m.z, 0.09);
        world.source.elevation = m.elevation;
        src.playbackRate.setTargetAtTime(pitch * m.rate, ctx.currentTime, 0.06);
        // If animation frames stop (background tab, suspended renderer), a stale engine must fade on its own.
        const t = ctx.currentTime;
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(level * m.level, t, m.worker ? 0.22 : 0.095);
        env.gain.setTargetAtTime(0, t + 0.55, 0.08);
        src.stop(t + 1.25);
      };
      const stopFn = () => {
        this._motors.delete(id);
        env.gain.cancelScheduledValues(ctx.currentTime);
        env.gain.setTargetAtTime(0, ctx.currentTime, 0.022);
        src.stop(ctx.currentTime + 0.12);
      };
      const token = this._trackSynthVoice(key, Infinity, { world, effectiveGain: level * motor.level, stopFn });
      this._motors.set(id, { token, steer });
      src.onended = () => {
        if (this._motors.get(id)?.token === token) this._motors.delete(id);
        this._releaseSynthVoice(token);
        src.disconnect();
        env.disconnect();
        route.disconnect();
      };
      src.start(now, (now + Math.abs(id) * 0.317) % buffer.duration);
      steer(motor);
    }
  }

  getVoiceAnalyser(): AnalyserNode | null {
    return this.voiceAnalyser || null;
  }

  getVoiceLevel(): number {
    if (!this.voiceAnalyser || !this._voiceFreqData || !this.ctx || this.ctx.state !== 'running') {
      return 0;
    }
    try {
      this.voiceAnalyser.getByteFrequencyData(this._voiceFreqData);
      let sumSq = 0;
      const len = this._voiceFreqData.length;
      if (len === 0) return 0;
      // Weight speech band bins cleanly (first 60% of spectrum)
      const speechBins = Math.max(1, Math.floor(len * 0.6));
      for (let i = 0; i < speechBins; i++) {
        const norm = this._voiceFreqData[i] / 255;
        sumSq += norm * norm;
      }
      return clamp(Math.sqrt(sumSq / speechBins) * 1.45, 0, 1);
    } catch {
      return 0;
    }
  }

  getTelemetry(): AudioTelemetry {
    return this.getAudioTelemetry();
  }

  getAudioTelemetry(): AudioTelemetry {
    this._pruneExpiredSynthVoices();
    this.pollPlaybackStats(false);
    let playbackStatsSupported = false;
    try {
      playbackStatsSupported = Boolean(this.ctx && 'playbackStats' in this.ctx && this.ctx.playbackStats);
    } catch {
      playbackStatsSupported = false;
    }
    const renderQuantumSize =
      typeof this.ctx?.renderQuantumSize === 'number' &&
      Number.isFinite(this.ctx.renderQuantumSize) &&
      this.ctx.renderQuantumSize > 0
        ? this.ctx.renderQuantumSize
        : null;
    const renderSizeHintActive = Boolean(
      this._renderSizeHintActive &&
      renderQuantumSize !== null &&
      (renderQuantumSize !== 128 || this.ctx?.renderSizeHint === 'hardware')
    );
    return {
      supported: Boolean(this.ctx),
      state: this.ctx?.state || 'uninitialized',
      sampleRate: Number(this.ctx?.sampleRate) || 0,
      baseLatencyMs:
        typeof this.ctx?.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency)
          ? Number((this.ctx.baseLatency * 1000).toFixed(2))
          : null,
      outputLatencyMs:
        typeof this.ctx?.outputLatency === 'number' && Number.isFinite(this.ctx.outputLatency)
          ? Number((this.ctx.outputLatency * 1000).toFixed(2))
          : null,
      renderSizeHintActive,
      renderSizeHint: renderSizeHintActive ? 'hardware' : 'default',
      renderQuantumSize,
      playbackStatsSupported,
      underrunCount: this._audioStats.underrunCount,
      fallbackDurationMs: Number((this._audioStats.fallbackDurationSec * 1000).toFixed(2)),
      averageLatencyMs: this._audioStats.averageLatencyMs,
      minimumLatencyMs: this._audioStats.minimumLatencyMs,
      maximumLatencyMs: this._audioStats.maximumLatencyMs,
      renderCapacity: this._audioStats.renderCapacity,
      shedLevel: this._shedLevel,
      spatial: this._world?.stats,
      activeVoices: this._totalActiveVoices,
      maxGlobalVoices: this.getEffectiveMaxGlobalVoices(),
      voiceDucking: this._voiceDuckActive,
      inputDucking: this._inputDuckActive,
      voiceLevel: this.getVoiceLevel(),
    };
  }

  private _syncReverbMix(): void {
    this._world?.setShed(this._shedLevel);
    if (!this.ctx || !this.reverbSend) return;
    const target = this._shedLevel >= 2 ? 0 : this._shedLevel === 1 ? 0.1 : 0.24;
    const now = this.ctx.currentTime || 0;
    this.reverbSend.gain.cancelScheduledValues?.(now);
    if (typeof this.reverbSend.gain.setTargetAtTime === 'function') {
      this.reverbSend.gain.setTargetAtTime(target, now, 0.04);
    } else {
      this.reverbSend.gain.value = target;
    }
  }

  private _applySfxDuckGain(tauSec: number): void {
    this._sfxDuckFactor = Math.min(
      this._voiceDuckActive ? this._voiceDuckSfxFactor : 1.0,
      this._inputDuckActive ? this._inputDuckSfxFactor : 1.0
    );
    if (this.ctx && this.sfxGain && !this._defeatMixActive) {
      const now = this.ctx.currentTime || 0;
      const target = this.muted ? 0 : this.volume * this._sfxDuckFactor;
      const tau = Math.max(0.01, tauSec);
      // Clear the consonant band under dialogue without losing the weight of low impacts.
      this._musicPresence?.gain.setTargetAtTime(this._voiceDuckActive ? -3 : 0, now, tau);
      this.presenceDip?.gain.setTargetAtTime(this._voiceDuckActive ? -5.5 : -1.5, now, tau);
      this.sfxGain.gain.cancelScheduledValues?.(now);
      if (typeof this.sfxGain.gain.setTargetAtTime === 'function') {
        this.sfxGain.gain.setTargetAtTime(target, now, tau);
      } else {
        this.sfxGain.gain.value = target;
      }
    }
  }

  setVoiceDucking(
    active: boolean,
    { sfxFactor = 0.708, musicFactor = 0.56, attackSec = 0.04, releaseSec = 0.25 }: AudioVoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    if (!isActive && (this._defeatMixActive || this.fieldVoiceActive)) return;

    this._voiceDuckActive = isActive;
    this._voiceDuckSfxFactor = isActive ? clamp(sfxFactor, 0.2, 1.0) : 1.0;
    this._voiceDuckMusicFactor = isActive ? clamp(musicFactor, 0.1, 1.0) : 1.0;
    const tau = Math.max(0.01, isActive ? attackSec : releaseSec);
    this._applySfxDuckGain(tau);

    if (this._musicEngine?.setInputDucking || !this._inputDuckActive) {
      this._musicEngine?.setVoiceDucking?.(isActive, {
        factor: musicFactor,
        attackSec,
        releaseSec,
      });
    } else {
      const combinedFactor = Math.min(this._voiceDuckMusicFactor, this._inputDuckMusicFactor);
      this._musicEngine?.setVoiceDucking?.(true, {
        factor: combinedFactor,
        attackSec,
        releaseSec,
      });
    }
  }

  /**
   * Smoothly duck music and SFX while the player holds the push-to-talk mic.
   */
  setInputDucking(
    active: boolean,
    { sfxFactor = 0.35, musicFactor = 0.28, attackSec = 0.04, releaseSec = 0.2 }: AudioVoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    this._inputDuckActive = isActive;
    this._inputDuckSfxFactor = isActive ? clamp(sfxFactor, 0.1, 1.0) : 1.0;
    this._inputDuckMusicFactor = isActive ? clamp(musicFactor, 0.05, 1.0) : 1.0;

    if (!isActive && this._defeatMixActive) return;

    const tau = Math.max(0.01, isActive ? attackSec : releaseSec);
    this._applySfxDuckGain(tau);

    if (this._musicEngine?.setInputDucking) {
      this._musicEngine.setInputDucking(isActive, {
        factor: musicFactor,
        attackSec,
        releaseSec,
      });
    } else {
      const anyDuck = this._voiceDuckActive || this._inputDuckActive;
      const combinedFactor = Math.min(
        this._voiceDuckActive ? this._voiceDuckMusicFactor : 1.0,
        this._inputDuckActive ? this._inputDuckMusicFactor : 1.0
      );
      this._musicEngine?.setVoiceDucking?.(anyDuck, {
        factor: combinedFactor,
        attackSec,
        releaseSec,
      });
    }
  }

  playStaticBurst(durationSec = 0.65, gain = 0.42): boolean {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    // Signal loss is an effect even when the announcer is switched off.
    const out = this._voicesDisabled ? this.sfxGain : this.voiceGain || this.sfxGain;
    if (!out) return false;
    const t0 = this.ctx.currentTime || 0;
    const dur = clamp(durationSec, 0.1, 2.5);
    const g = clamp(gain, 0.05, 1.0);

    if (this.noiseBuffer && typeof this.ctx.createBufferSource === 'function') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(2400, t0);
      bp.frequency.exponentialRampToValueAtTime(340, t0 + dur);
      const gn = this.ctx.createGain();
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.linearRampToValueAtTime(0.24 * g, t0 + 0.02);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const noiseCleanup: AudioNode[] = [src, bp, gn];
      src.onended = () => {
        for (let i = 0; i < noiseCleanup.length; i++) {
          try {
            noiseCleanup[i].disconnect();
          } catch {}
        }
      };
      src.connect(bp);
      bp.connect(gn);
      gn.connect(out);
      src.start(t0, Math.random() * 0.4, dur + 0.05);
    }

    if (typeof this.ctx.createOscillator === 'function') {
      const osc = this.ctx.createOscillator();
      const gn = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, t0);
      osc.frequency.exponentialRampToValueAtTime(38, t0 + Math.min(dur, 0.45));
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.linearRampToValueAtTime(0.14 * g, t0 + 0.015);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(dur, 0.48));
      const oscCleanup: AudioNode[] = [osc, gn];
      osc.onended = () => {
        for (let i = 0; i < oscCleanup.length; i++) {
          try {
            oscCleanup[i].disconnect();
          } catch {}
        }
      };
      osc.connect(gn);
      gn.connect(out);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    }
    return true;
  }

  fadeOutForDefeat(durationSec = 1.8): void {
    this._defeatMixActive = true;
    const dur = clamp(durationSec, 0.2, 4.0);
    if (this.ctx) {
      const now = this.ctx.currentTime || 0;
      const tau = Math.max(0.08, dur * 0.35);
      if (this.airLowpass?.frequency) {
        this.airLowpass.frequency.cancelScheduledValues?.(now);
        this.airLowpass.frequency.setTargetAtTime?.(420, now, tau);
      }
      if (this.sfxGain?.gain) {
        this.sfxGain.gain.cancelScheduledValues?.(now);
        this.sfxGain.gain.setTargetAtTime?.(0.04, now, tau);
      }
      if (this.musicLowpass?.frequency) {
        this.musicLowpass.frequency.cancelScheduledValues?.(now);
        this.musicLowpass.frequency.setTargetAtTime?.(420, now, tau);
      }
      // The music bus only eases down: the 420 Hz low-pass is the defeat sound, and the voice duck
      // below already lowers the decks. 0.08 on top of that duck left the filter inaudible.
      if (this.musicGain?.gain) {
        this.musicGain.gain.cancelScheduledValues?.(now);
        this.musicGain.gain.setTargetAtTime?.(DEFEAT_MUSIC_BUS_GAIN, now, tau);
      }
    }
    this._musicEngine?.setDefeatMixActive?.(true);
    this._musicEngine?.setVoiceDucking?.(true, { factor: 0.16, attackSec: 0.35 });
  }

  resetMixAfterDefeat(): void {
    this._defeatMixActive = false;
    this.clearAnnouncements({ stopActive: true, fadeOutSec: 0.04, resetCooldowns: true });
    if (this.ctx) {
      const now = this.ctx.currentTime || 0;
      if (this.airLowpass?.frequency) {
        this.airLowpass.frequency.cancelScheduledValues?.(now);
        this.airLowpass.frequency.setTargetAtTime?.(14500, now, 0.08);
      }
      if (this.musicLowpass?.frequency) {
        this.musicLowpass.frequency.cancelScheduledValues?.(now);
        this.musicLowpass.frequency.setTargetAtTime?.(20000, now, 0.12);
      }
      if (this.musicGain?.gain) {
        this.musicGain.gain.cancelScheduledValues?.(now);
        this.musicGain.gain.setTargetAtTime?.(1.0, now, 0.12);
      }
    }
    this._musicEngine?.setDefeatMixActive?.(false);
    this.setVoiceDucking(false);
    this._syncGains();
  }

  protected _getSfxPriority(key: string, ignoreGlobalCap = false): number {
    const base = SFX_PRIORITY[key] ?? (PRESERVED_CRITICAL_CUES.has(key) ? 4 : 3);
    return ignoreGlobalCap ? Math.max(base, 4) : base;
  }

  private _pruneExpiredSynthVoices(): void {
    if (this._synthExpiries.size === 0) return;
    const now = this._nowSec();
    for (const [token, info] of this._synthExpiries) {
      if (now >= info.expiresAt) {
        this._releaseSynthVoice(token);
      }
    }
  }

  private _releaseSynthVoice(token: object): void {
    const info = this._synthExpiries.get(token);
    if (!info) return;
    this._synthExpiries.delete(token);
    this._activeVoiceMeta.delete(token);
    if (info.timer !== null) {
      clearTimeout(info.timer);
    }
    const set = this._activeVoices.get(info.key);
    if (set && set.delete(token)) {
      this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
    }
    const postEndGapSec = SFX_MANIFEST[info.key]?.postEndGapSec;
    if (postEndGapSec && postEndGapSec > 0 && this.ctx) {
      this._blockedUntil.set(
        info.key,
        Math.max(this._blockedUntil.get(info.key) ?? 0, this.ctx.currentTime + postEndGapSec)
      );
    }
  }

  private _evictVoice(victim: ActiveSfxVoice): void {
    if (victim.world) this._world?.retire(victim.world);
    this._activeVoiceMeta.delete(victim.token);
    const expiry = this._synthExpiries.get(victim.token);
    if (expiry) {
      this._synthExpiries.delete(victim.token);
      if (expiry.timer !== null) {
        clearTimeout(expiry.timer);
      }
    }
    const set = this._activeVoices.get(victim.key);
    if (set && set.delete(victim.token)) {
      this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
    }
    if (victim.stopFn) {
      try {
        victim.stopFn();
      } catch {}
    }
  }

  private _audibility(voice: ActiveSfxVoice): number {
    return voice.effectiveGain * (voice.world?.relativeGain ?? 1);
  }

  private _findStealableVoice(incomingPriority: number, incomingGain: number): ActiveSfxVoice | null {
    let best: ActiveSfxVoice | null = null;
    for (const v of this._activeVoiceMeta.values()) {
      const canSteal =
        v.priority < incomingPriority || (v.priority === incomingPriority && incomingGain > this._audibility(v) + 0.05);
      if (!canSteal) continue;
      if (!best) {
        best = v;
        continue;
      }
      if (v.priority !== best.priority) {
        if (v.priority < best.priority) best = v;
      } else if (Math.abs(this._audibility(v) - this._audibility(best)) > 0.001) {
        if (this._audibility(v) < this._audibility(best)) best = v;
      } else if (v.startTime < best.startTime) {
        best = v;
      }
    }
    return best;
  }

  protected _trackSynthVoice(
    key: string,
    durationSec: number,
    meta: Partial<Pick<ActiveSfxVoice, 'priority' | 'effectiveGain' | 'stopFn' | 'world'>> = {}
  ): object {
    const dur = Math.max(0.03, durationSec);
    const token = {};
    let activeSet = this._activeVoices.get(key);
    if (!activeSet) {
      activeSet = new Set();
      this._activeVoices.set(key, activeSet);
    }
    activeSet.add(token);
    this._totalActiveVoices += 1;
    const now = this._nowSec();
    const expiresAt = now + dur;
    this._synthExpiries.set(token, { key, expiresAt, timer: null });
    this._activeVoiceMeta.set(token, {
      key,
      token,
      world: meta.world,
      priority: meta.priority ?? this._getSfxPriority(key, false),
      effectiveGain: meta.effectiveGain ?? this._effectiveGain(key),
      startTime: now,
      stopFn: meta.stopFn ?? null,
    });
    return token;
  }

  /**
   * One loudness measure for every path (sample, synth, orbital, expansion): the key's manifest
   * gain times the caller's gain (distance, variation). The equal-tier steal rule compares these.
   */
  protected _effectiveGain(key: string, callGain = 1): number {
    const g = Number.isFinite(callGain) ? callGain : 1;
    return Math.max(0.001, (SFX_MANIFEST[key]?.gain ?? DEFAULT_SFX_GAIN) * g);
  }

  /**
   * Reserve a voice slot for a synth sound the caller builds next, in the same call. `callGain`
   * is the caller's gain (as passed to _playSample), not a pre-multiplied level.
   */
  protected _reserveSynthVoice(
    key: string,
    durationSec: number,
    ignoreGlobalCap = false,
    callGain = 1,
    world?: WorldSound
  ): boolean {
    this._currentSynthStopFns = null;
    const effectiveGain = this._effectiveGain(key, callGain);
    const admission = this._admitVoice(key, ignoreGlobalCap, effectiveGain);
    if (!admission) return false;
    // Synth nodes are built right after this returns and cannot fail to start, so evict now.
    this._commitAdmission(admission);
    const stopFns: Array<() => void> = [];
    this._currentSynthStopFns = stopFns;
    // The caller builds its nodes synchronously; release the list afterwards so no later tone
    // is filed under this voice's stop function.
    const release = (): void => {
      if (this._currentSynthStopFns === stopFns) this._currentSynthStopFns = null;
    };
    if (typeof queueMicrotask === 'function') queueMicrotask(release);
    else void Promise.resolve().then(release);
    const stopFn = (): void => {
      for (let i = 0; i < stopFns.length; i++) {
        try {
          stopFns[i]();
        } catch {}
      }
    };
    this._trackSynthVoice(key, durationSec + (world?.initial.delay ?? 0), {
      priority: this._getSfxPriority(key, ignoreGlobalCap),
      world,
      effectiveGain,
      stopFn,
    });
    return true;
  }

  /**
   * Decide whether a sound may take a voice slot, without changing anything. Returns null when
   * refused, else the voice to evict (or none). The caller evicts with _commitAdmission() only
   * once its own sound is certain to play.
   */
  protected _admitVoice(
    key: string,
    ignoreGlobalCap: boolean,
    effectiveGain: number
  ): { victim: ActiveSfxVoice | null } | null {
    if (!this.ctx) return null;
    this._pruneExpiredSynthVoices();
    const isCritical = ignoreGlobalCap || PRESERVED_CRITICAL_CUES.has(key);
    const effectiveCap = this.getEffectiveMaxGlobalVoices();
    const now = this.ctx.currentTime;
    if (now < (this._blockedUntil.get(key) ?? 0)) return null;

    const isRapidNonCritical = !isCritical && NON_CRITICAL_RAPID_CUES.has(key);
    if (this._shedLevel >= 2 && isRapidNonCritical && this._totalActiveVoices >= Math.max(3, effectiveCap - 2)) {
      if (key === 'shot_tracer' || key === 'harvest' || key === 'wreckage_fire') {
        return null;
      }
    }

    const active = this._activeVoices.get(key)?.size ?? 0;
    const baseMaxConc = SFX_MANIFEST[key]?.maxConcurrent ?? 2;
    const maxConc = this._shedLevel >= 1 && isRapidNonCritical ? 1 : baseMaxConc;
    if (active >= maxConc) {
      // A pair of distant tails mustn't block the next close transient of that same family.
      if (active > maxConc || (!key.startsWith('shot_') && !key.startsWith('explosion_'))) return null;
      let victim: ActiveSfxVoice | null = null;
      for (const token of this._activeVoices.get(key) ?? []) {
        const v = this._activeVoiceMeta.get(token);
        if (
          v &&
          effectiveGain > this._audibility(v) * 1.55 + 0.04 &&
          (!victim || this._audibility(v) < this._audibility(victim))
        )
          victim = v;
      }
      return victim ? { victim } : null;
    }

    if (this._totalActiveVoices >= effectiveCap) {
      // UI and command feedback (clicks, selects, orders) goes over the cap and steals nothing:
      // a click must never cut an alert ping or an explosion.
      if (ignoreGlobalCap) return { victim: null };
      const victim = this._findStealableVoice(this._getSfxPriority(key, false), effectiveGain);
      if (victim) return { victim };
      if (!isCritical) return null;
    }
    return { victim: null };
  }

  protected _commitAdmission(admission: { victim: ActiveSfxVoice | null }): void {
    if (admission.victim) this._evictVoice(admission.victim);
  }

  protected _factionPitch(faction: string | null | undefined): number {
    if (!faction) return 1.0;
    const prof = FACTION_AUDIO_PROFILES[normalizeFaction(faction, this.localFaction)];
    return prof ? prof.pitchMult : 1.0;
  }

  protected _playSample(
    key: string,
    {
      gain = 1.0,
      flyby,
      world,
      pan = 0,
      airFreq = 14500,
      rate = 1.0,
      rateJitter = null,
      reverb = 0,
      drive = false,
      faction = null,
      ignoreGlobalCap = false,
    }: PlaySampleOpts = {}
  ): 'played' | 'missing' | 'blocked' {
    this._currentSynthStopFns = null;
    const list = this.samples.get(key);
    if (list?.length === 0) this._loads.hurry(key);
    if (!list || list.length === 0 || !this.ctx || this.ctx.state !== 'running') {
      return 'missing';
    }
    const cfg = SFX_MANIFEST[key];
    const peak = this._effectiveGain(key, gain);
    const admission = this._admitVoice(key, ignoreGlobalCap, peak);
    if (!admission) {
      return 'blocked';
    }

    const clip = list[this._pickVariant(key, list)];
    if (!clip) return 'missing';
    this._commitAdmission(admission);
    const { buffer, rest } = this._packed.begin(clip);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const facPitch = faction ? this._factionPitch(faction) : 1.0;
    const jitSpan = rateJitter !== null ? rateJitter : (cfg?.jitter ?? 0.04);
    const detuneFactor = 1 + (Math.random() * 2 - 1) * jitSpan;
    src.playbackRate.value = clamp(rate * facPitch * detuneFactor, 0.55, 1.85);

    const gNode = this.ctx.createGain();
    const startTime = this.ctx.currentTime + (world?.initial.delay ?? 0);
    if (flyby && world) {
      const { x, z, vx, vz } = flyby;
      const speed = Math.hypot(vx, vz);
      world.motion = { x, z, vx, vz, start: startTime, duration: 0.42 };
      src.playbackRate.setValueAtTime(detuneFactor * doppler(-speed * 0.8), startTime);
      src.playbackRate.linearRampToValueAtTime(detuneFactor * doppler(speed), startTime + 0.27);
    }
    const take = this._takes.get(clip);
    const level = peak * (take?.gain ?? 1);
    gNode.gain.setValueAtTime(take?.offset ? 0 : level, startTime);
    if (take) {
      if (take.offset) gNode.gain.linearRampToValueAtTime(level, startTime + 0.0015);
      const finish = startTime + take.duration / src.playbackRate.value;
      gNode.gain.setValueAtTime(level, finish - 0.028);
      gNode.gain.linearRampToValueAtTime(0, finish);
    }

    let activeSet = this._activeVoices.get(key);
    if (!activeSet) {
      activeSet = new Set();
      this._activeVoices.set(key, activeSet);
    }
    activeSet.add(src);
    this._totalActiveVoices += 1;

    let stopped = false;
    const stopFn = (): void => {
      if (stopped) return;
      stopped = true;
      const tNow = this.ctx?.currentTime ?? 0;
      const fadeSec = 0.015;
      try {
        gNode.gain.cancelScheduledValues?.(tNow);
        gNode.gain.setValueAtTime?.(Math.max(0.0001, gNode.gain.value ?? peak), tNow);
        gNode.gain.linearRampToValueAtTime?.(0.0001, tNow + fadeSec);
      } catch {}
      try {
        src.stop?.(tNow + fadeSec + 0.005);
      } catch {
        try {
          src.stop?.();
        } catch {}
      }
    };

    this._activeVoiceMeta.set(src, {
      key,
      token: src,
      world,
      priority: this._getSfxPriority(key, ignoreGlobalCap),
      effectiveGain: peak,
      startTime,
      stopFn,
    });

    const cleanup: Connection[] = [src];
    src.onended = () => {
      this._activeVoiceMeta.delete(src);
      if (activeSet.delete(src)) {
        this._totalActiveVoices = Math.max(0, this._totalActiveVoices - 1);
      }
      for (let i = 0; i < cleanup.length; i++) {
        try {
          cleanup[i].disconnect();
        } catch {}
      }
      if (cfg?.postEndGapSec && cfg.postEndGapSec > 0 && this.ctx) {
        this._blockedUntil.set(key, this.ctx.currentTime + cfg.postEndGapSec);
      }
    };

    const facProf = faction ? FACTION_AUDIO_PROFILES[normalizeFaction(faction, this.localFaction)] : null;
    src.connect(gNode);
    this._routeGain(
      gNode,
      {
        pan,
        reverb,
        world,
        drive: drive || Boolean(facProf?.driveDefault),
        airFreq,
        faction,
      },
      cleanup
    );
    if (take) src.start(startTime, take.offset, take.duration);
    else src.start(startTime);
    if (rest) this._packed.join(this.ctx, rest, src, gNode, startTime, take);
    if (
      world &&
      (key === 'explosion_big' || key === 'crystal_detonate' || key === 'orbital_impact' || key === 'bridge_collapse')
    ) {
      this._world?.addPerspective('horizon', world, this._decoded('horizon'), startTime, SFX_MANIFEST.horizon);
    }
    if (world && (key === 'shot_shell' || key === 'shot_mortar' || key === 'explosion_big')) {
      this._world?.addPerspective('canyon', world, this._decoded('canyon'), startTime, SFX_MANIFEST.canyon);
    }
    return 'played';
  }

  private _createDriveCurve(amount = 1.45): Float32Array<ArrayBuffer> {
    const cached = this._driveCurveCache.get(amount);
    if (cached) return cached;
    const n = 257;
    const curve = new Float32Array(n);
    const norm = Math.tanh(amount);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    this._driveCurveCache.set(amount, curve);
    return curve;
  }

  private _createNoiseBuffer(seconds: number, mode: 'white' | 'pink' | 'brown' = 'white'): AudioBuffer {
    return createProceduralNoiseBuffer(this.ctx!, seconds, mode);
  }

  setListener(x: number, z: number, height = 42, yaw = 0): void {
    if (Number.isFinite(x)) this.listener.x = x;
    if (Number.isFinite(z)) this.listener.z = z;
    if (Number.isFinite(height)) this.listener.height = height;
    if (Number.isFinite(yaw)) this.listener.yaw = yaw;
  }

  protected _worldParams(
    x: number | null | undefined,
    z: number | null | undefined,
    {
      maxDist = 78,
      minGain = 0,
      nonCritical = false,
      heavy = false,
      work = false,
      width = 0,
      elevation = 0,
    }: SpatialArgsOpts & { heavy?: boolean; work?: boolean; width?: number; elevation?: number }
  ): SpatialParams {
    const range = maxDist * (nonCritical ? [1, 0.8, 0.62][this._shedLevel] : 1);
    if (
      !this._world ||
      x == null ||
      z == null ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      (!minGain && Math.hypot(x - this.listener.x, z - this.listener.z) >= range)
    ) {
      return this._spatialParams(x, z, { maxDist, minGain, nonCritical });
    }
    const world = this._world.locate(this.listener, { x, z, range, floor: minGain, elevation, heavy, work, width });
    const { gain, pan, airFreq, dist, audible } = world.initial;
    return { gain, pan, airFreq, dist, audible, world };
  }

  protected _spatialParams(
    wx: number | null | undefined,
    wz: number | null | undefined,
    opts: SpatialArgsOpts = {}
  ): SpatialParams {
    return computeSpatialParams(this.listener, wx, wz, {
      ...opts,
      shedLevel: this._shedLevel,
    });
  }

  /**
   * Output options for the looping ambience bus: it joins the mastering chain at the compressor
   * (so it shares the compressor, limiter and master volume) and loads through this engine's queue.
   */
  getAmbienceOutput(): {
    destination: AudioNode | null;
    enqueueLoad: (priority: number, task: () => Promise<void>) => void;
  } {
    return {
      destination: this._ambienceInput ?? this.compressor ?? this.master ?? null,
      enqueueLoad: (priority, task) => this._loads.add(priority, task),
    };
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);

    this._syncGains();
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Off by the player's settings, so nothing here could be heard. */
  isSilent(): boolean {
    return !this._effectsAudible();
  }

  /** Disable the announcer only. The HUD handles notifications without waiting for a voice slot. */
  setVoicesDisabled(disabled: boolean): void {
    if (this._voicesDisabled === disabled) return;
    this._voicesDisabled = disabled;
    if (disabled) {
      this.clearAnnouncements({ stopActive: true, resetCooldowns: true });
      this._resumeWaitSince = null;
      this._voicePreloadedFactions.clear();
    } else {
      this.preloadVoices();
    }
    this._syncGains();
  }

  setCaptionsEnabled(enabled: boolean): void {
    this.captionsEnabled = Boolean(enabled);
  }

  isCaptionsEnabled(): boolean {
    return this.captionsEnabled;
  }

  setVolume(vol: number): void {
    this.volume = clamp(Number(vol) || 0, 0, 1);
    this._syncGains();
  }

  getVolume(): number {
    return this.volume;
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = clamp(Number(vol) || 0, 0, 1);
    this._syncGains();
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  private _syncGains(): void {
    if (!this.ctx) return;
    if (!this._effectsAudible()) {
      this.setMotors([]);
      this._battle?.reset();
    }
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      this.sfxGain.gain.cancelScheduledValues?.(now);
      const sfxTarget = this.muted ? 0 : this.volume * (this._defeatMixActive ? 0.06 : this._sfxDuckFactor);
      if (typeof this.sfxGain.gain.setTargetAtTime === 'function') {
        this.sfxGain.gain.setTargetAtTime(sfxTarget, now, 0.02);
      } else {
        this.sfxGain.gain.value = sfxTarget;
      }
    }
    if (this.voiceGain) {
      this.voiceGain.gain.cancelScheduledValues?.(now);
      const voiceTarget = this.muted || this._voicesDisabled ? 0 : clamp(this.volume * 1.18, 0, 1.25);
      if (typeof this.voiceGain.gain.setTargetAtTime === 'function') {
        this.voiceGain.gain.setTargetAtTime(voiceTarget, now, 0.02);
      } else {
        this.voiceGain.gain.value = voiceTarget;
      }
    }
    if (this.master) {
      this.master.gain.cancelScheduledValues?.(now);
      const masterTarget = this.muted ? 0 : this.masterVolume;
      if (typeof this.master.gain.setTargetAtTime === 'function') {
        this.master.gain.setTargetAtTime(masterTarget, now, 0.02);
      } else {
        this.master.gain.value = masterTarget;
      }
    }
    // A channel that has just become audible loads what it went without.
    this.preloadVoices();
    this._loads.drain();
  }

  private _nowSec(): number {
    if (this.ctx && Number.isFinite(this.ctx.currentTime)) return this.ctx.currentTime;
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now() * 0.001;
    }
    return Date.now() * 0.001;
  }

  /**
   * The voice queue's clock: wall time in seconds, never the AudioContext clock. A suspended
   * context's clock stands still and a new one starts near zero, so queue gaps, TTLs and
   * cooldowns stamped on it stall or jump. Nodes are still scheduled on ctx.currentTime.
   */
  protected _voiceNowSec(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now() * 0.001;
    }
    return Date.now() * 0.001;
  }

  private _effectsAudible(): boolean {
    return !this.muted && this.volume > AUDIBLE_LEVEL && this.masterVolume > AUDIBLE_LEVEL;
  }

  /** How long a caption-only line holds: the length of its clip, which a muted player never loads. */
  private _captionHoldSec(faction: string, cue: string): number {
    const fac = normalizeFaction(faction, this.localFaction);
    const loc = this.voiceLocale;
    const buf = this._voiceBuffers.get(`${loc}/${fac}/${cue}`);
    const dur = buf ? Number(buf.duration) : voiceClipSeconds(loc, fac, cue);
    if (Number.isFinite(dur) && dur > 0) {
      const baseVocoder = FACTION_AUDIO_PROFILES[fac]?.vocoder;
      const rate = baseVocoder ? tuneVocoderForLocale(baseVocoder, loc).playbackRate : 1.0;
      return dur / Math.max(0.5, rate);
    }
    return CAPTION_ONLY_HOLD_SEC;
  }

  protected _ready(tag: string, minIntervalSec = 0.028): boolean {
    this._currentSynthStopFns = null;
    if (this.muted || this.volume <= 0.005 || this.masterVolume <= 0.005) return false;
    if (!this.ctx || this.ctx.state !== 'running') {
      if (!this.ctx) return false;
      this.resumeContext();
      if (this.ctx.state !== 'running') return false;
    }
    this.pollPlaybackStats(false);
    const now = this.ctx.currentTime;
    const prev = this._lastPlayed.get(tag) ?? -10;
    if (now - prev < minIntervalSec) return false;
    this._lastPlayed.set(tag, now);
    return true;
  }

  private _getDistanceFilterBus(dest: AudioNode, airFreq: number): AudioNode {
    if (!this.ctx || airFreq >= 12000 || typeof this.ctx.createBiquadFilter !== 'function') {
      return dest;
    }
    let binIdx = 0;
    for (let i = 1; i < DISTANCE_FILTER_BINS.length; i++) {
      if (airFreq < DISTANCE_FILTER_BINS[i].maxAirFreq) {
        binIdx = i;
      }
    }
    let bins = this._distanceBusCache.get(dest);
    if (!bins) {
      bins = new Array<AudioNode>(DISTANCE_FILTER_BINS.length);
      this._distanceBusCache.set(dest, bins);
    }
    const existing = bins[binIdx];
    if (existing) return existing;

    const spec = DISTANCE_FILTER_BINS[binIdx];
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = spec.hpFreq;
    hp.Q.value = 0.7;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = clamp(spec.lpFreq, 1200, 14500);
    lp.Q.value = 0.65;

    hp.connect(lp);
    lp.connect(dest);
    bins[binIdx] = hp;
    return hp;
  }

  protected _routeGain(
    gainNode: GainNode,
    { world, drive = false, reverb = 0, pan = 0, airFreq = 14500, faction = null }: RouteGainOpts = {},
    cleanupNodes?: Connection[]
  ): void {
    const ctx = this.ctx!;
    let tail: AudioNode = gainNode;
    if (cleanupNodes) cleanupNodes.push(gainNode);
    const fac = faction ? normalizeFaction(faction, this.localFaction) : null;
    const destination =
      drive && this.driveNode
        ? (fac && this._factionDriveBus.get(fac)) || this.driveNode
        : (fac && this._factionDryBus.get(fac)) || this.sfxGain;
    if (world && this._world && destination && cleanupNodes) {
      cleanupNodes.push(this._world.connect(world, gainNode, destination));
      return;
    }

    if (Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.9, 0.9);
      tail.connect(panner);
      tail = panner;
      if (cleanupNodes) cleanupNodes.push(panner);
    }

    if (destination) tail.connect(this._getDistanceFilterBus(destination, airFreq));
    if (reverb > 0 && this.reverbSend && this._shedLevel < 2) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      tail.connect(send);
      send.connect(this._getDistanceFilterBus(this.reverbSend, airFreq));
      if (cleanupNodes) cleanupNodes.push(send);
    }
  }

  /* ==========================================================================
   * 3-Level Robotic Vocoder Announcer Engine
   * ========================================================================*/

  private _playVoiceChirp(faction: string): number {
    if (!this.ctx || this.ctx.state !== 'running') return 0;
    const ctx = this.ctx;
    const fac = normalizeFaction(faction, this.localFaction);
    const out = this.voiceGain || this.sfxGain;
    if (!out) return 0;
    return this._chirps.play(ctx, out, fac, this.warmNoiseBuffer);
  }

  /** Announcements and field transmissions share a faction bus, including its locale tuning and voice gain. */
  factionVoiceOutput(faction: string, locale: SupportedLocale = this.voiceLocale) {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return undefined;
    const fac = normalizeFaction(faction, this.localFaction);
    const cfg = tuneVocoderForLocale(FACTION_AUDIO_PROFILES[fac].vocoder, locale);
    const tonal = CJK_LOCALES.has(locale);
    let bus = this._vocoderBuses.get(fac);
    if (!bus || bus.tonal !== tonal) {
      bus?.dispose();
      bus = createVocoderBus(ctx, fac, cfg, tonal, (amount) => this._createDriveCurve(amount));
      this._vocoderBuses.set(fac, bus);
      const out = this.voiceGain ?? this.sfxGain;
      if (out) bus.output.connect(out);
    }
    return { context: ctx, bus: bus.input, playbackRate: cfg.playbackRate };
  }

  private _buildRoboticVocoderChain(
    src: AudioBufferSourceNode,
    faction: string,
    _stopAt: number,
    targetOut?: AudioNode | null,
    locale: SupportedLocale = this.voiceLocale,
    speech: AudioNode = src
  ): () => void {
    const output = this.factionVoiceOutput(faction, locale)!;
    src.playbackRate.value = output.playbackRate;
    // Envelopes belong to individual sources. A fade must never silence the next announcement.
    if (targetOut) speech.connect(targetOut);
    (targetOut ?? speech).connect(output.bus);
    return () => {
      speech.disconnect();
      if (src !== speech) src.disconnect();
    };
  }

  private _pruneExpiredAnnouncements(now: number): void {
    for (let i = this._voiceQueue.length - 1; i >= 0; i--) {
      if (now > this._voiceQueue[i].expiresAt) {
        this._voiceQueue.splice(i, 1);
      }
    }
  }

  private _stopActiveVoice(fadeOutSec = 0.06): void {
    if (this._voiceSafetyTimer !== null) {
      clearTimeout(this._voiceSafetyTimer);
      this._voiceSafetyTimer = null;
    }
    const env = this._activeVoiceEnvelope;
    const src = this._activeVoiceSource;
    const cleanup = this._activeVoiceCleanup;
    this._activeVoiceEnvelope = null;
    this._activeVoiceSource = null;
    this._activeVoiceCleanup = null;
    this._activeAnnouncement = null;
    this._voicePlaying = false;

    const fade = Math.max(0, fadeOutSec);
    if (env && this.ctx) {
      const nowT = this.ctx.currentTime || 0;
      try {
        env.gain.cancelScheduledValues?.(nowT);
        env.gain.setValueAtTime?.(env.gain.value ?? 1, nowT);
        env.gain.linearRampToValueAtTime?.(0, nowT + Math.max(0.01, fade));
      } catch {}
    }

    // The vocoder chain and the envelope stay connected until the fade has run, so the
    // ramp above reaches zero before anything is cut. Teardown runs once, from the
    // source's onended or from a local fallback timer, and touches only these nodes.
    let tornDown = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const teardown = (): void => {
      if (tornDown) return;
      tornDown = true;
      this._voiceFades.delete(teardown);
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (src) {
        try {
          src.onended = null;
        } catch {}
      }
      if (cleanup) {
        try {
          cleanup();
        } catch {}
      }
      if (env) {
        try {
          env.disconnect();
        } catch {}
      }
    };

    const deferred = Boolean(src && this.ctx && fade > 0.01);
    if (src) {
      try {
        src.onended = deferred ? teardown : null;
      } catch {}
      try {
        if (deferred) {
          src.stop((this.ctx!.currentTime || 0) + fade);
        } else {
          src.stop();
        }
      } catch {
        try {
          src.stop();
        } catch {}
      }
    }
    if (deferred && !tornDown) {
      this._voiceFades.add(teardown);
      fallbackTimer = setTimeout(teardown, Math.ceil((fade + 0.05) * 1000));
    } else {
      teardown();
    }
  }

  clearAnnouncements({
    stopActive = true,
    fadeOutSec = 0.06,
    resetCooldowns = false,
  }: ClearAnnouncementsOptions = {}): void {
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }
    this._voiceQueue.length = 0;

    if (stopActive) {
      // Only a stopped voice invalidates its completion. A voice left running must
      // still reach finish() so _voicePlaying clears and the queue can drain again.
      this._voiceGeneration++;
      this._stopActiveVoice(fadeOutSec);
      if (!this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
    }

    if (resetCooldowns) {
      this._routineStarts.length = 0;
      this._lastCueReadyAt.clear();
      this._lastCategoryReadyAt.clear();
      this._categoryHistory.clear();
      this._lastCombatAlertAt = -999;
      this._lastCombatAlertRank = 0;
      this._lastTier3CombatAt = -999;
      this._lastVoiceEndedAt = -999;
    }
  }

  /**
   * Record one raw trigger for a fatigue bucket and return the multiplier it earns.
   * Every request counts, refused ones included, so a bucket under steady pressure
   * reaches 2.0x even when its own cooldown keeps most lines from playing. The history
   * clears after 30 s without any trigger, and only the last 60 s are counted.
   * 1 trigger -> 1.0x, 2 -> 1.5x, 3 or more -> 2.0x.
   */
  private _recordCategoryTrigger(cat: VoiceCategory, now: number): number {
    if (!FATIGUE_CATEGORIES.has(cat)) return 1.0;
    let hist = this._categoryHistory.get(cat);
    if (!hist) {
      hist = [];
      this._categoryHistory.set(cat, hist);
    }
    if (hist.length > 0 && now - hist[hist.length - 1] >= 30.0) {
      hist.length = 0;
    }
    while (hist.length > 0 && now - hist[0] > 60.0) {
      hist.shift();
    }
    hist.push(now);
    if (hist.length >= 3) return 2.0;
    if (hist.length === 2) return 1.5;
    return 1.0;
  }

  private _isTier3Combat(item: QueuedAnnouncement): boolean {
    return (
      item.priority >= 3 &&
      (item.category === 'combat_alert' || item.cue === 'yard_critical' || item.cue === 'orbital_warning')
    );
  }

  // A new pickup or drop invalidates an older report still waiting to be read.
  // If the first report has already played, wait for a quiet period after the
  // latest exchange. Settling a core at a base has its own announcement.
  protected _noteCoreExchange(now: number, cue?: string): void {
    const stale = this._voiceQueue.findIndex((item) => item.category === 'relic_transit' && item.cue !== cue);
    if (stale >= 0) this._voiceQueue.splice(stale, 1);
    // A cold download can still be pending after the carrier is gone. Let a
    // line already on the air finish, but never start one with stale news.
    const active = this._activeAnnouncement;
    if (
      active?.category === 'relic_transit' &&
      active.cue !== cue &&
      !this._activeVoiceSource &&
      this._voiceSafetyTimer === null
    ) {
      this._voiceGeneration++;
      this._stopActiveVoice(0);
      this._scheduleDrain(0);
    }
    const ready = this._lastCategoryReadyAt.get('relic_transit');
    if (ready !== undefined && now < ready) {
      this._lastCategoryReadyAt.set('relic_transit', Math.max(ready, now + VOICE_CATEGORY_COOLDOWNS.relic_transit));
    }
  }

  /**
   * Write the cooldown and suppression stamps for a line that is starting to play.
   * Nothing is stamped at enqueue time, so a cue that expires or is evicted while
   * queued leaves no cooldown behind. Queued items still hold their bucket through
   * the admission checks in playAnnouncement().
   */
  private _commitAnnouncementStamps(item: QueuedAnnouncement, now: number): void {
    const cooldown = VOICE_COOLDOWNS[item.cue] ?? 3.0;
    if (isRoutineVoice(item.priority, item.category)) this._routineStarts.push(now);
    this._lastCueReadyAt.set(item.cue, Math.max(this._lastCueReadyAt.get(item.cue) ?? -999, now + cooldown));
    if (item.category) {
      this._lastCategoryReadyAt.set(
        item.category,
        Math.max(this._lastCategoryReadyAt.get(item.category) ?? -999, now + item.catCooldown)
      );
      if (item.category === 'combat_alert') {
        this._lastCombatAlertAt = now;
        this._lastCombatAlertRank = COMBAT_ALERT_RANK[item.cue] ?? 1;
      }
    }
    if (this._isTier3Combat(item)) {
      this._lastTier3CombatAt = now;
    }
  }

  playAnnouncement(cue: string, faction = this.localFaction): boolean {
    if (this._voicesDisabled || !cue || typeof cue !== 'string') return false;
    const normalizedCue = cue.toLowerCase();
    if (this._lifetime.signal.aborted || !VOICE_CUES_SET.has(normalizedCue)) return false;
    const audioAudible = this._effectsAudible();
    // Nothing to hear and nothing to read: refuse. An audible line always gets its card.
    if ((!audioAudible || !this.ctx) && !this.captionsEnabled) return false;

    const fac = normalizeFaction(faction, this.localFaction);
    const now = this._voiceNowSec();
    this._pruneExpiredAnnouncements(now);

    const priority = VOICE_PRIORITY[normalizedCue] ?? 1;
    const cat = VOICE_CATEGORY[normalizedCue] ?? null;
    if (cat === 'relic_transit' || cat === 'relic_milestone') this._noteCoreExchange(now, normalizedCue);

    // Fatigue counts raw triggers, before any refusal below
    const fatigueMult = cat ? this._recordCategoryTrigger(cat, now) : 1.0;
    if (isRoutineVoice(priority, cat)) {
      while (this._routineStarts.length && now - this._routineStarts[0] >= ROUTINE_WINDOW_SEC)
        this._routineStarts.shift();
      // Pending lines reserve a slot, but a line that expires returns it.
      const pending = this._voiceQueue.filter((item) => isRoutineVoice(item.priority, item.category)).length;
      if (this._routineStarts.length + pending >= ROUTINE_LIMIT) return false;
    }

    // Avoid duplicate queued or active identical cue (except Tier 5 signoffs which preempt)
    if (priority < 5) {
      if (this._activeAnnouncement?.cue === normalizedCue) return false;
      if (this._voiceQueue.some((item) => item.cue === normalizedCue)) return false;
    }

    // Per-cue cooldown check (stamped when a line starts playing)
    const cueReadyAt = this._lastCueReadyAt.get(normalizedCue) ?? -999;
    if (now < cueReadyAt) return false;

    // Semantic category bucket + escalation + cross-category suppression.
    // A queued item holds its bucket exactly as a played one does.
    let supersede: QueuedAnnouncement[] = [];
    if (cat) {
      const catReadyAt = this._lastCategoryReadyAt.get(cat) ?? -999;
      const queuedSameCat = this._voiceQueue.filter((q) => q.category === cat);

      if (cat === 'combat_alert') {
        const rank = COMBAT_ALERT_RANK[normalizedCue] ?? 1;
        if (now < catReadyAt && rank <= this._lastCombatAlertRank) return false;
        if (queuedSameCat.some((q) => (COMBAT_ALERT_RANK[q.cue] ?? 1) >= rank)) return false;
        // An escalation replaces the lower-rank alert still waiting in the queue
        supersede = queuedSameCat;
      } else if (now < catReadyAt || queuedSameCat.length > 0) {
        return false;
      }

      if (
        cat === 'recon' &&
        (now - this._lastCombatAlertAt < 20.0 || this._voiceQueue.some((q) => q.category === 'combat_alert'))
      ) {
        return false;
      }
      if (
        cat === 'macro' &&
        (now - this._lastTier3CombatAt < 10.0 || this._voiceQueue.some((q) => this._isTier3Combat(q)))
      ) {
        return false;
      }
    }

    // Queue discipline
    const queueLenAfterSupersede = this._voiceQueue.length - supersede.length;
    if (priority <= 1) {
      // Tier 1: immediate-or-drop (never queues behind active voice or breathing gap)
      if (
        this.fieldVoiceActive ||
        this._voicePlaying ||
        queueLenAfterSupersede > 0 ||
        now - this._lastVoiceEndedAt < 1.2
      ) {
        return false;
      }
    } else if (priority === 2) {
      // Tier 2: queued only if queue is currently empty
      if (queueLenAfterSupersede > 0) return false;
    } else if (priority >= 5) {
      // Tier 5: preempts active voice and flushes queue
      this.clearAnnouncements({ stopActive: true, fadeOutSec: 0.05 });
      supersede = [];
    } else if (priority === 4) {
      // Tier 4: preempts active voice if active is Tier <= 2; cancels pending drain gap
      if (this._voicePlaying && this._activeAnnouncement && this._activeAnnouncement.priority <= 2) {
        this._voiceGeneration++;
        this._stopActiveVoice(0.05);
      }
      if (this._voiceDrainTimer !== null) {
        clearTimeout(this._voiceDrainTimer);
        this._voiceDrainTimer = null;
      }
    }

    if (supersede.length > 0) {
      this._voiceQueue = this._voiceQueue.filter((q) => !supersede.includes(q));
    }

    const ttl = VOICE_TTL[priority] ?? 2.0;
    const item: QueuedAnnouncement = {
      cue: normalizedCue,
      faction: fac,
      priority,
      category: cat,
      catCooldown: cat ? VOICE_CATEGORY_COOLDOWNS[cat] * fatigueMult : 0,
      enqueuedAt: now,
      expiresAt: now + ttl,
    };

    // Priority-insert into bounded queue (max 2 pending items)
    if (this._voiceQueue.length >= 2) {
      let lowestIdx = this._voiceQueue.length - 1;
      for (let i = 0; i < this._voiceQueue.length; i++) {
        if (this._voiceQueue[i].priority < this._voiceQueue[lowestIdx].priority) {
          lowestIdx = i;
        }
      }
      if (item.priority > this._voiceQueue[lowestIdx].priority) {
        this._voiceQueue.splice(lowestIdx, 1);
      } else {
        return false;
      }
    }

    const insertAt = this._voiceQueue.findIndex((q) => item.priority > q.priority);
    if (insertAt >= 0) {
      this._voiceQueue.splice(insertAt, 0, item);
    } else {
      this._voiceQueue.push(item);
    }

    // Start lazy-loading immediately even while queued
    if (this.ctx && audioAudible) {
      void this._loadVoiceBuffer(fac, normalizedCue, this.voiceLocale);
    }
    this._drainVoiceQueue(now);
    return true;
  }

  private _scheduleDrain(delayMs: number): void {
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }
    this._voiceDrainTimer = setTimeout(
      () => {
        this._voiceDrainTimer = null;
        this._drainVoiceQueue();
      },
      Math.max(0, Math.round(delayMs))
    );
  }

  /** `at` lets playAnnouncement drain on the instant it enqueued, so a Tier 1 line (TTL 0) survives. */
  private _drainVoiceQueue(at?: number): void {
    const now = at ?? this._voiceNowSec();
    this._pruneExpiredAnnouncements(now);
    if (this._voicePlaying) return;
    if (this._voiceQueue.length === 0) {
      // The next report can expire or become obsolete during the breathing gap.
      if (this._voiceDuckActive && !this._defeatMixActive) this.setVoiceDucking(false);
      return;
    }

    // Enforce global breathing gap since last finished voice line (1.2s Tier 1-3, 0s Tier 4-5)
    const peek = this._voiceQueue[0];
    if (this.fieldVoiceActive && isRoutineVoice(peek.priority, peek.category)) return;
    if (peek && peek.priority <= 3) {
      const elapsedSinceEnd = now - this._lastVoiceEndedAt;
      if (elapsedSinceEnd < 1.2) {
        this._scheduleDrain((1.2 - elapsedSinceEnd) * 1000);
        return;
      }
    }

    const audioAudible = this._effectsAudible();
    const ctxRunning = Boolean(this.ctx && this.ctx.state === 'running');
    if (ctxRunning) this._resumeWaitSince = null;

    // Audible, but the context is suspended or interrupted (autoplay policy, an iOS call): hold
    // the line for resume instead of spending it as a caption, up to VOICE_RESUME_WAIT_SEC. Tier 1
    // is immediate-or-drop, so it never waits. Nothing is stamped while the line waits.
    if (audioAudible && this.ctx && !ctxRunning && peek.priority > 1) {
      if (this._resumeWaitSince === null) {
        this._resumeWaitSince = now;
        this.resumeContext();
      }
      const waited = now - this._resumeWaitSince;
      if (waited < VOICE_RESUME_WAIT_SEC) {
        this._scheduleDrain((VOICE_RESUME_WAIT_SEC - waited) * 1000 + 5);
        return;
      }
    }

    const canPlayAudio = audioAudible && ctxRunning;

    if (!canPlayAudio && !this.captionsEnabled) {
      // Audible but the context would not resume, with captions off: the line keeps its place
      // until its TTL; a later resume drains it.
      if (this._voiceDuckActive && !this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
      return;
    }

    const next = this._voiceQueue.shift();
    if (!next) return;
    if (this._voiceDrainTimer !== null) {
      clearTimeout(this._voiceDrainTimer);
      this._voiceDrainTimer = null;
    }

    const gen = ++this._voiceGeneration;
    this._voicePlaying = true;
    this._activeAnnouncement = next;
    this._commitAnnouncementStamps(next, now);

    const finish = (): void => {
      if (this._voiceSafetyTimer !== null) {
        clearTimeout(this._voiceSafetyTimer);
        this._voiceSafetyTimer = null;
      }
      if (this._activeAnnouncement !== next || this._voiceGeneration !== gen) return;
      this._activeVoiceSource = null;
      this._activeVoiceEnvelope = null;
      this._activeVoiceCleanup = null;
      this._activeAnnouncement = null;
      this._voicePlaying = false;
      const doneAt = this._voiceNowSec();
      this._lastVoiceEndedAt = doneAt;
      this._pruneExpiredAnnouncements(doneAt);

      const canContinueAudio = this._effectsAudible();
      if (this._voiceQueue.length > 0 && (canContinueAudio || this.captionsEnabled)) {
        if (
          (!this.ctx || this.ctx.state !== 'running' || !canContinueAudio) &&
          this._voiceDuckActive &&
          !this._defeatMixActive
        ) {
          this.setVoiceDucking(false);
        }
        const upcoming = this._voiceQueue[0];
        const gapMs = upcoming.priority >= 5 ? 0 : upcoming.priority === 4 ? 250 : 1200;
        this._scheduleDrain(gapMs);
      } else if (!this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
    };

    // Caption only: muted, volume at zero, no context yet, or resume did not come in time. The
    // caption holds for the clip's own length so lines do not replace each other in a blink.
    const captionOnly = (): void => {
      if (!this.captionsEnabled) {
        finish();
        return;
      }
      const holdSec = this._captionHoldSec(next.faction, next.cue);
      this._emitAnnouncement({
        cue: next.cue,
        faction: next.faction,
        priority: next.priority,
        durationSec: holdSec,
        captions: true,
        audible: false,
      });
      this._voiceSafetyTimer = setTimeout(finish, Math.round(holdSec * 1000));
    };

    if (!canPlayAudio) {
      if (this._voiceDuckActive && !this._defeatMixActive) {
        this.setVoiceDucking(false);
      }
      captionOnly();
      return;
    }

    const activeLocale = this.voiceLocale;
    this._loadVoiceBuffer(next.faction, next.cue, activeLocale)
      .then((buf) => {
        if (this._voiceGeneration !== gen || this._activeAnnouncement !== next) return;
        const stillPlayable = Boolean(this.ctx && this.ctx.state === 'running') && this._effectsAudible();
        if (!stillPlayable) {
          captionOnly();
          return;
        }

        const playStartNow = this._voiceNowSec();
        const cueCooldown = VOICE_COOLDOWNS[next.cue] ?? 3.0;
        this.setVoiceDucking(true);
        const chirpDelay = this._playVoiceChirp(next.faction);

        if (!buf) {
          // Fallback: tactical chirp + synthetic alert tone if voice MP3 unavailable
          this._lastCueReadyAt.set(
            next.cue,
            Math.max(this._lastCueReadyAt.get(next.cue) ?? -999, playStartNow + 0.42 + cueCooldown)
          );
          if (next.category) {
            this._lastCategoryReadyAt.set(
              next.category,
              Math.max(this._lastCategoryReadyAt.get(next.category) ?? -999, playStartNow + 0.42 + next.catCooldown)
            );
          }
          this.playRadarPing(
            next.cue === 'under_attack' || next.cue === 'yard_under_attack' || next.cue === 'yard_critical'
              ? 'attack'
              : 'enemy',
            next.faction
          );
          this._emitAnnouncement({
            cue: next.cue,
            faction: next.faction,
            priority: next.priority,
            durationSec: 1.4,
            captions: this.captionsEnabled,
            audible: true,
          });
          this._voiceSafetyTimer = setTimeout(finish, 420);
          return;
        }

        const cacheKey = `${activeLocale}/${next.faction}/${next.cue}`;
        const variants = this._voiceVariants.get(cacheKey);
        const chosenBuf =
          variants && variants.length > 1 ? variants[this._pickVariant(`voice_${cacheKey}`, variants)] || buf : buf;

        const src = this.ctx!.createBufferSource();
        const { buffer, rest } = this._packed.begin(chosenBuf);
        src.buffer = buffer;
        const speech = this.ctx!.createGain();
        src.connect(speech);
        const baseVocoder = FACTION_AUDIO_PROFILES[next.faction]?.vocoder;
        const rate = baseVocoder ? tuneVocoderForLocale(baseVocoder, activeLocale).playbackRate : 1.0;
        const playDur = chosenBuf.duration / Math.max(0.5, rate);
        const totalDur = chirpDelay + playDur;
        const startAt = this.ctx!.currentTime + chirpDelay;
        const stopAt = startAt + playDur;

        // Extend cue & category cooldown windows to cover actual clip playback duration
        this._lastCueReadyAt.set(
          next.cue,
          Math.max(this._lastCueReadyAt.get(next.cue) ?? -999, playStartNow + totalDur + cueCooldown)
        );
        if (next.category) {
          this._lastCategoryReadyAt.set(
            next.category,
            Math.max(this._lastCategoryReadyAt.get(next.category) ?? -999, playStartNow + totalDur + next.catCooldown)
          );
        }

        const env = this.ctx!.createGain();
        env.gain.value = 1.0;

        const cleanup = this._buildRoboticVocoderChain(src, next.faction, stopAt, env, activeLocale, speech);
        this._activeVoiceSource = src;
        this._activeVoiceEnvelope = env;
        this._activeVoiceCleanup = cleanup;

        // Always emitted: the card, portrait and glitch follow an audible line even with captions
        // off; the flag tells the card to leave the caption text and log out.
        this._emitAnnouncement({
          cue: next.cue,
          faction: next.faction,
          priority: next.priority,
          durationSec: totalDur,
          captions: this.captionsEnabled,
          audible: true,
        });

        let settled = false;
        const onDone = (): void => {
          if (settled) return;
          settled = true;
          try {
            cleanup();
          } catch {}
          try {
            env.disconnect();
          } catch {}
          finish();
        };

        src.onended = onDone;
        src.start(startAt);
        if (rest) this._packed.join(this.ctx!, rest, src, speech, startAt);

        // Safety fallback in case browser skips onended
        this._voiceSafetyTimer = setTimeout(onDone, Math.ceil((totalDur + 0.35) * 1000));
      })
      .catch(() => {
        if (this._voiceGeneration === gen) finish();
      });
  }
}
