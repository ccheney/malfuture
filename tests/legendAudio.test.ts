import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'vite-plus/test';
import { LegendAudio } from '../src/engine/legendAudio.js';
import { VOICE_CAST_BY_SPEAKER_ID } from '../src/engine/campaign/voiceCatalog.js';
import type { Legend } from '../src/game/sim/legends.js';

const actors = { ironbloom: 'forge-marshal', glassbone: 'pell', chitin: 'tik', aurelia: 'june', rustborn: 'aunt-coil' };
test('all Legend voice masters match the established character IDs and available media', () => {
  const bank = new URL('../assets/sfx/legends/', import.meta.url);
  const records = JSON.parse(
    readFileSync(new URL('../tools/voice-scripts/legends.json', import.meta.url), 'utf8')
  ) as Record<string, { voiceId?: string; generationId: string }>;
  const campaign = JSON.parse(
    readFileSync(new URL('../assets/sfx/voices/en/campaign/provenance.json', import.meta.url), 'utf8')
  ) as { files: { speakerId: string; voiceId: string }[] };
  const ids = new Set<string>();
  const library = ['core-fx'];
  for (const [faction, speaker] of Object.entries(actors)) {
    const id = VOICE_CAST_BY_SPEAKER_ID.get(speaker)?.voiceId;
    assert.ok(id && !ids.has(id));
    const campaignIds = new Set(campaign.files.filter((row) => row.speakerId === speaker).map((row) => row.voiceId));
    assert.deepEqual([...campaignIds], [id], speaker);
    ids.add(id);
    for (const event of ['select', 'alternate', 'awaken', 'signature']) {
      const key = faction + '-' + event;
      assert.equal(records[key]?.voiceId, id);
      library.push(key);
    }
    library.push(faction + '-fx');
  }
  assert.equal(new Set(library.map((key) => records[key].generationId)).size, library.length);
  for (const cue of ['select', 'alternate']) {
    const awakened = 'chitin-awakened-' + cue;
    library.push(awakened);
    const original = readFileSync(new URL('chitin-' + cue + '.mp3', bank));
    assert.ok(!original.equals(readFileSync(new URL(awakened + '.mp3', bank))));
  }
  assert.deepEqual(
    readdirSync(bank)
      .filter((s) => s.endsWith('.mp3'))
      .sort(),
    library.map((id) => id + '.mp3').sort()
  );
  for (const key of library) assert.ok(readFileSync(new URL(key + '.mp3', bank)).length > 8000, key);
});

function fixture() {
  const started: string[] = [],
    stopped: string[] = [],
    ducked: boolean[] = [];
  const calls: string[] = [];
  const routes: string[] = [];
  const outputs: unknown[] = [];
  const rates: number[] = [];
  const radio = {};
  const ctx = {
    currentTime: 0,
    state: 'running',
    decodeAudioData: async (bytes: ArrayBuffer) => new TextDecoder().decode(bytes),
    createGain: () => ({
      gain: { value: 1, cancelScheduledValues() {}, setTargetAtTime() {} },
      connect(to: unknown) {
        outputs.push(to);
      },
      disconnect() {},
    }),
    createBufferSource: () => ({
      buffer: '',
      playbackRate: { value: 1 },
      context: ctx,
      connect() {},
      disconnect() {},
      start() {
        started.push(this.buffer);
        rates.push(this.playbackRate.value);
      },
      stop() {
        stopped.push(this.buffer);
      },
    }),
  };
  const mixer = {
    ctx,
    announcing: false,
    muted: false,
    legendVoiceEnabled: true,
    voiceGain: {},
    factionVoiceOutput(faction: string) {
      routes.push(faction);
      return { context: ctx, bus: radio, playbackRate: 0.91 };
    },
    sfxGain: {},
    setVoiceDucking(on: boolean) {
      ducked.push(on);
    },
  };
  const audio = new LegendAudio(mixer as unknown as ConstructorParameters<typeof LegendAudio>[0]);
  const legend = { id: 4, faction: 'chitin', core: 0, ready: [0, 0, 0] } as Legend;
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const id = String(url).split('/').at(-1)!.replace('.mp3', '');
    calls.push(id);
    return new Response(id);
  };
  const frame = async (time: number, selected = true, enabled = true, inMission = false) => {
    audio.sync(legend, selected, enabled, time, inMission);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    started,
    routes,
    outputs,
    radio,
    rates,
    stopped,
    ducked,
    calls,
    legend,
    mixer,
    audio,
    frame,
    close: () => {
      globalThis.fetch = original;
    },
  };
}

test('campaign guests transmit through their own faction vocoder and keep ability effects off the radio', async () => {
  for (const faction of Object.keys(actors) as Legend['faction'][]) {
    const f = fixture();
    try {
      f.legend.faction = faction;
      await f.frame(0, true, true, true);
      assert.deepEqual(f.routes, [faction]);
      assert.equal(f.outputs[0], f.radio);
      assert.deepEqual(f.rates, [0.91]);
      f.legend.ready[0] = 60;
      await f.frame(1, false, true, true);
      assert.equal(f.outputs[1], f.mixer.sfxGain);
      assert.equal(f.rates[1], 1);
      assert.deepEqual(f.routes, [faction]);
      f.audio.reset();
      await f.frame(25);
      assert.equal(f.outputs.at(-1), f.mixer.voiceGain);
      assert.equal(f.rates.at(-1), 1);
      assert.deepEqual(f.routes, [faction]);
    } finally {
      f.close();
    }
  }
});

test('a late guest selection can be retried without spending the selection cooldown', async () => {
  const f = fixture();
  try {
    f.audio.sync(f.legend, true, true, 1, true);
    f.mixer.ctx.currentTime = 1;
    await f.frame(2, false, true, true);
    assert.deepEqual(f.started, []);
    await f.frame(3, true, true, true);
    assert.deepEqual(f.started, ['chitin-select']);
  } finally {
    f.close();
  }
});

test('only confirmed activations play, and loading a hot cooldown or a bound Core stays quiet', async () => {
  const f = fixture();
  try {
    f.legend.ready[0] = 60;
    await f.frame(1, false);
    assert.deepEqual(f.started, []);
    f.legend.ready[1] = 77;
    await f.frame(2, false);
    await f.frame(3, false);
    f.legend.core = 5;
    await f.frame(4, false);
    f.legend.ready[2] = 145;
    await f.frame(10, false);
    assert.deepEqual(f.started, ['chitin-fx', 'core-fx', 'chitin-awaken', 'chitin-fx', 'chitin-signature']);
    assert.equal(f.calls.length, 8);
    f.audio.reset();
    await f.frame(11, false);
    assert.equal(f.started.length, 5);
    f.legend.core = 0;
    f.legend.id = 0;
    await f.frame(12, false);
    assert.equal(f.ducked.at(-1), false);
  } finally {
    f.close();
  }
});
test('only Tik uses the full chorus for selection while carrying a bound Core, including restored games', async () => {
  for (const faction of Object.keys(actors) as Legend['faction'][]) {
    const f = fixture();
    try {
      f.legend.faction = faction;
      f.legend.core = 5;
      await f.frame(0, false);
      await f.frame(1);
      f.mixer.announcing = true;
      await f.frame(2, false);
      f.mixer.announcing = false;
      await f.frame(21);
      f.legend.id = 0;
      f.legend.core = 0;
      await f.frame(22, false);
      f.legend.id = 6;
      await f.frame(42);
      const prefix = faction === 'chitin' ? 'chitin-awakened' : faction;
      assert.deepEqual(f.started, [prefix + '-select', prefix + '-alternate', faction + '-select']);
      assert.equal(f.calls.length, faction === 'chitin' ? 8 : 6);
    } finally {
      f.close();
    }
  }
});

test('alerts preempt selection, voices respect preferences, and reselecting cannot spam audio', async () => {
  const f = fixture();
  try {
    await f.frame(1);
    f.mixer.announcing = true;
    await f.frame(2, false);
    assert.deepEqual(f.stopped, ['chitin-select']);
    f.mixer.announcing = false;
    await f.frame(3);
    await f.frame(20, false);
    await f.frame(21);
    assert.deepEqual(f.started, ['chitin-select', 'chitin-alternate']);
    f.mixer.legendVoiceEnabled = false;
    f.legend.core = 3;
    await f.frame(23);
    assert.equal(f.started.at(-1), 'core-fx');
    f.mixer.muted = true;
    f.legend.ready[2] = 170;
    await f.frame(35);
    f.mixer.muted = false;
    await f.frame(36);
    assert.equal(f.started.length, 3);
  } finally {
    f.close();
  }
});
test('silence during pause, before a voice finishes loading and when the command changes', async () => {
  const f = fixture();
  try {
    f.audio.sync(f.legend, true, true, 1);
    f.audio.reset();
    await f.frame(2, false, false);
    assert.deepEqual(f.started, []);
    f.mixer.announcing = true;
    await f.frame(6);
    f.mixer.announcing = false;
    await f.frame(8);
    assert.deepEqual(f.started, []);
    f.legend.ready[0] = 69;
    await f.frame(9, false, false);
    await f.frame(10, false, true);
    assert.deepEqual(f.started, []);
  } finally {
    f.close();
  }
});
