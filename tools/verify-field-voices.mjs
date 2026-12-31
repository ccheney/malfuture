// Run from the MALFUTURE repository root. The shared helper uses a temporary
// Chrome profile, a localhost Vite server and muted browser device output.
import { runInLocalAudioPage } from './cdp-browser.mjs';
const data = await runInLocalAudioPage(async function verifyFieldVoices() {
  const [{ AudioEngine }, { createWarFieldAudio }, { FIELD_LINES }] = await Promise.all([
    import('/src/engine/audio.ts'),
    import('/src/engine/campaign/warSound.ts'),
    import('/src/game/campaign/deadWeight/lines.ts'),
  ]);
  const output = [];
  for (const line of FIELD_LINES) {
    const engine = new AudioEngine();
    engine.setLocale('en');
    const rate = 48000;
    const ctx = new OfflineAudioContext(3, 8 * rate, rate);
    engine.ctx = ctx;
    engine.voiceGain = ctx.createGain();
    const merge = ctx.createChannelMerger(3),
      split = ctx.createChannelSplitter(2);
    merge.connect(ctx.destination);
    engine.voiceGain.connect(split);
    split.connect(merge, 0, 0);
    split.connect(merge, 1, 1);
    const original = ctx.createBufferSource.bind(ctx),
      ready = Promise.withResolvers();
    ctx.createBufferSource = () => {
      const src = original();
      ready.resolve(src);
      return src;
    };
    let routed;
    const audio = createWarFieldAudio(
      () => 1,
      () => 1,
      (faction) => {
        routed = faction;
        return engine.factionVoiceOutput(faction);
      }
    );
    audio.onCue(line);
    let timer;
    const src = await Promise.race([
      ready.promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Decode failed for ' + line.id)), 4500);
      }),
    ]);
    clearTimeout(timer);
    const reference = original();
    reference.playbackRate.value = src.playbackRate.value;
    reference.buffer = src.buffer;
    reference.connect(merge, 0, 2);
    reference.start();
    const result = await ctx.startRendering(),
      left = result.getChannelData(0),
      right = result.getChannelData(1),
      dry = result.getChannelData(2);
    let energy = 0,
      plain = 0,
      peak = 0,
      diff = 0,
      mono = 0;
    for (let i = 0; i < left.length; i++) {
      energy += left[i] ** 2;
      plain += dry[i] ** 2;
      diff += (left[i] - dry[i]) ** 2;
      mono += (left[i] - right[i]) ** 2;
      peak = Math.max(peak, Math.abs(left[i]));
    }
    const duration = (1000 * src.buffer.duration) / src.playbackRate.value,
      ms = audio.durationMs(line.id);
    if (routed !== line.faction || !(energy > 5 && plain > 5 && diff > 5) || !(Math.abs(duration - ms) < 150))
      throw new Error(JSON.stringify({ line, routed, energy, plain, diff, duration, ms }));
    output.push({
      id: line.id,
      faction: routed,
      rate: src.playbackRate.value,
      rmsVsDryDb: +(10 * Math.log10(energy / plain)).toFixed(2),
      peak: +peak.toFixed(3),
      differences: diff,
      mono,
      delta: Math.abs(duration - ms),
    });
    audio.onStop();
    engine.dispose();
  }
  return output;
});
console.log(
  'Checked ' +
    data.length +
    ' takes, including real audio fetches, MP3 decode, voice gain, vocoder vs pitched dry reference and caption timing.'
);
for (const faction of new Set(data.map((d) => d.faction))) {
  const rows = data.filter((d) => d.faction === faction);
  console.log(faction, {
    n: rows.length,
    rate: rows[0].rate,
    peak: Math.max(...rows.map((d) => d.peak)),
    meanVsDryDb: rows.reduce((a, b) => a + b.rmsVsDryDb, 0) / rows.length,
    maxCaptionDeltaMs: Math.max(...rows.map((d) => d.delta)),
  });
}
const live = await runInLocalAudioPage(async function verifyMixer() {
  const [{ AudioEngine }, { createWarFieldAudio }, { fieldLine }] = await Promise.all([
    import('/src/engine/audio.ts'),
    import('/src/engine/campaign/warSound.ts'),
    import('/src/game/campaign/deadWeight/lines.ts'),
  ]);
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (predicate, message, timeout = 2700) => {
    const deadline = performance.now() + timeout;
    while (!predicate()) {
      if (performance.now() > deadline) throw new Error(message);
      await sleep(12);
    }
  };
  const engine = new AudioEngine();
  engine.setLocale('en');
  engine.setMasterVolume(0.63);
  engine.setVolume(0.46);
  check(engine.unlock(), 'Audio engine unlock failed');
  const context = engine.ctx;
  await context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  engine.master.connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  const peak = () => {
    analyser.getFloatTimeDomainData(data);
    return Math.max(...data.map(Math.abs));
  };
  const gain = () => (engine.muted ? 0 : engine.volume * engine.masterVolume);
  let voiceDisabled = false;
  const routed = [];
  const audio = createWarFieldAudio(
    () => (voiceDisabled ? 0 : gain()),
    gain,
    (faction) => {
      const route = engine.factionVoiceOutput(faction);
      check(route.context === context, 'Unexpected second audio context');
      routed.push(faction);
      return route;
    },
    (active) => engine.setFieldVoiceActive(active)
  );
  const off = async () => {
    await sleep(375);
    check(!audio.speaking() && !engine.announcing && peak() < 0.001, 'Expected silence, peak=' + peak());
  };
  const play = async (id, faction) => {
    const count = routed.length;
    audio.onCue(fieldLine(id));
    await until(() => audio.speaking() && engine.announcing && peak() > 0.002, 'No output from ' + id);
    check(
      routed.length === count + 1 && routed.at(-1) === faction,
      'Wrong voice for ' + id + ' (' + routed.at(-1) + ')'
    );
  };
  const near = (a, b) => Math.abs(a - b) < 0.002;
  const realFetch = window.fetch;
  try {
    engine.setLocalFaction('chitin');
    await play('dw-command-C1', 'ironbloom');
    check(
      near(engine.voiceGain.gain.value, 0.46 * 1.18) && near(engine.master.gain.value, 0.63),
      'Unexpected voice or master level'
    );
    audio.onPause(true);
    await off();
    audio.onPause(false);
    await until(() => audio.speaking() && engine.announcing && peak() > 0.002, 'No output on resume');
    engine.setVolume(0.34);
    engine.setMasterVolume(0.81);
    audio.sync();
    await sleep(250);
    check(
      near(engine.voiceGain.gain.value, 0.34 * 1.18) && near(engine.master.gain.value, 0.81),
      'Incorrect gain updates'
    );
    engine.setMuted(true);
    audio.sync();
    await off();
    engine.setMuted(false);
    audio.sync();
    await play('dw-command-C3', 'aurelia');
    voiceDisabled = true;
    engine.setVoicesDisabled(voiceDisabled);
    audio.sync();
    await off();
    audio.onCue(fieldLine('dw-command-C6'));
    check(!audio.speaking() && routed.length === 2, 'Muted voice triggered playback');
    voiceDisabled = false;
    engine.setVoicesDisabled(voiceDisabled);
    audio.sync();
    await play('dw-command-C6', 'ironbloom');
    audio.onStop();
    await off();
    engine.setLocalFaction('glassbone');
    await play('dw-command-C5', 'rustborn');
    audio.onStop();
    await off();
    engine.setLocalFaction('ironbloom');
    await play('dw-command-C8', 'chitin');
    audio.onStop();
    await off();
    engine.setLocalFaction('rustborn');
    await play('dw-command-C4', 'glassbone');
    audio.onStop();
    await off();
    let pending = Promise.withResolvers(),
      signal;
    window.fetch = async (url, init) => {
      if (String(url).includes('/campaign/dead-weight/dw-command-I1-arrival.')) {
        signal = init.signal;
        await pending.promise;
      }
      return realFetch(url, init);
    };
    audio.onCue(fieldLine('dw-command-I1-arrival'));
    await sleep(450);
    check(!!signal && !audio.speaking(), 'Pending request should not duck music');
    pending.resolve();
    await until(() => audio.speaking() && engine.announcing && peak() > 0.002, 'Slow voice did not play while wanted');
    audio.onStop();
    await off();
    pending = Promise.withResolvers();
    audio.onCue(fieldLine('dw-command-I1-arrival'));
    await sleep(300);
    audio.endTransmission();
    check(signal.aborted, 'Expired transmission was not aborted');
    pending.resolve();
    await off();
    return {
      state: context.state,
      master: engine.master.gain.value,
      voice: engine.voiceGain.gain.value,
      transmitters: routed,
    };
  } finally {
    audio.onStop();
    window.fetch = realFetch;
    engine.dispose();
  }
});
console.log(
  'Live mixer OK, including master, sfx/voice, mute, pause, slow network, cancellation, cross-faction routing',
  live
);
