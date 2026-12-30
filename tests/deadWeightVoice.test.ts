import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AudioEngine, FACTION_AUDIO_PROFILES } from '../src/engine/audio.js';
import { createWarFieldAudio } from '../src/engine/campaign/warSound.js';
import { warTakes } from '../src/engine/campaign/warTakes.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { FIELD_LINES, fieldLine } from '../src/game/campaign/deadWeight/lines.js';
import { anyNode } from './audioBatchHelpers.js';

class Transmission {
  playbackRate = { value: 1 };
  connections: AudioNode[] = [];
  offset = -1;
  stopped = false;
  disconnected = false;
  onended: (() => void) | null = null;
  connect(dest: AudioNode) {
    this.connections.push(dest);
  }
  disconnect() {
    this.disconnected = true;
  }
  start(_time: number, offset: number) {
    this.offset = offset;
  }
  stop() {
    this.stopped = true;
  }
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function radio(locale: 'en' | 'ja' = 'en') {
  const engine = new AudioEngine();
  engine.setLocale(locale);
  const sources: Transmission[] = [],
    urls: string[] = [];
  let connected = 0;
  const context = anyNode<AudioContext>({
    state: 'running',
    currentTime: 0,
    createGain: () =>
      anyNode({
        connect(to: AudioNode) {
          if (to === engine.voiceGain) connected++;
        },
      }),
    createBufferSource() {
      const node = new Transmission();
      sources.push(node);
      return node;
    },
    decodeAudioData: async () => ({ duration: 10 }),
  });
  engine.ctx = context;
  engine.voiceGain = anyNode<GainNode>();
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(null);
  };
  const settings = { voice: 0.55 };
  const audio = createWarFieldAudio(
    () => settings.voice,
    () => 0.45,
    (faction) => engine.factionVoiceOutput(faction),
    (active) => engine.setFieldVoiceActive(active)
  );
  return {
    audio,
    settings,
    context,
    engine,
    sources,
    urls,
    connected: () => connected,
    elapse(seconds: number) {
      Reflect.set(context, 'currentTime', context.currentTime + seconds);
    },
    close() {
      globalThis.fetch = original;
      audio.onStop();
      engine.dispose();
    },
  };
}

test('every field recording connects once to its speaker’s shared faction vocoder at the announcer rate', async () => {
  const r = radio();
  const intercepts = new Map([
    ['dw-radio-G3', 'rustborn'],
    ['dw-radio-C1', 'ironbloom'],
    ['dw-radio-C3', 'aurelia'],
    ['dw-radio-C6', 'ironbloom'],
    ['dw-dishes', 'ironbloom'],
    ['dw-recall', 'ironbloom'],
    ['dw-echo', 'chitin'],
    ['dw-dead-line', 'ironbloom'],
    ['dw-radio-I8-saved', 'ironbloom'],
  ]);
  try {
    const inputs = new Set<AudioNode>();
    for (const line of FIELD_LINES) {
      const { id, faction } = line;
      const command = OPERATIONS.find((op) => op.code === id.slice(-2))?.commandId;
      assert.equal(faction, intercepts.get(id) ?? command, id);
      const route = r.engine.factionVoiceOutput(faction)!;
      inputs.add(route.bus);
      const rate = FACTION_AUDIO_PROFILES[faction].vocoder.playbackRate;
      r.audio.onCue(line);
      assert.equal(r.audio.durationMs(id), Math.ceil(warTakes[id] / rate), id);
      await turn();
      const source = r.sources.at(-1)!;
      assert.equal(source.connections.length, 1);
      assert.equal(source.connections[0], route.bus, id);
      assert.equal(source.playbackRate.value, rate);
      assert.ok(r.urls.at(-1)?.includes('/campaign/dead-weight/' + id + '.mp3'), id);
      assert.ok(r.audio.speaking());
      source.onended!();
      assert.ok(!r.audio.speaking() && source.disconnected);
    }
    assert.equal(inputs.size, 5);
    assert.equal(r.connected(), 5);
    assert.equal(r.sources.length, FIELD_LINES.length);
  } finally {
    r.close();
  }
});

test('radio resumes at the pitch-adjusted sample and releases the music duck on mute, stop or replacement', async () => {
  const r = radio('ja');
  try {
    r.audio.onCue(fieldLine('dw-echo')!);
    r.audio.onPause(true);
    await turn();
    assert.equal(r.sources.length, 0);
    r.audio.onPause(false);
    assert.equal(r.sources[0].playbackRate.value, 0.92);
    assert.ok(r.engine.announcing);
    r.elapse(0.5);
    r.audio.onPause(true);
    assert.ok(r.sources[0].stopped && r.sources[0].disconnected && !r.audio.speaking());
    assert.ok(!r.engine.announcing);
    r.elapse(12);
    r.audio.onPause(false);
    assert.equal(r.sources[1].offset, 0.46);
    r.audio.onCue(fieldLine('dw-recall')!);
    assert.ok(r.sources[1].stopped);
    await turn();
    assert.ok(r.audio.speaking());
    r.settings.voice = 0;
    r.audio.sync();
    assert.ok(r.sources[2].stopped && !r.audio.speaking());
    assert.ok(!r.engine.announcing);
    r.audio.onCue(fieldLine('dw-echo')!);
    assert.equal(r.urls.length, 2);
    assert.ok(r.audio.durationMs('dw-echo'));
  } finally {
    r.close();
  }
});

test('a late decode cannot speak after a checkpoint retry, and missing audio still has caption timing', async () => {
  const r = radio();
  try {
    const decode = Promise.withResolvers<AudioBuffer>();
    r.context.decodeAudioData = () => decode.promise;
    r.audio.onCue(fieldLine('dw-recall')!);
    await turn();
    r.audio.onStop();
    decode.resolve({ duration: 3 } as AudioBuffer);
    await turn();
    assert.equal(r.sources.length, 0);
    r.engine.ctx = null;
    r.audio.onCue(fieldLine('dw-echo')!);
    assert.equal(r.audio.durationMs('dw-echo'), warTakes['dw-echo']);
    assert.equal(r.urls.length, 1);
    assert.ok(!r.audio.speaking());
  } finally {
    r.close();
  }
});

test('a radio call that expires during download cannot play after its caption closes', async () => {
  const r = radio();
  const pending = Promise.withResolvers<Response>();
  let signal: AbortSignal | undefined;
  globalThis.fetch = (_url, options) => {
    signal = options?.signal ?? undefined;
    return pending.promise;
  };
  try {
    r.audio.onCue(fieldLine('dw-dishes')!);
    assert.ok(signal && !signal.aborted && !r.audio.speaking());
    r.audio.endTransmission();
    assert.ok(signal.aborted);
    pending.resolve(new Response(null));
    await turn();
    assert.equal(r.sources.length, 0);
  } finally {
    r.close();
  }
});
