import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AudioEngine,
  CORE_PRELOAD_KEYS,
  SFX_MANIFEST,
  VOICE_CUES,
  type AnnouncementEvent,
} from '../src/engine/audio.js';
import { AmbienceAudioEngine } from '../src/engine/ambienceAudio.js';
import { PackedClip, PackedClips, type Clip } from '../src/engine/packedClips.js';
import { mp3DurationSeconds } from './helpers.js';
import { overrideGlobals } from './uiBatchHelpers.js';

const MB = 1024 * 1024;

/** Any node: every property is another node, and every call returns one. */
function anyNode<T = unknown>(own: Record<string, unknown> = {}): T {
  const props = new Map<string | symbol, unknown>(Object.entries(own));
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
  }) as T;
}

interface Pcm extends AudioBuffer {
  url: string;
}
interface Start {
  buffer: Partial<Pcm> & AudioBuffer;
  /** It has played to its end, or to where it was stopped. */
  end: () => void;
  when: number;
  offset: number;
  rate: number;
  stoppedAt: number | null;
}
interface Source {
  buffer: Start['buffer'] | null;
  playbackRate: { value: number };
  loop: boolean;
  onended: (() => void) | null;
}

const urls: string[] = [];
const seconds = new Map<string, number>();
let decodes: string[] = [];
/** Recorded clips and their heads, not the generated noise. */
let starts: Start[] = [];
/** What decoding a file does: milliseconds until it is done, 'broken' or 'hangs'. */
let decoding: (url: string) => number | 'broken' | 'hangs';

class FakeContext {
  state = 'running';
  sampleRate = 48000;
  destination = anyNode();
  get currentTime() {
    return performance.now() / 1000;
  }
  async suspend() {}
  async resume() {}
  createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
    const data = new Float32Array(64);
    return { numberOfChannels, length, sampleRate, duration: length / sampleRate, getChannelData: () => data };
  }
  decodeAudioData(bytes: ArrayBuffer) {
    // The browser takes the bytes: a second use of the same buffer throws.
    const url = urls[new Uint32Array(structuredClone(bytes, { transfer: [bytes] }))[0]];
    decodes.push(url);
    const how = decoding(url);
    if (how === 'broken') return Promise.reject(new Error('EncodingError'));
    if (how === 'hangs') return new Promise(() => {});
    const pcm = { ...this.createBuffer(2, Math.round(seconds.get(url)! * 48000), 48000), url };
    return how ? new Promise((resolve) => setTimeout(resolve, how, pcm)) : Promise.resolve(pcm);
  }
  createBufferSource() {
    let start: Start | null = null;
    // The browser calls the handler it was given, also when script has put its own `onended` in front.
    let handler: (() => void) | null = null;
    const source = new Proxy(
      Object.create({
        get onended() {
          return handler;
        },
        set onended(next) {
          handler = next;
        },
      }) as Source,
      { get: (own, key) => (key in own ? Reflect.get(own, key) : anyNode()) }
    );
    Object.assign(source, {
      buffer: null,
      loop: false,
      playbackRate: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
      start: (when = 0, offset = 0) => {
        if (!source.buffer || source.buffer.numberOfChannels < 2) return;
        const rate = source.playbackRate.value;
        start = { buffer: source.buffer, when, offset, rate, stoppedAt: null, end: () => handler?.() };
        starts.push(start);
      },
      stop: (when = 0) => {
        if (!start) throw new Error('InvalidStateError');
        start.stoppedAt = when;
      },
    });
    return source;
  }
}
for (const kind of [
  'Gain',
  'Oscillator',
  'Analyser',
  'BiquadFilter',
  'DynamicsCompressor',
  'WaveShaper',
  'Convolver',
  'StereoPanner',
  'Delay',
  'Panner',
  'ChannelSplitter',
  'ChannelMerger',
])
  Object.assign(FakeContext.prototype, { [`create${kind}`]: () => anyNode() });

let requests: string[] = [];
let restore: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  requests = [];
  decodes = [];
  starts = [];
  decoding = () => 0;
  restore = overrideGlobals({
    window: { AudioContext: FakeContext },
    fetch: async (request: string) => {
      const url = request.replace(/^.*?assets\//, 'assets/').replace(/\?.*$/, '');
      requests.push(url);
      let id = urls.indexOf(url);
      if (id < 0) {
        let length: number;
        try {
          length = mp3DurationSeconds(readFileSync(new URL(`../${url}`, import.meta.url)));
        } catch {
          return { ok: false, status: 404 };
        }
        id = urls.push(url) - 1;
        seconds.set(url, length);
      }
      return { ok: true, status: 200, arrayBuffer: async () => Uint32Array.of(id).buffer };
    },
  });
});
afterEach(() => {
  vi.useRealTimers();
  restore();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

async function loadedEngine(): Promise<AudioEngine> {
  const audio = new AudioEngine();
  audio.unlock();
  await settle();
  decodes = [];
  return audio;
}
const voicesOf = (audio: AudioEngine) =>
  audio as unknown as { _voiceBuffers: Map<string, Clip>; _totalActiveVoices: number };
const heads = (clips: Iterable<Clip>) => [...clips].flatMap((c) => (c instanceof PackedClip ? [c.head] : []));
const megabytes = (clips: Iterable<Clip>) => {
  let bytes = 0;
  for (const c of clips) if (!(c instanceof PackedClip)) bytes += c.length * c.numberOfChannels * 4;
  return bytes / MB;
};

test('what a battle fires in quick succession stays decoded; the long clips and all voice lines are kept packed', async () => {
  const audio = await loadedEngine();
  const clips = [...audio.samples].flatMap(([key, takes]) => takes.map((clip) => ({ key, clip })));
  assert.equal(
    clips.length,
    Object.values(SFX_MANIFEST).reduce((n, e) => n + e.urls.length, 0)
  );
  for (const { key, clip } of clips) {
    if (
      /^(shot|impact|order)_|^(click|select|alert|build_start|explosion_)|^(convoy|turbine|horizon|canyon|battle_)/.test(
        key
      )
    )
      assert.ok(!(clip instanceof PackedClip), key + ' must start at once');
  }
  for (const key of CORE_PRELOAD_KEYS)
    assert.ok(
      audio.samples.get(key)!.some((clip) => !(clip instanceof PackedClip)),
      key + ' has a take that is ready'
    );
  // Counted as stereo at 48 kHz. All of them decoded would be 148 MB.
  const all = clips.map((c) => c.clip);
  const held = megabytes(all) + megabytes(heads(all));
  assert.ok(held < 80, `${held} MB of effects`);
  const voices = voicesOf(audio)._voiceBuffers;
  assert.ok(voices.size >= VOICE_CUES.length - 10);
  assert.ok([...voices.values()].every((clip) => clip instanceof PackedClip));
});

test('a long clip starts at once on its first second; the rest joins where the head has got to', async () => {
  const audio = await loadedEngine();
  decoding = () => 20;
  assert.equal(audio.playExpansionSfx('geotap_vent'), true);
  assert.equal(starts.length, 1);
  const [head] = starts;
  assert.ok(head.buffer.duration >= 0.75 && head.buffer.duration < 1.3);
  assert.equal(voicesOf(audio)._totalActiveVoices, 1);
  await vi.advanceTimersByTimeAsync(20);
  assert.equal(starts.length, 2);
  const rest = starts[1];
  assert.equal(rest.buffer.url, 'assets/sfx/geotap_vent.mp3');
  assert.equal(head.stoppedAt, rest.when, 'one ends where the other begins');
  assert.ok(Math.abs(rest.offset - head.offset - (rest.when - head.when) * rest.rate) < 1e-9);
  assert.equal(rest.rate, head.rate);
  assert.equal(voicesOf(audio)._totalActiveVoices, 1, 'still one voice');
  head.end();
  assert.equal(voicesOf(audio)._totalActiveVoices, 1);
  rest.end();
  assert.equal(voicesOf(audio)._totalActiveVoices, 0);

  // Decoded a moment ago: it plays whole.
  await vi.advanceTimersByTimeAsync(20000);
  audio.playExpansionSfx('geotap_vent');
  assert.equal(starts.length, 3);
  assert.equal(starts[2].buffer.url, 'assets/sfx/geotap_vent.mp3');
  assert.equal(decodes.length, 1);
});

test('a decode slower than the head leaves a gap, then the sound goes on where it would be', async () => {
  const audio = await loadedEngine();
  decoding = () => 1400;
  audio.playExpansionSfx('geotap_vent');
  const [head] = starts;
  await vi.advanceTimersByTimeAsync(1300);
  head.end();
  assert.equal(voicesOf(audio)._totalActiveVoices, 1, 'the voice is still taken');
  await vi.advanceTimersByTimeAsync(100);
  assert.equal(starts.length, 2);
  assert.ok(Math.abs(starts[1].offset - head.offset - (starts[1].when - head.when) * head.rate) < 1e-9);
  starts[1].end();
  assert.equal(voicesOf(audio)._totalActiveVoices, 0);
});

test('a sound cut before the rest has joined stays cut and gives its voice back', async () => {
  const audio = await loadedEngine();
  decoding = () => 20;
  audio.update(0.05, null, true);
  audio.playExpansionSfx('bridge_collapse', { wx: 181, wz: 181 });
  const [head] = starts;
  // The view changes hands.
  audio.update(0.05, { map: { size: 1 }, buildings: [], visibility: null } as never, false);
  assert.ok(head.stoppedAt !== null);
  await vi.advanceTimersByTimeAsync(100);
  assert.equal(starts.filter((s) => s.buffer.url?.includes('bridge')).length, 0);
  assert.equal(voicesOf(audio)._totalActiveVoices, 0);
  // Cut after it has joined: the part that plays now is the one that stops.
  audio.playExpansionSfx('geotap_vent');
  await vi.advanceTimersByTimeAsync(20);
  const rest = starts.at(-1)!;
  assert.equal(rest.stoppedAt, null);
  for (const voice of (
    audio as unknown as { _activeVoiceMeta: Map<object, { stopFn(): void }> }
  )._activeVoiceMeta.values())
    voice.stopFn();
  assert.ok(rest.stoppedAt !== null);
});

test('asked for twice at once, a clip is decoded once; the clips used last stay within 16 MB', async () => {
  const packed = new PackedClips();
  const ctx = new FakeContext() as unknown as BaseAudioContext;
  const clip = async (i: number) => {
    const res = await fetch(
      `./assets/sfx/${['bridge_collapse', 'geotap_vent', 'orbital_impact', 'ion_thunder', 'ion_thunder_v2', 'bridge_collapse_v2', 'bridge_collapse_v3'][i]}.mp3`
    );
    return new PackedClip(await res.arrayBuffer(), 1, ctx.createBuffer(2, 48000, 48000));
  };
  const clips = await Promise.all([0, 1, 2, 3, 4, 5, 6].map(clip));
  decoding = () => 5;
  const both = Promise.all([packed.open(ctx, clips[0]), packed.open(ctx, clips[0])]);
  await vi.advanceTimersByTimeAsync(5);
  const [a, b] = await both;
  assert.ok(a && a === b);
  assert.equal(decodes.length, 1);
  decoding = () => 0;
  for (const c of clips.slice(1)) {
    await packed.open(ctx, c);
    assert.ok(packed.ready(clips[0]), 'the clip in use stays');
    const held = clips.map((x) => packed.ready(x)).filter((x) => x !== null);
    packed.ready(clips[0]);
    assert.ok(megabytes(held) <= 16, `${megabytes(held)} MB`);
  }
  assert.equal(packed.ready(clips[1]), null, 'the one not used for longest went first');
  assert.ok(await packed.open(ctx, clips[1]), 'and it can be decoded again');
});

test('when a clip no longer decodes, or never finishes, its head is heard and its voice comes back', async () => {
  const audio = await loadedEngine();
  for (const how of ['broken', 'hangs'] as const) {
    decoding = () => how;
    for (const [key, takes] of audio.samples) {
      if (takes.some((clip) => !(clip instanceof PackedClip))) continue;
      starts = [];
      assert.equal(audio.playExpansionSfx(key), true, key);
      assert.equal(starts.length, 1, key);
      await vi.advanceTimersByTimeAsync(900);
      starts[0].end();
      await vi.advanceTimersByTimeAsync(60000);
      assert.equal(starts.length, 1, key);
      assert.equal(voicesOf(audio)._totalActiveVoices, 0, key);
    }
  }
});

test('a voice line starts with its chirp as before, and is spoken to its end', async () => {
  const audio = await loadedEngine();
  const lines: AnnouncementEvent[] = [];
  audio.onAnnouncement((line) => lines.push(line));
  decoding = () => 400;
  const asked = performance.now() / 1000;
  audio.playAnnouncement('yard_lost');
  await settle();
  assert.ok(lines[0].audible && lines[0].durationSec > 1);
  const [head] = starts;
  assert.ok(Math.abs(head.when - asked - 0.075) < 1e-6);
  await vi.advanceTimersByTimeAsync(400);
  const rest = starts[1];
  assert.match(rest.buffer.url!, /\/en\/ironbloom\/yard_lost\.mp3$/);
  assert.ok(Math.abs(rest.offset - (rest.when - head.when) * rest.rate) < 1e-9);
  head.end();
  assert.equal(audio.announcing, true);
  rest.end();
  assert.equal(audio.announcing, false);
});

test('a voice line that no longer decodes gives way to the next', async () => {
  for (const how of ['broken', 'hangs'] as const) {
    decoding = () => 0;
    const audio = await loadedEngine();
    decoding = () => how;
    starts = [];
    audio.playAnnouncement('yard_under_attack');
    await vi.advanceTimersByTimeAsync(900);
    assert.equal(starts.length, 1, 'its start is heard');
    starts[0].end();
    await vi.advanceTimersByTimeAsync(1000);
    assert.equal(audio.announcing, false, how);
  }
});

test('a voice line cut while it is decoded stays cut, and does not end the line after it', async () => {
  for (const cutAfter of [0, 50]) {
    decoding = () => 0;
    const audio = await loadedEngine();
    decoding = () => 20;
    starts = [];
    audio.playAnnouncement('yard_lost');
    await vi.advanceTimersByTimeAsync(cutAfter);
    const cut = starts.at(-1)!;
    assert.equal(starts.length, cutAfter ? 2 : 1);
    audio.clearAnnouncements({ stopActive: true });
    assert.ok(cut.stoppedAt !== null);
    audio.playAnnouncement('yard_under_attack');
    await vi.advanceTimersByTimeAsync(100);
    assert.equal(starts.filter((s) => s.buffer.url?.includes('yard_lost')).length, cutAfter ? 1 : 0);
    for (const s of starts.slice(0, cutAfter ? 2 : 1)) s.end();
    assert.equal(audio.announcing, true);
    await vi.advanceTimersByTimeAsync(20000);
    assert.equal(audio.announcing, false, 'the queue goes on even if the browser never reports the end');
  }
});

test('ambience keeps only the beds of the map on screen, and brings one back without asking the server', async () => {
  const audio = new AudioEngine();
  const ambience = new AmbienceAudioEngine();
  audio.unlock();
  ambience.unlock(audio.ctx, audio.getAmbienceOutput());
  const beds = ambience as unknown as { _bedBuffers: Map<string, AudioBuffer>; _loadedSampleBeds: Set<string> };
  const view = (sound: string) => ({
    map: { mapTheme: { ambience: 'wind_dust' }, ambientEmitters: [{ x: 9, z: 9, kind: 'mist', sound }] },
    camera: { targetX: 180, targetZ: 180, height: 40, yaw: 0 },
  });
  const show = async (sound: string) => {
    ambience.update(0.2, view(sound));
    await settle();
    return [...beds._loadedSampleBeds].sort();
  };
  assert.deepEqual(await show('amb_harbor_wash'), ['harbor', 'wind']);
  assert.deepEqual(await show('amb_geo_flare'), ['geothermal', 'wind']);
  assert.equal(beds._bedBuffers.has('harbor'), false);
  const asked = requests.length;
  assert.deepEqual(await show('amb_harbor_wash'), ['harbor', 'wind']);
  assert.equal(requests.length, asked);
  assert.ok(beds._bedBuffers.get('harbor')!.duration > 20, 'the recording, not the synth');
});
