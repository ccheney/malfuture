import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioLoadQueue, AudioConnectionError } from '../src/engine/audioLoading.js';
import {
  AudioEngine,
  SFX_MANIFEST,
  VOICE_CUES,
  voiceClipSeconds,
  type AnnouncementEvent,
} from '../src/engine/audio.js';
import { AmbienceAudioEngine } from '../src/engine/ambienceAudio.js';
import { MusicEngine, TRACK_MAP } from '../src/engine/music.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { mp3DurationSeconds } from './helpers.js';
import { overrideGlobals } from './uiBatchHelpers.js';

const EFFECTS = Object.values(SFX_MANIFEST).reduce((n, entry) => n + entry.urls.length, 0);

/** Any node: every property is another node, and every call returns one. */
function anyNode(): unknown {
  const props = new Map<string | symbol, unknown>();
  return new Proxy(() => {}, {
    get(_t, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (!props.has(key)) props.set(key, anyNode());
      return props.get(key);
    },
    set(_t, key, value) {
      props.set(key, value);
      return true;
    },
    apply: () => anyNode(),
  });
}

class FakeContext {
  state = 'running';
  sampleRate = 48000;
  destination = anyNode();
  decoded = 0;
  get currentTime() {
    return performance.now() / 1000;
  }
  async suspend() {
    this.state = 'suspended';
  }
  async resume() {
    this.state = 'running';
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = new Float32Array(length);
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
    };
  }
  async decodeAudioData() {
    this.decoded++;
    return this.createBuffer(1, 4800, 48000);
  }
}
for (const kind of [
  'Gain',
  'Analyser',
  'BiquadFilter',
  'DynamicsCompressor',
  'WaveShaper',
  'Convolver',
  'BufferSource',
  'StereoPanner',
  'Oscillator',
  'Delay',
  'Panner',
  'ChannelSplitter',
  'ChannelMerger',
  'MediaElementSource',
])
  Object.assign(FakeContext.prototype, { [`create${kind}`]: () => anyNode() });

class FakeDeck {
  static made: FakeDeck[] = [];
  volume = 0;
  currentTime = 0;
  duration = 180;
  readyState = 0;
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  dataset: Record<string, string> = {};
  loads: string[] = [];
  private _src = '';
  private _on = new Map<string, Array<() => void>>();
  constructor() {
    FakeDeck.made.push(this);
  }
  get src() {
    return this._src;
  }
  set src(url: string) {
    this._src = url;
    this.error = null;
    this.readyState = 0;
    this.loads.push(url);
  }
  addEventListener(type: string, fn: () => void) {
    this._on.set(type, [...(this._on.get(type) ?? []), fn]);
  }
  fire(type: string) {
    for (const fn of this._on.get(type) ?? []) fn();
  }
  ready() {
    this.readyState = 4;
    this.fire('canplay');
  }
  fail(code: number) {
    this.error = { code };
    this.fire('error');
  }
  load() {}
  pause() {
    this.paused = true;
  }
  async play() {
    this.paused = false;
  }
}

type Answer = number | 'down';
const requests: string[] = [];
let answer: (url: string) => Answer;
let restore: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  requests.length = 0;
  FakeDeck.made.length = 0;
  answer = () => 200;
  restore = overrideGlobals({
    window: { AudioContext: FakeContext },
    Audio: FakeDeck,
    fetch: async (url: string) => {
      requests.push(url);
      const status = answer(url);
      if (status === 'down') throw new TypeError('Failed to fetch');
      return { ok: status === 200, status, arrayBuffer: async () => new ArrayBuffer(8) };
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  restore();
});

const settle = () => vi.advanceTimersByTimeAsync(0);
const count = (part: string) => requests.filter((url) => url.includes(part)).length;
const decks = () => FakeDeck.made.slice(0, 2);
const trackLoads = () => decks().reduce((n, deck) => n + deck.loads.length, 0);

test('with effects off nothing loads; turning them on loads the effects and only the current voice', async () => {
  for (const off of [
    (a: AudioEngine) => a.setMuted(true),
    (a: AudioEngine) => a.setVolume(0),
    (a: AudioEngine) => a.setMasterVolume(0),
  ]) {
    requests.length = 0;
    const audio = new AudioEngine();
    off(audio);
    audio.unlock();
    audio.setLocalFaction('chitin');
    audio.setLocalFaction('rustborn');
    audio.playAnnouncement('under_attack');
    await vi.advanceTimersByTimeAsync(5000);
    assert.equal(requests.length, 0);
    audio.setMasterVolume(0.8);
    audio.setVolume(0.01);
    audio.setMuted(false);
    await settle();
    assert.equal(audio.getLoadedSampleCount(), EFFECTS);
    assert.ok(requests[0].includes('/sfx/') && count('/en/rustborn/') >= VOICE_CUES.length);
    assert.equal(count('/chitin/') + count('/ironbloom/'), 0);
    assert.equal(new Set(requests).size, requests.length, 'no file is asked for twice');
  }
});

test('muting during the preload stops it, and quick toggling asks for each file once', async () => {
  const audio = new AudioEngine();
  audio.unlock();
  audio.setMuted(true);
  await settle();
  assert.ok(requests.length <= 6, `only what was already on its way (${requests.length})`);
  for (let i = 0; i < 21; i++) audio.setMuted(i % 2 === 1);
  await settle();
  assert.equal(audio.getLoadedSampleCount(), EFFECTS);
  assert.equal(new Set(requests).size, requests.length);
});

const viewOf = (sound: string) => ({
  map: { mapTheme: { ambience: 'wind_dust' }, ambientEmitters: [{ x: 9, z: 9, kind: 'mist', sound }] },
  camera: { targetX: 180, targetZ: 180, height: 40, yaw: 0 },
});

test('ambience beds load for the map on screen once effects are on', async () => {
  const audio = new AudioEngine();
  const ambience = new AmbienceAudioEngine();
  audio.setMuted(true);
  ambience.setMuted(true);
  audio.unlock();
  ambience.unlock(audio.ctx, audio.getAmbienceOutput());
  ambience.update(0.2, viewOf('amb_geo_flare'));
  const here = viewOf('amb_harbor_wash');
  ambience.update(0.2, here);
  await settle();
  assert.deepEqual(requests, []);
  audio.setMuted(false);
  ambience.setMuted(false);
  ambience.update(0.2, here);
  await settle();
  assert.equal(count('harbor'), 1, 'also the beds of places off screen');
  assert.equal(count('flare'), 0, 'not the beds of a map played while muted');
});

test('a muted caption holds for the length of a clip that was never loaded', async () => {
  const audio = new AudioEngine();
  const lines: AnnouncementEvent[] = [];
  audio.onAnnouncement((line) => lines.push(line));
  audio.setMuted(true);
  audio.unlock();
  audio.playAnnouncement('yard_lost', 'glassbone');
  await settle();
  assert.deepEqual(requests, []);
  const muted = lines[0].durationSec;
  // The same line timed from the loaded clip.
  const clip = voiceClipSeconds('en', 'glassbone', 'yard_lost');
  const loaded = audio as unknown as {
    _voiceBuffers: Map<string, unknown>;
    _captionHoldSec(f: string, c: string): number;
  };
  loaded._voiceBuffers.set('en/glassbone/yard_lost', { duration: clip });
  assert.equal(muted, loaded._captionHoldSec('glassbone', 'yard_lost'));
  assert.ok(muted > 3, String(muted));
});

test('the caption timing table matches the recordings', () => {
  for (const locale of SUPPORTED_LOCALES)
    for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'])
      for (const cue of VOICE_CUES) {
        const file = readFileSync(new URL(`../assets/sfx/voices/${locale}/${faction}/${cue}.mp3`, import.meta.url));
        // Frames include up to 0.09 s of encoder padding that a browser trims.
        const padding = mp3DurationSeconds(file) - voiceClipSeconds(locale, faction, cue);
        assert.ok(
          padding > -0.01 && padding < 0.1,
          `${locale}/${faction}/${cue} is ${padding.toFixed(2)} s off: run node tools/measure-voice-clips.mjs`
        );
      }
});

test('effects, voices and ambience come back after an outage at the first key press', async () => {
  answer = () => 'down';
  const audio = new AudioEngine();
  const ambience = new AmbienceAudioEngine();
  audio.unlock();
  ambience.unlock(audio.ctx, audio.getAmbienceOutput());
  const view = viewOf('amb_harbor_wash');
  for (let i = 0; i < 600; i++) {
    ambience.update(0.1, view);
    await vi.advanceTimersByTimeAsync(100);
  }
  assert.ok(requests.length > 6 && requests.length < 20, `a minute offline costs ${requests.length} requests`);
  answer = () => 200;
  requests.length = 0;
  await vi.advanceTimersByTimeAsync(31000);
  assert.equal(audio.getLoadedSampleCount(), EFFECTS);
  assert.equal(audio.getLoadedVoiceCount(), VOICE_CUES.length);
  assert.ok(count('/amb_') > 0);
});

test('the online event retries at once, and only what failed', async () => {
  answer = (url) => (/zh-CN|harbor/.test(url) ? 'down' : 200);
  const audio = new AudioEngine();
  const ambience = new AmbienceAudioEngine();
  audio.unlock();
  ambience.unlock(audio.ctx, audio.getAmbienceOutput());
  ambience.update(0.2, viewOf('amb_harbor_wash'));
  await vi.advanceTimersByTimeAsync(20000);
  assert.equal(audio.getLoadedVoiceCount(), VOICE_CUES.length);
  audio.setLocale('zh-CN');
  await vi.advanceTimersByTimeAsync(20000);
  answer = () => 200;
  requests.length = 0;
  audio.retryLoads();
  await settle();
  assert.equal(audio.getLoadedVoiceCount(), 2 * VOICE_CUES.length);
  assert.equal(count('harbor'), 1);
  assert.equal(requests.length, count('/voices/zh-CN/') + 1);
});

test('a missing file is asked for once, a failing server again', async () => {
  answer = () => 404;
  const missing = new AudioEngine();
  missing.unlock();
  await vi.advanceTimersByTimeAsync(120000);
  assert.ok(requests.length >= EFFECTS + VOICE_CUES.length, 'a missing file does not hold up the rest');
  assert.equal(new Set(requests).size, requests.length);
  missing.retryLoads();
  await settle();
  assert.equal(new Set(requests).size, requests.length);

  answer = () => 503;
  const failing = new AudioEngine();
  failing.unlock();
  await vi.advanceTimersByTimeAsync(3000);
  answer = () => 200;
  await vi.advanceTimersByTimeAsync(20000);
  assert.equal(failing.getLoadedSampleCount(), EFFECTS);
});

test('one blocked file neither stops the others nor is hammered', async () => {
  let blocked = 0;
  let others = 0;
  const queue = new AudioLoadQueue(() => true);
  queue.add(0, async () => {
    blocked++;
    throw new AudioConnectionError('blocked');
  });
  for (let i = 0; i < 100; i++)
    queue.add(1, async () => {
      others++;
    });
  await vi.advanceTimersByTimeAsync(60000);
  assert.equal(others, 100);
  assert.ok(blocked >= 4 && blocked <= 8, `${blocked} tries in a minute`);
});

test('the queue takes the lowest priority first, six at a time', async () => {
  const order: number[] = [];
  const open: Array<() => void> = [];
  const queue = new AudioLoadQueue(() => true);
  const job = (n: number) => () => {
    order.push(n);
    return new Promise<void>((done) => open.push(done));
  };
  for (let i = 0; i < 6; i++) queue.add(2, job(i));
  queue.add(2, job(6));
  queue.add(1, job(7));
  queue.add(0, job(8));
  queue.add(1, job(9));
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
  while (open.length) {
    open.shift()!();
    await settle();
  }
  assert.deepEqual(order.slice(6), [8, 7, 9, 6]);
});

test('music off loads no track through boot, unlock, mode changes and stingers, then starts the current one', async () => {
  const music = new MusicEngine();
  music.setMuted(true);
  await music.tryAutoplay();
  music.unlock();
  music.setContext({ mapId: 'rustbasin', mode: 'ambient' });
  assert.equal(music.preloadIntroStinger('rustbasin'), false);
  music.setContext({ mode: 'battle' });
  assert.equal(trackLoads(), 0);
  assert.equal(FakeDeck.made.length, 2);
  music.setMuted(false);
  assert.equal(trackLoads(), 1);
  const deck = decks().find((d) => d.src)!;
  assert.equal(deck.dataset.trackId, music.getState().trackId);
  assert.equal(deck.paused, false);
  for (let i = 0; i < 20; i++) music.setMuted(i % 2 === 0);
  assert.equal(trackLoads(), 1, 'toggling keeps the loaded track running');
  assert.equal(deck.paused, false);
});

test('dragging the music slider up from zero starts one track; a track change at zero loads none', () => {
  const music = new MusicEngine();
  music.setVolume(0);
  music.unlock();
  for (let v = 1; v < 40; v++) music.setVolume(v / 100);
  assert.equal(trackLoads(), 1);
  music.setVolume(0);
  music.nextTrack();
  assert.equal(trackLoads(), 1);
  assert.ok(decks().every((d) => d.paused));
});

test('music that gives way to other music still loads, so it comes back in place', () => {
  const music = new MusicEngine();
  music.unlock();
  music.setSuppressed(true);
  music.setContext({ mapId: 'rustbasin', mode: 'ambient' });
  assert.equal(trackLoads(), 2);
  assert.equal(music.getState().effectivelyMuted, true);
  assert.equal(music.isSilent(), false, 'the other music may be playing');
  music.setSuppressed(false);
  assert.equal(trackLoads(), 2);
});

test('an outage at a track change: the same track plays after it, and no track is written off', async () => {
  const music = new MusicEngine();
  music.unlock();
  const playing = () => decks().find((d) => d.dataset.trackId === music.getState().trackId)!;
  playing().ready();
  music.nextTrack();
  const wanted = music.getState().trackId;
  answer = () => 'down';
  playing().fail(4);
  await vi.advanceTimersByTimeAsync(60000);
  assert.ok(requests.length >= 4 && requests.length <= 8, `${requests.length} requests in a minute`);
  assert.equal(music.getState().trackId, wanted);
  assert.equal(TRACK_MAP[wanted].available, true);
  const before = trackLoads();
  answer = () => 200;
  music.retryLoads();
  await settle();
  assert.equal(trackLoads(), before + 1);
  assert.equal(playing().paused, false);
});

test('a connection lost in the middle of a track resumes where it stopped', async () => {
  const music = new MusicEngine();
  music.unlock();
  const deck = decks().find((d) => d.src)!;
  deck.ready();
  deck.currentTime = 42;
  answer = () => 'down';
  deck.fail(2);
  await vi.advanceTimersByTimeAsync(5000);
  answer = () => 200;
  await vi.advanceTimersByTimeAsync(15000);
  assert.equal(deck.loads.length, 2);
  assert.equal(deck.currentTime, 42);
});

test('a track the server does not have is written off and the music moves on, four times at most', async () => {
  const music = new MusicEngine();
  const gone: string[] = [];
  try {
    answer = () => 404;
    music.unlock();
    for (let i = 0; i < 6; i++) {
      const id = music.getState().trackId;
      if (gone.at(-1) !== id) gone.push(id);
      decks()
        .find((d) => d.dataset.trackId === id)!
        .fail(4);
      await vi.advanceTimersByTimeAsync(1200);
      assert.equal(TRACK_MAP[id].available, false);
    }
    assert.equal(gone.length, 4);
  } finally {
    for (const id of gone) TRACK_MAP[id].available = true;
  }
});

test('asleep, the context and the decks stop and stay stopped; awake, both run on', async () => {
  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  audio.unlock();
  music.unlock();
  const ctx = audio.ctx as unknown as FakeContext;
  const deck = decks().find((d) => d.src)!;
  audio.setMuted(true);
  music.setMuted(true);
  assert.ok(audio.isSilent() && music.isSilent());
  for (const engine of [audio, music]) engine.setAsleep(true);
  audio.resumeContext();
  await settle();
  assert.equal(ctx.state, 'suspended');
  assert.equal(deck.paused, true);
  for (const engine of [audio, music]) engine.setAsleep(false);
  await settle();
  assert.equal(ctx.state, 'running');
  assert.equal(deck.paused, false);
  assert.equal(trackLoads(), 1);
});
