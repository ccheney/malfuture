import { appSource } from './appSource.js';
// Replay decisions the main loop delegates (#123): the environment lock while recording, the
// timeline events recorded each tick, the summary winner, the event drain after a seek, the endgame
// signoff and the version notice at load. Each test fails when its fix is undone.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { ReplayManager, PlaybackController, REPLAY_SIM_VERSION } from '../src/game/replayManager.js';
import {
  applyEnvironmentSettings,
  runEnvironmentOverride,
  ReplayEventTracker,
  buildReplaySummary,
  discardPendingSimEvents,
  endgameSignoffCue,
} from '../src/game/replaySession.js';
import {
  asReplaySim,
  computeCheckpointHash,
  createReplayRustbasinOpts,
  must,
  recordBareRustbasinReplay,
} from './simBatchHelpers.js';

const simOpts = (extra = {}) => ({
  mapId: 'rustbasin',
  seed: 9090,
  enableAI: false,
  localTeam: 0,
  dayNightEnabled: false,
  weatherEnabled: false,
  slots: [
    { faction: 'ironbloom', isHuman: true },
    { faction: 'chitin', isHuman: true },
  ],
  ...extra,
});

test('Issue #123: day/night and weather stay as they started while a match is recorded or played back', () => {
  const sim = new Simulation(simOpts());
  const on = { dayNightEnabled: true, weatherEnabled: true };

  // Recording: a change is refused and the sim keeps its starting values.
  assert.equal(applyEnvironmentSettings(sim, on, { recording: true, playback: false }), 'refused');
  assert.equal(Boolean(sim.dayNight?.enabled), false);
  assert.equal(Boolean(sim.weather?.enabled), false);
  assert.equal(
    applyEnvironmentSettings(
      sim,
      { dayNightEnabled: false, weatherEnabled: false },
      { recording: true, playback: false }
    ),
    'locked',
    'no change asked: nothing to tell the player'
  );
  // Playback: locked without a notice.
  assert.equal(applyEnvironmentSettings(sim, on, { recording: false, playback: true }), 'locked');
  assert.equal(Boolean(sim.weather?.enabled), false);

  // Direct overrides (weather type, time of day) obey the same lock.
  const rngBefore = sim.rng?.state;
  const todBefore = sim.dayNight?.timeOfDay;
  let called = 0;
  assert.equal(
    runEnvironmentOverride(sim, { recording: true, playback: false }, () => {
      called++;
      return sim.setTimeOfDay?.(0.9) ?? false;
    }),
    false
  );
  assert.equal(
    runEnvironmentOverride(sim, { recording: false, playback: true }, () => {
      called++;
      return sim.setWeather?.('acid_rain') ?? false;
    }),
    false
  );
  assert.equal(called, 0, 'a recorded match or a replay never reaches the sim');
  assert.equal(sim.rng?.state, rngBefore);
  assert.equal(sim.dayNight?.timeOfDay, todBefore);

  // After game over, and outside a recording, the settings apply.
  assert.equal(applyEnvironmentSettings(sim, on, { recording: false, playback: false }), 'applied');
  assert.equal(Boolean(sim.dayNight?.enabled), true);
  assert.equal(Boolean(sim.weather?.enabled), true);
  const ended = new Simulation(simOpts());
  ended.gameOver = true;
  assert.equal(applyEnvironmentSettings(ended, on, { recording: true, playback: false }), 'applied');
  assert.equal(
    runEnvironmentOverride(new Simulation(simOpts()), { recording: false, playback: false }, () => 'ran'),
    'ran'
  );
});

test('Issue #123: eliminations, relic captures and engagements are recorded on the tick they happen', () => {
  const tracker = new ReplayEventTracker();
  const rm = new ReplayManager();
  rm.startRecording({ mapId: 'rustbasin', seed: 1 });
  const relic: {
    id: number;
    x: number;
    z: number;
    carrierTeam: number;
    socketTeam: number;
    socketBuildingId: number | null;
  } = { id: 3, x: 40, z: 50, carrierTeam: -1, socketTeam: -1, socketBuildingId: null };
  const sim: {
    tick: number;
    teams: Array<{ id: number; name: string; defeated: boolean }>;
    relics: { relics: Array<typeof relic> };
    alertPings: Array<{ kind: string; x: number; z: number; life: number; duration: number }>;
  } = {
    tick: 0,
    teams: [
      { id: 0, name: 'ALPHA', defeated: false },
      { id: 1, name: 'BRAVO', defeated: false },
    ],
    relics: { relics: [relic] },
    alertPings: [],
  };
  const record = () => {
    for (const ev of tracker.collect(sim)) rm.recordEvent(ev);
  };
  for (sim.tick = 1; sim.tick <= 600; sim.tick++) {
    if (sim.tick === 100) relic.carrierTeam = 1;
    if (sim.tick === 250) Object.assign(relic, { carrierTeam: -1, socketTeam: 1, socketBuildingId: 77 });
    if (sim.tick === 300) sim.alertPings = [{ kind: 'attack', x: 5, z: 6, life: 4, duration: 4 }];
    if (sim.tick === 301) sim.alertPings[0].life = 3.9;
    if (sim.tick === 320) sim.alertPings = [{ kind: 'attack', x: 7, z: 8, life: 4, duration: 4 }];
    if (sim.tick === 400) sim.teams[0].defeated = true;
    record();
  }
  const data = rm.stopRecording(600, { winner: 2, winningTeams: [1] });
  const summary = must(data.summary);
  const events = summary.events.map((e) => `${e.tick}:${e.type}:${e.label}`);
  assert.deepEqual(events, [
    '100:relic:BRAVO CAPTURED A SINGULARITY CORE',
    '250:relic:BRAVO SOCKETED A SINGULARITY CORE',
    '300:battle:MAJOR ENGAGEMENT',
    '400:elimination:ALPHA ELIMINATED',
  ]);
  assert.equal(summary.events[0].x, 40, 'relic events carry the core position');

  // A new match starts clean.
  tracker.reset();
  sim.tick = 1;
  sim.teams[0].defeated = false;
  sim.alertPings = [];
  relic.carrierTeam = 1;
  relic.socketBuildingId = null;
  assert.deepEqual(
    tracker.collect(sim).map((e) => e.type),
    ['relic']
  );
});

test('Issue #123: the summary written at game over names the winning alliance and its teams', () => {
  const sim = new Simulation(simOpts());
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  sim.teams[0].defeated = true;
  sim.gameOver = true;
  sim.winner = 1;
  sim.victoryReason = 'elimination';
  const summary = buildReplaySummary(sim);
  assert.equal(summary.winner, sim.teams[1].allianceTeam);
  assert.deepEqual(summary.winningTeams, [1]);
  assert.equal(summary.victoryReason, 'elimination');
  assert.equal(summary.teams.length, 2);
  assert.equal(summary.teams[0].defeated, true);
  assert.equal(summary.teams[1].faction, 'chitin');

  const rm = new ReplayManager();
  rm.startRecording({ mapId: 'rustbasin', seed: 9090, teams: sim.teams });
  const data = rm.stopRecording(sim.tick, summary);
  const recordedSummary = must(data.summary);
  assert.equal(recordedSummary.winner, summary.winner, 'the winner survives stopRecording');
  assert.deepEqual(recordedSummary.winningTeams, [1]);
});

test('Issue #123: cues queued while a seek fast-forwards are dropped, and a replay plays no signoff', () => {
  const sim = new Simulation(simOpts());
  sim._emitAudioEvent({ kind: 'announce', cue: 'unit_lost', team: 0 });
  sim._emitAudioEvent({ kind: 'announce', cue: 'base_attack', team: 0 });
  sim.pushAudioEvent('explosion', { x: 1, z: 1 });
  sim.pushAudioEvent('explosion', { x: 2, z: 2 });
  const newest = sim.audioEvents[sim.audioEvents.length - 1].seq;
  assert.equal(discardPendingSimEvents(sim), newest, 'the last seen sequence moves past every skipped cue');
  assert.deepEqual(sim.drainAudioEvents(), [], 'queued announcements are gone');
  assert.equal(discardPendingSimEvents(null), 0);

  assert.equal(endgameSignoffCue({ playback: true, observer: true, victory: false }), null);
  assert.equal(endgameSignoffCue({ playback: true, observer: false, victory: true }), null);
  assert.equal(endgameSignoffCue({ playback: false, observer: false, victory: true }), 'victory_signoff');
  assert.equal(endgameSignoffCue({ playback: false, observer: false, victory: false }), 'defeat_signoff');
  assert.equal(endgameSignoffCue({ playback: false, observer: true, victory: false }), 'victory_signoff');
});

test('Issue #123: a replay from another simulation version shows its notice at load and again after a divergence clears', () => {
  const bare = recordBareRustbasinReplay(1300);
  const ref = new Simulation(createReplayRustbasinOpts());
  const checkpoints = [{ tick: 0, hash: computeCheckpointHash(ref) }];
  for (let t = 1; t <= 1200; t++) {
    ref.step(SIM_DT);
    if (t % 600 === 0) checkpoints.push({ tick: t, hash: t === 1200 ? 'deadbeef' : computeCheckpointHash(ref) });
  }

  const log: string[] = [];
  const old = { ...bare, header: { ...bare.header, simVersion: '1.9.0' }, checkpoints };
  const pb = new PlaybackController(old, {
    sim: asReplaySim(new Simulation(createReplayRustbasinOpts())),
    onCheckpointMismatch: (i) => log.push(`mismatch@${i.tick}`),
    onDivergenceCleared: () => log.push('cleared'),
    onVersionNotice: (replay, current) => log.push(`version:${replay}->${current}`),
  });
  assert.deepEqual(log, [`version:1.9.0->${REPLAY_SIM_VERSION}`], 'the notice is up as soon as the replay loads');
  pb.seekToTick(1300);
  pb.seekToTick(700);
  assert.deepEqual(log, [
    `version:1.9.0->${REPLAY_SIM_VERSION}`,
    'mismatch@1200',
    'cleared',
    `version:1.9.0->${REPLAY_SIM_VERSION}`,
  ]);

  // The same version never shows the notice, even when a divergence clears.
  const same: string[] = [];
  const pb2 = new PlaybackController(
    { ...bare, checkpoints },
    {
      sim: asReplaySim(new Simulation(createReplayRustbasinOpts())),
      onDivergenceCleared: () => same.push('cleared'),
      onVersionNotice: () => same.push('version'),
    }
  );
  pb2.seekToTick(1300);
  pb2.seekToTick(700);
  assert.deepEqual(same, ['cleared']);
});

test('Issue #123: main.ts runs these decisions through the shared helpers', () => {
  const mainSrc = appSource;
  for (const call of [
    'applyEnvironmentSettings(live.sim, live.settings, getReplayRecorderState())',
    'runEnvironmentOverride(live.sim, getReplayRecorderState(), () => live.sim?.setWeather?.(',
    'runEnvironmentOverride(live.sim, getReplayRecorderState(), () => live.sim?.setTimeOfDay?.(',
    'handOffSlotToAi(',
    'replayEvents.collect(',
    'replayEvents.reset()',
    'buildReplaySummary(finishedSim',
    'discardSimEventQueue(live.sim',
    'endgameSignoffCue({',
    'onVersionNotice: (',
    'netSession.answerReplayRequests(peerIds, bytes, meta)',
    'netSession.onReplayUnavailable = (',
  ]) {
    assert.ok(mainSrc.includes(call), `main.ts calls ${call}`);
  }
  // The seek drops cues queued while it fast-forwarded: once it settles, and on every frame it runs.
  const settle = mainSrc.slice(
    mainSrc.indexOf('.seekToTickAsync(targetTick'),
    mainSrc.indexOf('pb.play();', mainSrc.indexOf('.seekToTickAsync(targetTick'))
  );
  assert.ok(settle.length > 0, 'the seek handler exists');
  assert.match(settle, /if \(token\.cancelled\) return;\s*finishReplaySeek\(\);/);
  assert.match(
    mainSrc,
    /const finishReplaySeek = \(\) => \{[^}]*discardPendingSimEvents\(\);[\s\S]*audio\.clearAnnouncements\?\.\(/
  );
  assert.match(
    mainSrc,
    /replayManager\.updatePlayback\([^)]*\);\s*if \(live\.activeSeekToken\) \{\s*discardPendingSimEvents\(\);/
  );
  assert.match(
    mainSrc,
    /const discardPendingSimEvents = \(\) => \{\s*if \(!live\.sim\) return;\s*live\.lastAudioSeq = discardSimEventQueue\(/
  );
  // The endgame sign-off hears the real playback and viewer state, not constants.
  assert.match(
    mainSrc,
    /endgameSignoffCue\(\{\s*playback: Boolean\(replayManager\.playback\),\s*observer: isObserverEndgame,\s*victory: isVictory,\s*\}\)/
  );
  assert.match(mainSrc, /const isObserverEndgame = localTeam < 0;/);
  // Viewers and replays cannot open the call-down cursors.
  for (const cb of ['onCallDropBunker', 'onCallSkyDrop']) {
    assert.match(
      mainSrc,
      new RegExp(
        `${cb}: \\(\\) => \\{\\s*if \\(!live\\.sim \\|\\| replayManager\\.playback \\|\\| isObserving\\(\\)\\) return;`
      ),
      `${cb} refuses playback and viewers`
    );
  }
  assert.ok(!mainSrc.includes('sim.setWeatherEnabled?.('), 'no direct weather toggle bypasses the lock');
  assert.ok(!mainSrc.includes("'aiTakeover', { difficulty"), 'no inline AI takeover bypasses the recorder');
  assert.ok(
    !mainSrc.includes('netSession.sendReplayToGuests('),
    'every replay answer goes through answerReplayRequests'
  );
  // The guest's importer reports a failed import, so the guest may ask the host again.
  const recv = mainSrc.slice(mainSrc.indexOf('netSession.onReplayReceived = async'));
  assert.ok(recv.indexOf('return false;') > 0 && recv.indexOf('return false;') < recv.indexOf('return true;'));
});
