// node tools/measure-battle-audio.mjs
// Exercise Chrome's real-time mixer in an isolated browser with a moving crowd and a volley every 150 ms.
import assert from 'node:assert/strict';
import { runInLocalAudioPage } from './cdp-browser.mjs';

const result = await runInLocalAudioPage(async () => {
  const { AudioEngine, SFX_MANIFEST } = await import('/src/engine/audio.ts');
  const { CombatClusters } = await import('/src/engine/acoustics/clusters.ts');
  const { collectBattleActivity } = await import('/src/engine/acoustics/battle.ts');
  const { MovementAudio } = await import('/src/engine/movementAudio.ts');
  const { Simulation } = await import('/src/game/simulation.ts');
  const view = new Simulation({ mapId: 'rustbasin', seed: 855, enableAI: false, localTeam: 0 });
  const audio = new AudioEngine();
  const movement = new MovementAudio();
  const groups = new CombatClusters(audio.listener);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const visible = () => true;
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));
  const started = performance.now();
  audio.unlock();
  const setupMs = performance.now() - started;
  const ctx = audio.ctx;
  try {
    const types = ['shell', 'tracer', 'rail', 'mortar', 'missile', 'swarm'];
    for (let i = 0; i < 400; i++)
      view.spawnUnit(0, i % 9 ? 'tank' : 'gunship', 150 + (i % 20) * 3, 150 + Math.floor(i / 20) * 3);
    const count = Object.values(SFX_MANIFEST).reduce((n, entry) => n + entry.urls.length, 0);
    const deadline = performance.now() + 12000;
    while ((ctx.state !== 'running' || audio.getLoadedSampleCount() < count) && performance.now() < deadline)
      await wait(50);
    if (ctx.state !== 'running') throw new Error('The audio context did not start');
    const meter = ctx.createAnalyser();
    const bins = new Uint8Array(meter.frequencyBinCount);
    audio.master.connect(meter);
    const peak = { voices: 0, heads: 0, paths: 0, echoes: 0, objects: 0, level: 0, shed: 0 };
    const frames = [],
      updates = [],
      selection = [],
      scheduling = [];
    const events = view.units.map((u) => ({
      kind: 'weapon',
      weaponType: types[u.id % types.length],
      wx: u.x,
      wz: u.z,
    }));
    let submitted = 0,
      selected = 0;
    const initial = audio.pollPlaybackStats(true).underrunCount;
    for (let i = 0; i < 150; i++) {
      // Replayable movement fixture. Keep fixture updates outside the measured section.
      view.time += 0.05;
      for (let j = 0; j < view.units.length; j++) {
        const u = view.units[j];
        u.x += (u.flying ? 0.83 : 0.22) * (i >= 75 ? -1 : 1);
        events[j].wx = u.x;
      }
      const start = performance.now();
      audio.setListener(180 + i * 0.06, 180, 23 + (i % 26), i * 0.02);
      audio.update(0.05, view, true);
      movement.update(view, true, visible, audio.listener.x, 180, audio);
      const split = performance.now();
      if (i >= 15) updates.push(split - start);
      if (i % 3 === 0) {
        audio.observeBattle(collectBattleActivity(events, audio.listener, visible, visible));
        for (const event of events) groups.add('weapon', event.weaponType, event.wx, event.wz, 'ironbloom');
        const volley = groups.drain(audio.getEffectiveMaxGlobalVoices());
        submitted += events.length;
        selected += volley.length;
        const queued = performance.now();
        for (const v of volley) audio.playWeapon(v.cue, v.x, v.z, v.faction, v.count);
        audio.playExplosion(i % 2 === 0, 120 + i * 0.5, 185);
        if (i >= 15) {
          selection.push(queued - split);
          scheduling.push(performance.now() - queued);
        }
      }
      if (i >= 15) frames.push(performance.now() - start);
      const t = audio.getAudioTelemetry();
      peak.voices = Math.max(peak.voices, t.activeVoices);
      peak.heads = Math.max(peak.heads, t.spatial.binaural);
      peak.paths = Math.max(peak.paths, t.spatial.probes);
      peak.objects = Math.max(peak.objects, t.spatial.objects);
      peak.echoes = Math.max(peak.echoes, t.spatial.earlyReturns);
      peak.shed = Math.max(peak.shed, t.shedLevel);
      meter.getByteFrequencyData(bins);
      peak.level = Math.max(peak.level, ...bins);
      await wait(50);
    }
    audio.setMotors([]);
    for (let i = 0; i < 45; i++) {
      audio.update(0.1, view, true);
      await wait(100);
    }
    const stats = audio.pollPlaybackStats(true);
    const after = audio.getAudioTelemetry();
    const timing = (list) => {
      list.sort((a, b) => a - b);
      const ms = (q) => Number(list[Math.floor(q * list.length)].toFixed(3));
      return { median: ms(0.5), p95: ms(0.95) };
    };
    return {
      setupMs,
      decoded: audio.getLoadedSampleCount(),
      expected: count,
      units: view.units.length,
      submitted,
      selected,
      peak,
      underruns: after.playbackStatsSupported ? stats.underrunCount - initial : null,
      frameMs: timing(frames),
      updateMs: timing(updates),
      selectionMs: timing(selection),
      schedulingMs: timing(scheduling),
      residual: { voices: after.activeVoices, ...after.spatial },
      errors,
    };
  } finally {
    await ctx.close();
  }
});
console.log(JSON.stringify(result, null, 2));
assert.equal(result.decoded, result.expected);
assert.deepEqual(result.errors, []);
assert.ok(result.peak.level > 0 && result.peak.voices > 0 && result.peak.voices <= 12);
assert.ok(result.peak.heads <= 4 && result.peak.paths <= 8 && result.peak.echoes <= 8);
assert.ok(result.selected <= 50 * 12 && result.selected > 0);
assert.equal(
  result.residual.voices + result.residual.objects + result.residual.earlyReturns + result.residual.distantLayers,
  0
);
