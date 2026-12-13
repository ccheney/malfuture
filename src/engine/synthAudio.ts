/**
 * Shared Web Audio synthesis, noise buffer, and context utilities used across
 * `audio.ts`, `ambienceAudio.ts`, `expansionAudio.ts`, and `wave2Audio.ts`.
 */
import { clamp } from './math.js';

export type NoiseMode = 'white' | 'warm' | 'pink' | 'brown';

export interface SynthContextResources {
  whiteNoise: AudioBuffer | null;
  warmNoise: AudioBuffer | null;
  brownNoise: AudioBuffer | null;
  driveCurve: Float32Array<ArrayBuffer>;
  driveByDest?: WeakMap<AudioNode, WaveShaperNode>;
}

export interface ToneOpts {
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

export interface FmOpts {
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

export interface NoiseOpts {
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

export interface SynthFallbackOpts {
  delay?: number;
  onComplete?: () => void;
  outMeta?: { durationSec: number; stopFn: () => void };
}

interface SynthCallTracker {
  delay: number;
  dest: AudioNode;
  ctx: BaseAudioContext;
  pending: number;
  maxDur: number;
  sources: Array<{ stop?: (when?: number) => void }>;
  onComplete?: () => void;
  completed: boolean;
}

const _ctxResources = new WeakMap<BaseAudioContext, SynthContextResources>();
let _activeTracker: SynthCallTracker | null = null;

export function getWindowAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

export function createProceduralNoiseBuffer(
  ctx: BaseAudioContext,
  seconds: number,
  mode: NoiseMode = 'white'
): AudioBuffer {
  const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  for (let i = 0; i < length; i++) {
    const w = Math.random() * 2 - 1;
    if (mode === 'white') {
      data[i] = w;
    } else if (mode === 'warm' || mode === 'pink') {
      b0 = 0.997 * b0 + w * 0.099;
      b1 = 0.985 * b1 + w * 0.145;
      b2 = 0.945 * b2 + w * 0.195;
      data[i] = clamp((b0 + b1 + b2 + w * 0.16) * 0.5, -1, 1);
    } else {
      brown = clamp(brown * 0.965 + w * 0.085, -1, 1);
      data[i] = clamp(brown * 2.2 + w * 0.05, -1, 1);
    }
  }
  return buffer;
}

function getContextResources(ctx: BaseAudioContext): SynthContextResources {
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
  const makeNoise = (mode: 'white' | 'warm' | 'brown'): AudioBuffer | null =>
    canBuffer ? createProceduralNoiseBuffer(ctx, 1.6, mode) : null;

  const curveLen = 257;
  const driveCurve = new Float32Array(curveLen);
  const amount = 1.85;
  const norm = Math.tanh(amount);
  for (let i = 0; i < curveLen; i++) {
    const x = (i * 2) / (curveLen - 1) - 1;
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

function disconnectNodes(nodes: ReadonlyArray<AudioNode | null | undefined>): void {
  for (let i = 0; i < nodes.length; i++) {
    try {
      nodes[i]?.disconnect?.();
    } catch {}
  }
}

function finishTrackerNode(tracker: SynthCallTracker | null): void {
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

function connectOut(ctx: BaseAudioContext, node: AudioNode, dest: AudioNode, drive = false): void {
  if (drive && typeof ctx.createWaveShaper === 'function') {
    const res = getContextResources(ctx);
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

function applyEnvelope(gainNode: GainNode, t0: number, atk: number, d: number, peak: number): void {
  gainNode.gain.setValueAtTime(0.0001, t0);
  gainNode.gain.linearRampToValueAtTime(clamp(peak, 0.001, 1.0), t0 + atk);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
}

function connectFiltered(
  ctx: BaseAudioContext,
  src: AudioNode,
  gainNode: GainNode,
  t0: number,
  d: number,
  cleanup: AudioNode[],
  filterType: BiquadFilterType | null,
  filterF0: number | null,
  filterF1: number | null,
  q: number,
  requireFreqDelta: boolean
): void {
  if (filterType && filterF0 && typeof ctx.createBiquadFilter === 'function') {
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, filterF0), t0);
    if (filterF1 && (!requireFreqDelta || Math.abs(filterF1 - filterF0) > 1)) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, filterF1), t0 + d);
    }
    src.connect(filt);
    filt.connect(gainNode);
    cleanup.push(filt);
  } else {
    src.connect(gainNode);
  }
}

function registerTrackedVoice(
  ctx: BaseAudioContext,
  gainNode: GainNode,
  dest: AudioNode,
  drive: boolean,
  delay: number,
  d: number,
  primary: AudioScheduledSourceNode,
  allSources: Array<{ stop?: (when?: number) => void }>,
  cleanup: AudioNode[]
): void {
  connectOut(ctx, gainNode, dest, drive);
  const tracker = _activeTracker;
  if (tracker) {
    tracker.pending += 1;
    tracker.maxDur = Math.max(tracker.maxDur, delay + d);
    tracker.sources.push(...allSources);
  }
  primary.onended = () => {
    disconnectNodes(cleanup);
    finishTrackerNode(tracker);
  };
}

export function synthTone(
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
  const t0 = (ctx.currentTime || 0) + (_activeTracker?.delay ?? 0) + delay;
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

  applyEnvelope(gainNode, t0, attack ?? Math.min(0.01, d * 0.25), d, peak);

  const cleanup: AudioNode[] = [osc, gainNode];
  connectFiltered(ctx, osc, gainNode, t0, d, cleanup, filterType, filterF0, filterF1, q, true);
  registerTrackedVoice(ctx, gainNode, dest, drive, delay, d, osc, [osc], cleanup);

  osc.start(t0);
  osc.stop(t0 + d + 0.02);
}

export function synthFm(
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
  const t0 = (ctx.currentTime || 0) + (_activeTracker?.delay ?? 0) + delay;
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

  applyEnvelope(gainNode, t0, Math.min(0.008, d * 0.2), d, peak);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);

  const cleanup: AudioNode[] = [carrier, mod, modGain, gainNode];
  connectFiltered(ctx, carrier, gainNode, t0, d, cleanup, filterF0 ? 'lowpass' : null, filterF0, filterF1, 1.0, false);
  registerTrackedVoice(ctx, gainNode, dest, drive, delay, d, carrier, [carrier, mod], cleanup);

  mod.start(t0);
  carrier.start(t0);
  mod.stop(t0 + d + 0.02);
  carrier.stop(t0 + d + 0.02);
}

export function synthNoise(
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
  const res = getContextResources(ctx);
  const buf = mode === 'brown' ? res.brownNoise : mode === 'white' ? res.whiteNoise : res.warmNoise;
  if (!buf) return;

  const t0 = (ctx.currentTime || 0) + (_activeTracker?.delay ?? 0) + delay;
  const d = Math.max(0.02, dur);
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const gainNode = ctx.createGain();
  applyEnvelope(gainNode, t0, attack ?? Math.min(0.012, d * 0.25), d, peak);

  const cleanup: AudioNode[] = [src, gainNode];
  connectFiltered(ctx, src, gainNode, t0, d, cleanup, filterType, f0, f1, q, true);
  registerTrackedVoice(ctx, gainNode, dest, drive, delay, d, src, [src], cleanup);

  const offset = Math.random() * 0.35;
  src.start(t0, offset, d + 0.03);
}

export function runSynthFallback(
  ctx: BaseAudioContext,
  dest: AudioNode,
  cue: string,
  gain: number,
  defaultGain: number,
  playCue: (ctx: BaseAudioContext, dest: AudioNode, key: string, g: number) => boolean,
  opts?: SynthFallbackOpts
): boolean {
  if (!ctx || !dest || ctx.state === 'closed') return false;
  if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return false;
  }

  const key = String(cue || '').toLowerCase();
  const g = clamp(Number.isFinite(gain) ? gain : defaultGain, 0.0, 1.5);
  if (g <= 0.002) return false;

  const tracker: SynthCallTracker = {
    dest,
    ctx,
    pending: 0,
    maxDur: 0.35,
    delay: opts?.delay ?? 0,
    sources: [],
    onComplete: opts?.onComplete,
    completed: false,
  };
  const prevTracker = _activeTracker;
  _activeTracker = tracker;
  try {
    const ok = playCue(ctx, dest, key, g);
    if (!ok) return false;
    if (opts?.outMeta) {
      opts.outMeta.durationSec = tracker.maxDur + tracker.delay;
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
