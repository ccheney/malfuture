import type { SpatialListener, SfxManifestEntry } from '../audio.js';
import { AcousticField, type AcousticView } from './field.js';
import { propagation, type Emitter, type Propagation } from './propagation.js';

export interface WorldSound {
  source: Emitter;
  initial: Propagation;
  relativeGain: number;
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
  horizon?: AudioBufferSourceNode;
  input: BiquadFilterNode;
  filter: BiquadFilterNode;
  dry: GainNode;
  pan?: StereoPannerNode;
  head?: PannerNode;
  soft?: GainNode;
  hard?: GainNode;
  next: number;
}

function steer(param: AudioParam, value: number, now: number, snap: boolean) {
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
  private readonly open: AudioNode;
  private readonly city: AudioNode;
  pressure = 0;
  private shed = 0;
  private heads = 0;
  private horizonCount = 0;
  private lastHorizon = -Infinity;
  private cursor = 0;

  constructor(ctx: BaseAudioContext, output: AudioNode) {
    this.ctx = ctx;
    this.open = reflectionBus(ctx, output, false);
    this.city = reflectionBus(ctx, output, true);
  }

  get stats() {
    return {
      objects: this.routes.size,
      binaural: this.heads,
      probes: this.field.queries,
      distantLayers: this.horizonCount,
    };
  }

  update(view: AcousticView | null, fullVision: boolean, ear: SpatialListener, shed: number) {
    const now = this.ctx.currentTime;
    this.shed = shed;
    const reset = this.field.begin(view, fullVision, ear, now, shed);
    if (reset) this.lastHorizon = -Infinity;
    for (const [sound, route] of this.routes) {
      if (reset) {
        this.close(sound, route);
      } else if (route.next <= now) {
        const current = this.measure(ear, sound.source);
        sound.relativeGain = current.gain / Math.max(0.025, sound.initial.gain);
        this.mix(route, current, sound.initial.gain, false);
        route.next = now + (shed ? 0.12 : 0.06);
      }
    }
    return reset;
  }

  private measure(ear: SpatialListener, source: Emitter) {
    const path = this.field.trace(ear, source.x, source.z, source.elevation ?? 0);
    return propagation(ear, source, path, this.pressure);
  }

  locate(ear: SpatialListener, source: Emitter): WorldSound {
    return { source, initial: this.measure(ear, source), relativeGain: 1 };
  }

  private mix(r: Route, p: Propagation, gain: number, snap: boolean) {
    const now = this.ctx.currentTime;
    // Upstream gain already includes the initial loudness for voice arbitration.
    const scale = 1 / Math.max(0.025, gain);
    steer(r.input.frequency, p.airFreq, now, snap);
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
    for (const node of [route.dry, route.soft, route.hard]) node?.gain.setTargetAtTime(0, now, 0.005);
    route.horizon?.stop(now + 0.025);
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
        r.hard.connect(this.city);
      }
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
    if (route.head) this.heads--;
    if (route.horizon) route.horizon.stop();
    if (route.pan && this.panners.length < 12) this.panners.push(route.pan);
    for (const node of [route.dry, route.soft, route.hard]) if (node && this.gains.length < 36) this.gains.push(node);
    for (const node of [route.input, route.filter, route.dry, route.head, route.pan, route.soft, route.hard])
      node?.disconnect();
  }

  addHorizon(sound: WorldSound, buffer: AudioBuffer | undefined, start: number, profile: SfxManifestEntry) {
    const { horizon, gain } = sound.initial;
    const route = this.routes.get(sound);
    const ctx = this.ctx;
    if (
      !route ||
      !buffer ||
      horizon < 0.05 ||
      this.shed ||
      this.horizonCount >= profile.maxConcurrent ||
      ctx.currentTime - this.lastHorizon < 0.42
    )
      return;
    this.lastHorizon = ctx.currentTime;
    this.horizonCount++;
    const tail = ctx.createBufferSource();
    route.horizon = tail;
    tail.buffer = buffer;
    tail.playbackRate.value = 0.94 + (Math.random() * 2 - 1) * profile.jitter;
    const level = ctx.createGain();
    level.gain.value = profile.gain * horizon * gain;
    tail.connect(level);
    level.connect(route.input);
    route.refs++;
    tail.onended = () => {
      route.horizon = undefined;
      tail.disconnect();
      level.disconnect();
      this.horizonCount--;
      if (--route.refs === 0 && this.routes.get(sound) === route) this.close(sound, route);
    };
    tail.start(start + 0.035);
  }
}
