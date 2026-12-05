// Replay v2 playback (#123): seek checkpoints and keyframe thinning, AI takeover playback, version
// mismatch reporting, the match summary and load-time bounds. Split from storageReplay.test.js so
// each file stays under a minute; the 4800-tick AI rewind test stays there.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  ReplayManager,
  PlaybackController,
  computeSimCheckpointHash,
  REPLAY_SIM_VERSION,
  environmentTogglesLocked,
  replaySimVersionDiffers,
  resolveMatchWinner,
  collectRelicEvents,
  validateAndNormalizeReplay,
  MAX_REPLAY_COMMANDS,
} from '../src/game/replayManager.js';

test('Issue #123: seeks compare checkpoints, clear a divergence when they restart before it, check tick 0, thin keyframes and block update', async () => {
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 77,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  const rec = new ReplayManager();
  rec.startRecording({ mapId: 'rustbasin', seed: 77, localTeam: -1, dayNightEnabled: false, weatherEnabled: false });
  const bare = rec.stopRecording(1800);
  const ref = new Simulation(opts());
  const goodCp = [{ tick: 0, hash: computeSimCheckpointHash(ref) }];
  for (let t = 1; t <= 1800; t++) {
    ref.step(SIM_DT);
    if (t % 600 === 0) goodCp.push({ tick: t, hash: computeSimCheckpointHash(ref) });
  }

  // A wrong checkpoint at 1200 is caught during a seek, cleared by a seek that restarts before
  // it, and caught again when the seek passes it.
  const bad = goodCp.map((c) => (c.tick === 1200 ? { ...c, hash: 'deadbeef' } : c));
  const events = [];
  const pb = new PlaybackController(
    { ...bare, checkpoints: bad },
    {
      sim: new Simulation(opts()),
      onCheckpointMismatch: (i) => events.push(`mismatch@${i.tick}`),
      onDivergenceCleared: () => events.push('cleared'),
    }
  );
  pb.seekToTick(1800);
  assert.equal(pb.diverged, true);
  assert.equal(pb.divergedAtTick, 1200);
  pb.seekToTick(700);
  assert.equal(pb.diverged, false, 'restarting from the 600 keyframe, before the mismatch, clears it');
  for (const k of [...pb._keyframes.keys()]) if (k > 600) pb._keyframes.delete(k);
  pb.seekToTick(1500);
  assert.deepEqual(events, ['mismatch@1200', 'cleared', 'mismatch@1200']);

  // Tick 0 is compared when playback starts.
  const zero = [];
  new PlaybackController(
    { ...bare, checkpoints: [{ tick: 0, hash: 'deadbeef' }] },
    { sim: new Simulation(opts()), onCheckpointMismatch: (i) => zero.push(i.tick) }
  );
  assert.deepEqual(zero, [0]);

  // Keyframe budget: tick 0 and the newest stay; seeks still match continuous play.
  const thin = new PlaybackController(
    { ...bare, checkpoints: goodCp },
    { sim: new Simulation(opts()), maxKeyframes: 3 }
  );
  thin.seekToTick(1800);
  const kept = [...thin._keyframes.keys()].sort((a, b) => a - b);
  assert.equal(kept.length, 3);
  assert.equal(kept[0], 0);
  assert.equal(kept[kept.length - 1], 1800);
  thin.seekToTick(100);
  thin.seekToTick(1800);
  assert.equal(computeSimCheckpointHash(thin.sim), goodCp[goodCp.length - 1].hash);
  assert.equal(thin.diverged, false);

  // The frame loop steps nothing while an async seek is between chunks.
  const pbA = new PlaybackController({ ...bare, checkpoints: goodCp }, { sim: new Simulation(opts()), autoPlay: true });
  const seekP = pbA.seekToTickAsync(300, pbA.sim, { chunkSize: 100 });
  assert.equal(pbA.seeking, true);
  assert.deepEqual(pbA.update(0.25), []);
  await seekP;
  assert.equal(pbA.seeking, false);
  assert.equal(pbA.currentTick, 300);
});

test('Issue #123: an AI takeover after a disconnect is recorded and plays back to the same checkpoint; environment toggles lock while recording', async () => {
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 3131,
    enableAI: false,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: [
      { faction: 'ironbloom', isHuman: true },
      { faction: 'chitin', isHuman: true },
    ],
  });
  // Live host: team 1's player drops at tick 200 and the AI takes the team over.
  const live = new Simulation(opts());
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'rustbasin',
    seed: 3131,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
  });
  for (let t = 0; t < 900; t++) {
    if (t === 200) {
      assert.equal(live.executeNetCommand(1, 'aiTakeover', { difficulty: 'normal' }), true);
      recorder.recordCommand(live.tick, 1, 'aiTakeover', { difficulty: 'normal' });
    }
    live.step(SIM_DT);
  }
  assert.equal(live.teams[1].isHuman, false);
  const liveHash = computeSimCheckpointHash(live);
  const data = recorder.stopRecording(900);
  data.checkpoints = [{ tick: 900, hash: liveHash }];

  const mismatches = [];
  const pb = new PlaybackController(data, {
    sim: new Simulation(opts()),
    onCheckpointMismatch: (i) => mismatches.push(i),
  });
  pb.seekToTick(900);
  assert.equal(computeSimCheckpointHash(pb.sim), liveHash, 'playback hands the team to the AI on the same tick');
  assert.deepEqual(mismatches, []);

  // Without the recorded takeover the team stays idle on playback and the match differs.
  const idle = new PlaybackController({ ...data, commands: [] }, { sim: new Simulation(opts()) });
  idle.seekToTick(900);
  assert.notEqual(computeSimCheckpointHash(idle.sim), liveHash);

  // A replay cannot smuggle a prototype key in as the AI difficulty.
  const odd = new Simulation(opts());
  assert.equal(odd.executeNetCommand(1, 'aiTakeover', { difficulty: 'constructor' }), true);
  assert.equal(odd.teams[1].difficulty, 'normal');

  // Day/night and weather: locked while a live match records and during playback.
  assert.equal(environmentTogglesLocked({ recording: true, gameOver: false, playback: false }), true);
  assert.equal(environmentTogglesLocked({ recording: false, gameOver: false, playback: true }), true);
  assert.equal(environmentTogglesLocked({ recording: true, gameOver: true, playback: false }), false);
  assert.equal(environmentTogglesLocked({ recording: false, gameOver: false, playback: false }), false);
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const applyIdx = mainSrc.indexOf('environmentTogglesLocked({');
  assert.ok(applyIdx > 0, 'applySettings asks the lock before touching the sim');
  assert.ok(
    mainSrc.indexOf('sim.setWeatherEnabled?.(settings.weatherEnabled)', applyIdx) > applyIdx,
    'the weather toggle is applied only in the unlocked branch'
  );
});

test('Issue #123: replays recorded under older simulation rules are reported as a version mismatch', () => {
  assert.equal(REPLAY_SIM_VERSION, '2.1.0', 'bumped for the launchpad command rework');
  assert.equal(replaySimVersionDiffers({ simVersion: '2.0.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: REPLAY_SIM_VERSION }), false);
  assert.equal(replaySimVersionDiffers({}), false);
  assert.equal(replaySimVersionDiffers(null), false);
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  assert.match(mainSrc, /if \(versionDiffers\) \{\s*observerHud\?\.showVersionMismatch\(/);
});

test('Issue #123: the replay summary records the winning alliance and its teams, and relic captures', () => {
  const t = (id, allianceTeam, defeated = false) => ({ id, allianceTeam, defeated });
  // Two teams: sim.winner holds a team id.
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 1, teams: [t(0, 1, true), t(1, 2)] }), {
    winner: 2,
    winningTeams: [1],
  });
  // 2v2 elimination: the one alliance left standing, whatever sim.winner holds (here the local team).
  const teams4 = [t(0, 1), t(1, 1, true), t(2, 2, true), t(3, 2, true)];
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 0, teams: teams4 }), {
    winner: 1,
    winningTeams: [0, 1],
  });
  // FFA, lone human beaten with two alliances alive: sim.winner is an alliance id.
  const ffa = [t(0, 1, true), t(1, 2), t(2, 3)];
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 3, teams: ffa }), { winner: 3, winningTeams: [2] });
  // Objective victories take the alliance from the system that ended the match, not the local team.
  const alive = [t(0, 1), t(1, 2), t(2, 3)];
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'relic_ascendance',
      teams: alive,
      relics: { ascendance: { alliance: 3 } },
    }),
    { winner: 3, winningTeams: [2] }
  );
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'wonder_ascendance',
      teams: alive,
      strategy: { wonderVictory: { alliance: 2 } },
    }),
    { winner: 2, winningTeams: [1] }
  );
  assert.deepEqual(
    resolveMatchWinner({
      gameOver: true,
      winner: 0,
      victoryReason: 'sacred_resonator',
      teams: alive,
      worldMechanics: { sacredVictory: { alliance: 1 } },
    }),
    { winner: 1, winningTeams: [0] }
  );
  // Draw and unfinished matches record no winner.
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: -1, teams: alive }), {
    winner: null,
    winningTeams: [],
  });
  assert.deepEqual(resolveMatchWinner({ gameOver: false, winner: 0, teams: alive }), {
    winner: null,
    winningTeams: [],
  });

  // The recorder keeps both fields through stopRecording and an export round trip.
  const rm = new ReplayManager();
  rm.startRecording({
    mapId: 'rustbasin',
    teams: [
      { id: 0, allianceTeam: 1 },
      { id: 1, allianceTeam: 1 },
      { id: 2, allianceTeam: 2 },
    ],
  });
  const seen = new Map();
  const names = (team) => `T${team}`;
  const relics = [{ id: 5, x: 10, z: 20, carrierTeam: -1, socketTeam: -1, socketBuildingId: null }];
  assert.deepEqual(collectRelicEvents(relics, seen, 10, names), []);
  relics[0].carrierTeam = 2;
  const picked = collectRelicEvents(relics, seen, 20, names);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].type, 'relic');
  assert.equal(picked[0].team, 2);
  assert.match(picked[0].label, /T2 CAPTURED A SINGULARITY CORE/);
  assert.deepEqual(collectRelicEvents(relics, seen, 21, names), [], 'no repeat while the holder is unchanged');
  Object.assign(relics[0], { carrierTeam: -1, socketTeam: 2, socketBuildingId: 99 });
  const secured = collectRelicEvents(relics, seen, 30, names);
  assert.match(secured[0].label, /T2 SOCKETED A SINGULARITY CORE/);
  for (const ev of [...picked, ...secured]) rm.recordEvent(ev);
  const data = rm.stopRecording(40, { winner: 1, winningTeams: [1, 0, 7], victoryReason: 'elimination' });
  assert.equal(data.summary.winner, 1);
  assert.deepEqual(data.summary.winningTeams, [0, 1], 'unknown team ids are dropped');
  assert.deepEqual(
    data.summary.events.filter((e) => e.type === 'relic').map((e) => e.tick),
    [20, 30]
  );
  const back = validateAndNormalizeReplay(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(back.summary.winningTeams, [0, 1]);
});

test('Issue #123: loading a replay checks team count, command count and string fields', () => {
  const rm = new ReplayManager();
  rm.startRecording({ mapId: 'rustbasin', teams: [{ id: 0 }, { id: 1 }] });
  const base = JSON.parse(JSON.stringify(rm.stopRecording(10)));
  assert.doesNotThrow(() => validateAndNormalizeReplay(base));
  const withHeader = (patch) => ({ ...base, header: { ...base.header, ...patch } });
  assert.throws(() => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0 }] })), /2 to 6 teams/);
  assert.throws(
    () => validateAndNormalizeReplay(withHeader({ teams: Array.from({ length: 7 }, (_, id) => ({ id })) })),
    /2 to 6 teams/
  );
  assert.throws(() => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0 }, 'x'] })), /team 1 must be an object/);
  assert.throws(
    () => validateAndNormalizeReplay(withHeader({ teams: [{ id: 0, name: 7 }, { id: 1 }] })),
    /name must be a string/
  );
  assert.throws(() => validateAndNormalizeReplay(withHeader({ mapId: 42 })), /header\.mapId must be a string/);
  assert.throws(() => validateAndNormalizeReplay(withHeader({ title: { a: 1 } })), /header\.title must be a string/);
  const tooMany = { ...base, commands: new Array(MAX_REPLAY_COMMANDS + 1) }; // sparse: checked before it is read
  assert.throws(() => validateAndNormalizeReplay(tooMany), /more than 200000 commands/);
});
