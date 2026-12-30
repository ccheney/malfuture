import { fieldLine, type FieldLine } from '../../game/campaign/deadWeight/lines.js';
import { resolveAssetUrl } from '../assetUrl.js';
import { fetchAudioFile } from '../audioLoading.js';
import { CAMPAIGN_MIX_DUCKING_CONTRACT, type CampaignCommandId } from './audioTypes.js';
import type { BattleMix } from './warMix.js';
import { warTakes } from './warTakes.js';

type Gain = () => number;
const clamp = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const takeUrl = (id: string) => resolveAssetUrl('./assets/campaign/dead-weight/' + id + '.mp3');

function take(id: string) {
  if (typeof Audio === 'undefined' || !Object.hasOwn(warTakes, id)) return null;
  const el = new Audio();
  el.preload = 'auto';
  el.src = takeUrl(id);
  return el;
}
function play(el: HTMLAudioElement) {
  // A suspended tab, a disconnected audio device, or autoplay constraints
  // must never hold up subtitles or the next order.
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

export interface WarAudioOutput {
  context: AudioContext;
  bus: AudioNode;
}

export interface WarVoiceOutput extends WarAudioOutput {
  playbackRate: number;
}

// The engine owns the shared vocoder and its master/voice gains. This session
// owns only the current recording, including a pending download or decode.
function fieldVoice(
  id: string,
  { context, bus, playbackRate }: WarVoiceOutput,
  paused: boolean,
  onAir?: (active: boolean) => void
) {
  const controller = new AbortController();
  let buffer: AudioBuffer | undefined, source: AudioBufferSourceNode | undefined;
  let offset = 0,
    started = 0;
  function stop() {
    if (!source) return;
    source.onended = null;
    source.stop();
    source.disconnect();
    source = undefined;
    onAir?.(false);
  }
  function start() {
    if (paused || !buffer || offset >= buffer.duration || context.state === 'closed') return;
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = playbackRate;
    node.connect(bus);
    node.onended = () => {
      node.disconnect();
      if (source === node) {
        source = buffer = undefined;
        onAir?.(false);
      }
    };
    started = context.currentTime;
    node.start(started, offset);
    source = node;
    onAir?.(true);
  }
  async function load() {
    const bytes = await fetchAudioFile(takeUrl(id), controller.signal);
    if (!bytes || controller.signal.aborted) return;
    const decoded = await context.decodeAudioData(bytes);
    if (controller.signal.aborted) return;
    buffer = decoded;
    start();
  }
  void load().catch(() => {}); // The caption remains available if the take cannot play.
  return {
    id,
    playbackRate,
    speaking: () => !!source && context.state === 'running',
    pause(value: boolean) {
      paused = value;
      if (!paused) start();
      else if (source) {
        offset += (context.currentTime - started) * playbackRate;
        stop();
      }
    },
    dispose() {
      controller.abort();
      stop();
      buffer = undefined;
    },
  };
}

export function createWarFieldAudio(
  voice: Gain,
  effects: Gain,
  output?: (faction: CampaignCommandId) => WarVoiceOutput | undefined,
  onAir?: (active: boolean) => void
) {
  let paused = false;
  let speech: ReturnType<typeof fieldVoice> | undefined;
  let sound: HTMLAudioElement | null = null;
  const volume = () => clamp(effects() * 0.62);
  function endTransmission() {
    speech?.dispose();
    speech = undefined;
  }
  function effect(id: string) {
    if (!id || id === 'quiet' || id.startsWith('dw-')) return;
    dispose(sound);
    sound = volume() > 0 ? take(id) : null;
    if (!sound) return;
    sound.volume = volume();
    if (!paused) play(sound);
  }
  return {
    durationMs(id: string) {
      if (!Object.hasOwn(warTakes, id)) return undefined;
      return Math.ceil(warTakes[id] / (speech?.id === id ? speech.playbackRate : 1));
    },
    onCue({ id }: FieldLine) {
      endTransmission();
      const faction = fieldLine(id)?.faction;
      if (!faction || voice() <= 0 || !Object.hasOwn(warTakes, id)) return;
      try {
        const route = output?.(faction);
        if (route) speech = fieldVoice(id, route, paused, onAir);
      } catch {
        // The caption still runs if Web Audio can't create the faction's filters.
      }
    },
    endTransmission,
    effect,
    sync() {
      if (sound) sound.volume = volume();
      if (voice() <= 0) endTransmission();
    },
    onPause(value: boolean) {
      if (paused === value) return;
      paused = value;
      speech?.pause(value);
      if (value) sound?.pause();
      else if (sound && !sound.ended) play(sound);
    },
    onStop() {
      endTransmission();
      dispose(sound);
      sound = null;
      paused = false;
    },
    speaking() {
      return !!speech?.speaking() && voice() > 0;
    },
  };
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
