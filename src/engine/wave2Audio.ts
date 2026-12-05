/**
 * Wave 2 Audio Manifests, Faction Vocoder Profiles, Music Tracks & Procedural WebAudio Synth Fallbacks.
 * Standalone module wired into audio.js / music.js by coordinator.
 *
 * Exports:
 * - WAVE2_SFX_MANIFEST
 * - WAVE2_FACTION_AUDIO_PROFILES
 * - WAVE2_MUSIC_TRACKS
 * - playWave2SynthFallback(ctx, dest, cue, gain)
 */

export interface Wave2SfxManifestEntry {
  urls: readonly string[];
  gain: number;
  jitter: number;
  maxConcurrent: number;
}

export interface Wave2VocoderCarrier {
  freq: number;
  type: OscillatorType;
  amp: number;
}

export interface Wave2VocoderProfile {
  level: string;
  playbackRate: number;
  hpFreq: number;
  lpFreq?: number;
  shelfFreq?: number;
  shelfGain?: number;
  carrierFreq?: number;
  carrierType?: OscillatorType;
  carriers: readonly Wave2VocoderCarrier[];
  wet: number;
  combDelaySec: number;
  combFeedback: number;
  shimmerMix?: number;
  shimmerFreq?: number;
  gritAmount?: number;
  subHarmonicFreq?: number;
  subHarmonicGain?: number;
}

export interface Wave2FactionAudioProfile {
  id: string;
  pitchMult: number;
  pitchRange: readonly [number, number];
  eqType: BiquadFilterType;
  eqFreq: number;
  eqGain: number;
  eqQ: number;
  driveDefault: boolean;
  vocoder: Wave2VocoderProfile;
}

export interface Wave2MusicTrack {
  id: string;
  title: string;
  url: string;
  bpm: number;
  mood: 'ambient' | 'battle' | 'cataclysm' | string;
  tag: string;
  available: boolean;
}

interface SynthContextResources {
  whiteNoise: AudioBuffer | null;
  warmNoise: AudioBuffer | null;
  brownNoise: AudioBuffer | null;
  driveCurve: Float32Array<ArrayBuffer>;
  driveByDest?: WeakMap<AudioNode, WaveShaperNode>;
}

interface ToneOpts {
  type?: OscillatorType;
  f0?: number;
  f1?: number;
  dur?: number;
  peak?: number;
  delay?: number;
  attack?: number | null;
  filterType?: BiquadFilterType | null;
  filterF0?: number;
  filterF1?: number | null;
  q?: number;
  drive?: boolean;
}

interface FmOpts {
  c0?: number;
  c1?: number;
  modFreq?: number;
  modDepth?: number;
  dur?: number;
  peak?: number;
  delay?: number;
  carrierType?: OscillatorType;
  modType?: OscillatorType;
  filterF0?: number | null;
  filterF1?: number | null;
  drive?: boolean;
}

interface NoiseOpts {
  mode?: 'white' | 'warm' | 'brown';
  filterType?: BiquadFilterType;
  f0?: number;
  f1?: number;
  q?: number;
  dur?: number;
  peak?: number;
  delay?: number;
  attack?: number | null;
  drive?: boolean;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export const WAVE2_SFX_MANIFEST: Record<string, Wave2SfxManifestEntry> = {
  sleeper_spring: {
    urls: ['./assets/sfx/sleeper_spring.mp3'],
    gain: 0.74,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  aegis_shield: {
    urls: ['./assets/sfx/aegis_shield.mp3'],
    gain: 0.7,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  geotap_vent: {
    urls: ['./assets/sfx/geotap_vent.mp3'],
    gain: 0.66,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  cryo_hiss: {
    urls: ['./assets/sfx/cryo_hiss.mp3'],
    gain: 0.68,
    jitter: 0.05,
    maxConcurrent: 2,
  },
  market_trade: {
    urls: ['./assets/sfx/market_trade.mp3'],
    gain: 0.6,
    jitter: 0.02,
    maxConcurrent: 2,
  },
  edict_activate: {
    urls: ['./assets/sfx/edict_activate.mp3'],
    gain: 0.72,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  wonder_stage: {
    urls: ['./assets/sfx/wonder_stage.mp3'],
    gain: 0.78,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  tow_hook: {
    urls: ['./assets/sfx/tow_hook.mp3'],
    gain: 0.64,
    jitter: 0.04,
    maxConcurrent: 2,
  },
};

export const WAVE2_FACTION_AUDIO_PROFILES: Record<string, Wave2FactionAudioProfile> = {
  aurelia: {
    id: 'aurelia',
    pitchMult: 1.08,
    pitchRange: [1.05, 1.12],
    eqType: 'highshelf',
    eqFreq: 3600,
    eqGain: 4.2,
    eqQ: 0.75,
    driveDefault: false,
    vocoder: {
      level: 'aristocratic-crystalline',
      playbackRate: 1.02,
      hpFreq: 260,
      shelfFreq: 3400,
      shelfGain: 4.5,
      carriers: [
        { freq: 164.81, type: 'sine', amp: 0.58 },
        { freq: 329.63, type: 'triangle', amp: 0.28 },
        { freq: 659.25, type: 'sine', amp: 0.14 },
      ],
      wet: 0.36,
      combDelaySec: 0.0034,
      combFeedback: 0.38,
      shimmerMix: 0.24,
      shimmerFreq: 4200,
    },
  },
  rustborn: {
    id: 'rustborn',
    pitchMult: 0.89,
    pitchRange: [0.85, 0.93],
    eqType: 'peaking',
    eqFreq: 115,
    eqGain: 5.0,
    eqQ: 1.1,
    driveDefault: true,
    vocoder: {
      level: 'gritty-diesel-sub',
      playbackRate: 0.92,
      hpFreq: 180,
      lpFreq: 2750,
      carrierFreq: 48,
      carrierType: 'sawtooth',
      carriers: [
        { freq: 48, type: 'sawtooth', amp: 0.64 },
        { freq: 24, type: 'sine', amp: 0.36 },
      ],
      wet: 0.58,
      combDelaySec: 0.0092,
      combFeedback: 0.46,
      gritAmount: 2.75,
      subHarmonicFreq: 44,
      subHarmonicGain: 0.34,
    },
  },
};

export const WAVE2_MUSIC_TRACKS: Record<string, Wave2MusicTrack> = {
  'aurelia-citadel': {
    id: 'aurelia-citadel',
    title: 'Aurelia Citadel',
    url: './assets/music/aurelia-citadel.mp3',
    bpm: 108,
    mood: 'battle',
    tag: 'Aurelia Directorate',
    available: true,
  },
  'nomad-convoy': {
    id: 'nomad-convoy',
    title: 'Nomad Convoy',
    url: './assets/music/nomad-convoy.mp3',
    bpm: 138,
    mood: 'battle',
    tag: 'Rustborn Nomads',
    available: true,
  },
};

/* ============================================================================
 * Procedural Web Audio Synth Fallbacks (Zero-Dependency, Headless-Safe)
 * ==========================================================================*/

const _ctxResources = new WeakMap<BaseAudioContext, SynthContextResources>();

function _getContextResources(ctx: BaseAudioContext): SynthContextResources {
  let res = _ctxResources.get(ctx);
  if (res) return res;

  const shared = (ctx as { __mfSharedAudioRes?: Partial<SynthContextResources> }).__mfSharedAudioRes;
  if (shared && shared.whiteNoise && shared.warmNoise && shared.brownNoise && shared.driveCurve) {
    res = {
      whiteNoise: shared.whiteNoise,
      warmNoise: shared.warmNoise,
      brownNoise: shared.brownNoise,
      driveCurve: shared.driveCurve,
      driveByDest: shared.driveByDest || new WeakMap(),
    };
    _ctxResources.set(ctx, res);
    return res;
  }

  const canBuffer = typeof ctx.createBuffer === 'function';
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const seconds = 1.6;
  const len = Math.floor(sampleRate * seconds);

  const makeNoise = (mode: 'white' | 'warm' | 'brown'): AudioBuffer | null => {
    if (!canBuffer) return null;
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let brown = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (mode === 'white') {
        data[i] = w;
      } else if (mode === 'warm') {
        b0 = 0.997 * b0 + w * 0.099;
        b1 = 0.985 * b1 + w * 0.145;
        b2 = 0.945 * b2 + w * 0.195;
        data[i] = clamp((b0 + b1 + b2 + w * 0.16) * 0.5, -1, 1);
      } else {
        brown = clamp(brown * 0.965 + w * 0.085, -1, 1);
        data[i] = clamp(brown * 2.2 + w * 0.05, -1, 1);
      }
    }
    return buf;
  };

  const curveLen = 256;
  const driveCurve = new Float32Array(curveLen);
  const amount = 1.85;
  const norm = Math.tanh(amount);
  for (let i = 0; i < curveLen; i++) {
    const x = (i * 2) / curveLen - 1;
    driveCurve[i] = Math.tanh(x * amount) / norm;
  }

  res = {
    whiteNoise: makeNoise('white'),
    warmNoise: makeNoise('warm'),
    brownNoise: makeNoise('brown'),
    driveCurve,
    driveByDest: new WeakMap(),
  };
  _ctxResources.set(ctx, res);
  if (!shared) {
    (ctx as { __mfSharedAudioRes?: SynthContextResources }).__mfSharedAudioRes = res;
  }
  return res;
}

interface SynthCallTracker {
  dest: AudioNode;
  ctx: BaseAudioContext;
  pending: number;
  maxDur: number;
  sources: Array<{ stop?: (when?: number) => void }>;
  onComplete?: () => void;
  completed: boolean;
}

export interface Wave2SynthFallbackOpts {
  onComplete?: () => void;
  outMeta?: { durationSec: number; stopFn: () => void };
}

let _activeTracker: SynthCallTracker | null = null;

function _disconnectNodes(nodes: ReadonlyArray<AudioNode | null | undefined>): void {
  for (let i = 0; i < nodes.length; i++) {
    try {
      nodes[i]?.disconnect?.();
    } catch {}
  }
}

function _finishTrackerNode(tracker: SynthCallTracker | null): void {
  if (!tracker || tracker.completed) return;
  tracker.pending = Math.max(0, tracker.pending - 1);
  if (tracker.pending > 0) return;
  tracker.completed = true;
  const res = _ctxResources.get(tracker.ctx);
  const shaper = res?.driveByDest?.get(tracker.dest);
  if (shaper) {
    try {
      shaper.disconnect?.();
    } catch {}
    res?.driveByDest?.delete(tracker.dest);
  }
  try {
    tracker.onComplete?.();
  } catch {}
}

function _connectOut(ctx: BaseAudioContext, node: AudioNode, dest: AudioNode, drive = false): void {
  if (drive && typeof ctx.createWaveShaper === 'function') {
    const res = _getContextResources(ctx);
    let shaper = res.driveByDest?.get(dest);
    if (!shaper) {
      shaper = ctx.createWaveShaper();
      shaper.curve = res.driveCurve;
      shaper.oversample = 'none';
      shaper.connect(dest);
      res.driveByDest?.set(dest, shaper);
    }
    node.connect(shaper);
  } else {
    node.connect(dest);
  }
}

function _tone(
  ctx: BaseAudioContext,
  dest: AudioNode,
  {
    type = 'sine',
    f0 = 220,
    f1 = 220,
    dur = 0.25,
    peak = 0.15,
    delay = 0,
    attack = null,
    filterType = null,
    filterF0 = 1800,
    filterF1 = null,
    q = 1.0,
    drive = false,
  }: ToneOpts = {}
): void {
  const t0 = (ctx.currentTime || 0) + delay;
  const d = Math.max(0.02, dur);
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  osc.type = type;

  const startHz = Math.max(20, f0);
  const endHz = Math.max(20, f1);
  osc.frequency.setValueAtTime(startHz, t0);
  if (Math.abs(endHz - startHz) > 0.5) {
    osc.frequency.exponentialRampToValueAtTime(endHz, t0 + d);
  }

  const atk = attack ?? Math.min(0.01, d * 0.25);
  const amp = clamp(peak, 0.001, 1.0);
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.linearRampToValueAtTime(amp, t0 + atk);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

  const cleanup: AudioNode[] = [osc, gainNode];
  if (filterType && typeof ctx.createBiquadFilter === 'function') {
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, filterF0), t0);
    if (filterF1 && Math.abs(filterF1 - filterF0) > 1) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, filterF1), t0 + d);
    }
    osc.connect(filt);
    filt.connect(gainNode);
    cleanup.push(filt);
  } else {
    osc.connect(gainNode);
  }

  _connectOut(ctx, gainNode, dest, drive);
  const tracker = _activeTracker;
  if (tracker) {
    tracker.pending += 1;
    tracker.maxDur = Math.max(tracker.maxDur, delay + d);
    tracker.sources.push(osc);
  }
  osc.onended = () => {
    _disconnectNodes(cleanup);
    _finishTrackerNode(tracker);
  };
  osc.start(t0);
  osc.stop(t0 + d + 0.02);
}

function _fm(
  ctx: BaseAudioContext,
  dest: AudioNode,
  {
    c0 = 440,
    c1 = 440,
    modFreq = 120,
    modDepth = 140,
    dur = 0.25,
    peak = 0.12,
    delay = 0,
    carrierType = 'sine',
    modType = 'sine',
    filterF0 = null,
    filterF1 = null,
    drive = false,
  }: FmOpts = {}
): void {
  const t0 = (ctx.currentTime || 0) + delay;
  const d = Math.max(0.02, dur);
  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const gainNode = ctx.createGain();

  carrier.type = carrierType;
  mod.type = modType;
  const startHz = Math.max(20, c0);
  const endHz = Math.max(20, c1);
  carrier.frequency.setValueAtTime(startHz, t0);
  if (Math.abs(endHz - startHz) > 0.5) {
    carrier.frequency.exponentialRampToValueAtTime(endHz, t0 + d);
  }

  mod.frequency.setValueAtTime(Math.max(10, modFreq), t0);
  modGain.gain.setValueAtTime(Math.max(1, modDepth), t0);
  modGain.gain.exponentialRampToValueAtTime(0.5, t0 + d * 0.9);

  const atk = Math.min(0.008, d * 0.2);
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.linearRampToValueAtTime(clamp(peak, 0.001, 1.0), t0 + atk);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);

  const cleanup: AudioNode[] = [carrier, mod, modGain, gainNode];
  if (filterF0 && typeof ctx.createBiquadFilter === 'function') {
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 1.0;
    filt.frequency.setValueAtTime(Math.max(40, filterF0), t0);
    if (filterF1) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, filterF1), t0 + d);
    }
    carrier.connect(filt);
    filt.connect(gainNode);
    cleanup.push(filt);
  } else {
    carrier.connect(gainNode);
  }

  _connectOut(ctx, gainNode, dest, drive);
  const tracker = _activeTracker;
  if (tracker) {
    tracker.pending += 1;
    tracker.maxDur = Math.max(tracker.maxDur, delay + d);
    tracker.sources.push(carrier, mod);
  }
  carrier.onended = () => {
    _disconnectNodes(cleanup);
    _finishTrackerNode(tracker);
  };
  mod.start(t0);
  carrier.start(t0);
  mod.stop(t0 + d + 0.02);
  carrier.stop(t0 + d + 0.02);
}

function _noise(
  ctx: BaseAudioContext,
  dest: AudioNode,
  {
    mode = 'warm',
    filterType = 'bandpass',
    f0 = 800,
    f1 = 400,
    q = 1.0,
    dur = 0.3,
    peak = 0.14,
    delay = 0,
    attack = null,
    drive = false,
  }: NoiseOpts = {}
): void {
  if (typeof ctx.createBufferSource !== 'function') return;
  const res = _getContextResources(ctx);
  const buf = mode === 'brown' ? res.brownNoise : mode === 'white' ? res.whiteNoise : res.warmNoise;
  if (!buf) return;

  const t0 = (ctx.currentTime || 0) + delay;
  const d = Math.max(0.02, dur);
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const gainNode = ctx.createGain();
  const atk = attack ?? Math.min(0.012, d * 0.25);
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.linearRampToValueAtTime(clamp(peak, 0.001, 1.0), t0 + atk);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

  const cleanup: AudioNode[] = [src, gainNode];
  if (typeof ctx.createBiquadFilter === 'function') {
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, f0), t0);
    if (Math.abs(f1 - f0) > 1) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + d);
    }
    src.connect(filt);
    filt.connect(gainNode);
    cleanup.push(filt);
  } else {
    src.connect(gainNode);
  }

  _connectOut(ctx, gainNode, dest, drive);
  const tracker = _activeTracker;
  if (tracker) {
    tracker.pending += 1;
    tracker.maxDur = Math.max(tracker.maxDur, delay + d);
    tracker.sources.push(src);
  }
  src.onended = () => {
    _disconnectNodes(cleanup);
    _finishTrackerNode(tracker);
  };
  const offset = Math.random() * 0.35;
  src.start(t0, offset, d + 0.03);
}

/**
 * Rich procedural Web Audio synth fallback for all 8 Wave 2 SFX cues.
 */
export function playWave2SynthFallback(
  ctx: BaseAudioContext,
  dest: AudioNode,
  cue: string,
  gain = 0.65,
  opts?: Wave2SynthFallbackOpts
): boolean {
  if (!ctx || !dest || ctx.state === 'closed') return false;
  if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return false;
  }

  const key = String(cue || '').toLowerCase();
  const g = clamp(Number.isFinite(gain) ? gain : 0.65, 0.0, 1.5);
  if (g <= 0.002) return false;

  const tracker: SynthCallTracker = {
    dest,
    ctx,
    pending: 0,
    maxDur: 0.35,
    sources: [],
    onComplete: opts?.onComplete,
    completed: false,
  };
  const prevTracker = _activeTracker;
  _activeTracker = tracker;
  try {
    const ok = _playWave2Cue(ctx, dest, key, g);
    if (!ok) return false;
    if (opts?.outMeta) {
      opts.outMeta.durationSec = tracker.maxDur;
      opts.outMeta.stopFn = () => {
        const stopAt = (ctx.currentTime || 0) + 0.02;
        for (let i = 0; i < tracker.sources.length; i++) {
          try {
            tracker.sources[i].stop?.(stopAt);
          } catch {
            try {
              tracker.sources[i].stop?.();
            } catch {}
          }
        }
      };
    }
    if (tracker.pending === 0) {
      tracker.completed = true;
      opts?.onComplete?.();
    }
    return true;
  } finally {
    _activeTracker = prevTracker;
  }
}

function _playWave2Cue(ctx: BaseAudioContext, dest: AudioNode, key: string, g: number): boolean {
  switch (key) {
    case 'sleeper_spring': {
      // Subterranean hatch blow + hydraulic spring uncoil + ambush stinger
      _tone(ctx, dest, { type: 'sine', f0: 145, f1: 38, dur: 0.24, peak: 0.26 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'bandpass',
        f0: 620,
        f1: 1650,
        q: 1.3,
        dur: 0.34,
        peak: 0.2 * g,
        drive: true,
      });
      _fm(ctx, dest, {
        c0: 210,
        c1: 790,
        modFreq: 95,
        modDepth: 220,
        dur: 0.28,
        peak: 0.14 * g,
        delay: 0.03,
        filterF0: 2400,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 520,
        f1: 980,
        dur: 0.14,
        peak: 0.11 * g,
        delay: 0.14,
        filterType: 'bandpass',
        filterF0: 1900,
        q: 1.8,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 1046.5,
        f1: 784,
        dur: 0.18,
        peak: 0.1 * g,
        delay: 0.25,
        filterType: 'lowpass',
        filterF0: 2800,
      });
      return true;
    }

    case 'aegis_shield': {
      // Deep electromagnetic anchor + resonant crystalline barrier chord
      _tone(ctx, dest, { type: 'sine', f0: 76, f1: 110, dur: 0.45, peak: 0.22 * g, attack: 0.02, drive: true });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 329.63,
        f1: 440,
        dur: 0.42,
        peak: 0.12 * g,
        attack: 0.03,
        filterType: 'lowpass',
        filterF0: 2600,
      });
      _tone(ctx, dest, { type: 'sine', f0: 659.25, f1: 880, dur: 0.48, peak: 0.1 * g, delay: 0.04, attack: 0.035 });
      _fm(ctx, dest, {
        c0: 880,
        c1: 1320,
        modFreq: 220,
        modDepth: 110,
        dur: 0.52,
        peak: 0.08 * g,
        delay: 0.07,
        filterF0: 3800,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'highpass',
        f0: 2200,
        f1: 3600,
        q: 1.1,
        dur: 0.3,
        peak: 0.06 * g,
        delay: 0.02,
      });
      return true;
    }

    case 'geotap_vent': {
      // High-pressure geothermal steam blast + turbine harmonic spin-up
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 980,
        f1: 240,
        q: 0.9,
        dur: 0.78,
        peak: 0.24 * g,
        attack: 0.03,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'bandpass',
        f0: 2800,
        f1: 950,
        q: 1.4,
        dur: 0.68,
        peak: 0.16 * g,
        attack: 0.02,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 84,
        f1: 215,
        dur: 0.62,
        peak: 0.11 * g,
        delay: 0.04,
        attack: 0.08,
        filterType: 'lowpass',
        filterF0: 780,
        filterF1: 1450,
      });
      _tone(ctx, dest, { type: 'sine', f0: 168, f1: 430, dur: 0.56, peak: 0.09 * g, delay: 0.08, attack: 0.08 });
      return true;
    }

    case 'cryo_hiss': {
      // Pressurized liquid-nitrogen hiss + brittle crystalline freeze crackles
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'highpass',
        f0: 3400,
        f1: 1850,
        q: 1.2,
        dur: 0.56,
        peak: 0.2 * g,
        attack: 0.015,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 4200,
        f1: 2200,
        q: 2.1,
        dur: 0.44,
        peak: 0.12 * g,
        delay: 0.04,
      });
      const crackles = [0.06, 0.13, 0.21, 0.3];
      for (let i = 0; i < crackles.length; i++) {
        _fm(ctx, dest, {
          c0: 1900 + i * 320,
          c1: 2800 + i * 240,
          modFreq: 420 + i * 75,
          modDepth: 260,
          dur: 0.075,
          peak: 0.065 * g,
          delay: crackles[i],
          filterF0: 4800,
        });
      }
      _tone(ctx, dest, { type: 'sine', f0: 1760, f1: 2637.02, dur: 0.28, peak: 0.06 * g, delay: 0.12 });
      return true;
    }

    case 'market_trade': {
      // Pneumatic ledger stamp + crisp dual-chime exchange confirmation
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 1850, f1: 720, q: 1.8, dur: 0.06, peak: 0.1 * g });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 587.33,
        f1: 587.33,
        dur: 0.1,
        peak: 0.14 * g,
        delay: 0.02,
        filterType: 'lowpass',
        filterF0: 2800,
      });
      _tone(ctx, dest, { type: 'sine', f0: 880, f1: 880, dur: 0.13, peak: 0.14 * g, delay: 0.09 });
      _tone(ctx, dest, { type: 'sine', f0: 1174.66, f1: 1174.66, dur: 0.24, peak: 0.13 * g, delay: 0.17 });
      return true;
    }

    case 'edict_activate': {
      // Tactical decree broadcast squelch + authoritative fifth command pulse
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 1500, f1: 950, q: 2.2, dur: 0.07, peak: 0.09 * g });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 196,
        f1: 196,
        dur: 0.24,
        peak: 0.12 * g,
        delay: 0.02,
        filterType: 'lowpass',
        filterF0: 1350,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 293.66,
        f1: 293.66,
        dur: 0.28,
        peak: 0.13 * g,
        delay: 0.06,
        filterType: 'lowpass',
        filterF0: 2100,
      });
      _tone(ctx, dest, { type: 'sine', f0: 587.33, f1: 783.99, dur: 0.34, peak: 0.12 * g, delay: 0.14 });
      return true;
    }

    case 'wonder_stage': {
      // Monumental structural lock + ascending heroic harmonic triad & shimmer
      _tone(ctx, dest, { type: 'sine', f0: 98, f1: 36, dur: 0.42, peak: 0.26 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 760,
        f1: 140,
        q: 0.9,
        dur: 0.38,
        peak: 0.16 * g,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 261.63,
        f1: 261.63,
        dur: 0.45,
        peak: 0.12 * g,
        delay: 0.05,
        filterType: 'lowpass',
        filterF0: 2200,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 392.0,
        f1: 392.0,
        dur: 0.48,
        peak: 0.12 * g,
        delay: 0.13,
        filterType: 'lowpass',
        filterF0: 2600,
      });
      _tone(ctx, dest, { type: 'sine', f0: 523.25, f1: 523.25, dur: 0.56, peak: 0.14 * g, delay: 0.22 });
      _fm(ctx, dest, {
        c0: 783.99,
        c1: 1046.5,
        modFreq: 196,
        modDepth: 85,
        dur: 0.64,
        peak: 0.08 * g,
        delay: 0.28,
        filterF0: 3800,
      });
      return true;
    }

    case 'tow_hook': {
      // Pneumatic magnetic latch launch + metallic grapple clang + cable winch
      _tone(ctx, dest, { type: 'sine', f0: 180, f1: 68, dur: 0.12, peak: 0.18 * g, drive: true });
      _fm(ctx, dest, {
        c0: 680,
        c1: 410,
        modFreq: 215,
        modDepth: 340,
        dur: 0.18,
        peak: 0.15 * g,
        delay: 0.03,
        filterF0: 3100,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 2400,
        f1: 980,
        q: 2.4,
        dur: 0.12,
        peak: 0.11 * g,
        delay: 0.04,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 240,
        f1: 360,
        dur: 0.24,
        peak: 0.09 * g,
        delay: 0.11,
        filterType: 'bandpass',
        filterF0: 1200,
        filterF1: 1850,
        q: 1.6,
      });
      return true;
    }

    default:
      return false;
  }
}
