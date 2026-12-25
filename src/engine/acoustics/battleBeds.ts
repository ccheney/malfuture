import type { SpatialListener } from '../audio.js';
import { decodedTake, type Clip } from '../packedClips.js';
import { BattleEnvelope, type BattleActivity } from './battle.js';

type Layer = 'battle_rumble' | 'battle_reports';

interface Loop {
  source: AudioBufferSourceNode;
  level: GainNode;
  filter: BiquadFilterNode;
  pan?: StereoPannerNode;
}

/** Two pooled background channels separate from individually positioned objects. No shroud signal can reach the pan node. */
export class BattleBeds {
  pressure = 0;
  private readonly ctx: BaseAudioContext;
  private readonly output: AudioNode;
  private readonly samples: Map<string, Clip[]>;
  private readonly fallback: AudioBuffer;
  private envelope = new BattleEnvelope();
  private readonly loops = new Map<Layer, Loop>();
  private next = 0;
  private x = 0;
  private z = 0;
  private until = -Infinity;

  constructor(ctx: BaseAudioContext, output: AudioNode, samples: Map<string, Clip[]>, fallback: AudioBuffer) {
    this.ctx = ctx;
    this.output = output;
    this.samples = samples;
    this.fallback = fallback;
  }

  add(frame: BattleActivity, listener: SpatialListener) {
    if (!frame.shroud && !frame.fog && !frame.visible) return;
    const now = this.ctx.currentTime;
    this.x = listener.x;
    this.z = listener.z;
    this.envelope.add(now, frame);
    this.pressure = this.envelope.mix(now, listener.height).pressure;
    this.until = now + 4;
  }

  update(listener: SpatialListener, shed: number) {
    const now = this.ctx.currentTime;
    if (this.until === -Infinity) return;
    if (now > this.until || (listener.x - this.x) ** 2 + (listener.z - this.z) ** 2 > 34 ** 2) {
      this.reset();
      return;
    }
    if (now < this.next) return;
    this.next = now + 0.055;
    const mix = this.envelope.mix(now, listener.height);
    this.pressure = mix.pressure;
    this.steer('battle_rumble', mix.rumble, 0, 385);
    this.steer('battle_reports', shed >= 2 ? 0 : mix.reports, mix.pan, 1160 + mix.pressure * 850);
  }

  reset() {
    if (this.until === -Infinity) return;
    this.until = -Infinity;
    this.next = 0;
    this.pressure = 0;
    this.envelope = new BattleEnvelope();
    const now = this.ctx.currentTime;
    for (const loop of this.loops.values()) {
      loop.level.gain.cancelScheduledValues(now);
      loop.level.gain.setTargetAtTime(0, now, 0.012);
      loop.source.stop(now + 0.08);
    }
    this.loops.clear();
  }

  private steer(key: Layer, gain: number, pan: number, cutoff: number) {
    if (gain < 0.005) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const loop = this.loops.get(key) ?? this.start(key, now);
    loop.pan?.pan.setTargetAtTime(pan, now, 0.21);
    loop.filter.frequency.setTargetAtTime(cutoff, now, 0.15);
    const env = loop.level.gain;
    // Reschedule the release on the audio clock. A suspended game loop cannot leave a battle playing forever.
    env.cancelScheduledValues(now);
    env.setTargetAtTime(
      loop.source.buffer === this.fallback ? gain * 0.32 : gain,
      now,
      key === 'battle_rumble' ? 0.21 : 0.115
    );
    env.setTargetAtTime(0, now + 0.14, 0.24);
    loop.source.stop(now + 1.6);
  }

  private start(key: Layer, now: number): Loop {
    const ctx = this.ctx;
    const buffer = decodedTake(this.samples.get(key)) ?? this.fallback;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = 0.88 + Math.random() * 0.12;
    const level = ctx.createGain();
    level.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = -3;
    filter.frequency.value = key === 'battle_rumble' ? 385 : 1160;
    filter.channelCountMode = 'explicit';
    filter.channelCount = 1;
    const pan = key === 'battle_reports' ? ctx.createStereoPanner?.() : undefined;
    source.connect(filter);
    filter.connect(level);
    level.connect(pan ?? this.output);
    pan?.connect(this.output);
    const loop = { source, filter, level, pan };
    this.loops.set(key, loop);
    source.onended = () => {
      if (this.loops.get(key) === loop) this.loops.delete(key);
      for (const node of [source, filter, level, pan]) node?.disconnect();
    };
    source.start(now, Math.random() * buffer.duration);
    return loop;
  }
}
