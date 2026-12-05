/**
 * Expansion Audio Manifest, Voice Cues, Cataclysm Music & Web Audio Synth Fallbacks.
 * Standalone module wired into audio.js / music.js by coordinator.
 *
 * Exports:
 * - EXPANSION_SFX_MANIFEST
 * - EXPANSION_VOICE_CUES
 * - EXPANSION_VOICE_COOLDOWNS
 * - EXPANSION_MUSIC_TRACKS
 * - playExpansionSynthFallback(ctx, dest, cue, gain)
 */

export interface ExpansionSfxManifestEntry {
  urls: readonly string[];
  gain: number;
  jitter: number;
  maxConcurrent: number;
  postEndGapSec?: number;
}

export interface ExpansionMusicTrack {
  id: string;
  title: string;
  url: string;
  bpm: number;
  mood: 'ambient' | 'battle' | 'cataclysm' | string;
  tag: string;
  available: boolean;
}

interface SynthContextResources {
  whiteNoise: AudioBuffer;
  warmNoise: AudioBuffer;
  brownNoise: AudioBuffer;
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

export const EXPANSION_SFX_MANIFEST: Record<string, ExpansionSfxManifestEntry> = {
  orbital_reentry: {
    urls: ['./assets/sfx/orbital_reentry.mp3'],
    gain: 0.78,
    jitter: 0.03,
    maxConcurrent: 1,
  },
  orbital_impact: {
    urls: ['./assets/sfx/orbital_impact.mp3'],
    gain: 0.88,
    jitter: 0.03,
    maxConcurrent: 1,
  },
  wreckage_fire: {
    urls: ['./assets/sfx/wreckage_fire.mp3'],
    gain: 0.44,
    jitter: 0.05,
    maxConcurrent: 2,
    postEndGapSec: 0.4,
  },
  relic_pickup: {
    urls: ['./assets/sfx/relic_pickup.mp3', './assets/sfx/relic_pickup_v2.mp3', './assets/sfx/relic_pickup_v3.mp3'],
    gain: 0.74,
    jitter: 0.02,
    maxConcurrent: 2,
  },
  relic_alert: {
    urls: ['./assets/sfx/relic_alert.mp3', './assets/sfx/relic_alert_v2.mp3', './assets/sfx/relic_alert_v3.mp3'],
    gain: 0.68,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  cache_pickup: {
    urls: ['./assets/sfx/cache_pickup.mp3', './assets/sfx/cache_pickup_v2.mp3', './assets/sfx/cache_pickup_v3.mp3'],
    gain: 0.7,
    jitter: 0.03,
    maxConcurrent: 2,
  },
  crate_alarm: {
    urls: ['./assets/sfx/crate_alarm.mp3'],
    gain: 0.62,
    jitter: 0.02,
    maxConcurrent: 1,
  },
  ion_thunder: {
    urls: ['./assets/sfx/ion_thunder.mp3', './assets/sfx/ion_thunder_v2.mp3', './assets/sfx/ion_thunder_v3.mp3'],
    gain: 0.76,
    jitter: 0.05,
    maxConcurrent: 2,
  },
  maglev_horn: {
    urls: ['./assets/sfx/maglev_horn.mp3'],
    // Every train docking sounds this horn, so it stays well under combat and alerts.
    gain: 0.3,
    jitter: 0.04,
    maxConcurrent: 1,
  },
  bridge_collapse: {
    urls: [
      './assets/sfx/bridge_collapse.mp3',
      './assets/sfx/bridge_collapse_v2.mp3',
      './assets/sfx/bridge_collapse_v3.mp3',
    ],
    gain: 0.82,
    jitter: 0.04,
    maxConcurrent: 2,
  },
  bridge_holo: {
    urls: ['./assets/sfx/bridge_holo.mp3'],
    gain: 0.66,
    jitter: 0.03,
    maxConcurrent: 2,
  },
};

export const EXPANSION_VOICE_CUES: readonly string[] = [
  'relic_detected',
  'relic_secured',
  'enemy_relic',
  'cache_recovered',
  'tech_captured',
  'orbital_warning',
  'ion_storm',
  'bridge_destroyed',
];

// Expansion cue tiers live in VOICE_PRIORITY (audio.ts) with the rest of the announcer table.

export const EXPANSION_VOICE_COOLDOWNS: Record<string, number> = {
  orbital_warning: 18,
  ion_storm: 18,
  enemy_relic: 14,
  relic_detected: 10,
  relic_secured: 6,
  bridge_destroyed: 8,
  tech_captured: 6,
  cache_recovered: 4,
};

export const EXPANSION_MUSIC_TRACKS: Record<string, ExpansionMusicTrack> = {
  'dreadnought-fall': {
    id: 'dreadnought-fall',
    title: 'Dreadnought Fall',
    url: './assets/music/dreadnought-fall.mp3',
    bpm: 146,
    mood: 'cataclysm',
    tag: 'Orbital Cataclysm',
    available: true,
  },
  'singularity-chase': {
    id: 'singularity-chase',
    title: 'Singularity Chase',
    url: './assets/music/singularity-chase.mp3',
    bpm: 152,
    mood: 'cataclysm',
    tag: 'Relic Heist',
    available: true,
  },
  'ion-maelstrom': {
    id: 'ion-maelstrom',
    title: 'Ion Maelstrom',
    url: './assets/music/ion-maelstrom.mp3',
    bpm: 144,
    mood: 'cataclysm',
    tag: 'Ion Cataclysm',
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

  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const seconds = 1.6;
  const len = Math.floor(sampleRate * seconds);

  const makeNoise = (mode: 'white' | 'warm' | 'brown'): AudioBuffer => {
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

export interface SynthFallbackOpts {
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
  const res = _getContextResources(ctx);
  const t0 = (ctx.currentTime || 0) + delay;
  const d = Math.max(0.02, dur);
  const src = ctx.createBufferSource();
  src.buffer = mode === 'brown' ? res.brownNoise : mode === 'white' ? res.whiteNoise : res.warmNoise;

  const filt = ctx.createBiquadFilter();
  filt.type = filterType;
  filt.Q.value = q;
  filt.frequency.setValueAtTime(Math.max(40, f0), t0);
  if (Math.abs(f1 - f0) > 1) {
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + d);
  }

  const gainNode = ctx.createGain();
  const atk = attack ?? Math.min(0.012, d * 0.25);
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.linearRampToValueAtTime(clamp(peak, 0.001, 1.0), t0 + atk);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

  const cleanup: AudioNode[] = [src, filt, gainNode];
  src.connect(filt);
  filt.connect(gainNode);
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
 * Crisp procedural Web Audio synth fallback for every expansion SFX, alarm, and voice cue.
 */
export function playExpansionSynthFallback(
  ctx: BaseAudioContext,
  dest: AudioNode,
  cue: string,
  gain = 1.0,
  opts?: SynthFallbackOpts
): boolean {
  if (!ctx || !dest || ctx.state === 'closed') return false;
  if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return false;
  }

  const key = String(cue || '').toLowerCase();
  const g = clamp(Number.isFinite(gain) ? gain : 1.0, 0.0, 1.5);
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
    const ok = _playExpansionCue(ctx, dest, key, g);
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

function _playExpansionCue(ctx: BaseAudioContext, dest: AudioNode, key: string, g: number): boolean {
  switch (key) {
    case 'orbital_reentry': {
      // 3.4s Multi-stage supersonic plasma descent shriek, atmospheric pressure roar, dual sonic booms & pre-impact sub swell
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 1180,
        f1: 92,
        dur: 3.1,
        peak: 0.18 * g,
        filterType: 'bandpass',
        filterF0: 2600,
        filterF1: 240,
        q: 1.7,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 2100,
        f1: 140,
        q: 0.9,
        dur: 3.4,
        peak: 0.32 * g,
        attack: 0.12,
        drive: true,
      });
      // Dual supersonic shock-cone booms
      for (const boomDelay of [0.65, 1.95]) {
        _tone(ctx, dest, {
          type: 'sine',
          f0: 145,
          f1: 24,
          dur: 0.65,
          peak: 0.34 * g,
          delay: boomDelay,
          drive: true,
        });
        _noise(ctx, dest, {
          mode: 'white',
          filterType: 'bandpass',
          f0: 1800,
          f1: 260,
          q: 1.2,
          dur: 0.42,
          peak: 0.2 * g,
          delay: boomDelay,
        });
      }
      _fm(ctx, dest, {
        c0: 420,
        c1: 58,
        modFreq: 96,
        modDepth: 230,
        dur: 2.4,
        peak: 0.14 * g,
        delay: 0.25,
        filterF0: 1650,
        filterF1: 210,
        drive: true,
      });
      // Pre-impact ominous sub-bass swell leading into touchdown
      _tone(ctx, dest, {
        type: 'sine',
        f0: 32,
        f1: 84,
        dur: 1.15,
        peak: 0.32 * g,
        delay: 2.25,
        attack: 0.45,
        drive: true,
      });
      return true;
    }

    case 'orbital_impact': {
      // 3.4s Apocalyptic seismic impact: sub-bass drop, blinding shock crack, pyroclastic roar & tearing hull shear
      _tone(ctx, dest, { type: 'sine', f0: 130, f1: 18, dur: 2.1, peak: 0.42 * g, drive: true });
      _tone(ctx, dest, { type: 'triangle', f0: 68, f1: 21, dur: 2.8, peak: 0.32 * g, delay: 0.04, drive: true });
      // Initial supersonic shockwave snap
      _noise(ctx, dest, {
        mode: 'white',
        filterType: 'highpass',
        f0: 950,
        f1: 320,
        q: 0.8,
        dur: 0.38,
        peak: 0.28 * g,
        drive: true,
      });
      // Sustained pyroclastic blast wave roar
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 1650,
        f1: 68,
        q: 0.85,
        dur: 2.6,
        peak: 0.38 * g,
        drive: true,
      });
      // Tearing battleship steel hull shear FM crunch
      _fm(ctx, dest, {
        c0: 260,
        c1: 34,
        modFreq: 62,
        modDepth: 260,
        dur: 1.45,
        peak: 0.2 * g,
        delay: 0.02,
        filterF0: 1450,
        filterF1: 160,
        drive: true,
      });
      // Staggered secondary debris & fireball eruptions
      for (const tailDelay of [0.6, 1.05, 1.55]) {
        _noise(ctx, dest, {
          mode: 'warm',
          filterType: 'bandpass',
          f0: 1600 - tailDelay * 450,
          f1: 180,
          q: 1.1,
          dur: 0.95,
          peak: 0.2 * g,
          delay: tailDelay,
          drive: true,
        });
        _tone(ctx, dest, {
          type: 'sine',
          f0: 92,
          f1: 24,
          dur: 0.72,
          peak: 0.22 * g,
          delay: tailDelay,
          drive: true,
        });
      }
      return true;
    }

    case 'orbital_aftershock': {
      // 1.9s Secondary dreadnought reactor breach detonation + plasma surge + buckling wreckage groan
      _tone(ctx, dest, { type: 'sine', f0: 105, f1: 20, dur: 1.55, peak: 0.36 * g, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 1300,
        f1: 95,
        q: 0.9,
        dur: 1.85,
        peak: 0.3 * g,
        drive: true,
      });
      _fm(ctx, dest, {
        c0: 310,
        c1: 52,
        modFreq: 48,
        modDepth: 210,
        dur: 1.2,
        peak: 0.16 * g,
        delay: 0.05,
        filterF0: 1200,
        filterF1: 190,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 2100,
        f1: 380,
        q: 1.4,
        dur: 0.85,
        peak: 0.16 * g,
        delay: 0.28,
      });
      return true;
    }

    case 'wreckage_fire': {
      // Smoldering industrial blaze + staggered metallic crackles
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 420,
        f1: 240,
        q: 0.9,
        dur: 0.95,
        peak: 0.12 * g,
        attack: 0.06,
      });
      const crackleDelays = [0.04, 0.18, 0.31, 0.52, 0.71];
      for (let i = 0; i < crackleDelays.length; i++) {
        _noise(ctx, dest, {
          mode: 'white',
          filterType: 'bandpass',
          f0: 2100 + i * 280,
          f1: 950,
          q: 2.6,
          dur: 0.045,
          peak: 0.08 * g,
          delay: crackleDelays[i],
        });
      }
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 96,
        f1: 72,
        dur: 0.45,
        peak: 0.05 * g,
        delay: 0.12,
        filterType: 'lowpass',
        filterF0: 320,
      });
      return true;
    }

    case 'relic_pickup': {
      // Magnetic core clamp + ascending crystalline singularity triad
      _tone(ctx, dest, { type: 'sine', f0: 190, f1: 78, dur: 0.09, peak: 0.16 * g, drive: true });
      _tone(ctx, dest, { type: 'sine', f0: 523.25, f1: 523.25, dur: 0.22, peak: 0.13 * g, delay: 0.04 });
      _tone(ctx, dest, { type: 'sine', f0: 659.25, f1: 659.25, dur: 0.24, peak: 0.13 * g, delay: 0.12 });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 1046.5,
        f1: 1174.66,
        dur: 0.42,
        peak: 0.14 * g,
        delay: 0.2,
        filterType: 'lowpass',
        filterF0: 3400,
      });
      _fm(ctx, dest, { c0: 1046.5, c1: 1568, modFreq: 261.6, modDepth: 110, dur: 0.46, peak: 0.065 * g, delay: 0.22 });
      return true;
    }

    case 'relic_alert':
    case 'relic_detected':
    case 'enemy_relic': {
      // Resonant quantum singularity radar pulse
      const urgent = key === 'enemy_relic';
      const base = urgent ? 740 : 880;
      _tone(ctx, dest, { type: 'sine', f0: base, f1: base * 1.5, dur: 0.14, peak: 0.14 * g });
      _tone(ctx, dest, {
        type: 'sine',
        f0: base * 1.5,
        f1: base * (urgent ? 1.25 : 2.0),
        dur: 0.24,
        peak: 0.13 * g,
        delay: 0.15,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 110,
        f1: 75,
        dur: 0.34,
        peak: 0.1 * g,
        delay: 0.02,
        filterType: 'lowpass',
        filterF0: 420,
      });
      return true;
    }

    case 'relic_secured':
    case 'tech_captured': {
      // Tactical objective secured harmonic fanfare
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 440,
        f1: 440,
        dur: 0.13,
        peak: 0.12 * g,
        filterType: 'lowpass',
        filterF0: 2200,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 554.37,
        f1: 554.37,
        dur: 0.14,
        peak: 0.12 * g,
        delay: 0.1,
        filterType: 'lowpass',
        filterF0: 2400,
      });
      _tone(ctx, dest, { type: 'sine', f0: 880, f1: 880, dur: 0.28, peak: 0.14 * g, delay: 0.2 });
      return true;
    }

    case 'cache_pickup':
    case 'cache_recovered': {
      // Pneumatic latch release + bright digital confirmation chime
      _noise(ctx, dest, { mode: 'warm', filterType: 'bandpass', f0: 2200, f1: 900, q: 1.8, dur: 0.09, peak: 0.11 * g });
      _tone(ctx, dest, { type: 'sine', f0: 587.33, f1: 587.33, dur: 0.11, peak: 0.13 * g, delay: 0.04 });
      _tone(ctx, dest, { type: 'sine', f0: 880, f1: 880, dur: 0.22, peak: 0.14 * g, delay: 0.12 });
      return true;
    }

    case 'crate_alarm': {
      // Two-tone supply drop klaxon + radar sweep
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 740,
        f1: 720,
        dur: 0.12,
        peak: 0.14 * g,
        filterType: 'lowpass',
        filterF0: 2100,
      });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 554.37,
        f1: 540,
        dur: 0.15,
        peak: 0.14 * g,
        delay: 0.15,
        filterType: 'lowpass',
        filterF0: 1900,
      });
      _tone(ctx, dest, { type: 'sine', f0: 1108.73, f1: 1480, dur: 0.16, peak: 0.08 * g, delay: 0.3 });
      return true;
    }

    case 'ion_thunder':
    case 'ion_storm': {
      // High-voltage plasma arc snap + rolling electromagnetic thunder
      _noise(ctx, dest, { mode: 'white', filterType: 'highpass', f0: 2400, f1: 680, q: 1.1, dur: 0.11, peak: 0.2 * g });
      _fm(ctx, dest, {
        c0: 1850,
        c1: 310,
        modFreq: 210,
        modDepth: 480,
        dur: 0.22,
        peak: 0.14 * g,
        filterF0: 3600,
        filterF1: 720,
        drive: true,
      });
      _tone(ctx, dest, { type: 'sine', f0: 96, f1: 24, dur: 0.92, peak: 0.26 * g, delay: 0.06, drive: true });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 780,
        f1: 110,
        q: 0.85,
        dur: 1.05,
        peak: 0.24 * g,
        delay: 0.07,
        drive: true,
      });
      return true;
    }

    case 'maglev_horn': {
      // Heavy industrial dual-tone maglev air-horn + electromagnetic rail hum. Kept low like its
      // sample (gain 0.3): every train docking sounds it.
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 146.83,
        f1: 142.0,
        dur: 0.72,
        peak: 0.065 * g,
        attack: 0.04,
        filterType: 'lowpass',
        filterF0: 920,
        filterF1: 680,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 207.65,
        f1: 201.0,
        dur: 0.7,
        peak: 0.05 * g,
        attack: 0.045,
        filterType: 'lowpass',
        filterF0: 1050,
        filterF1: 740,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 340,
        f1: 180,
        q: 1.4,
        dur: 0.78,
        peak: 0.037 * g,
        attack: 0.05,
      });
      return true;
    }

    case 'bridge_collapse':
    case 'bridge_destroyed': {
      // Tension cable snap + groaning girders + concrete crash
      _fm(ctx, dest, {
        c0: 920,
        c1: 180,
        modFreq: 145,
        modDepth: 260,
        dur: 0.24,
        peak: 0.15 * g,
        filterF0: 2800,
        filterF1: 520,
        drive: true,
      });
      _tone(ctx, dest, {
        type: 'sawtooth',
        f0: 128,
        f1: 38,
        dur: 0.75,
        peak: 0.18 * g,
        delay: 0.06,
        filterType: 'lowpass',
        filterF0: 540,
        filterF1: 130,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'brown',
        filterType: 'lowpass',
        f0: 880,
        f1: 95,
        q: 0.9,
        dur: 1.1,
        peak: 0.26 * g,
        delay: 0.1,
        drive: true,
      });
      _noise(ctx, dest, {
        mode: 'warm',
        filterType: 'bandpass',
        f0: 1650,
        f1: 380,
        q: 1.2,
        dur: 0.55,
        peak: 0.12 * g,
        delay: 0.18,
      });
      return true;
    }

    case 'bridge_holo': {
      // Ascending cybernetic hard-light shimmer + solidifying synth lock
      _tone(ctx, dest, { type: 'sine', f0: 110, f1: 165, dur: 0.35, peak: 0.12 * g, attack: 0.04 });
      _tone(ctx, dest, { type: 'sine', f0: 440, f1: 660, dur: 0.42, peak: 0.1 * g, attack: 0.05 });
      _tone(ctx, dest, {
        type: 'triangle',
        f0: 660,
        f1: 990,
        dur: 0.48,
        peak: 0.09 * g,
        delay: 0.06,
        attack: 0.05,
        filterType: 'lowpass',
        filterF0: 2800,
      });
      _fm(ctx, dest, {
        c0: 880,
        c1: 1320,
        modFreq: 220,
        modDepth: 95,
        dur: 0.52,
        peak: 0.075 * g,
        delay: 0.1,
        filterF0: 3600,
      });
      return true;
    }

    case 'orbital_warning': {
      // Urgent cataclysm dual-klaxon siren
      for (let i = 0; i < 2; i++) {
        const d = i * 0.24;
        _tone(ctx, dest, {
          type: 'sawtooth',
          f0: 640,
          f1: 420,
          dur: 0.19,
          peak: 0.13 * g,
          delay: d,
          filterType: 'lowpass',
          filterF0: 1850,
        });
      }
      _tone(ctx, dest, { type: 'sine', f0: 90, f1: 45, dur: 0.45, peak: 0.14 * g, drive: true });
      return true;
    }

    default:
      return false;
  }
}
