import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioLoadQueue, AudioConnectionError, fetchAudioFile } from '../src/engine/audioLoading.js';
import {
  AudioEngine,
  SFX_MANIFEST,
  VOICE_CUES,
  CORE_PRELOAD_KEYS,
  voiceClipSeconds,
  type AnnouncementEvent,
} from '../src/engine/audio.js';
import { AmbienceAudioEngine, collectMapAmbienceBeds } from '../src/engine/ambienceAudio.js';
import { MusicEngine, TRACK_MAP } from '../src/engine/music.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { anyNode, viewOf } from './audioBatchHelpers.js';
import { mp3DurationSeconds } from './helpers.js';
import { overrideGlobals } from './uiBatchHelpers.js';

const EFFECTS = Object.values(SFX_MANIFEST).reduce((n, entry) => n + entry.urls.length, 0);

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
    this.ended = false;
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

  for (const status of [503, 429, 403]) {
    answer = () => status;
    const failing = new AudioEngine();
    failing.unlock();
    await vi.advanceTimersByTimeAsync(3000);
    answer = () => 200;
    await vi.advanceTimersByTimeAsync(20000);
    assert.equal(failing.getLoadedSampleCount(), EFFECTS, String(status));
  }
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

test('deferred audio preloads still serve immediate sounds and resume once in priority order', async () => {
  const queue = new AudioLoadQueue(() => true);
  const heard: string[] = [];
  queue.setPreloadsDeferred(true);
  for (const key of ['variation', 'shot', 'click']) {
    queue.add(
      key === 'variation' ? 1 : 0,
      async () => {
        heard.push(key);
      },
      key
    );
  }
  queue.retryNow();
  assert.deepEqual(heard, []);
  queue.hurry('click');
  await settle();
  assert.deepEqual(heard, ['click']);
  queue.setPreloadsDeferred(false);
  queue.setPreloadsDeferred(false);
  await settle();
  assert.deepEqual(heard, ['click', 'shot', 'variation']);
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

test('a sound that was wanted and not there yet loads next, one take of it', async () => {
  const started: string[] = [];
  const open: Array<() => void> = [];
  const queue = new AudioLoadQueue(() => true);
  const job = (name: string) => () => {
    started.push(name);
    return new Promise<void>((done) => open.push(done));
  };
  for (let i = 0; i < 6; i++) queue.add(0, job('first'));
  queue.add(0, job('core'));
  queue.add(1, job('tank'), 'tank');
  queue.add(1, job('tank_v2'), 'tank');
  queue.hurry('tank');
  queue.hurry('unknown');
  while (open.length) {
    open.shift()!();
    await settle();
  }
  assert.deepEqual(started.slice(6), ['tank', 'core', 'tank_v2']);
  new AudioEngine().unlock();
  await settle();
  const effects = requests.filter((url) => url.includes('/sfx/') && !url.includes('/voices/'));
  const firstTakes = new Set(Object.values(SFX_MANIFEST).map((entry) => entry.urls[0]));
  const core = CORE_PRELOAD_KEYS.size;
  assert.ok(
    effects.slice(0, core).every((url) => firstTakes.has(url)),
    'every core sound before any variation'
  );
});

test('a request that never answers is given up after 30 s without data, a slow one is not', async () => {
  const url = 'x.mp3';
  let chunkMs = 0;
  const answerSlowly = overrideGlobals({
    fetch: async (_url: string, init: { signal: AbortSignal }) => {
      const gone = new Promise<never>((_, fail) =>
        init.signal.addEventListener('abort', () => fail(new Error('gone')))
      );
      if (!chunkMs) return await gone;
      let left = 5;
      const read = async () => {
        await Promise.race([gone, new Promise((done) => setTimeout(done, chunkMs))]);
        return left-- > 0 ? { done: false, value: new Uint8Array(3) } : { done: true };
      };
      return { ok: true, status: 200, body: { getReader: () => ({ read }) } };
    },
  });
  try {
    const hung = fetchAudioFile(url).catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(30000);
    assert.ok((await hung) instanceof AudioConnectionError);
    chunkMs = 25000;
    const slow = fetchAudioFile(url);
    await vi.advanceTimersByTimeAsync(150000);
    assert.equal((await slow)?.byteLength, 15);
  } finally {
    answerSlowly();
  }
});

test('music that stops moving without an error is started again; music held by a suspended context is not', async () => {
  const music = new MusicEngine();
  const audio = new AudioEngine({ music });
  audio.unlock();
  music.unlock();
  const deck = decks().find((d) => d.src)!;
  deck.ready();
  deck.currentTime = 30;
  const wait = async (sec: number) => {
    for (let t = 0; t < sec; t += 0.25) {
      music.update(0.25);
      await vi.advanceTimersByTimeAsync(250);
    }
  };
  const ctx = audio.ctx as unknown as FakeContext;
  ctx.state = 'suspended';
  await wait(60);
  assert.equal(trackLoads(), 1);
  ctx.state = 'running';
  await wait(15);
  assert.equal(trackLoads(), 1);
  await wait(5.5);
  deck.currentTime = 31;
  await wait(12);
  assert.equal(trackLoads(), 1, 'a track that moves on by itself is left alone');
  await wait(12);
  assert.equal(trackLoads(), 2);
  assert.equal(deck.currentTime, 31);
});

test('after four broken tracks the music waits five minutes, then tries again', async () => {
  const music = new MusicEngine();
  music.unlock();
  const minutes = async (n: number, broken: boolean) => {
    for (let t = 0; t < n * 60; t += 0.25) {
      music.update(0.25);
      const deck = decks().find((d) => !d.paused && d.src);
      if (deck && !deck.error) {
        if (broken) deck.fail(3);
        else deck.currentTime += 0.25;
      }
      await vi.advanceTimersByTimeAsync(250);
    }
  };
  await minutes(1, true);
  const tried = trackLoads();
  await minutes(3, true);
  assert.equal(trackLoads(), tried);
  await minutes(2, false);
  assert.equal(trackLoads(), tried + 1);
});

/** Hold the next play() of every deck; settle it later, as a browser may. */
function holdPlay() {
  const held: { start: () => void; refuse: () => void }[] = [];
  for (const deck of decks()) {
    const { play } = deck;
    deck.play = () =>
      new Promise((done, fail) => {
        deck.play = play;
        held.push({
          start: () => void play.call(deck).then(done),
          refuse: () => fail(Object.assign(new Error(), { name: 'NotAllowedError' })),
        });
      });
  }
  return held;
}

test('a refusal that arrives after the key press that started the music does not stop it', async () => {
  for (const early of [(m: MusicEngine) => void m.tryAutoplay(), (m: MusicEngine) => m.unlock()]) {
    FakeDeck.made.length = 0;
    const music = new MusicEngine();
    const held = holdPlay();
    early(music);
    music._pendingStart = true;
    music.unlock();
    held[0].refuse();
    await settle();
    assert.equal(music.unlocked, true);
    assert.equal(music._pendingStart, false);
  }
});

test('a track changed while the first one was starting is the one that plays', async () => {
  const music = new MusicEngine();
  const held = holdPlay();
  void music.tryAutoplay();
  music.nextTrack();
  held[0].start();
  await settle();
  held[1]?.start();
  await settle();
  const playing = decks().filter((d) => !d.paused);
  assert.deepEqual(
    playing.map((d) => d.dataset.trackId),
    [music.getState().trackId]
  );
});

test('coming back to the tab loads a track that failed while it was hidden', async () => {
  const music = new MusicEngine();
  holdPlay();
  void music.tryAutoplay();
  decks()[0].fail(4);
  await music.tryAutoplay();
  assert.equal(trackLoads(), 2);
});

test('a check of a failed track that gets no answer is given up and repeated', async () => {
  const music = new MusicEngine();
  music.unlock();
  let silent = true;
  const undo = overrideGlobals({
    fetch: (_url: string, init: { signal: AbortSignal }) =>
      silent
        ? new Promise((_, fail) => init.signal.addEventListener('abort', () => fail(new Error('gone'))))
        : Promise.resolve({ ok: true, status: 200 }),
  });
  try {
    decks()
      .find((d) => d.src)!
      .fail(2);
    await vi.advanceTimersByTimeAsync(11300);
    silent = false;
    await vi.advanceTimersByTimeAsync(3000);
    assert.equal(trackLoads(), 2);
  } finally {
    undo();
  }
});

/** A deck on a line that can fail: it fetches, buffers, plays, breaks and needs a gesture as a browser's does. */
class LiveDeck extends FakeDeck {
  static net: 'up' | 'down' | 'hung' = 'up';
  static gestureNeeded = false;
  buffered = 0;
  private _allowed = false;
  override async play() {
    if (LiveDeck.gestureNeeded && !this._allowed) throw Object.assign(new Error(), { name: 'NotAllowedError' });
    this._allowed = true;
    if (this.error) throw Object.assign(new Error(), { name: 'NotSupportedError' });
    this.paused = false;
  }
  get live() {
    return !this.paused && !this.error && !this.ended && this.readyState >= 3;
  }
  step(sec: number) {
    if (!this.src || this.error) return;
    if (this.readyState === 0) this.buffered = 0;
    if (this.buffered < this.duration) {
      if (LiveDeck.net === 'down') return this.fail(this.readyState ? 2 : 4);
      if (LiveDeck.net === 'up') this.buffered = Math.min(this.duration, this.buffered + sec * 8);
    }
    if (this.readyState === 0 && this.buffered > 0) {
      this.currentTime = Math.min(this.currentTime, this.duration);
      this.ready();
    }
    if (this.readyState) this.readyState = this.buffered > this.currentTime + 0.2 ? 4 : 2;
    if (!this.live) return;
    this.ended = false;
    this.currentTime = Math.min(this.duration, this.currentTime + sec);
    if (this.currentTime >= this.duration) {
      this.ended = true;
      this.paused = true;
      this.fire('ended');
    }
  }
}

/** Mulberry32, so a failing round can be repeated from its number. */
function dice(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const ROUNDS = Number(process.env.AUDIO_ROUNDS ?? 40);

test('after any mix of mutes, sliders, outages, hidden tabs, maps and languages, every channel that is on plays', async () => {
  const net = (state: typeof LiveDeck.net) => {
    LiveDeck.net = state;
  };
  const undo = overrideGlobals({
    Audio: LiveDeck,
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: async (url: string, init?: { signal?: AbortSignal }) => {
      await new Promise((done) => setTimeout(done, 40));
      if (LiveDeck.net === 'hung')
        await new Promise((_, fail) => init?.signal?.addEventListener('abort', () => fail(new Error('aborted'))));
      if (LiveDeck.net === 'down') throw new TypeError('Failed to fetch');
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), url };
    },
  });
  const first = Number(process.env.AUDIO_FIRST ?? 0);
  const silent: string[] = [];
  const { random } = Math;
  try {
    for (let round = first; round < first + ROUNDS; round++) {
      const roll = dice(round);
      Math.random = () => roll(1 << 30) / (1 << 30);
      const pick = <T>(list: readonly T[]): T => list[roll(list.length)];
      const trail: string[] = [];
      FakeDeck.made.length = 0;
      for (const track of Object.values(TRACK_MAP)) track.available = true;
      net(pick(['up', 'up', 'down', 'hung'] as const));
      LiveDeck.gestureNeeded = roll(2) === 0;

      const music = new MusicEngine();
      const audio = new AudioEngine({ music });
      const ambience = new AmbienceAudioEngine();
      const set = { master: 0.8, sfx: 0.7, music: 0.5, sfxMuted: roll(2) === 0, musicMuted: roll(2) === 0 };
      let hidden = false;
      let unlocked = false;
      let sound = 'amb_harbor_wash';
      let view = viewOf(sound);
      const live = () => FakeDeck.made as LiveDeck[];
      // The wiring in main.ts.
      const sleepSync = () => {
        const asleep = hidden && audio.isSilent() && music.isSilent();
        audio.setAsleep(asleep);
        music.setAsleep(asleep);
      };
      const apply = () => {
        audio.setMasterVolume(set.master);
        audio.setVolume(set.sfx);
        audio.setMuted(set.sfxMuted);
        ambience.setMasterVolume(set.master);
        ambience.setVolume(set.sfx);
        ambience.setMuted(set.sfxMuted);
        music.setMasterVolume(set.master);
        music.setVolume(set.music);
        music.setMuted(set.musicMuted);
        sleepSync();
      };
      const gesture = async () => {
        const needed = LiveDeck.gestureNeeded;
        LiveDeck.gestureNeeded = false;
        if (!unlocked) {
          audio.unlock();
          ambience.unlock(audio.ctx, audio.getAmbienceOutput());
          music.unlock();
          unlocked = music.unlocked && !music._pendingStart;
        } else {
          audio.resumeContext();
          if (music._pendingStart) music.unlock();
        }
        await settle();
        LiveDeck.gestureNeeded = needed;
      };
      const show = (on: boolean) => {
        hidden = !on;
        sleepSync();
        if (!on) return;
        if (!music.unlocked) void music.tryAutoplay();
        else audio.resumeContext();
      };
      const online = () => {
        audio.retryLoads();
        music.retryLoads();
      };
      const run = async (sec: number) => {
        for (let t = 0; t < sec; t += 0.25) {
          await vi.advanceTimersByTimeAsync(250);
          for (const deck of live()) deck.step(0.25);
          if (!hidden) ambience.update(0.25, view);
          music.update(0.25);
        }
      };

      apply();
      void music.tryAutoplay();
      const acts: Record<string, () => unknown> = {
        sfxMute: () => ((set.sfxMuted = !set.sfxMuted), apply()),
        musicMute: () => ((set.musicMuted = !set.musicMuted), apply()),
        both: () => ((set.sfxMuted = set.musicMuted = roll(2) === 0), apply()),
        sfxVol: () => ((set.sfx = pick([0, 0.01, 0.7])), apply()),
        musicVol: () => ((set.music = pick([0, 0.01, 0.5])), apply()),
        master: () => ((set.master = pick([0, 0.8])), apply()),
        hide: () => show(false),
        show: () => show(true),
        down: () => net('down'),
        hung: () => net('hung'),
        up: () => net('up'),
        online: () => (net('up'), online()),
        gesture,
        map: () => {
          sound = pick(['amb_harbor_wash', 'amb_geo_flare', 'amb_rain_metal']);
          view = viewOf(sound);
          music.setContext({ mapId: pick(['rustbasin', 'coldharbor']), mapSeed: String(roll(9)), mode: 'ambient' });
        },
        menu: () => music.setContext({ mode: 'menu' }),
        fight: () => music.notifyCombat(8, true),
        next: () => music.nextTrack(),
        language: () => audio.setLocale(pick(SUPPORTED_LOCALES)),
        faction: () => audio.setLocalFaction(pick(['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'])),
        line: () => audio.playAnnouncement('yard_lost'),
        suppress: () => music.setSuppressed(roll(2) === 0),
        trackEnds: () => {
          for (const deck of live()) if (deck.live) deck.currentTime = Math.max(3, deck.buffered - 1);
        },
      };
      for (let n = 5 + roll(25); n > 0; n--) {
        const act = pick(Object.keys(acts));
        const wait = pick([0, 0, 0.25, 1, 5, 40]);
        trail.push(`${act}+${wait}`);
        await acts[act]();
        await settle();
        await run(wait);
      }

      // Everything on, the tab in front, the connection back, and a player who clicks now and then.
      Object.assign(set, { master: 0.8, sfx: 0.7, music: 0.5, sfxMuted: false, musicMuted: false });
      net('up');
      music.setSuppressed(false);
      show(true);
      await settle();
      apply();
      await settle();
      for (let i = 0; i < 15; i++) {
        await run(5);
        await gesture();
      }
      const wrong: string[] = [];
      const { trackId } = music.getState();
      const deck = live().find((d) => d.dataset.trackId === trackId && d.live);
      const at = deck?.currentTime;
      await run(1);
      if (!deck) wrong.push('no music');
      else if (!live().some((d) => d.live && (d !== deck || d.currentTime !== at))) wrong.push('music stuck');
      else if (!(deck.volume > 0) && !music.getState().crossfading) wrong.push('music at zero');
      if (String(audio.ctx?.state) !== 'running') wrong.push('context stopped');
      if (audio.getLoadedSampleCount() !== EFFECTS) wrong.push(`${audio.getLoadedSampleCount()} effects`);
      const voices = [...(audio as unknown as { _voiceBuffers: Map<string, unknown> })._voiceBuffers.keys()];
      const mine = `${audio.getLocale()}/${audio.getLocalFaction()}/`;
      if (voices.filter((key) => key.startsWith(mine)).length !== VOICE_CUES.length) wrong.push('voices missing');
      const beds = (ambience as unknown as { _loadedSampleBeds: Set<string> })._loadedSampleBeds;
      if (!collectMapAmbienceBeds(view.map).every((bed) => beds.has(bed))) wrong.push('ambience missing');
      if (wrong.length) silent.push(`round ${round}: ${wrong.join(', ')} after ${trail.join(' ')}`);
      await vi.runOnlyPendingTimersAsync();
      music.setMuted(true);
      audio.setMuted(true);
      vi.clearAllTimers();
    }
    assert.deepEqual(silent, []);
  } finally {
    undo();
    Math.random = random;
    for (const track of Object.values(TRACK_MAP)) track.available = true;
  }
});
