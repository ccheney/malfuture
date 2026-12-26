import type { SpatialListener, SfxManifestEntry } from '../audio.js';
import { AcousticField, type AcousticView, type PathLoss, type AcousticWeather } from './field.js';
import { EchoBank, MAX_EARLY_RETURNS } from './reflections.js';
import { propagation, type Emitter, type Propagation } from './propagation.js';

export interface WorldSound {
  source: Emitter;
  initial: Propagation;
  relativeGain: number;
  path: PathLoss;
  motion?: { x: number; z: number; vx: number; vz: number; start: number; duration: number };
}

export interface Connection {
  disconnect(): void;
}

/** Stereo first and second returns, then decorrelated scattering with a specified 60 dB decay. */
export function reflectionImpulse(ctx: BaseAudioContext, hard: boolean): AudioBuffer {
  const sr = ctx.sampleRate;
  const rt60 = hard ? 1.62 : 0.76;
  const pre = hard ? 0.018 : 0.038;
  const buffer = ctx.createBuffer(2, Math.ceil(sr * (rt60 + pre)), sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = 1051 + 321 * ch + Number(hard);
    let energy = 0;
    for (let i = Math.ceil(sr * pre); i < data.length; i++) {
      const t = i / sr - pre;
      seed = (Math.imul(1664525, seed) + 1013904223) | 0;
      data[i] = (seed / 2147483648) * Math.min(1, t * 42) * Math.exp((-6.908 * t) / rt60);
      energy += data[i] ** 2;
    }
    const normal = 0.76 / Math.sqrt(energy);
    for (let i = 0; i < data.length; i++) data[i] *= normal;
    const first = pre * (ch ? 1.23 : 1);
    const second = pre * (ch ? 1.71 : 2.02);
    data[Math.round(sr * first)] += 0.49;
    data[Math.round(sr * second)] += 0.31;
    data[Math.round(sr * (first + second))] += 0.18;
  }
  return buffer;
}

function reflectionBus(ctx: BaseAudioContext, output: AudioNode, hard: boolean): AudioNode {
  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = reflectionImpulse(ctx, hard);
  const absorb = ctx.createBiquadFilter();
  absorb.type = 'lowpass';
  absorb.frequency.value = hard ? 4300 : 2400;
  absorb.Q.value = -3;
  convolver.connect(absorb);
  absorb.connect(output);
  return convolver;
}

interface Route {
  refs: number;
  echoes?: ReturnType<EchoBank['connect']>;
  layers?: Set<{ src: AudioBufferSourceNode; level: GainNode; kind: 'horizon' | 'canyon'; base: number }>;
  input: BiquadFilterNode;
  filter: BiquadFilterNode;
  dry: GainNode;
  pan?: StereoPannerNode;
  head?: PannerNode;
  soft?: GainNode;
  hard?: GainNode;
  next: number;
}

// Do not accumulate identical automation events while sources and the camera are stationary.
const lastTarget = new WeakMap<AudioParam, number>();
function steer(param: AudioParam, value: number, now: number, snap: boolean) {
  if (!snap && lastTarget.get(param) === value) return;
  lastTarget.set(param, value);
  if (snap) {
    param.cancelScheduledValues(0);
    param.setValueAtTime(value, now);
  } else param.setTargetAtTime(value, now, 0.035);
}

/** One object per admitted event, shared by its recording and all procedural layers. */
export class WorldMixer {
  readonly field = new AcousticField();
  private readonly ctx: BaseAudioContext;
  private readonly routes = new Map<WorldSound, Route>();
  // Gain and pan are memoryless. Recycle them, but never reuse a started source or a filter with history.
  private readonly gains: GainNode[] = [];
  private readonly panners: StereoPannerNode[] = [];
  private readonly early: EchoBank;
  private listener?: SpatialListener;
  private weather?: AcousticWeather;
  private readonly open: AudioNode;
  private readonly output: AudioNode;
  private city?: AudioNode;
  pressure = 0;
  private shed = 0;
  private heads = 0;
  private readonly layers = { canyon: { active: 0, last: -Infinity }, horizon: { active: 0, last: -Infinity } };
  private cursor = 0;

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.early = new EchoBank(ctx, output);
    this.open = reflectionBus(ctx, output, false);
    this.output = output;
  }

  connectReverb(send: AudioNode): void {
    send.connect(this.open);
  }

  dispose(): void {
    for (const [sound, route] of this.routes) this.close(sound, route);
    this.early.reset();
    this.open.disconnect();
    this.city?.disconnect();
    this.city = undefined;
    this.gains.length = this.panners.length = 0;
  }

  get stats() {
    return {
      objects: this.routes.size,
      binaural: this.heads,
      probes: this.field.queries,
      earlyReturns: this.early.count,
      distantLayers: this.layers.horizon.active + this.layers.canyon.active,
    };
  }

  setShed(shed: number): void {
    this.shed = shed;
    if (shed && this.city) {
      for (const route of this.routes.values()) route.hard?.disconnect();
      this.city.disconnect();
      this.city = undefined;
    }
  }

  update(view: AcousticView | null, fullVision: boolean, ear: SpatialListener, shed: number) {
    const now = this.ctx.currentTime;
    this.setShed(shed);
    this.listener = ear;
    this.weather = view?.weather;
    const reset = this.field.begin(view, fullVision, ear, now, shed);
    if (reset) {
      this.layers.canyon.last = this.layers.horizon.last = -Infinity;
      this.early.reset();
    }
    for (const [sound, route] of this.routes) {
      if (reset) {
        this.close(sound, route);
      } else if (route.next <= now) {
        const { source, motion } = sound;
        if (motion) {
          const elapsed = Math.min(motion.duration, Math.max(0, now - motion.start));
          source.x = motion.x + elapsed * motion.vx;
          source.z = motion.z + elapsed * motion.vz;
          if (elapsed >= motion.duration) sound.motion = undefined;
        }
        sound.path = this.field.trace(ear, source.x, source.z, source.elevation ?? 0, sound.path);
        const current = propagation(ear, source, sound.path, this.pressure, this.weather);
        sound.relativeGain = current.gain / Math.max(0.025, sound.initial.gain);
        this.mix(route, current, sound.initial.gain, false);
        route.next = now + (shed ? 0.12 : motion ? 0.024 : 0.06);
      }
    }
    return reset;
  }

  locate(ear: SpatialListener, source: Emitter): WorldSound {
    const path = this.field.trace(ear, source.x, source.z, source.elevation ?? 0);
    return {
      source: { ...source },
      initial: propagation(ear, source, path, this.pressure, this.weather),
      path,
      relativeGain: 1,
    };
  }

  /** Interpolate between measured positions on the audio clock, independently of simulation tick rate. */
  move(sound: WorldSound, x: number, z: number, duration: number) {
    const source = sound.source;
    const now = this.ctx.currentTime;
    sound.motion = {
      x: source.x,
      z: source.z,
      vx: (x - source.x) / duration,
      vz: (z - source.z) / duration,
      start: now,
      duration,
    };
    const route = this.routes.get(sound);
    if (route) route.next = now;
  }

  private mix(r: Route, p: Propagation, gain: number, snap: boolean) {
    const now = this.ctx.currentTime;
    // Upstream gain already includes the initial loudness for voice arbitration.
    const scale = 1 / Math.max(0.025, gain);
    steer(r.input.frequency, p.airFreq, now, snap);
    if (r.echoes) this.early.steer(r.echoes, p.gain * scale * (0.7 + p.stone * 0.4), snap);
    if (r.layers) for (const layer of r.layers) steer(layer.level.gain, layer.base * p[layer.kind], now, snap);
    steer(r.dry.gain, (r.soft ? p.direct : p.gain) * scale, now, snap);
    steer(r.filter.frequency, p.cutoff, now, snap);
    if (r.soft) steer(r.soft.gain, p.wet * scale * (r.hard ? Math.sqrt(1 - p.stone) : 1), now, snap);
    if (r.hard) steer(r.hard.gain, p.wet * scale * Math.sqrt(p.stone), now, snap);
    if (r.pan) steer(r.pan.pan, p.pan, now, snap);
    if (r.head) {
      steer(r.head.positionX, p.right, now, snap);
      steer(r.head.positionY, p.y, now, snap);
      steer(r.head.positionZ, p.back, now, snap);
    }
  }

  /** Fade every layer of a stolen event, including any accent scheduled for a later arrival. */
  retire(sound: WorldSound) {
    const route = this.routes.get(sound);
    if (!route) return;
    const now = this.ctx.currentTime;
    route.next = Infinity;
    if (route.echoes) this.early.steer(route.echoes, 0, false);
    for (const node of [route.dry, route.soft, route.hard]) node?.gain.setTargetAtTime(0, now, 0.005);
    if (route.layers) for (const layer of route.layers) layer.src.stop(now + 0.025);
  }

  private create(sound: WorldSound, destination: AudioNode): Route {
    const ctx = this.ctx;
    const input = ctx.createBiquadFilter();
    input.channelCountMode = 'explicit';
    input.channelCount = 1;
    input.type = 'lowpass';
    input.Q.value = -3;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = -3;
    const dry = this.gains.pop() ?? ctx.createGain();
    input.connect(filter);
    filter.connect(dry);
    const r: Route = { refs: 0, input, filter, dry, next: ctx.currentTime + 0.04 + (this.cursor++ % 4) * 0.012 };
    if (
      !this.shed &&
      !sound.source.work &&
      this.heads < 4 &&
      sound.initial.dist < 36 &&
      typeof ctx.createPanner === 'function'
    ) {
      const head = ctx.createPanner();
      if (head.positionX) {
        head.panningModel = 'HRTF';
        head.rolloffFactor = 0;
        r.head = head;
        this.heads++;
      }
    }
    if (!r.head && typeof ctx.createStereoPanner === 'function') r.pan = this.panners.pop() ?? ctx.createStereoPanner();
    const panner = r.head ?? r.pan;
    if (panner) {
      dry.connect(panner);
      panner.connect(destination);
    } else dry.connect(destination);
    if (this.shed < 2) {
      r.soft = this.gains.pop() ?? ctx.createGain();
      input.connect(r.soft);
      r.soft.connect(this.open);
      if (!this.shed) {
        r.hard = this.gains.pop() ?? ctx.createGain();
        input.connect(r.hard);
        r.hard.connect((this.city ??= reflectionBus(ctx, this.output, true)));
      }
    }
    if (
      this.listener &&
      !this.shed &&
      sound.source.heavy &&
      sound.initial.dist <= 54 &&
      (sound.source.elevation ?? 0) < 3 &&
      this.early.count < MAX_EARLY_RETURNS
    ) {
      const paths = this.field.reflections(this.listener, sound.source.x, sound.source.z);
      if (paths.length) r.echoes = this.early.connect(input, paths);
    }
    this.mix(r, sound.initial, sound.initial.gain, true);
    this.routes.set(sound, r);
    return r;
  }

  connect(sound: WorldSound, input: AudioNode, destination: AudioNode): Connection {
    const route = this.routes.get(sound) ?? this.create(sound, destination);
    input.connect(route.input);
    route.refs++;
    return {
      disconnect: () => {
        if (--route.refs === 0 && this.routes.get(sound) === route) this.close(sound, route);
      },
    };
  }

  private close(sound: WorldSound, route: Route) {
    this.routes.delete(sound);
    if (route.echoes) this.early.release(route.echoes);
    if (route.head) this.heads--;
    if (route.layers) for (const layer of route.layers) layer.src.stop();
    if (route.pan && this.panners.length < 12) this.panners.push(route.pan);
    for (const node of [route.dry, route.soft, route.hard]) if (node && this.gains.length < 36) this.gains.push(node);
    for (const node of [route.input, route.filter, route.dry, route.head, route.pan, route.soft, route.hard])
      node?.disconnect();
  }

  addPerspective(
    kind: 'horizon' | 'canyon',
    sound: WorldSound,
    buffer: AudioBuffer | undefined,
    start: number,
    profile: SfxManifestEntry
  ) {
    const route = this.routes.get(sound);
    const ctx = this.ctx;
    const pool = this.layers[kind];
    const weight = sound.initial[kind];
    if (
      !route ||
      !buffer ||
      weight < 0.05 ||
      this.shed ||
      pool.active >= profile.maxConcurrent ||
      ctx.currentTime - pool.last < (kind === 'horizon' ? 0.42 : 0.85)
    )
      return;
    pool.last = ctx.currentTime;
    pool.active++;
    const src = ctx.createBufferSource();
    const level = ctx.createGain();
    const layer = { src, level, kind, base: profile.gain * sound.initial.gain };
    (route.layers ??= new Set()).add(layer);
    src.buffer = buffer;
    src.playbackRate.value = (kind === 'canyon' ? 0.78 : 0.94) + (Math.random() * 2 - 1) * profile.jitter;
    level.gain.value = layer.base * weight;
    src.connect(level);
    level.connect(route.input);
    route.refs++;
    src.onended = () => {
      route.layers?.delete(layer);
      src.disconnect();
      level.disconnect();
      pool.active--;
      if (--route.refs === 0 && this.routes.get(sound) === route) this.close(sound, route);
    };
    src.start(start + (kind === 'horizon' ? 0.035 : 0.018));
  }
}
