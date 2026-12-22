/**
 * Dual-deck campaign score playback controller (#346).
 * Manages local packaged score playback (browser + offline desktop via resolveAssetUrl),
 * role/scene transitions with equal-power and breath-cut crossfades, clean cutscene/briefing skip,
 * smooth voice/chime/PTT ducking, independent music volume, and Fracture-only 3-note chime gating.
 */
import { CAMPAIGN_MIX_DUCKING_CONTRACT, SHARED_ENDING_SCENE_ID, type CampaignCommandId } from './audioTypes.js';
import {
  dbToLinearGain,
  resolveCampaignScoreTrack,
  resolveScoreTrackForRole,
  resolveScoreTrackForScene,
  resolveScoreTransitionRule,
  type CampaignScoreMixRole,
  type CampaignScoreSourceKind,
  type ResolvedScoreTrack,
  type ScoreTransitionRule,
} from './scoreCatalog.js';

export interface CampaignScoreDeck {
  src: string;
  volume: number;
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  loop: boolean;
  preload: string;
  readyState: number;
  play(): Promise<void> | void;
  pause(): void;
  load?(): void;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface ScoreTimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface CampaignScoreControllerOptions {
  readonly musicVolume?: number;
  readonly masterVolume?: number;
  readonly musicMuted?: boolean;
  readonly loopByDefault?: boolean;
  readonly fractureUnlocked?: boolean;
  readonly createDeck?: (deckIndex: 0 | 1) => CampaignScoreDeck;
  readonly timers?: ScoreTimerApi;
}

export interface ScoreDuckOptions {
  readonly factor?: number;
  readonly attackSec?: number;
  readonly releaseSec?: number;
  readonly holdMs?: number;
  readonly immediate?: boolean;
}

export interface ScorePlayOptions {
  readonly sceneId?: string | null;
  readonly alternateIndex?: number;
  readonly fadeSec?: number;
  readonly immediate?: boolean;
  readonly loop?: boolean;
  readonly fractureUnlocked?: boolean;
}

export interface ScoreSkipOptions extends ScorePlayOptions {
  readonly clearDucking?: boolean;
}

export interface ScorePlayResult {
  readonly ok: boolean;
  readonly trackId: string | null;
  readonly url: string | null;
  readonly role: CampaignScoreMixRole | null;
  readonly reason?: 'FRACTURE_GATE_LOCKED' | 'UNKNOWN_TRACK' | 'UNKNOWN_SCENE' | 'DISPOSED' | 'NO_AUDIO_DECK';
  readonly message?: string;
}

export interface CampaignScoreState {
  readonly command: CampaignCommandId | null;
  readonly role: CampaignScoreMixRole | null;
  readonly sceneId: string | null;
  readonly trackId: string | null;
  readonly title: string;
  readonly resolvedUrl: string | null;
  readonly sourceKind: CampaignScoreSourceKind | null;
  readonly playing: boolean;
  readonly crossfading: boolean;
  readonly crossfadeProgress: number;
  readonly fadingOut: boolean;
  readonly musicVolume: number;
  readonly masterVolume: number;
  readonly musicMuted: boolean;
  readonly effectiveMusicGain: number;
  readonly voiceDucking: boolean;
  readonly voiceDuckFactor: number;
  readonly chimeDucking: boolean;
  readonly chimeDuckFactor: number;
  readonly inputDucking: boolean;
  readonly inputDuckFactor: number;
  readonly combinedDuckFactor: number;
  readonly fractureUnlocked: boolean;
  readonly activeDeckIndex: 0 | 1;
  readonly activeDecksPlayingCount: number;
  readonly pendingTimerCount: number;
  readonly disposed: boolean;
}

export interface IndependentBusLevels {
  readonly music: number;
  readonly sfx: number;
  readonly voice: number;
}

interface DeckSlot {
  readonly index: 0 | 1;
  readonly deck: CampaignScoreDeck;
  track: ResolvedScoreTrack | null;
  loadSeq: number;
  mediaSource: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  webAudioRouted: boolean;
  endedHandler: (() => void) | null;
}

interface DuckEnvelope {
  active: boolean;
  current: number;
  target: number;
  tauSec: number;
  timerHandle: unknown;
}

interface ActiveCrossfade {
  active: boolean;
  fromIndex: 0 | 1;
  toIndex: 0 | 1;
  elapsedSec: number;
  durationSec: number;
  curve: ScoreTransitionRule['curve'];
}

interface StopFadeState {
  active: boolean;
  elapsedSec: number;
  durationSec: number;
  startScale: number;
}

const DEFAULT_VOICE_DUCK_FACTOR = 0.53;
const CHIME_DUCK_LINEAR = dbToLinearGain(CAMPAIGN_MIX_DUCKING_CONTRACT.chimeDucksMusicDb);
const DEFAULT_INPUT_DUCK_FACTOR = 0.28;
const DEFAULT_SKIP_FADE_SEC = 0.15;

function clampUnit(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function createDuckEnvelope(): DuckEnvelope {
  return {
    active: false,
    current: 1,
    target: 1,
    tauSec: 0.05,
    timerHandle: null,
  };
}

function createBrowserScoreDeck(): CampaignScoreDeck {
  if (typeof Audio === 'undefined') {
    throw new Error('Global Audio constructor is unavailable; supply createDeck in headless environments.');
  }
  const el = new Audio();
  el.preload = 'auto';
  el.loop = true;
  el.volume = 0;
  return el as unknown as CampaignScoreDeck;
}

const DEFAULT_TIMERS: ScoreTimerApi = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class CampaignScoreController {
  private _musicVolume: number;
  private _masterVolume: number;
  private _musicMuted: boolean;
  private _loopByDefault: boolean;
  private _fractureUnlocked: boolean;
  private _defeatMixActive: boolean;
  private _disposed: boolean;

  private readonly _timers: ScoreTimerApi;
  private readonly _decks: [DeckSlot, DeckSlot];
  private _activeIdx: 0 | 1;
  private _loadSeq: number;

  private _command: CampaignCommandId | null;
  private _role: CampaignScoreMixRole | null;
  private _sceneId: string | null;
  private _currentTrack: ResolvedScoreTrack | null;

  private _crossfade: ActiveCrossfade;
  private _stopFade: StopFadeState;

  private readonly _voiceDuck: DuckEnvelope;
  private readonly _chimeDuck: DuckEnvelope;
  private readonly _inputDuck: DuckEnvelope;

  private _webAudioCtx: AudioContext | null;
  private _webAudioDest: AudioNode | null;
  private _webAudioLowpass: BiquadFilterNode | null;
  private _speechNotchFilter: BiquadFilterNode | null;
  private _webAudioConnected: boolean;

  constructor(options: CampaignScoreControllerOptions = {}) {
    this._musicVolume = clampUnit(options.musicVolume ?? 0.65, 0.65);
    this._masterVolume = clampUnit(options.masterVolume ?? 0.85, 0.85);
    this._musicMuted = Boolean(options.musicMuted);
    this._loopByDefault = options.loopByDefault ?? true;
    this._fractureUnlocked = Boolean(options.fractureUnlocked);
    this._defeatMixActive = false;
    this._disposed = false;

    this._timers = options.timers ?? DEFAULT_TIMERS;
    const makeDeck = options.createDeck ?? createBrowserScoreDeck;
    this._decks = [this._initSlot(0, makeDeck(0)), this._initSlot(1, makeDeck(1))];
    this._activeIdx = 0;
    this._loadSeq = 0;

    this._command = null;
    this._role = null;
    this._sceneId = null;
    this._currentTrack = null;

    this._crossfade = {
      active: false,
      fromIndex: 1,
      toIndex: 0,
      elapsedSec: 0,
      durationSec: 1.5,
      curve: 'equal_power',
    };
    this._stopFade = {
      active: false,
      elapsedSec: 0,
      durationSec: 0,
      startScale: 1,
    };

    this._voiceDuck = createDuckEnvelope();
    this._chimeDuck = createDuckEnvelope();
    this._inputDuck = createDuckEnvelope();

    this._webAudioCtx = null;
    this._webAudioDest = null;
    this._webAudioLowpass = null;
    this._speechNotchFilter = null;
    this._webAudioConnected = false;
  }

  private _initSlot(index: 0 | 1, deck: CampaignScoreDeck): DeckSlot {
    deck.volume = 0;
    deck.preload = 'auto';
    deck.loop = this._loopByDefault;
    const slot: DeckSlot = {
      index,
      deck,
      track: null,
      loadSeq: 0,
      mediaSource: null,
      gainNode: null,
      webAudioRouted: false,
      endedHandler: null,
    };
    const onEnded = (): void => {
      if (this._disposed) return;
      if (slot.index !== this._activeIdx || slot.deck.loop) return;
      slot.deck.volume = 0;
    };
    slot.endedHandler = onEnded;
    deck.addEventListener?.('ended', onEnded);
    return slot;
  }

  /**
   * Optional Web Audio bus attachment (compatible with AudioEngine's MusicEngineDuckTarget).
   * Inserts a 2.35 kHz peaking notch filter when voice ducking is active per docs/battlefield-audio.md.
   */
  attachWebAudio(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    lowpass: BiquadFilterNode | null = null
  ): boolean {
    if (
      this._disposed ||
      !ctx ||
      !destination ||
      typeof ctx.createMediaElementSource !== 'function' ||
      typeof ctx.createGain !== 'function'
    ) {
      return false;
    }
    this._webAudioCtx = ctx;
    this._webAudioDest = destination;
    this._webAudioLowpass = lowpass;

    if (!this._speechNotchFilter && typeof ctx.createBiquadFilter === 'function') {
      const notch = ctx.createBiquadFilter();
      notch.type = 'peaking';
      notch.frequency.value = CAMPAIGN_MIX_DUCKING_CONTRACT.speechDucksMusicNotchHz;
      notch.Q.value = 1.4;
      notch.gain.value = 0;
      notch.connect(destination);
      this._speechNotchFilter = notch;
    }

    const targetNode: AudioNode = this._speechNotchFilter ?? destination;
    let connected = 0;
    for (const slot of this._decks) {
      try {
        if (!slot.mediaSource) {
          slot.mediaSource = ctx.createMediaElementSource(slot.deck as unknown as HTMLMediaElement);
        }
        if (!slot.gainNode) {
          slot.gainNode = ctx.createGain();
          slot.gainNode.gain.value = 0;
          slot.mediaSource.connect(slot.gainNode);
        } else {
          try {
            slot.gainNode.disconnect();
          } catch {}
        }
        slot.gainNode.connect(targetNode);
        slot.webAudioRouted = true;
        connected++;
      } catch {
        slot.webAudioRouted = false;
      }
    }
    this._webAudioConnected = connected > 0;
    this._applyLevels(true);
    this._syncSpeechNotch();
    return this._webAudioConnected;
  }

  setDefeatMixActive(active: boolean): void {
    this._defeatMixActive = Boolean(active);
    if (this._webAudioConnected && this._webAudioLowpass && this._webAudioCtx) {
      const freq = this._defeatMixActive ? 680 : 20000;
      this._webAudioLowpass.frequency.value = freq;
    }
    this._applyLevels(false);
  }

  setFractureUnlocked(unlocked: boolean): void {
    this._fractureUnlocked = Boolean(unlocked);
  }

  setMusicVolume(volume: number): void {
    this._musicVolume = clampUnit(volume, this._musicVolume);
    this._applyLevels(false);
  }

  setMasterVolume(volume: number): void {
    this._masterVolume = clampUnit(volume, this._masterVolume);
    this._applyLevels(false);
  }

  setMusicMuted(muted: boolean): void {
    this._musicMuted = Boolean(muted);
    this._applyLevels(true);
  }

  /**
   * Computes independent music, SFX, and voice effective gains.
   * Demonstrates that musicVolume and musicMuted never affect SFX or voice channels.
   */
  computeIndependentBusLevels(sfxVolume: number, voiceVolume: number): IndependentBusLevels {
    const master = this._masterVolume;
    return {
      music: this._computeBaseMusicGain(),
      sfx: clampUnit(sfxVolume, 1) * master,
      voice: clampUnit(voiceVolume, 1) * master,
    };
  }

  setVoiceDucking(active: boolean, options: ScoreDuckOptions = {}): void {
    this._setDuckEnvelope(this._voiceDuck, active, {
      factor: options.factor ?? DEFAULT_VOICE_DUCK_FACTOR,
      attackSec: options.attackSec ?? 0.04,
      releaseSec: options.releaseSec ?? 0.28,
      holdMs: options.holdMs ?? 0,
      immediate: options.immediate ?? false,
    });
    this._syncSpeechNotch();
  }

  setChimeDucking(active: boolean, options: ScoreDuckOptions = {}): void {
    this._setDuckEnvelope(this._chimeDuck, active, {
      factor: options.factor ?? CHIME_DUCK_LINEAR,
      attackSec: options.attackSec ?? 0.035,
      releaseSec: options.releaseSec ?? 0.35,
      holdMs: options.holdMs ?? 0,
      immediate: options.immediate ?? false,
    });
  }

  setInputDucking(active: boolean, options: ScoreDuckOptions = {}): void {
    this._setDuckEnvelope(this._inputDuck, active, {
      factor: options.factor ?? DEFAULT_INPUT_DUCK_FACTOR,
      attackSec: options.attackSec ?? 0.04,
      releaseSec: options.releaseSec ?? 0.2,
      holdMs: options.holdMs ?? 0,
      immediate: options.immediate ?? false,
    });
  }

  private _clearEnvelopeTimer(env: DuckEnvelope): void {
    if (env.timerHandle !== null) {
      this._timers.clearTimeout(env.timerHandle);
      env.timerHandle = null;
    }
  }

  private _setDuckEnvelope(env: DuckEnvelope, active: boolean, opts: Required<ScoreDuckOptions>): void {
    this._clearEnvelopeTimer(env);
    env.active = Boolean(active);
    const factor = Math.max(0.05, Math.min(1, Number.isFinite(opts.factor) ? opts.factor : 0.53));
    env.target = env.active ? factor : 1;
    env.tauSec = Math.max(0.01, env.active ? opts.attackSec : opts.releaseSec);
    if (opts.immediate) {
      env.current = env.target;
      this._applyLevels(true);
    }
    if (env.active && opts.holdMs > 0) {
      env.timerHandle = this._timers.setTimeout(() => {
        env.timerHandle = null;
        if (this._disposed) return;
        env.active = false;
        env.target = 1;
        env.tauSec = Math.max(0.01, opts.releaseSec);
        this._syncSpeechNotch();
      }, opts.holdMs);
    }
  }

  private _resetAllDucking(): void {
    for (const env of [this._voiceDuck, this._chimeDuck, this._inputDuck]) {
      this._clearEnvelopeTimer(env);
      env.active = false;
      env.target = 1;
      env.current = 1;
    }
    this._syncSpeechNotch();
  }

  private _syncSpeechNotch(): void {
    if (!this._webAudioConnected || !this._speechNotchFilter || !this._webAudioCtx) return;
    const targetDb = this._voiceDuck.active ? -3.0 : 0;
    const now = this._webAudioCtx.currentTime || 0;
    const g = this._speechNotchFilter.gain;
    if (typeof g.setTargetAtTime === 'function') {
      g.cancelScheduledValues?.(now);
      g.setTargetAtTime(targetDb, now, 0.05);
    } else {
      g.value = targetDb;
    }
  }

  private _fail(reason: NonNullable<ScorePlayResult['reason']>, message?: string): ScorePlayResult {
    return { ok: false, trackId: null, url: null, role: null, reason, message };
  }

  private _playResolved(
    track: ResolvedScoreTrack,
    command: CampaignCommandId | null,
    role: CampaignScoreMixRole,
    sceneId: string | null,
    options: ScorePlayOptions
  ): ScorePlayResult {
    const rule = resolveScoreTransitionRule(this._role, role);
    return this._startTrack(track, {
      command,
      role,
      sceneId,
      fadeSec: options.fadeSec ?? rule.crossfadeSec,
      curve: rule.curve,
      immediate: options.immediate ?? false,
      loop: options.loop ?? this._loopByDefault,
    });
  }

  playRole(command: CampaignCommandId, role: CampaignScoreMixRole, options: ScorePlayOptions = {}): ScorePlayResult {
    if (this._disposed) return this._fail('DISPOSED');
    const resolved = resolveScoreTrackForRole(command, role, {
      sceneId: options.sceneId,
      alternateIndex: options.alternateIndex,
      fractureUnlocked: options.fractureUnlocked ?? this._fractureUnlocked,
    });
    if (!resolved.ok) return this._fail(resolved.reason, resolved.message);
    return this._playResolved(resolved.track, command, role, options.sceneId ?? null, options);
  }

  playScene(
    sceneId: string,
    command: CampaignCommandId,
    options: Omit<ScorePlayOptions, 'sceneId'> = {}
  ): ScorePlayResult {
    if (this._disposed) return this._fail('DISPOSED');
    const resolved = resolveScoreTrackForScene(sceneId, command, {
      fractureUnlocked: options.fractureUnlocked ?? (this._fractureUnlocked || sceneId === SHARED_ENDING_SCENE_ID),
    });
    if (!resolved.ok) return this._fail(resolved.reason, resolved.message);
    return this._playResolved(resolved.track, command, resolved.role, sceneId, options);
  }

  playTrack(trackId: string, options: ScorePlayOptions = {}): ScorePlayResult {
    if (this._disposed) return this._fail('DISPOSED');
    const track = resolveCampaignScoreTrack(trackId);
    if (!track) return this._fail('UNKNOWN_TRACK', `Unknown campaign or library score track "${trackId}".`);
    const unlocked = options.fractureUnlocked ?? this._fractureUnlocked;
    const isFractureScene = options.sceneId === SHARED_ENDING_SCENE_ID;
    const blockedByPreFractureScene = Boolean(options.sceneId && options.sceneId !== SHARED_ENDING_SCENE_ID);
    if (
      (track.unlockGate === 'fracture_only' || track.containsCompleteThreeNoteChime) &&
      (!unlocked || blockedByPreFractureScene) &&
      !isFractureScene
    ) {
      return this._fail(
        'FRACTURE_GATE_LOCKED',
        `Score track "${track.id}" carries the Fracture-only three-note resolution and is locked prior to "${SHARED_ENDING_SCENE_ID}".`
      );
    }
    return this._playResolved(track, this._command, track.mixRole, options.sceneId ?? this._sceneId, options);
  }

  /**
   * Skip cleanly out of the current cutscene/opening/briefing/interlude into a new role.
   * Cancels pending ducking timers, halts any orphan deck, and executes a crisp quick-fade or cut.
   */
  skipToRole(command: CampaignCommandId, role: CampaignScoreMixRole, options: ScoreSkipOptions = {}): ScorePlayResult {
    if (options.clearDucking !== false) {
      this._resetAllDucking();
    }
    this._haltInactiveDeck();
    const fadeSec = options.immediate ? 0 : (options.fadeSec ?? DEFAULT_SKIP_FADE_SEC);
    return this.playRole(command, role, {
      ...options,
      fadeSec,
      immediate: fadeSec <= 0,
    });
  }

  /**
   * Skip cleanly out of the current cutscene/opening/briefing into a target campaign scene.
   */
  skipToScene(
    sceneId: string,
    command: CampaignCommandId,
    options: Omit<ScoreSkipOptions, 'sceneId'> = {}
  ): ScorePlayResult {
    if (options.clearDucking !== false) {
      this._resetAllDucking();
    }
    this._haltInactiveDeck();
    const fadeSec = options.immediate ? 0 : (options.fadeSec ?? DEFAULT_SKIP_FADE_SEC);
    return this.playScene(sceneId, command, {
      ...options,
      fadeSec,
      immediate: fadeSec <= 0,
    });
  }

  /** Convenience helper for skipping the Opening Film straight to a command's briefing desk. */
  skipOpeningToBriefing(command: CampaignCommandId, options: ScoreSkipOptions = {}): ScorePlayResult {
    return this.skipToRole(command, 'briefing', {
      ...options,
      sceneId: options.sceneId ?? 'transition-campaign-desk',
    });
  }

  stop(options: { readonly fadeSec?: number } = {}): void {
    const fadeSec = Math.max(0, Number(options.fadeSec) || 0);
    this._crossfade.active = false;
    this._haltInactiveDeck();

    const active = this._decks[this._activeIdx];
    if (fadeSec <= 0 || active.deck.paused) {
      this._stopFade.active = false;
      for (const slot of this._decks) {
        this._silenceAndPauseSlot(slot);
      }
      this._currentTrack = null;
      this._resetAllDucking();
      return;
    }

    this._stopFade = {
      active: true,
      elapsedSec: 0,
      durationSec: fadeSec,
      startScale: 1,
    };
  }

  dispose(): void {
    if (this._disposed) return;
    this.stop({ fadeSec: 0 });
    for (const slot of this._decks) {
      if (slot.endedHandler) {
        slot.deck.removeEventListener?.('ended', slot.endedHandler);
        slot.endedHandler = null;
      }
    }
    this._disposed = true;
  }

  update(rawDtSec: number): void {
    if (this._disposed) return;
    const dt = Math.min(Math.max(Number(rawDtSec) || 0, 0), 0.25);
    if (dt <= 0) return;

    let dirty = false;
    for (const env of [this._voiceDuck, this._chimeDuck, this._inputDuck]) {
      if (Math.abs(env.target - env.current) > 0.0005) {
        const alpha = 1 - Math.exp(-dt / Math.max(0.01, env.tauSec));
        env.current += (env.target - env.current) * alpha;
        if (Math.abs(env.target - env.current) <= 0.002) {
          env.current = env.target;
        }
        dirty = true;
      }
    }

    if (this._crossfade.active) {
      this._crossfade.elapsedSec += dt;
      if (this._crossfade.elapsedSec >= this._crossfade.durationSec) {
        this._crossfade.active = false;
        this._silenceAndPauseSlot(this._decks[this._crossfade.fromIndex]);
      }
      dirty = true;
    }

    if (this._stopFade.active) {
      this._stopFade.elapsedSec += dt;
      if (this._stopFade.elapsedSec >= this._stopFade.durationSec) {
        this._stopFade.active = false;
        for (const slot of this._decks) {
          this._silenceAndPauseSlot(slot);
        }
        this._currentTrack = null;
        this._resetAllDucking();
        return;
      }
      dirty = true;
    }

    if (dirty) {
      this._applyLevels(false);
    }
  }

  getState(): CampaignScoreState {
    const activeSlot = this._decks[this._activeIdx];
    const playingCount = this._decks.filter((s) => !s.deck.paused && !s.deck.ended && Boolean(s.deck.src)).length;
    const pendingTimers = [this._voiceDuck, this._chimeDuck, this._inputDuck].filter(
      (e) => e.timerHandle !== null
    ).length;
    const combinedDuck = Math.min(this._voiceDuck.current, this._chimeDuck.current, this._inputDuck.current);
    const crossfadeProgress = this._crossfade.active
      ? Math.max(0, Math.min(1, this._crossfade.elapsedSec / Math.max(0.001, this._crossfade.durationSec)))
      : 1;

    return {
      command: this._command,
      role: this._role,
      sceneId: this._sceneId,
      trackId: this._currentTrack?.id ?? null,
      title: this._currentTrack?.title ?? '',
      resolvedUrl: this._currentTrack?.url ?? null,
      sourceKind: this._currentTrack?.sourceKind ?? null,
      playing: Boolean(!this._disposed && activeSlot.track && !activeSlot.deck.paused && !activeSlot.deck.ended),
      crossfading: this._crossfade.active,
      crossfadeProgress: Number(crossfadeProgress.toFixed(3)),
      fadingOut: this._stopFade.active,
      musicVolume: this._musicVolume,
      masterVolume: this._masterVolume,
      musicMuted: this._musicMuted,
      effectiveMusicGain: Number(this._computeBaseMusicGain().toFixed(4)),
      voiceDucking: this._voiceDuck.active,
      voiceDuckFactor: Number(this._voiceDuck.current.toFixed(4)),
      chimeDucking: this._chimeDuck.active,
      chimeDuckFactor: Number(this._chimeDuck.current.toFixed(4)),
      inputDucking: this._inputDuck.active,
      inputDuckFactor: Number(this._inputDuck.current.toFixed(4)),
      combinedDuckFactor: Number(combinedDuck.toFixed(4)),
      fractureUnlocked: this._fractureUnlocked,
      activeDeckIndex: this._activeIdx,
      activeDecksPlayingCount: playingCount,
      pendingTimerCount: pendingTimers,
      disposed: this._disposed,
    };
  }

  private _startTrack(
    track: ResolvedScoreTrack,
    params: {
      readonly command: CampaignCommandId | null;
      readonly role: CampaignScoreMixRole;
      readonly sceneId: string | null;
      readonly fadeSec: number;
      readonly curve: ScoreTransitionRule['curve'];
      readonly immediate: boolean;
      readonly loop: boolean;
    }
  ): ScorePlayResult {
    this._stopFade.active = false;
    const fromIdx: 0 | 1 = this._activeIdx;
    const toIdx: 0 | 1 = fromIdx === 0 ? 1 : 0;
    const fromSlot = this._decks[fromIdx];
    const toSlot = this._decks[toIdx];

    // If a previous crossfade was mid-flight, silence the third/outgoing deck immediately so max 2 decks ever overlap.
    if (this._crossfade.active) {
      this._silenceAndPauseSlot(this._decks[this._crossfade.fromIndex]);
      this._crossfade.active = false;
    }

    const fromAudible = Boolean(fromSlot.track && !fromSlot.deck.paused && !fromSlot.deck.ended && fromSlot.deck.src);
    const shouldFade = !params.immediate && params.fadeSec > 0 && fromAudible;

    const seq = ++this._loadSeq;
    toSlot.loadSeq = seq;
    toSlot.track = track;
    try {
      toSlot.deck.pause();
    } catch {}
    toSlot.deck.loop = params.loop;
    toSlot.deck.src = track.url;
    try {
      toSlot.deck.currentTime = 0;
    } catch {}
    try {
      toSlot.deck.load?.();
    } catch {}

    this._activeIdx = toIdx;
    this._command = params.command;
    this._role = params.role;
    this._sceneId = params.sceneId;
    this._currentTrack = track;

    if (!shouldFade) {
      this._silenceAndPauseSlot(fromSlot);
      this._crossfade.active = false;
      this._applyLevels(true);
    } else {
      this._setSlotGain(toSlot, 0, true);
      this._crossfade = {
        active: true,
        fromIndex: fromIdx,
        toIndex: toIdx,
        elapsedSec: 0,
        durationSec: Math.max(0.05, params.fadeSec),
        curve: params.curve,
      };
      this._applyLevels(true);
    }

    this._safePlay(toSlot);
    return {
      ok: true,
      trackId: track.id,
      url: track.url,
      role: params.role,
    };
  }

  private _safePlay(slot: DeckSlot): void {
    try {
      const res = slot.deck.play();
      if (res && typeof res.catch === 'function') {
        res.catch(() => {});
      }
    } catch {
      // Headless or autoplay-blocked environment
    }
  }

  private _haltInactiveDeck(): void {
    const inactiveIdx: 0 | 1 = this._activeIdx === 0 ? 1 : 0;
    this._crossfade.active = false;
    this._silenceAndPauseSlot(this._decks[inactiveIdx]);
  }

  private _silenceAndPauseSlot(slot: DeckSlot): void {
    this._setSlotGain(slot, 0, true);
    try {
      slot.deck.pause();
    } catch {}
    try {
      slot.deck.currentTime = 0;
    } catch {}
    slot.track = null;
  }

  private _computeBaseMusicGain(): number {
    if (this._musicMuted) return 0;
    const duck = Math.min(this._voiceDuck.current, this._chimeDuck.current, this._inputDuck.current);
    const defeatScale = this._defeatMixActive ? 0.5 : 1;
    const stopScale = this._stopFade.active
      ? Math.max(0, 1 - this._stopFade.elapsedSec / Math.max(0.001, this._stopFade.durationSec))
      : 1;
    return clampUnit(this._musicVolume * this._masterVolume * duck * defeatScale * stopScale, 0);
  }

  private _trackGainForSlot(slot: DeckSlot): number {
    if (!slot.track) return 1;
    return Math.min(1, dbToLinearGain(slot.track.playbackGainTrimDb));
  }

  private _applyLevels(immediate: boolean): void {
    const baseGain = this._computeBaseMusicGain();
    if (!this._crossfade.active) {
      const activeSlot = this._decks[this._activeIdx];
      const otherSlot = this._decks[this._activeIdx === 0 ? 1 : 0];
      this._setSlotGain(activeSlot, baseGain * this._trackGainForSlot(activeSlot), immediate);
      this._setSlotGain(otherSlot, 0, true);
      return;
    }

    const t = Math.max(0, Math.min(1, this._crossfade.elapsedSec / Math.max(0.001, this._crossfade.durationSec)));
    let outFactor: number;
    let inFactor: number;
    if (this._crossfade.curve === 'breath_cut') {
      // Drop outgoing sharply over first 40%, leave a crisp breath, open incoming over final 50%
      outFactor = t < 0.4 ? Math.cos((t / 0.4) * Math.PI * 0.5) : 0;
      inFactor = t > 0.5 ? Math.sin(((t - 0.5) / 0.5) * Math.PI * 0.5) : 0;
    } else {
      outFactor = Math.cos(t * Math.PI * 0.5);
      inFactor = Math.sin(t * Math.PI * 0.5);
    }

    const fromSlot = this._decks[this._crossfade.fromIndex];
    const toSlot = this._decks[this._crossfade.toIndex];
    this._setSlotGain(fromSlot, baseGain * this._trackGainForSlot(fromSlot) * outFactor, true);
    this._setSlotGain(toSlot, baseGain * this._trackGainForSlot(toSlot) * inFactor, true);
  }

  private _setSlotGain(slot: DeckSlot, level: number, immediate: boolean): void {
    const clamped = clampUnit(level, 0);
    if (slot.webAudioRouted && slot.gainNode && this._webAudioCtx) {
      slot.deck.volume = 1;
      const now = this._webAudioCtx.currentTime || 0;
      const param = slot.gainNode.gain;
      param.cancelScheduledValues?.(now);
      if (!immediate && typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(clamped, now, 0.03);
      } else {
        param.value = clamped;
      }
      return;
    }
    slot.deck.volume = clamped;
  }
}
