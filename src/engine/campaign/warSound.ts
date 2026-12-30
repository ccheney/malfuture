import { resolveAssetUrl } from '../assetUrl.js';
import { CAMPAIGN_MIX_DUCKING_CONTRACT } from './audioTypes.js';
import type { BattleMix } from './warMix.js';
import { warTakes } from './warTakes.js';

type Gain = () => number;
interface SpokenCue {
  readonly id: string;
  readonly speaker: string;
  readonly text: string;
  readonly effect?: string;
}
const clamp = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

function take(id: string) {
  if (typeof Audio === 'undefined' || !Object.hasOwn(warTakes, id)) return null;
  const el = new Audio();
  el.preload = 'auto';
  el.src = resolveAssetUrl('./assets/campaign/dead-weight/' + id + '.mp3');
  return el;
}
function play(el: HTMLAudioElement) {
  // A suspended tab, a disconnected audio device, or autoplay constraints
  // must never hold up subtitles, a cut, or the next order.
  try {
    void el.play()?.catch(() => {});
  } catch {
    return;
  }
}
function dispose(el: HTMLAudioElement | null) {
  if (!el) return;
  el.pause();
  el.removeAttribute('src');
  el.load();
}

export function createWarFilmAudio(voice: Gain = () => 1, effects: Gain = voice) {
  const channels = new Map<'speech' | 'effect', { el: HTMLAudioElement; gain: Gain }>();
  let paused = false;
  function start(channel: 'speech' | 'effect', id: string, gain: Gain) {
    const last = channels.get(channel);
    if (last) dispose(last.el);
    channels.delete(channel);
    if (!Object.hasOwn(warTakes, id) || gain() <= 0) return;
    const el = take(id);
    if (!el) return;
    channels.set(channel, { el, gain });
    el.volume = clamp(gain());
    if (!paused) play(el);
  }
  function effect(id: string) {
    if (id !== 'quiet') start('effect', id, () => effects() * 0.62);
  }
  return {
    durationMs: (id: string): number | undefined => (Object.hasOwn(warTakes, id) ? warTakes[id] : undefined),
    onCue(cue: SpokenCue) {
      start('speech', cue.id, voice);
      if (cue.effect) effect(cue.effect);
    },
    effect,
    sync() {
      for (const { el, gain } of channels.values()) el.volume = clamp(gain());
    },
    onPause(value: boolean) {
      if (paused === value) return;
      paused = value;
      for (const { el } of channels.values()) {
        if (value) el.pause();
        else if (!el.ended) play(el);
      }
    },
    onStop() {
      for (const { el } of channels.values()) dispose(el);
      channels.clear();
      paused = false;
    },
    speaking() {
      const a = channels.get('speech')?.el;
      return !!a && !a.ended && !a.paused && a.volume > 0;
    },
  };
}

export interface WarAudioOutput {
  context: AudioContext;
  bus: AudioNode;
}

// Share the game's unlocked context. A browser without Web Audio can
// still play the same recording with the gain and speech envelope.
function scoreFilter(track: HTMLAudioElement, output: WarAudioOutput) {
  const { context, bus } = output;
  const color = context.createBiquadFilter();
  color.type = 'lowpass';
  color.frequency.value = 5400;
  color.Q.value = 0.62;
  const voice = context.createBiquadFilter();
  voice.type = 'peaking';
  voice.frequency.value = CAMPAIGN_MIX_DUCKING_CONTRACT.speechDucksMusicNotchHz;
  voice.Q.value = 1.4;
  voice.gain.value = 0;
  color.connect(voice);
  voice.connect(bus);
  let source: MediaElementAudioSourceNode | undefined;
  try {
    source = context.createMediaElementSource(track);
    source.connect(color);
  } catch (error) {
    source?.disconnect();
    color.disconnect();
    voice.disconnect();
    throw error;
  }
  let cut = 0,
    ducked = false;
  return {
    update(pressure: number, duck: boolean, interrupted: boolean) {
      const cutoff = interrupted ? 2200 : Math.min(19500, 5100 + Math.round(pressure * 12) * 1200);
      if (ducked !== duck) {
        ducked = duck;
        voice.gain.setTargetAtTime(duck ? -5 : 0, context.currentTime, duck ? 0.04 : 0.31);
      }
      if (cutoff !== cut) {
        color.frequency.setTargetAtTime(cutoff, context.currentTime, interrupted ? 0.06 : cutoff > cut ? 0.24 : 0.96);
        cut = cutoff;
      }
    },
    dispose() {
      source.disconnect();
      color.disconnect();
      voice.disconnect();
    },
  };
}

// Keep the musical playhead through combat, speech, pause and regrouping.
export function createWarScore(command: string, gain: Gain, output?: WarAudioOutput) {
  let track = take(command),
    filter: ReturnType<typeof scoreFilter> | undefined;
  if (track && output) {
    try {
      filter = scoreFilter(track, output);
    } catch {
      dispose(track);
      track = take(command);
    }
  }
  if (track) {
    track.loop = true;
    track.volume = 0;
  }
  let running = false,
    previous = 0,
    retry = 0;
  return {
    update(now: number, { pressure, interrupted }: BattleMix, duck: boolean, paused: boolean) {
      if (!track) return;
      const dt = Math.max(0, Math.min(0.25, now - previous));
      previous = now;
      const target = clamp(gain() * (duck ? 0.16 : (interrupted ? 0.23 : 0.35) + 0.35 * clamp(pressure)));
      if (paused || target <= 0) {
        if (running) track.pause();
        running = false;
        track.volume = 0;
        return;
      }
      if (!running || (track.paused && now >= retry)) {
        running = true;
        retry = now + 2;
        play(track);
      }
      filter?.update(pressure, duck, interrupted);
      const tau = duck ? 0.07 : interrupted ? 0.18 : target > track.volume ? 0.46 : 1.35;
      track.volume = clamp(track.volume + (target - track.volume) * (1 - Math.exp(-dt / tau)));
    },
    dispose() {
      filter?.dispose();
      dispose(track);
      track = null;
    },
  };
}
