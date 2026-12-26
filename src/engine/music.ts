import {
  SOUNDTRACK_CATALOG,
  TRACK_MAP,
  getTrackDisplayTitle,
  getTrackDisplayTag,
  listAmbientSoundtrackTracks,
  AMBIENT_TRACK_COUNT,
  SOLARPUNK_AMBIENT_TRACK_COUNT,
  RECENT_STORAGE_KEY,
  THEME_MUSIC_PACKS,
  DISCOVERY_STINGERS,
  resolveDiscoveryStinger,
  resolveIntroStinger,
} from './musicCatalog.js';
export {
  SOUNDTRACK_CATALOG,
  TRACK_MAP,
  toMusicTagKey,
  getTrackDisplayTitle,
  getTrackDisplayTag,
  getTrackDisplayMood,
  listAmbientSoundtrackTracks,
  THEME_MUSIC_PACKS,
  DISCOVERY_STINGERS,
  resolveDiscoveryStinger,
  MAP_INTRO_STINGERS,
  getStingerDisplayLabel,
  OPERATION_INTRO_CUES,
  resolveIntroStinger,
} from './musicCatalog.js';
/**
 * Adaptive Dual-Deck Music Engine for MALFUTURE.
 * Handles menu faction previews, ambient base-building rotation, combat escalation
 * with hysteresis, smooth dual-<audio> crossfades, and graceful missing-track fallback.
 */
import { getLocale, t } from '../i18n/format.js';
import { resolveAssetUrl } from './assetUrl.js';
import { AUDIBLE_LEVEL, audioRetryDelayMs, probeAudioFile } from './audioLoading.js';
export type MusicMode = 'menu' | 'ambient' | 'battle' | 'cataclysm';
export type MusicPoolMode = MusicMode | 'beatless';

export interface MusicTrack {
  id: string;
  title: string;
  url: string;
  bpm: number;
  mood: 'ambient' | 'battle' | 'cataclysm' | string;
  beatless?: boolean;
  tag: string;
  themeScope?: 'solarpunk';
  available: boolean;
}

export interface MusicMapSlot {
  ambient: string;
  beatless: string;
  battle: string;
  cataclysm?: readonly string[];
  exclusivePool?: boolean;
}

export interface MusicCatalog {
  tracks: Record<string, MusicTrack>;
  maps: Record<string, MusicMapSlot>;
  factions: Record<string, MusicMapSlot>;
}

export interface MusicCatalogEntry {
  id: string;
  title: string;
  mood: string;
  beatless: boolean;
  bpm: number;
  tag: string;
}

export interface MusicEngineOptions {
  volume?: number;
  masterVolume?: number;
  crossfadeSec?: number;
  battleExitCrossfadeSec?: number;
}

export interface VoiceDuckOptions {
  factor?: number;
  attackSec?: number;
  releaseSec?: number;
  holdMs?: number;
  immediate?: boolean;
}

export interface MusicContextOptions {
  mode?: MusicMode;
  mapId?: string;
  mapSeed?: string | number;
  factionId?: string;
  themeMusic?: string;
  immediate?: boolean;
  /** The match has ended: settle on the mode given and drop combat heat, whatever mode came before. */
  matchOver?: boolean;
}

export interface DiscoveryStingerSpec {
  id: string;
  title: string;
  url: string;
  kitIds: readonly string[];
}

export interface MapIntroStingerSpec {
  id: string;
  mapId: string;
  title: string;
  url: string;
  bpm: number;
  key: string;
  ambientTrack: string;
}

export interface PlayTrackOptions {
  manual?: boolean;
  immediate?: boolean;
}

export interface MusicEngineState {
  unlocked: boolean;
  muted: boolean;
  pauseMuted: boolean;
  effectivelyMuted: boolean;
  volume: number;
  masterVolume: number;
  mode: MusicMode;
  manualMode: boolean;
  trackMood: string;
  totalTracks: number;
  mapId: string;
  factionId: string;
  trackId: string;
  title: string;
  bpm: number;
  tag: string;
  combatHeat: number;
  playing: boolean;
  readyState: number;
  crossfading: boolean;
  voiceDucking: boolean;
  voiceDuckFactor: number;
  inputDucking: boolean;
  inputDuckFactor: number;
}

interface MusicDeckAudio extends HTMLAudioElement {
  _loadSeq: number;
  _ready: boolean;
  _expectedTrackId: string | null;
  _mediaSource?: MediaElementAudioSourceNode | null;
  _gainNode?: GainNode | null;
  /** True once this deck's gain node feeds the shared music bus. */
  _webAudioRouted?: boolean;
}

interface CrossfadeState {
  active: boolean;
  elapsed: number;
  duration: number;
  fromIdx: number;
  toIdx: number;
}

const MAX_RECENT_PER_MOOD = 6;
/** Fresh loads of one track the server does have, before the music moves on to another. */
const MAX_TRACK_RELOADS = 2;
/** Music that should be playing but has not moved or loaded anything for this long is started again. */
const STUCK_SEC = 20;
/** After four tracks in a row have failed, how long until the music tries once more. */
const GIVEN_UP_SEC = 300;
let _memoryRecentTracks: string[] = [];

/** Changes whenever a deck plays or loads something. */
function trackProgress(deck: HTMLAudioElement): number {
  const { buffered } = deck;
  return (deck.currentTime || 0) + (buffered?.length ? buffered.end(buffered.length - 1) : 0);
}

export class MusicEngine {
  private readonly _lifetime = new AbortController();
  volume: number;
  masterVolume: number;
  crossfadeSec: number;
  battleExitCrossfadeSec: number;
  /** The player's own mute. With it on, or a volume at zero, no track or stinger loads. */
  muted: boolean;
  /** Silent because other music has the floor (a campaign, the pentad opening); tracks still load and run on. */
  suppressed: boolean;
  pauseMuted: boolean;
  unlocked: boolean;
  mode: MusicMode;
  manualMode: boolean;
  mapId: string;
  mapSeed: string;
  factionId: string;
  themeMusic: string;
  combatHeat: number;
  sustainedCombatSec: number;
  calmSec: number;
  private _discoveredStingers: Set<string>;
  /** False until the first discovery check of a match has recorded what the fog already shows. */
  private _discoverySeeded: boolean;
  private _stingerEl: HTMLAudioElement | null;
  private _introStingerEl: HTMLAudioElement | null;
  private _introStingerSpecId: string | null;
  private _introStingerFadeTimer: ReturnType<typeof setInterval> | null;
  private _shuffleBag: string[];
  private _allTracksBag: string[];
  private _allTracksIndex: number;
  private _poolIndex: number;
  private _currentTrackId: string;
  _pendingStart: boolean;
  private _loadSeq: number;
  /** True when the current track was not loaded because nobody could hear it. */
  private _loadDeferred: boolean;
  private _resumeOnWake: boolean;
  private _consecutiveErrors: number;
  private _connectionFailures: number;
  private _trackReloads: number;
  private _errorRetryTimer: ReturnType<typeof setTimeout> | null;
  private _retryTrack: (() => void) | null;
  private _stuckSec: number;
  private _progress: number;
  private _decks: [MusicDeckAudio, MusicDeckAudio];
  private _activeIdx: number;
  private _fade: CrossfadeState;
  private _voiceDuckActive: boolean;
  private _voiceDuckTarget: number;
  private _voiceDuckCurrent: number;
  private _voiceDuckTauSec: number;
  private _voiceDuckTimer: ReturnType<typeof setTimeout> | null;
  private _inputDuckActive: boolean;
  private _inputDuckTarget: number;
  private _inputDuckCurrent: number;
  private _inputDuckTauSec: number;
  private _webAudioCtx: AudioContext | null;
  private _webAudioDest: AudioNode | null;
  private _webAudioLowpass: BiquadFilterNode | null;
  private _webAudioConnected: boolean;
  private _defeatMixActive: boolean;
  private _cachedState: MusicEngineState | null;
  private _cachedStateKey: string;

  constructor({
    volume = 0.5,
    masterVolume = 0.85,
    crossfadeSec = 2.0,
    battleExitCrossfadeSec = 1.0,
  }: MusicEngineOptions = {}) {
    this.volume = volume;
    this.masterVolume = masterVolume;
    this.crossfadeSec = crossfadeSec;
    this.battleExitCrossfadeSec = battleExitCrossfadeSec;
    this.muted = false;
    this.suppressed = false;
    this.pauseMuted = false;
    this.unlocked = false;

    this.mode = 'menu'; // 'menu' | 'ambient' | 'battle' | 'cataclysm'
    this.manualMode = false;
    this.mapId = 'rustbasin';
    this.mapSeed = '';
    this.factionId = 'ironbloom';
    this.themeMusic = '';

    this.combatHeat = 0;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
    this._discoveredStingers = new Set();
    this._discoverySeeded = false;
    this._stingerEl = null;
    this._introStingerEl = null;
    this._introStingerSpecId = null;
    this._introStingerFadeTimer = null;

    this._shuffleBag = [];
    this._allTracksBag = [];
    this._allTracksIndex = 0;
    this._poolIndex = 0;
    this._currentTrackId = '';
    this._resetShuffleBag(this.mode);
    this._currentTrackId = this._shuffleBag[0] || 'rustbasin-drift';
    if (this._currentTrackId) {
      this._recordRecentTrack(this._currentTrackId);
    }
    this._pendingStart = true;

    this._loadSeq = 0;
    this._loadDeferred = false;
    this._resumeOnWake = false;
    this._consecutiveErrors = 0;
    this._connectionFailures = 0;
    this._trackReloads = 0;
    this._errorRetryTimer = null;
    this._retryTrack = null;
    this._stuckSec = 0;
    this._progress = 0;

    this._decks = [this._createDeck(0), this._createDeck(1)];
    this._activeIdx = 0;
    this._cachedState = null;
    this._cachedStateKey = '';
    this._fade = {
      active: false,
      elapsed: 0,
      duration: crossfadeSec,
      fromIdx: 1,
      toIdx: 0,
    };

    // Automatic voice ducking envelope (~-5 dB when faction voices speak)
    this._voiceDuckActive = false;
    this._voiceDuckTarget = 1.0;
    this._voiceDuckCurrent = 1.0;
    this._voiceDuckTauSec = 0.04;
    this._voiceDuckTimer = null;

    // Push-to-talk microphone input ducking envelope
    this._inputDuckActive = false;
    this._inputDuckTarget = 1.0;
    this._inputDuckCurrent = 1.0;
    this._inputDuckTauSec = 0.04;
    this._webAudioCtx = null;
    this._webAudioDest = null;
    this._webAudioLowpass = null;
    this._webAudioConnected = false;
    this._defeatMixActive = false;
  }

  /** The shared AudioContext belongs to AudioEngine. Release only our streams and deck nodes. */
  dispose(): void {
    if (this._lifetime.signal.aborted) return;
    this._lifetime.abort();
    this._loadSeq++;
    this.unlocked = false;
    this._pendingStart = false;
    this._clearVoiceDuckTimer();
    this._clearIntroStingerFade();
    this._clearErrorRetryTimer();
    for (const deck of this._decks) {
      deck._mediaSource?.disconnect();
      deck._gainNode?.disconnect();
      deck._mediaSource = deck._gainNode = null;
      deck._webAudioRouted = false;
    }
    for (const el of [...this._decks, this._stingerEl, this._introStingerEl]) {
      if (!el) continue;
      el.pause();
      el.removeAttribute?.('src');
      el.load?.();
    }
    this._stingerEl = this._introStingerEl = null;
    this._webAudioDest = this._webAudioLowpass = null;
    this._webAudioCtx = null;
    this._webAudioConnected = false;
  }

  attachWebAudio(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    lowpass: BiquadFilterNode | null = null
  ): boolean {
    if (
      this._lifetime.signal.aborted ||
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
    let connectedCount = 0;
    for (const deck of this._decks) {
      if (!deck) continue;
      try {
        if (!deck._mediaSource) {
          deck._mediaSource = ctx.createMediaElementSource(deck);
        }
        if (!deck._gainNode) {
          deck._gainNode = ctx.createGain();
          deck._gainNode.gain.value = 0;
          deck._mediaSource.connect(deck._gainNode);
        } else {
          try {
            deck._gainNode.disconnect();
          } catch {}
        }
        deck._gainNode.connect(destination);
        deck._webAudioRouted = true;
        connectedCount++;
      } catch {
        // This deck stays on its element volume. A deck routed before it keeps its gain node:
        // its element now plays only through the graph, so dropping the route would silence it.
        deck._webAudioRouted = false;
      }
    }
    this._webAudioConnected = connectedCount > 0;
    this._applyDeckVolumes();
    if (connectedCount > 0) this._syncMusicFilter();
    return connectedCount > 0;
  }

  setDefeatMixActive(active: boolean): void {
    this._defeatMixActive = Boolean(active);
    if (!this._defeatMixActive) {
      this._syncMusicFilter();
    }
  }

  private _syncMusicFilter(): void {
    if (!this._webAudioConnected || !this._webAudioLowpass || !this._webAudioCtx) return;
    if (this._defeatMixActive) return;
    const now = this._webAudioCtx.currentTime || 0;
    const isPauseMuffled = this.pauseMuted && this.mode !== 'menu' && !this.muted && !this.suppressed;
    const targetFreq = isPauseMuffled ? 520 : 20000;
    const tau = isPauseMuffled ? 0.08 : 0.14;
    this._webAudioLowpass.frequency.cancelScheduledValues?.(now);
    if (typeof this._webAudioLowpass.frequency.setTargetAtTime === 'function') {
      this._webAudioLowpass.frequency.setTargetAtTime(targetFreq, now, tau);
    } else {
      this._webAudioLowpass.frequency.value = targetFreq;
    }
  }

  private _computeTargetMusicVolume(): number {
    const duck = Math.min(this._voiceDuckCurrent ?? 1.0, this._inputDuckCurrent ?? 1.0);
    if (this._webAudioConnected) {
      if (this.muted || this.suppressed) return 0;
      const pauseFactor = this.pauseMuted && this.mode !== 'menu' ? 0.22 : 1.0;
      return this.volume * this.masterVolume * duck * pauseFactor;
    }
    return this.isEffectivelyMuted() ? 0 : this.volume * this.masterVolume * duck;
  }

  private _setDeckLevel(deck: MusicDeckAudio | undefined, level: number, immediate = false): void {
    if (!deck) return;
    const clamped = Math.max(0, Math.min(1, level));
    if (deck._webAudioRouted && deck._gainNode && this._webAudioCtx) {
      deck.volume = 1;
      const now = this._webAudioCtx.currentTime || 0;
      const g = deck._gainNode.gain;
      g.cancelScheduledValues?.(now);
      if (!immediate && typeof g.setTargetAtTime === 'function') {
        g.setTargetAtTime(clamped, now, 0.035);
      } else {
        g.value = clamped;
      }
    } else if (this._webAudioConnected && this.isEffectivelyMuted()) {
      // A deck left off the graph has no pause filter, so it mutes where routed decks muffle.
      deck.volume = 0;
    } else {
      deck.volume = clamped;
    }
  }

  private _clearVoiceDuckTimer(): void {
    if (this._voiceDuckTimer !== null) {
      clearTimeout(this._voiceDuckTimer);
      this._voiceDuckTimer = null;
    }
  }

  /**
   * Smoothly duck music during faction voice transmissions and restore afterward.
   */
  setVoiceDucking(
    active: boolean,
    { factor = 0.56, attackSec = 0.04, releaseSec = 0.25, holdMs = 0, immediate = false }: VoiceDuckOptions = {}
  ): void {
    if (this._lifetime.signal.aborted) return;
    this._clearVoiceDuckTimer();
    const isActive = Boolean(active);
    this._voiceDuckActive = isActive;
    const clampedFactor = Math.max(0.1, Math.min(1, Number.isFinite(factor) ? factor : 0.56));
    this._voiceDuckTarget = isActive ? clampedFactor : 1.0;
    this._voiceDuckTauSec = Math.max(0.01, isActive ? attackSec : releaseSec);
    if (immediate) {
      this._voiceDuckCurrent = this._voiceDuckTarget;
      this._applyDeckVolumes();
    }
    if (isActive && holdMs > 0) {
      this._voiceDuckTimer = setTimeout(() => {
        this._voiceDuckTimer = null;
        this.setVoiceDucking(false, { releaseSec });
      }, holdMs);
    }
  }

  /**
   * Smoothly duck music while the player holds the push-to-talk voice command mic.
   */
  setInputDucking(
    active: boolean,
    { factor = 0.28, attackSec = 0.04, releaseSec = 0.2, immediate = false }: VoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    this._inputDuckActive = isActive;
    const clampedFactor = Math.max(0.05, Math.min(1, Number.isFinite(factor) ? factor : 0.28));
    this._inputDuckTarget = isActive ? clampedFactor : 1.0;
    this._inputDuckTauSec = Math.max(0.01, isActive ? attackSec : releaseSec);
    if (immediate) {
      this._inputDuckCurrent = this._inputDuckTarget;
      this._applyDeckVolumes();
    }
  }

  private _clearErrorRetryTimer(): void {
    if (this._errorRetryTimer !== null) {
      clearTimeout(this._errorRetryTimer);
      this._errorRetryTimer = null;
    }
    this._retryTrack = null;
  }

  private _createDeck(idx: number): MusicDeckAudio {
    const audio = new Audio() as MusicDeckAudio;
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio._loadSeq = 0;
    audio._ready = false;
    audio._expectedTrackId = null;

    const markReady = (): void => {
      if (
        audio._loadSeq === this._loadSeq &&
        audio.dataset?.trackId &&
        audio.dataset.trackId === audio._expectedTrackId
      ) {
        audio._ready = true;
        this._consecutiveErrors = 0;
        this._connectionFailures = 0;
      }
    };

    const options = { signal: this._lifetime.signal };
    audio.addEventListener('loadedmetadata', markReady, options);
    audio.addEventListener('canplay', markReady, options);

    audio.addEventListener(
      'ended',
      () => {
        if (
          this._activeIdx === idx &&
          !this._fade.active &&
          audio._ready &&
          audio._loadSeq === this._loadSeq &&
          audio.dataset?.trackId === this._currentTrackId &&
          audio.currentTime > 1.0
        ) {
          this._advanceTrack(false);
        }
      },
      options
    );

    audio.addEventListener(
      'error',
      () => {
        const errCode = audio.error?.code;
        if (audio._loadSeq !== this._loadSeq || this._activeIdx !== idx || !audio.src || errCode === 1) {
          return;
        }

        this._recoverTrack(audio, errCode);
      },
      options
    );

    return audio;
  }

  /**
   * A track failed. If the server cannot be reached, keep asking, further and further apart, and pick
   * the track up where it stopped. If the file is missing or does not decode, move on to another track.
   */
  private _recoverTrack(deck: MusicDeckAudio, errCode: number | undefined): void {
    this._clearErrorRetryTimer();
    const seq = this._loadSeq;
    const trackId = deck._expectedTrackId ?? '';
    const stoppedAt = deck.currentTime || 0;
    const progress = trackProgress(deck);
    const retry = async (): Promise<void> => {
      this._clearErrorRetryTimer();
      if (this._loadSeq !== seq || trackId !== this._currentTrackId) return;
      if (!this._isWanted()) {
        this._deferLoad();
        return;
      }
      const file =
        errCode === 3 ? 'broken' : await probeAudioFile(resolveAssetUrl(TRACK_MAP[trackId].url), this._lifetime.signal);
      if (this._loadSeq !== seq) return;
      // A deck that was only stuck, not broken, may have moved on by itself.
      if (!deck.error && trackProgress(deck) !== progress) return;
      if (file === 'unreachable') {
        this._connectionFailures++;
        this._recoverTrack(deck, errCode);
        return;
      }
      if (file === 'found' && this._trackReloads < MAX_TRACK_RELOADS) {
        this._trackReloads++;
        this._loadDeck(deck, trackId, stoppedAt);
        if (this.unlocked) this._safePlay(deck);
        return;
      }
      if (file === 'missing') TRACK_MAP[trackId].available = false;
      this._consecutiveErrors++;
      if (this._consecutiveErrors <= 3) this._ensureValidTrack(false);
    };
    this._retryTrack = () => void retry();
    this._errorRetryTimer = setTimeout(this._retryTrack, audioRetryDelayMs(this._connectionFailures));
  }

  /** The browser says the connection is back: retry a failed track now. */
  retryLoads(): void {
    if (!this._retryTrack) return;
    this._connectionFailures = 0;
    this._retryTrack();
  }

  private _fisherYatesShuffle<T>(items: readonly T[]): T[] {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  private _trimRecentByMood(list: readonly string[]): string[] {
    const counts = { ambient: 0, battle: 0, cataclysm: 0 };
    const keptRev: string[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const id = list[i];
      const track = TRACK_MAP[id];
      if (!track) continue;
      const mood = track.mood === 'cataclysm' ? 'cataclysm' : track.mood === 'battle' ? 'battle' : 'ambient';
      if (counts[mood] < MAX_RECENT_PER_MOOD) {
        counts[mood]++;
        keptRev.push(id);
      }
    }
    return keptRev.reverse();
  }

  private _loadRecentTracks(): string[] {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(RECENT_STORAGE_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter((id): id is string => typeof id === 'string' && Boolean(TRACK_MAP[id]));
            return this._trimRecentByMood(valid);
          }
        }
        return [];
      }
    } catch {
      // Ignore storage read errors (private browsing / sandboxed iframes)
    }
    return this._trimRecentByMood(_memoryRecentTracks);
  }

  private _recordRecentTrack(trackId: string): void {
    if (!trackId || !TRACK_MAP[trackId]) return;
    const recent = this._loadRecentTracks().filter((id) => id !== trackId);
    recent.push(trackId);
    const trimmed = this._trimRecentByMood(recent);
    _memoryRecentTracks = trimmed.slice();
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(trimmed));
      }
    } catch {
      // Ignore storage write errors (quota / private browsing)
    }
  }

  private _getExclusiveSlot(mode: MusicPoolMode = this.mode): MusicMapSlot | undefined {
    if (mode === 'menu') return undefined;
    const mapSlot = SOUNDTRACK_CATALOG.maps[this.mapId];
    if (mapSlot?.exclusivePool) return mapSlot;
    const themeSlot = this.themeMusic ? THEME_MUSIC_PACKS[this.themeMusic] : undefined;
    if (themeSlot?.exclusivePool) return themeSlot;
    return undefined;
  }

  private _pickAvailableUnique(ids: readonly (string | undefined)[]): string[] {
    const out: string[] = [];
    for (const id of ids) {
      if (!id || out.includes(id)) continue;
      const track = TRACK_MAP[id];
      if (track && track.available !== false) {
        out.push(id);
      }
    }
    return out;
  }

  /**
   * Shuffle `ids` so tracks not heard lately come first in random order, then recently heard ones from
   * the least to the most recent, with the current track last. A change of song never repeats the
   * song just heard while another is available.
   */
  private _shuffleFreshFirst(ids: readonly string[]): string[] {
    const recent = this._loadRecentTracks();
    const recentRank = new Map<string, number>();
    recent.forEach((id, i) => recentRank.set(id, i));
    if (this._currentTrackId) recentRank.set(this._currentTrackId, recent.length);
    const fresh = ids.filter((id) => !recentRank.has(id));
    const heard = ids.filter((id) => recentRank.has(id));
    heard.sort((a, b) => (recentRank.get(a) ?? 0) - (recentRank.get(b) ?? 0));
    return [...this._fisherYatesShuffle(fresh), ...heard];
  }

  /**
   * The play order for a mode. The map's and theme pack's own tracks lead only when `preferMapSlots` is
   * set, at the start of a match; every later change of song (into battle, cataclysm or back to calm,
   * or a finished bag) shuffles the whole mood. Maps with `exclusivePool` shuffle strictly among their
   * own songs and ignore the rest of the catalog.
   */
  private _resolvePool(mode: MusicPoolMode = this.mode, preferMapSlots = false): string[] {
    const mapSlot = mode !== 'menu' && preferMapSlots ? SOUNDTRACK_CATALOG.maps[this.mapId] : undefined;
    const factionSlot = mode === 'menu' && this.factionId ? SOUNDTRACK_CATALOG.factions[this.factionId] : undefined;
    const exclusiveSlot = this._getExclusiveSlot(mode);

    // Strictly isolated theme pool (e.g., Helios Commons Solarpunk): shuffle only this map's songs, ignore all others.
    if (exclusiveSlot) {
      if (mode === 'cataclysm') {
        const cat = this._shuffleFreshFirst(this._pickAvailableUnique(exclusiveSlot.cataclysm ?? []));
        const battle = this._pickAvailableUnique([exclusiveSlot.battle]).filter((id) => !cat.includes(id));
        return [...cat, ...battle];
      }
      if (mode === 'battle') {
        const battle = this._pickAvailableUnique([exclusiveSlot.battle]);
        const cat = this._pickAvailableUnique(exclusiveSlot.cataclysm ?? []).filter((id) => !battle.includes(id));
        if (preferMapSlots) {
          return [...battle, ...this._shuffleFreshFirst(cat)];
        }
        return this._shuffleFreshFirst([...battle, ...cat]);
      }
      if (mode === 'beatless') {
        return this._pickAvailableUnique([exclusiveSlot.beatless]);
      }
      const calm = this._pickAvailableUnique([exclusiveSlot.ambient, exclusiveSlot.beatless]);
      return preferMapSlots ? calm : this._shuffleFreshFirst(calm);
    }

    // Standard (non-exclusive) pool: filter out all theme-scoped tracks so Solarpunk never leaks into cyberpunk maps or menu.
    if (mode === 'cataclysm') {
      const avail = Object.values(TRACK_MAP).filter((t) => t && t.available !== false && !t.themeScope);
      const cat = avail.filter((t) => t.mood === 'cataclysm').map((t) => t.id);
      if (cat.length > 0) {
        return this._shuffleFreshFirst(cat);
      }
      const battle = avail.filter((t) => t.mood === 'battle').map((t) => t.id);
      return this._shuffleFreshFirst(battle);
    }

    const allAvail = Object.values(TRACK_MAP).filter((t) => t && t.available !== false && !t.themeScope);
    let moodAvail: MusicTrack[];
    if (mode === 'battle') {
      moodAvail = allAvail.filter((t) => t.mood === 'battle' || t.mood === 'cataclysm');
    } else if (mode === 'beatless') {
      moodAvail = allAvail.filter((t) => t.mood === 'ambient' && Boolean(t.beatless));
    } else {
      moodAvail = allAvail.filter((t) => t.mood === 'ambient');
    }

    const eligibleIds = (moodAvail.length > 0 ? moodAvail : allAvail).map((t) => t.id);
    const eligibleSet = new Set(eligibleIds);

    const preferredIds: string[] = [];
    if (mapSlot) {
      const candidates =
        mode === 'battle'
          ? [mapSlot.battle]
          : mode === 'beatless'
            ? [mapSlot.beatless]
            : [mapSlot.ambient, mapSlot.beatless];
      for (const id of candidates) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }
    if (factionSlot) {
      for (const id of [factionSlot.ambient, factionSlot.beatless]) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }
    // The map's own slots lead (#35); its theme pack's tracks follow in the same pool, and lead on a
    // procedural map, which has no slots of its own (#92).
    const themeSlot =
      mode !== 'menu' && preferMapSlots && this.themeMusic ? THEME_MUSIC_PACKS[this.themeMusic] : undefined;
    if (themeSlot) {
      const themeCandidates =
        mode === 'battle'
          ? [themeSlot.battle]
          : mode === 'beatless'
            ? [themeSlot.beatless]
            : [themeSlot.ambient, themeSlot.beatless];
      for (const id of themeCandidates) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }

    const preferredSet = new Set(preferredIds);
    const restIds = eligibleIds.filter((id) => !preferredSet.has(id));

    return [...preferredIds, ...this._shuffleFreshFirst(restIds)];
  }

  private _resolveAllTracksPool(): string[] {
    const exclusiveSlot = this._getExclusiveSlot(this.mode);
    if (exclusiveSlot) {
      const calm = this._pickAvailableUnique([exclusiveSlot.ambient, exclusiveSlot.beatless]).filter(
        (id) => TRACK_MAP[id]?.mood === 'ambient'
      );
      return this._shuffleFreshFirst(calm);
    }
    // Only calm/ambient non-scoped tracks belong in the standard jukebox shuffle list; battle/cataclysm tracks play strictly in combat
    const calmAvail = Object.values(TRACK_MAP).filter(
      (t) => t && t.available !== false && !t.themeScope && t.mood === 'ambient'
    );
    return this._shuffleFreshFirst(calmAvail.map((t) => t.id));
  }

  getCatalog(): MusicCatalogEntry[] {
    // Expose only calm/ambient tracks matching the active map's theme scope; battle music plays strictly in battle
    return listAmbientSoundtrackTracks(true, this._getExclusiveSlot(this.mode) ? 'solarpunk' : null);
  }

  private _resetAllTracksBag(): string[] {
    this._allTracksBag = this._resolveAllTracksPool();
    this._allTracksIndex = 0;
    return this._allTracksBag;
  }

  private _resetShuffleBag(mode: MusicMode = this.mode, preferMapSlots = false): string[] {
    this._shuffleBag = this._resolvePool(mode, preferMapSlots);
    this._poolIndex = 0;
    return this._shuffleBag;
  }

  tryAutoplay(onStateChange: ((state: MusicEngineState) => void) | null = null): Promise<boolean> {
    if (!this._currentTrackId) {
      const bag = this._resetShuffleBag(this.mode);
      if (bag.length > 0) this._currentTrackId = bag[0];
    }
    const track = TRACK_MAP[this._currentTrackId];
    if (!track || track.available === false) return Promise.resolve(false);

    const deck = this._decks[this._activeIdx];
    if (!deck) return Promise.resolve(false);

    if (!this._isWanted()) {
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }
    if (deck.dataset?.trackId !== track.id || !deck.src || this._loadDeferred || deck.error) {
      this._loadDeck(deck, track.id);
    }
    this._setDeckLevel(deck, this._computeTargetMusicVolume(), true);

    if (this.isEffectivelyMuted()) {
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }

    try {
      const p = deck.play();
      if (p && typeof p.then === 'function') {
        return p
          .then(() => {
            this.unlocked = true;
            this._pendingStart = false;
            // The track may have been changed while this one was starting.
            if (track.id !== this._currentTrackId) this._playTrackOnAlternateDeck(this._currentTrackId, true);
            onStateChange?.(this.getState());
            return true;
          })
          .catch(() => {
            // A key press may have started the music while this was waiting for the file.
            if (!this.unlocked) this._pendingStart = true;
            onStateChange?.(this.getState());
            return false;
          });
      }
      this.unlocked = true;
      this._pendingStart = false;
      onStateChange?.(this.getState());
      return Promise.resolve(true);
    } catch {
      this.unlocked = false;
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }
  }

  unlock(): void {
    if (this._lifetime.signal.aborted) return;
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (this._pendingStart) {
      this._pendingStart = false;
      const deck = this._decks[this._activeIdx];
      if (deck && deck.dataset?.trackId === this._currentTrackId && deck.src && !this._loadDeferred && !deck.error) {
        this._applyDeckVolumes();
        this._safePlay(deck);
      } else {
        this._playTrackOnAlternateDeck(this._currentTrackId, true);
      }
    } else {
      const deck = this._decks[this._activeIdx];
      if (deck && deck.paused && deck.src && !this._loadDeferred && !this.isEffectivelyMuted()) {
        this._safePlay(deck);
      }
    }
  }

  setContext({
    mode,
    mapId,
    mapSeed,
    factionId,
    themeMusic,
    immediate = false,
    matchOver = false,
  }: MusicContextOptions = {}): void {
    const prevMode = this.mode;
    let changed = false;
    let modeChanged = false;
    const isMatchStart = mapId !== undefined || mapSeed !== undefined;

    // The mode is taken as given. The cataclysm exit picks battle or ambient itself from the
    // combat heat, and the end of a match asks for ambient and means it.
    const nextMode = mode;

    if (nextMode && nextMode !== this.mode) {
      this.mode = nextMode;
      changed = true;
      modeChanged = true;
    }
    if (mapId && mapId !== this.mapId) {
      this.mapId = mapId;
      changed = true;
    }
    if (mapSeed !== undefined) {
      const nextSeed = String(mapSeed ?? '');
      if (nextSeed !== this.mapSeed) {
        this.mapSeed = nextSeed;
        changed = true;
      }
    }
    if (factionId && factionId !== this.factionId) {
      this.factionId = factionId;
      changed = true;
    }
    if (themeMusic !== undefined && themeMusic !== this.themeMusic) {
      this.themeMusic = themeMusic || '';
      changed = true;
    }
    if (isMatchStart) {
      this._discoveredStingers.clear();
      this._discoverySeeded = false;
    }

    if (nextMode === 'menu' || isMatchStart || matchOver || (nextMode === 'ambient' && prevMode !== 'cataclysm')) {
      this.combatHeat = 0;
      this.sustainedCombatSec = 0;
      this.calmSec = 0;
    }

    if (modeChanged) {
      this._applyDeckVolumes();
      this._syncMusicFilter();
    }

    if (!changed && !isMatchStart) return;

    // On initial locked boot in menu mode, keep the fresh track already shuffled in constructor
    if (this._pendingStart && !this.unlocked && !modeChanged && prevMode === 'menu' && this.mode === 'menu') {
      return;
    }

    if (isMatchStart || modeChanged) {
      this._resetAllTracksBag();
    }
    // The map's own song opens a match; every later change of mode shuffles.
    const bag = this._resetShuffleBag(this.mode, isMatchStart);
    const targetId = bag[0];
    if (targetId && (isMatchStart || targetId !== this._currentTrackId)) {
      this._switchToTrack(targetId, immediate, isMatchStart);
    }
  }

  previewFaction(factionId: string): void {
    if (!factionId || !SOUNDTRACK_CATALOG.factions[factionId]) return;
    const changed = factionId !== this.factionId;
    this.factionId = factionId;
    if (this.mode !== 'menu' || !changed) return;
    const bag = this._resetShuffleBag('menu');
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false);
    }
  }

  notifyCombat(weight = 1, urgent = false): void {
    if (this.mode === 'menu' || this.manualMode) return;
    this.combatHeat = Math.min(8.5, this.combatHeat + weight);
    if (urgent) {
      this.combatHeat = Math.max(this.combatHeat, 6.0);
      this.sustainedCombatSec = Math.max(this.sustainedCombatSec, 1.8);
    }
  }

  playTrack(trackId: string, { manual = true, immediate = false }: PlayTrackOptions = {}): boolean {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return false;
    if (manual && track.mood !== 'ambient') return false;
    this.manualMode = Boolean(manual);
    this._clearErrorRetryTimer();
    if (!this._allTracksBag || this._allTracksBag.length === 0) {
      this._resetAllTracksBag();
    }
    const idx = this._allTracksBag.indexOf(trackId);
    if (idx >= 0) this._allTracksIndex = idx;
    this._switchToTrack(trackId, immediate, true);
    return true;
  }

  setManualMode(enabled: boolean): void {
    this.manualMode = Boolean(enabled);
    if (!this.manualMode) {
      this._resetShuffleBag(this.mode);
    }
  }

  private _stepAllTracks(dir = 1): void {
    // During active combat in Auto-Mood mode, skip within combat tracks; otherwise strictly shuffle calm ambient tracks
    if (!this.manualMode && (this.mode === 'battle' || this.mode === 'cataclysm')) {
      const pureCataclysm = this.mode === 'cataclysm' && !this._getExclusiveSlot(this.mode);
      this._shuffleBag = (this._shuffleBag || []).filter((id) => {
        const t = TRACK_MAP[id];
        if (!t || t.available === false) return false;
        return pureCataclysm ? t.mood === 'cataclysm' : t.mood === 'battle' || t.mood === 'cataclysm';
      });
      if (this._shuffleBag.length === 0) this._resetShuffleBag(this.mode);
      if (this._shuffleBag.length === 0) return;
      const curIdx = this._shuffleBag.indexOf(this._currentTrackId);
      let nextIdx = (curIdx >= 0 ? curIdx : this._poolIndex) + dir;
      if (nextIdx >= this._shuffleBag.length) {
        this._resetShuffleBag(this.mode);
        nextIdx = 0;
      } else if (nextIdx < 0) {
        nextIdx = this._shuffleBag.length - 1;
      }
      this._poolIndex = nextIdx;
      this._switchToTrack(this._shuffleBag[this._poolIndex], false, true);
      return;
    }

    this._allTracksBag = (this._allTracksBag || []).filter((id) => {
      const t = TRACK_MAP[id];
      return Boolean(t && t.available !== false && t.mood === 'ambient');
    });
    if (this._allTracksBag.length === 0) {
      this._resetAllTracksBag();
    }
    if (this._allTracksBag.length === 0) return;

    const curIdx = this._allTracksBag.indexOf(this._currentTrackId);
    let nextIdx = (curIdx >= 0 ? curIdx : this._allTracksIndex) + dir;
    if (nextIdx >= this._allTracksBag.length) {
      this._resetAllTracksBag();
      nextIdx = 0;
    } else if (nextIdx < 0) {
      nextIdx = this._allTracksBag.length - 1;
    }
    this._allTracksIndex = nextIdx;
    const targetId = this._allTracksBag[this._allTracksIndex];
    this._switchToTrack(targetId, false, true);
  }

  nextTrack(): void {
    this._stepAllTracks(1);
  }

  prevTrack(): void {
    this._stepAllTracks(-1);
  }

  isEffectivelyMuted(): boolean {
    return this.muted || this.suppressed || (this.pauseMuted && this.mode !== 'menu');
  }

  setPauseMuted(paused: boolean): void {
    this.pauseMuted = Boolean(paused);
    this._applyDeckVolumes();
    this._syncMusicFilter();
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this._applyDeckVolumes();
    this._syncMusicFilter();
    this._loadIfWanted();
  }

  setSuppressed(suppressed: boolean): void {
    this.suppressed = Boolean(suppressed);
    this._applyDeckVolumes();
    this._syncMusicFilter();
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
    this._loadIfWanted();
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
    this._loadIfWanted();
  }

  /** Whether the player has music on at all. Pausing or giving way to other music does not turn it off. */
  private _isWanted(): boolean {
    return (
      !this._lifetime.signal.aborted && !this.muted && this.volume > AUDIBLE_LEVEL && this.masterVolume > AUDIBLE_LEVEL
    );
  }

  /** Off by the player's settings, so nothing here could be heard. */
  isSilent(): boolean {
    return !this._isWanted();
  }

  /** Leave the current track unloaded, and stop the one it replaces, until the player turns music on. */
  private _deferLoad(): void {
    this._clearErrorRetryTimer();
    this._loadDeferred = true;
    this._loadSeq++;
    this._stopFade();
    for (const deck of this._decks) deck.pause();
  }

  private _loadIfWanted(): void {
    if (this._loadDeferred && this.unlocked && this._isWanted()) {
      this._playTrackOnAlternateDeck(this._currentTrackId, true);
    }
  }

  private _stopFade(): void {
    if (!this._fade.active) return;
    this._fade.active = false;
    this._decks[this._fade.fromIdx].pause();
    this._applyDeckVolumes();
  }

  /** Hold the decks while nobody can hear them (see syncAudioSleep in main.ts), and let them run on after. */
  setAsleep(asleep: boolean): void {
    const deck = this._decks[this._activeIdx];
    if (asleep) {
      this._stopFade();
      this._resumeOnWake ||= !deck.paused;
      deck.pause();
    } else if (this._resumeOnWake) {
      this._resumeOnWake = false;
      if (!this._loadDeferred && deck.paused) this._safePlay(deck);
    }
  }

  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt || 0, 0), 0.25);

    // Combat intensity hysteresis during active gameplay (disabled while in manual jukebox play)
    if (!this.manualMode && (this.mode === 'ambient' || this.mode === 'battle' || this.mode === 'cataclysm')) {
      const decayRate = this.mode === 'battle' || this.mode === 'cataclysm' ? 2.6 : 0.95;
      this.combatHeat = Math.max(0, this.combatHeat - dt * decayRate);
      if (this.combatHeat >= 3.2) {
        this.sustainedCombatSec += dt;
        this.calmSec = 0;
      } else {
        this.calmSec += dt;
        this.sustainedCombatSec = Math.max(0, this.sustainedCombatSec - dt * 1.8);
      }

      if (this.mode === 'ambient' && (this.sustainedCombatSec >= 1.6 || this.combatHeat >= 6.0)) {
        this._transitionMode('battle');
      } else if (this.mode === 'battle' && this.calmSec >= 3.0 && this.combatHeat < 0.8) {
        this._transitionMode('ambient', this.battleExitCrossfadeSec);
      }
    }

    // Advance smooth voice & PTT input ducking envelopes
    let duckChanged = false;
    if (Math.abs(this._voiceDuckTarget - this._voiceDuckCurrent) > 0.001) {
      const alpha = 1 - Math.exp(-dt / Math.max(0.01, this._voiceDuckTauSec));
      this._voiceDuckCurrent += (this._voiceDuckTarget - this._voiceDuckCurrent) * alpha;
      if (Math.abs(this._voiceDuckTarget - this._voiceDuckCurrent) <= 0.002) {
        this._voiceDuckCurrent = this._voiceDuckTarget;
      }
      duckChanged = true;
    }
    if (Math.abs(this._inputDuckTarget - this._inputDuckCurrent) > 0.001) {
      const alpha = 1 - Math.exp(-dt / Math.max(0.01, this._inputDuckTauSec));
      this._inputDuckCurrent += (this._inputDuckTarget - this._inputDuckCurrent) * alpha;
      if (Math.abs(this._inputDuckTarget - this._inputDuckCurrent) <= 0.002) {
        this._inputDuckCurrent = this._inputDuckTarget;
      }
      duckChanged = true;
    }
    if (duckChanged) {
      this._applyDeckVolumes();
    }

    // Advance crossfade envelope
    if (this._fade.active) {
      this._fade.elapsed += dt;
      if (this._fade.elapsed >= this._fade.duration) {
        this._fade.active = false;
        const oldDeck = this._decks[this._fade.fromIdx];
        if (oldDeck) {
          this._setDeckLevel(oldDeck, 0, true);
          oldDeck.pause();
        }
      }
      this._applyDeckVolumes();
    }

    this._watchForStuckTrack(dt);

    // Proactive seamless loop / rotation before track ends
    const activeDeck = this._decks[this._activeIdx];
    if (
      this.unlocked &&
      !this._fade.active &&
      activeDeck &&
      activeDeck._ready === true &&
      activeDeck._loadSeq === this._loadSeq &&
      activeDeck.dataset?.trackId === this._currentTrackId &&
      (activeDeck.readyState ?? 0) >= 2 &&
      !activeDeck.paused &&
      !activeDeck.ended &&
      activeDeck.currentTime > 2.0 &&
      Number.isFinite(activeDeck.duration) &&
      activeDeck.duration > 6 &&
      activeDeck.currentTime >= activeDeck.duration - (this.crossfadeSec + 0.6)
    ) {
      this._advanceTrack(false);
    }
  }

  /**
   * Safety net: a dead connection does not always raise an error, and a track can stop for reasons nobody
   * reported. While the player should hear music, a track that neither moves nor loads is recovered.
   */
  private _watchForStuckTrack(dt: number): void {
    const deck = this._decks[this._activeIdx];
    const stopped = deck.paused && !deck.ended && !deck.error;
    const running = !this._webAudioConnected || this._webAudioCtx?.state === 'running';
    const ours = this.unlocked && !this._pendingStart && !this._loadDeferred && this._isWanted();
    const progress = trackProgress(deck);
    if (progress !== this._progress || stopped || !running || !ours || this._errorRetryTimer !== null) {
      this._progress = progress;
      this._stuckSec = 0;
      return;
    }
    this._stuckSec += dt;
    const givenUp = this._consecutiveErrors > 3;
    if (this._stuckSec < (givenUp ? GIVEN_UP_SEC : STUCK_SEC)) return;
    this._stuckSec = 0;
    if (deck.ended) {
      this._advanceTrack(false);
    } else if (givenUp) {
      this._consecutiveErrors = 0;
      this._ensureValidTrack(false);
    } else {
      this._recoverTrack(deck, deck.error?.code);
    }
  }

  private _transitionMode(newMode: MusicMode, fadeDurationSec: number | null = null): void {
    if (newMode === this.mode) return;
    this.mode = newMode;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
    const bag = this._resetShuffleBag(newMode);
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false, false, fadeDurationSec);
    }
  }

  private _advanceTrack(immediate = false): void {
    if (this.manualMode) {
      this._stepAllTracks(1);
      return;
    }
    // Prune any unavailable tracks from the active shuffle bag
    this._shuffleBag = this._shuffleBag.filter((id) => {
      const t = TRACK_MAP[id];
      return Boolean(t && t.available !== false);
    });

    if (this._shuffleBag.length === 0) {
      this._resetShuffleBag(this.mode);
    }
    if (this._shuffleBag.length === 0) return;

    if (this._shuffleBag.length === 1) {
      this._poolIndex = 0;
      this._switchToTrack(this._shuffleBag[0], immediate, true);
      return;
    }

    const curIdx = this._shuffleBag.indexOf(this._currentTrackId);
    const nextIdx = curIdx >= 0 ? curIdx + 1 : this._poolIndex + 1;
    if (nextIdx >= this._shuffleBag.length) {
      // Completed full shuffle bag without repeats; build a fresh bag avoiding recent tracks
      this._resetShuffleBag(this.mode);
      this._poolIndex = 0;
    } else {
      this._poolIndex = nextIdx;
    }

    const targetId = this._shuffleBag[this._poolIndex];
    this._switchToTrack(targetId, immediate, true);
  }

  private _ensureValidTrack(immediate = false): void {
    const bag = this._resetShuffleBag(this.mode);
    if (bag.length === 0) return;
    this._poolIndex = 0;
    this._switchToTrack(bag[0], immediate, true);
  }

  private _switchToTrack(
    trackId: string,
    immediate = false,
    forceReplay = false,
    fadeDurationSec: number | null = null
  ): void {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;
    if (!forceReplay && this._currentTrackId === trackId && !this._pendingStart) {
      const deck = this._decks[this._activeIdx];
      if (deck && !deck.paused) return;
    }

    this._clearErrorRetryTimer();
    this._trackReloads = 0;
    this._currentTrackId = trackId;
    this._recordRecentTrack(trackId);
    if (!this.unlocked) {
      this._pendingStart = true;
      return;
    }
    this._pendingStart = false;
    this._playTrackOnAlternateDeck(trackId, immediate, fadeDurationSec);
  }

  private _playTrackOnAlternateDeck(trackId: string, immediate = false, fadeDurationSec: number | null = null): void {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;
    if (!this._isWanted()) {
      this._deferLoad();
      return;
    }

    this._clearErrorRetryTimer();

    const fromIdx = this._activeIdx;
    const toIdx = 1 - fromIdx;
    const fromDeck = this._decks[fromIdx];
    const toDeck = this._decks[toIdx];

    const fromPlaying = Boolean(
      fromDeck &&
      fromDeck._ready &&
      (fromDeck.readyState ?? 0) >= 2 &&
      !fromDeck.paused &&
      !fromDeck.ended &&
      fromDeck.src
    );

    try {
      toDeck.pause();
    } catch {}
    this._loadDeck(toDeck, trackId);

    this._activeIdx = toIdx;

    if (immediate || !fromPlaying) {
      this._fade.active = false;
      if (fromDeck) {
        this._setDeckLevel(fromDeck, 0, true);
        fromDeck.pause();
      }
      this._setDeckLevel(toDeck, this._computeTargetMusicVolume(), true);
    } else {
      this._setDeckLevel(toDeck, 0, true);
      const fadeDur =
        typeof fadeDurationSec === 'number' && Number.isFinite(fadeDurationSec) ? fadeDurationSec : this.crossfadeSec;
      this._fade = {
        active: true,
        elapsed: 0,
        duration: Math.max(0.4, fadeDur),
        fromIdx,
        toIdx,
      };
    }

    this._safePlay(toDeck);
  }

  private _loadDeck(deck: MusicDeckAudio, trackId: string, startAt = 0): void {
    this._loadDeferred = false;
    deck._loadSeq = ++this._loadSeq;
    deck._ready = false;
    deck._expectedTrackId = trackId;
    if (deck.dataset) deck.dataset.trackId = trackId;
    deck.src = resolveAssetUrl(TRACK_MAP[trackId].url);
    try {
      deck.currentTime = 0;
    } catch {}
    try {
      deck.load?.();
      if (startAt > 0) deck.currentTime = startAt;
    } catch {}
  }

  private _safePlay(deck: MusicDeckAudio): void {
    try {
      const p = deck.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const errName = err instanceof Error ? err.name : (err as { name?: string } | null)?.name;
          // A later call may have been allowed, in a key press, before this refusal arrived.
          if (errName === 'AbortError' || !deck.paused) return;
          if (!err || errName === 'NotAllowedError') {
            this.unlocked = false;
            this._pendingStart = true;
          }
        });
      }
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : (err as { name?: string } | null)?.name;
      if (!err || errName !== 'AbortError') {
        this.unlocked = false;
        this._pendingStart = true;
      }
    }
  }

  private _applyDeckVolumes(): void {
    const stingerMuted = this.isEffectivelyMuted();
    if (this._stingerEl) {
      this._stingerEl.volume = stingerMuted ? 0 : Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.9));
    }
    if (this._introStingerEl && (this._introStingerFadeTimer === null || stingerMuted)) {
      this._introStingerEl.volume = stingerMuted ? 0 : Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.92));
    }
    const targetVol = this._computeTargetMusicVolume();
    if (!this._fade.active) {
      const activeDeck = this._decks[this._activeIdx];
      const otherDeck = this._decks[1 - this._activeIdx];
      this._setDeckLevel(activeDeck, targetVol);
      this._setDeckLevel(otherDeck, 0);
      return;
    }

    const t = Math.max(0, Math.min(1, this._fade.elapsed / Math.max(0.01, this._fade.duration)));
    // Equal-power crossfade curve
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    const fromDeck = this._decks[this._fade.fromIdx];
    const toDeck = this._decks[this._fade.toIdx];
    this._setDeckLevel(fromDeck, targetVol * fadeOut, true);
    this._setDeckLevel(toDeck, targetVol * fadeIn, true);
  }

  getState(): MusicEngineState {
    const track = TRACK_MAP[this._currentTrackId] || null;
    const deck = this._decks[this._activeIdx];
    const effMuted = this.isEffectivelyMuted();
    const combatHeat = Number(this.combatHeat.toFixed(2));
    const playing = Boolean(deck && !deck.paused && !this._pendingStart);
    const readyState = deck ? deck.readyState : 0;
    const crossfading = this._fade.active;
    const voiceDuckFactor = Number((this._voiceDuckCurrent ?? 1).toFixed(3));
    const inputDuckFactor = Number((this._inputDuckCurrent ?? 1).toFixed(3));
    const locale = getLocale();
    const key = `${locale}:${this.unlocked ? 1 : 0}:${this.muted || this.suppressed ? 1 : 0}:${this.pauseMuted ? 1 : 0}:${effMuted ? 1 : 0}:${this.volume}:${this.masterVolume}:${this.mode}:${this.manualMode ? 1 : 0}:${this.mapId}:${this.factionId}:${this._currentTrackId}:${combatHeat}:${playing ? 1 : 0}:${readyState}:${crossfading ? 1 : 0}:${this._voiceDuckActive ? 1 : 0}:${voiceDuckFactor}:${this._inputDuckActive ? 1 : 0}:${inputDuckFactor}`;
    if (this._cachedState && this._cachedStateKey === key) {
      return this._cachedState;
    }
    this._cachedStateKey = key;
    this._cachedState = {
      unlocked: this.unlocked,
      muted: this.muted || this.suppressed,
      pauseMuted: this.pauseMuted,
      effectivelyMuted: effMuted,
      volume: this.volume,
      masterVolume: this.masterVolume,
      mode: this.mode,
      manualMode: this.manualMode,
      trackMood: track ? track.mood : this.mode,
      totalTracks: this._getExclusiveSlot(this.mode) ? SOLARPUNK_AMBIENT_TRACK_COUNT : AMBIENT_TRACK_COUNT,
      mapId: this.mapId,
      factionId: this.factionId,
      trackId: this._currentTrackId,
      title: track ? getTrackDisplayTitle(track.id, track.title) : t('music.offline', undefined, 'OFFLINE'),
      bpm: track ? track.bpm : 0,
      tag: track ? getTrackDisplayTag(track.tag, track.tag) : '',
      combatHeat,
      playing,
      readyState,
      crossfading,
      voiceDucking: this._voiceDuckActive,
      voiceDuckFactor,
      inputDucking: this._inputDuckActive,
      inputDuckFactor,
    };
    return this._cachedState;
  }

  /**
   * Read-only landmark discovery check (#92). A discovery cue plays once per kind: the first time a
   * tier-1 landmark of that kind is explored. The first check of a match records every landmark the
   * fog already shows (the starting view, or the explored fog of a loaded save) without playing
   * anything. Reads the local fog through `isExplored`; never mutates `sim`.
   */
  checkLandmarkDiscovery(
    sim: {
      tick?: number;
      map?: {
        size?: number;
        sceneSites?: ReadonlyArray<{ id?: string; kitId?: string; tx?: number; tz?: number }>;
      } | null;
      fog?: {
        isExplored?: (tx: number, tz: number) => boolean;
      } | null;
    } | null
  ): string | null {
    if (!sim?.map?.sceneSites || !sim.fog || typeof sim.fog.isExplored !== 'function') return null;
    if ((sim.tick ?? 0) < 4) return null;
    const fog = sim.fog as { isExplored: (tx: number, tz: number) => boolean };
    const size = sim.map.size || 192;
    // A discovery cue waits while the intro stinger still rings, so the two never play over each other
    if (this._discoverySeeded && this.isIntroStingerAudible()) return null;
    const seeding = !this._discoverySeeded;
    this._discoverySeeded = true;

    for (let i = 0; i < sim.map.sceneSites.length; i++) {
      const site = sim.map.sceneSites[i];
      if (!site || !site.kitId) continue;
      const spec = resolveDiscoveryStinger(site.kitId);
      if (!spec || this._discoveredStingers.has(spec.id)) continue;
      const tx = Math.max(0, Math.min(size - 1, Math.round(site.tx ?? 0)));
      const tz = Math.max(0, Math.min(size - 1, Math.round(site.tz ?? 0)));
      if (!fog.isExplored(tx, tz)) continue;
      this._discoveredStingers.add(spec.id);
      if (seeding) continue;
      this.playDiscoveryStinger(spec.id);
      return spec.id;
    }
    return null;
  }

  playDiscoveryStinger(stingerOrKitId: string): boolean {
    const spec = DISCOVERY_STINGERS.find((s) => s.id === stingerOrKitId) ?? resolveDiscoveryStinger(stingerOrKitId);
    if (!spec) return false;
    this._discoveredStingers.add(spec.id);
    if (!this.unlocked || this.isEffectivelyMuted() || !this._isWanted()) return false;
    this.setVoiceDucking(true, { factor: 0.45, holdMs: 1800, attackSec: 0.08, releaseSec: 0.5 });
    try {
      if (typeof Audio !== 'undefined') {
        const audio = this._stingerEl ?? new Audio();
        this._stingerEl = audio;
        audio.src = resolveAssetUrl(spec.url);
        audio.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.9));
        audio.currentTime = 0;
        const p = audio.play?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
    } catch {
      // Headless / restricted Audio environment
    }
    return false;
  }

  getDiscoveredStingers(): string[] {
    return DISCOVERY_STINGERS.map((s) => s.id).filter((id) => this._discoveredStingers.has(id));
  }

  /**
   * Track the music opens into at intro hand-over: the ambient track the map's stinger was made for, so the
   * stinger and the track share tempo and key (#106). Falls back to the normal ambient pool when unavailable.
   */
  resolveIntroHandOverTrack(mapId?: string, themeMusic?: string): string | null {
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    const track = TRACK_MAP[spec.ambientTrack];
    return track && track.available !== false ? track.id : null;
  }

  /** Beatless pad that plays under the intro until the hand-over (the map's own beatless slot). */
  resolveIntroPadTrack(mapId?: string): string | null {
    const id = mapId ?? this.mapId;
    const slotId =
      SOUNDTRACK_CATALOG.maps[id]?.beatless ??
      SOUNDTRACK_CATALOG.maps[resolveIntroStinger(id, this.themeMusic).mapId]?.beatless;
    const slotTrack = slotId ? TRACK_MAP[slotId] : undefined;
    if (slotTrack && slotTrack.available !== false) return slotTrack.id;
    const fallback = Object.values(TRACK_MAP).find(
      (t) => t && t.available !== false && !t.themeScope && t.mood === 'ambient' && t.beatless
    );
    return fallback ? fallback.id : null;
  }

  private _applyMatchContextFields(ctx: MusicContextOptions): void {
    if (ctx.mapId) this.mapId = ctx.mapId;
    if (ctx.mapSeed !== undefined) this.mapSeed = String(ctx.mapSeed ?? '');
    if (ctx.factionId) this.factionId = ctx.factionId;
    if (ctx.themeMusic !== undefined) this.themeMusic = ctx.themeMusic || '';
    this._discoveredStingers.clear();
    this._discoverySeeded = false;
    this.combatHeat = 0;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
  }

  /**
   * Intro opening (#104 "music stripped back to a pad"): set the match context and play the map's beatless
   * slot instead of a menu track.
   */
  startIntroPad(ctx: MusicContextOptions = {}): void {
    const modeChanged = this.mode !== 'ambient';
    this.mode = 'ambient';
    this._applyMatchContextFields(ctx);
    if (modeChanged) this._applyDeckVolumes();
    this._resetAllTracksBag();
    this._resetShuffleBag('ambient');
    const padId = this.resolveIntroPadTrack(this.mapId);
    if (padId) this._switchToTrack(padId, Boolean(ctx.immediate), true);
  }

  /**
   * Intro hand-over (#106 "the music opens into the ambient track"): open the ambient track the stinger was
   * matched to, then continue with the normal ambient rotation.
   */
  openIntroAmbient(ctx: MusicContextOptions = {}): void {
    const modeChanged = this.mode !== 'ambient';
    this.mode = 'ambient';
    this._applyMatchContextFields(ctx);
    if (modeChanged) this._applyDeckVolumes();
    const bag = this._resetShuffleBag('ambient');
    const handOverId = this.resolveIntroHandOverTrack(this.mapId, this.themeMusic);
    if (handOverId) {
      const idx = bag.indexOf(handOverId);
      if (idx > 0) {
        bag.splice(idx, 1);
        bag.unshift(handOverId);
      } else if (idx < 0) {
        bag.unshift(handOverId);
      }
      this._poolIndex = 0;
    }
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, Boolean(ctx.immediate), true);
    }
  }

  private _ensureIntroStingerEl(spec: MapIntroStingerSpec): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    const audio = this._introStingerEl ?? new Audio();
    this._introStingerEl = audio;
    if (this._introStingerSpecId !== spec.id || audio.error) {
      // Only reassign the source for a different map or after a failure, so a preloaded file is not fetched again
      this._introStingerSpecId = spec.id;
      audio.preload = 'auto';
      audio.src = resolveAssetUrl(spec.url);
      audio.load?.();
    }
    return audio;
  }

  /** True while the intro stinger is playing (including its skip fade). */
  isIntroStingerAudible(): boolean {
    const el = this._introStingerEl;
    return Boolean(el && !el.paused && !el.ended && el.volume > 0);
  }

  /** Fetch the map's stinger during warm-up so the hit is not late on first play. */
  preloadIntroStinger(mapId?: string, themeMusic?: string): boolean {
    if (!this._isWanted()) return false;
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    try {
      return Boolean(this._ensureIntroStingerEl(spec));
    } catch {
      return false;
    }
  }

  /**
   * Play the map-matched intro stinger with the title card (#106), ducking the pad under it.
   * If playback cannot start, the duck is released at once.
   */
  playIntroStinger(mapId?: string, themeMusic?: string): boolean {
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    if (!this.unlocked || this.isEffectivelyMuted() || !this._isWanted()) return false;
    this._clearIntroStingerFade();
    try {
      const audio = this._ensureIntroStingerEl(spec);
      if (!audio) return false;
      this.setVoiceDucking(true, { factor: 0.28, holdMs: 4200, attackSec: 0.08, releaseSec: 0.7 });
      audio.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.92));
      audio.currentTime = 0;
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(() => this.setVoiceDucking(false, { releaseSec: 0.3 }));
      }
      return true;
    } catch {
      this.setVoiceDucking(false, { releaseSec: 0.3 });
    }
    return false;
  }

  private _clearIntroStingerFade(): void {
    if (this._introStingerFadeTimer !== null) {
      clearInterval(this._introStingerFadeTimer);
      this._introStingerFadeTimer = null;
    }
  }

  /**
   * Stop the intro stinger. `fadeSec > 0` fades it out (used on skip); 0 cuts it (new match, loaded save).
   */
  stopIntroStinger({ fadeSec = 0 }: { fadeSec?: number } = {}): void {
    this._clearIntroStingerFade();
    const audio = this._introStingerEl;
    const finish = () => {
      try {
        if (audio) {
          audio.pause?.();
          audio.currentTime = 0;
        }
      } catch {
        // Ignore headless Audio cleanup errors
      }
    };
    if (audio && fadeSec > 0 && !audio.paused && typeof setInterval === 'function') {
      const startVol = audio.volume;
      const steps = Math.max(1, Math.round((fadeSec * 1000) / 25));
      let step = 0;
      this._introStingerFadeTimer = setInterval(() => {
        step++;
        try {
          audio.volume = this.isEffectivelyMuted()
            ? 0
            : Math.max(0, Math.min(startVol, this.volume * this.masterVolume * 0.92) * (1 - step / steps));
        } catch {
          // Ignore
        }
        if (step >= steps) {
          this._clearIntroStingerFade();
          finish();
        }
      }, 25);
    } else {
      finish();
    }
    this.setVoiceDucking(false, { releaseSec: 0.45 });
  }
}
