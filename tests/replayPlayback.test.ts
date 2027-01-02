// Replay v2 playback (#123): seek checkpoints and keyframe thinning, AI takeover playback, version
// mismatch reporting, the match summary and load-time bounds. Split from storageReplay.test.js so
// each file stays under a minute; the 4800-tick AI rewind test stays there.
import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SIM_DT } from '../src/game/config.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import { createRustbasinRewindSim } from './testModeHelpers.js';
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
  MAX_PLAYBACK_KEYFRAMES,
} from '../src/game/replayManager.js';
import { handOffSlotToAi } from '../src/game/replaySession.js';
import {
  asReplaySim,
  computeCheckpointHash,
  createReplayRustbasinOpts,
  must,
  recordBareRustbasinReplay,
} from './simBatchHelpers.js';

test('Issue #123: seeks compare checkpoints, clear a divergence when they restart before it, check tick 0, thin keyframes and block update', async () => {
  const bare = recordBareRustbasinReplay(1800);
  const ref = new Simulation(createReplayRustbasinOpts());
  const goodCp = [{ tick: 0, hash: computeCheckpointHash(ref) }];
  for (let t = 1; t <= 1800; t++) {
    ref.step(SIM_DT);
    if (t % 600 === 0) goodCp.push({ tick: t, hash: computeCheckpointHash(ref) });
  }

  // A wrong checkpoint at 1200 is caught during a seek, cleared by a seek that restarts before
  // it, and caught again when the seek passes it.
  const bad = goodCp.map((c) => (c.tick === 1200 ? { ...c, hash: 'deadbeef' } : c));
  const events: string[] = [];
  const pb = new PlaybackController(
    { ...bare, checkpoints: bad },
    {
      sim: asReplaySim(new Simulation(createReplayRustbasinOpts())),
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
  const zero: number[] = [];
  new PlaybackController(
    { ...bare, checkpoints: [{ tick: 0, hash: 'deadbeef' }] },
    { sim: asReplaySim(new Simulation(createReplayRustbasinOpts())), onCheckpointMismatch: (i) => zero.push(i.tick) }
  );
  assert.deepEqual(zero, [0]);

  // Seeks still match continuous play with fewer keyframes.
  const thin = new PlaybackController(
    { ...bare, checkpoints: goodCp },
    { sim: asReplaySim(new Simulation(createReplayRustbasinOpts())), maxKeyframes: 3 }
  );
  thin.seekToTick(1800);
  thin.seekToTick(100);
  thin.seekToTick(1800);
  assert.equal(computeSimCheckpointHash(thin.sim), goodCp[goodCp.length - 1].hash);
  assert.equal(thin.diverged, false);

  // The frame loop steps nothing while an async seek is between chunks.
  const pbA = new PlaybackController(
    { ...bare, checkpoints: goodCp },
    { sim: asReplaySim(new Simulation(createReplayRustbasinOpts())), autoPlay: true }
  );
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
      // The host's disconnect handler in main.ts calls this helper.
      assert.equal(handOffSlotToAi(live, recorder, 1), true);
    }
    live.step(SIM_DT);
  }
  assert.equal(live.teams[1].isHuman, false);
  assert.deepEqual(
    recorder._commands.map((c) => [c.tick, c.team, c.cmd]),
    [[200, 1, 'aiTakeover']],
    'the hand-off is recorded on its tick'
  );
  const liveHash = computeCheckpointHash(live);
  const data = recorder.stopRecording(900);
  data.checkpoints = [{ tick: 900, hash: liveHash }];

  const mismatches: unknown[] = [];
  const pb = new PlaybackController(data, {
    sim: asReplaySim(new Simulation(opts())),
    onCheckpointMismatch: (i) => mismatches.push(i),
  });
  pb.seekToTick(900);
  assert.equal(computeSimCheckpointHash(pb.sim), liveHash, 'playback hands the team to the AI on the same tick');
  assert.deepEqual(mismatches, []);

  // Without the recorded takeover the team stays idle on playback and the match differs.
  const idle = new PlaybackController({ ...data, commands: [] }, { sim: asReplaySim(new Simulation(opts())) });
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
});

test('skirmish checkpoints retain the 2.20 Yard hash until corrosion is active', () => {
  const yard = { id: 1, hp: 1000, type: 'yard', team: 0 } as SimBuildingState;
  const match = { tick: 300, time: 10, buildings: [yard] };
  const original = '886e28c2'; // Recorded with the 2.20 building schema.
  assert.equal(computeSimCheckpointHash(match), original);
  const hash = (stacks: number, timer: number) => {
    yard.corrosionStacks = stacks;
    yard.corrosionTimer = timer;
    return computeSimCheckpointHash(match);
  };
  assert.notEqual(hash(1, 0), original);
  assert.notEqual(hash(0, 1), original);
  assert.notEqual(hash(1, 1), hash(2, 1));
  assert.notEqual(hash(1, 1), hash(1, 1.01));
  assert.equal(hash(0, 0), original);
});

test('Issue #123: replays recorded under older simulation rules are reported as a version mismatch', () => {
  assert.equal(REPLAY_SIM_VERSION, '2.21.0', 'Chitin roots no longer grant regeneration on pavement');
  assert.equal(replaySimVersionDiffers({ simVersion: '2.20.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.19.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.17.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.16.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.15.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.14.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.13.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.12.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.11.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.0.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.1.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.3.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.4.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.5.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.6.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.7.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.8.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: '2.9.0' }), true);
  assert.equal(replaySimVersionDiffers({ simVersion: REPLAY_SIM_VERSION }), false);
  assert.equal(replaySimVersionDiffers({}), false);
  assert.equal(replaySimVersionDiffers(null), false);
});

test('Issue #123: the replay summary records the winning alliance and its teams, and relic captures', () => {
  const t = (id: number, allianceTeam: number, defeated = false) => ({ id, allianceTeam, defeated });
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
  assert.deepEqual(resolveMatchWinner({ gameOver: true, winner: 3, teams: ffa }), {
    winner: 3,
    winningTeams: [2],
  });
  // A pact allies teams 1 and 2 (alliances 2 and 3) and team 0 is beaten: sim.winner is the local
  // team id 2, which must not be read as alliance 2.
  const pact = {
    gameOver: true,
    winner: 2,
    localTeam: 2,
    teams: [t(0, 1, true), t(1, 2), t(2, 3)],
    isAllyTeam: (a: number, b: number) => a === b || (a + b === 3 && a > 0 && b > 0),
  };
  assert.deepEqual(resolveMatchWinner(pact), { winner: 3, winningTeams: [1, 2] });
  // The same ids with the local team beaten: sim.winner is then an alliance id.
  assert.deepEqual(resolveMatchWinner({ ...pact, localTeam: 0, teams: [t(0, 1, true), t(1, 2), t(2, 3)] }), {
    winner: 2,
    winningTeams: [1],
  });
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
  const names = (team: number) => `T${team}`;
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
  Object.assign(relics[0], { carrierTeam: 2, socketTeam: -1, socketBuildingId: null, exposed: false });
  assert.deepEqual(collectRelicEvents(relics, seen, 35, names), [], 'no capture marker at a bound Legend');
  for (const ev of [...picked, ...secured]) rm.recordEvent(ev);
  const data = rm.stopRecording(40, {
    winner: 1,
    winningTeams: [1, 0, 7],
    victoryReason: 'elimination',
  });
  const dataSummary = must(data.summary);
  assert.equal(dataSummary.winner, 1);
  assert.deepEqual(dataSummary.winningTeams, [0, 1], 'unknown team ids are dropped');
  assert.deepEqual(
    dataSummary.events.filter((e) => e.type === 'relic').map((e) => e.tick),
    [20, 30]
  );
  const back = validateAndNormalizeReplay(JSON.parse(JSON.stringify(data)));
  assert.deepEqual(must(back.summary).winningTeams, [0, 1]);
});

test('#481: an older simulation version cannot override replay format and map refusals', async () => {
  const manager = new ReplayManager();
  const recorded = recordBareRustbasinReplay(10);
  const compatible = { ...recorded, header: { ...recorded.header, simVersion: '1.9.0' } };
  const notices: string[] = [];
  const options = { onVersionNotice: (old: string) => notices.push(old) };
  const refused = /This replay was recorded on an older version of the game/;
  for (const [patch, reason] of [
    [{ format: 'other' }, /Unsupported replay format/],
    [{ v: recorded.v - 1 }, refused],
    [{ mapgenVersion: recorded.mapgenVersion - 1 }, refused],
  ] as const) {
    const invalid = { ...compatible, ...patch };
    await assert.rejects(manager.importReplayData(JSON.stringify(invalid)), reason);
    assert.throws(() => manager.loadReplay(invalid, options), reason);
  }
  assert.deepEqual(notices, []);
  const bytes = await manager.exportReplayBytes(compatible);
  manager.loadReplay(await manager.importReplayData(bytes), options);
  assert.deepEqual(notices, ['1.9.0']);
});

test('Issue #123: loading a replay checks team count, command count and string fields', () => {
  const rm = new ReplayManager();
  rm.startRecording({ mapId: 'rustbasin', teams: [{ id: 0 }, { id: 1 }] });
  const base = JSON.parse(JSON.stringify(rm.stopRecording(10)));
  assert.doesNotThrow(() => validateAndNormalizeReplay(base));
  const withHeader = (patch: Record<string, unknown>) => ({ ...base, header: { ...base.header, ...patch } });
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

test('Issue #123: a rewind restores the live map in place, so craters before and after it show in height queries', () => {
  // Two AI teams on rustbasin. First pass: play to 1300 and keep the state there, crater the map at
  // 1500, rewind to 1300 and compare at 1300. Comparing at the end tick cannot see a stale map.
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 4242,
    enableAI: true,
    localTeam: -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: [
      { faction: 'ironbloom', isHuman: false },
      { faction: 'glassbone', isHuman: false },
    ],
  });
  const recorder = new ReplayManager();
  recorder.startRecording({
    mapId: 'rustbasin',
    seed: 4242,
    localTeam: -1,
    teams: [{ id: 0 }, { id: 1 }],
  });
  const pb = new PlaybackController(recorder.stopRecording(2000), { sim: asReplaySim(sim) });
  const live = {
    map: sim.map,
    pathfinderMap: sim.pathfinder.map,
    crystalMap: sim.crystalSim.map,
    cornerHeights: sim.map.cornerHeights,
    heights: sim.map.heights,
  };
  const wx = 60;
  const wz = 60;

  pb.seekToTick(1300);
  const firstState = JSON.stringify(sim.serializeState());
  const firstHeight = sim.map.getHeightAtWorld(wx, wz);
  const firstAmbient = sim._ambientRng.state;

  pb.seekToTick(1500);
  sim.map.sculptCrater?.(wx, wz, 3.0, 1.5);
  const crateredHeight = sim.map.getHeightAtWorld(wx, wz);
  assert.ok(crateredHeight < firstHeight - 0.5, `the crater lowers the ground (${firstHeight} -> ${crateredHeight})`);

  // Rewind: restores the 1200 keyframe and plays 100 ticks.
  pb.seekToTick(1300);
  assert.equal(sim.tick, 1300);
  assert.equal(sim.map, live.map, 'sim.map keeps its identity');
  assert.equal(sim.pathfinder.map, live.map, 'the pathfinder reads the live map');
  assert.equal(sim.crystalSim.map, live.map, 'the crystal sim reads the live map');
  assert.equal(sim.map.cornerHeights, live.cornerHeights, 'height arrays are restored in place');
  assert.equal(sim.map.heights, live.heights);
  assert.equal(sim.map.getHeightAtWorld(wx, wz), firstHeight, 'the later crater is gone from height queries');
  assert.equal(sim._ambientRng.state, firstAmbient, 'ambient traffic RNG matches the first pass');
  assert.equal(JSON.stringify(sim.serializeState()), firstState, 'the whole serialized state matches the first pass');

  // A crater made after the rewind shows in height queries.
  sim.map.sculptCrater?.(wx, wz, 3.0, 1.5);
  assert.ok(sim.map.getHeightAtWorld(wx, wz) < firstHeight - 0.5, 'a crater after a rewind lowers the ground');

  // Views over one buffer still share it after a restore.
  const fogTex32 = sim.fog.texData32 as ArrayBufferView | null | undefined;
  const fogTex = sim.fog.texData as ArrayBufferView | null | undefined;
  assert.equal(fogTex32?.buffer ?? null, fogTex?.buffer ?? null);
  const instData = sim.crystalSim.instanceData as Float32Array;
  const instBuf = sim.crystalSim._instanceBuffer as Float32Array;
  assert.equal(instData.buffer, instBuf.buffer);
});

test('Issue #123: consecutive keyframes share what did not change, and the budget is 12', () => {
  assert.equal(MAX_PLAYBACK_KEYFRAMES, 12);
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 99,
    enableAI: true,
    localTeam: -1,
    slots: [
      { faction: 'ironbloom', isHuman: false },
      { faction: 'chitin', isHuman: false },
    ],
  });
  for (let i = 0; i < 600; i++) sim.step(SIM_DT);
  const a = sim.captureKeyframe();
  for (let i = 0; i < 600; i++) sim.step(SIM_DT);
  const b = sim.captureKeyframe();
  const collect = (kf: ReturnType<Simulation['captureKeyframe']>) => {
    const objs = new Set<object>();
    const bufs = new Set<ArrayBufferLike>();
    const walk = (v: unknown) => {
      if (v === null || typeof v !== 'object' || objs.has(v)) return;
      objs.add(v);
      if (v instanceof ArrayBuffer) return void bufs.add(v);
      if (ArrayBuffer.isView(v)) return void bufs.add(v.buffer);
      if (v instanceof Map) {
        for (const [k, x] of v) {
          walk(k);
          walk(x);
        }
      } else if (v instanceof Set) {
        for (const x of v) walk(x);
      } else for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k]);
    };
    walk(kf.graph);
    return { objs, bufs };
  };
  const ca = collect(a);
  const cb = collect(b);
  const sharedObjs = [...cb.objs].filter((o) => ca.objs.has(o)).length;
  const bytes = (set: Set<ArrayBufferLike>) => [...set].reduce((n, buf) => n + buf.byteLength, 0);
  const sharedBytes = bytes(new Set([...cb.bufs].filter((x) => ca.bufs.has(x))));
  assert.ok(sharedObjs / cb.objs.size > 0.5, `most objects are shared (${sharedObjs} of ${cb.objs.size})`);
  assert.ok(
    sharedBytes / bytes(cb.bufs) > 0.4,
    `the map's unchanged arrays are shared (${sharedBytes} of ${bytes(cb.bufs)} bytes)`
  );
  const graphA = a.graph as { map: { props: unknown } };
  const graphB = b.graph as { map: { props: unknown }; crystalSim: { _instanceBuffer: unknown } };
  assert.equal(graphB.map.props, graphA.map.props, 'untouched props are one shared copy');
  // Render data rebuilt on restore is left out entirely.
  assert.notEqual(graphB.crystalSim._instanceBuffer instanceof Float32Array, true);
});

test('A replay seek back re-bakes the light map and forgets remembered buildings (#123)', async () => {
  const {
    createGroundLayersState,
    bakeGroundLightMap,
    syncGroundLightFogAndDestruction,
    rewindGroundLayersIfTickWentBack,
  } = await import('../src/engine/render/groundLayers.js');
  const map = { size: 192, cryoLeaks: [{ id: 'leak-1', tx: 50, tz: 50 }] };
  const state = createGroundLayersState();
  bakeGroundLightMap(state, map);
  const leakLight = () =>
    must(
      state.lights.find((l) => l.hazardKind === 'cryo'),
      'the leak bakes a light'
    );
  assert.ok(leakLight(), 'the leak bakes a light');

  // Later in the match the leak is sealed in view: its light goes out.
  const later = {
    tick: 400,
    propsVersion: 1,
    hazards: { cryoLeaks: [{ id: 'leak-1', sealed: true }] },
  };
  assert.equal(rewindGroundLayersIfTickWentBack(state, later, map), false);
  syncGroundLightFogAndDestruction(state, later, true, []);
  assert.equal(leakLight().destroyed, true);
  state.rememberedBuildings.set(7, { tx0: 1, tz0: 1, tx1: 2, tz1: 2, x0: 1, z0: 1, x1: 2, z1: 2, topByte: 200 });

  // Moving forward keeps that state.
  const evenLater = { ...later, tick: 500 };
  assert.equal(rewindGroundLayersIfTickWentBack(state, evenLater, map), false);
  assert.equal(leakLight().destroyed, true);

  // A seek restores a keyframe from before the seal: the light is lit again after the next sync.
  const earlier = {
    tick: 120,
    propsVersion: 2,
    hazards: { cryoLeaks: [{ id: 'leak-1', sealed: false }] },
  };
  assert.equal(rewindGroundLayersIfTickWentBack(state, earlier, map), true);
  assert.equal(state.rememberedBuildings.size, 0, 'buildings remembered in the later timeline are forgotten');
  assert.equal(state.needsHeightUpload, true);
  const res = syncGroundLightFogAndDestruction(state, earlier, true, []);
  assert.equal(res.updated, true);
  assert.equal(leakLight().destroyed, false);
  assert.equal(leakLight().revealed, true);

  // The renderer runs the check before both ground-layer syncs.
  const pass = fs.readFileSync(path.resolve('src/engine/render/terrainPass.ts'), 'utf8');
  const body = pass.slice(pass.indexOf('_updateGroundLayers(this'));
  const at = body.indexOf('rewindGroundLayersIfTickWentBack(');
  assert.ok(
    at > 0 &&
      at < body.indexOf('syncGroundHeightFieldBuildings(') &&
      at < body.indexOf('syncGroundLightFogAndDestruction(')
  );
});

test('A rewind keeps the prop objects the renderer holds, so a prop destroyed later comes back and one destroyed after it goes (#123)', async () => {
  const { instancedBatchesMethods } = await import('../src/engine/render/instancedBatches.js');
  const sim = createRustbasinRewindSim(20);
  const heldProps = sim.map.props;
  const targets = sim.destructibleProps.slice(0, 2);
  assert.equal(targets.length, 2, 'the map has destructible props');
  const [a, b] = targets;

  // A stand-in for the renderer's prop batch: chunks hold the map's prop objects from load time.
  const scaleMult = 1.25;
  const batch = {
    chunks: [{ props: [a, b], data: new Float32Array(16) }],
    scaleMult,
    _dirty: false,
  };
  const ctx = { _propBatches: [batch], _lastPropsVersion: -1 };
  type SyncDynamicPropsFn = typeof instancedBatchesMethods._syncDynamicProps;
  const sync = () =>
    instancedBatchesMethods._syncDynamicProps.call(
      ctx as unknown as ThisParameterType<SyncDynamicPropsFn>,
      sim as unknown as Parameters<SyncDynamicPropsFn>[0]
    );
  const scaleOf = (i: number) => batch.chunks[0].data[i * 8 + 3];
  sync();
  const builtA = scaleOf(0);
  const builtB = scaleOf(1);
  assert.ok(builtA > 0 && builtB > 0, 'both props drawn at their built scale');

  const kf = sim.captureKeyframe();

  // Destroy, then rewind: the prop is drawn again at its built scale.
  sim.damageProp(a, 1e6, null);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.equal(a.state, 'destroyed');
  sync();
  assert.equal(scaleOf(0), 0, 'a destroyed prop is drawn at scale 0');

  assert.equal(sim.restoreKeyframe(kf), true);
  sync();
  assert.equal(scaleOf(0), builtA, 'after the rewind the prop is drawn at its built scale');
  assert.equal(sim.map.props, heldProps, 'the props array keeps its identity');
  assert.equal(must(sim.map.props).includes(a), true, 'the held prop object is still in map.props');
  assert.equal(sim.destructibleProps.includes(a), true, 'and in destructibleProps');
  assert.equal(a.state, 'intact');

  // Rewind, then destroy: the held object is the one the sim destroys.
  const liveB = must(sim.destructibleProps.find((p) => p.propId === b.propId));
  sim.damageProp(liveB, 1e6, null);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  sync();
  assert.equal(scaleOf(1), 0, 'a prop destroyed after the rewind is drawn at scale 0');
  assert.equal(liveB, b, 'the sim destroyed the object the batch holds');
  assert.equal(scaleOf(0), builtA, 'the other prop stays drawn');
});

test('A replay held back at 8x plays the same match', () => {
  const opts = () => ({
    mapId: 'rustbasin',
    seed: 5,
    enableAI: true,
    localTeam: -1,
    slots: [{ faction: 'ironbloom' }, { faction: 'chitin' }],
  });
  const live = new Simulation(opts());
  const recorder = new ReplayManager();
  recorder.startRecording({ mapId: 'rustbasin', seed: 5, localTeam: -1 });
  for (let tick = 1; tick <= 600; tick++) {
    live.step(SIM_DT);
    if (tick % 20 === 0) recorder.recordCheckpoint(tick, computeCheckpointHash(live));
  }
  const mismatches: unknown[] = [];
  const pb = new PlaybackController(recorder.stopRecording(600), {
    sim: asReplaySim(new Simulation(opts())),
    onCheckpointMismatch: (i) => mismatches.push(i),
    autoPlay: true,
    speed: 8,
  });
  assert.equal(pb.replay.checkpoints?.length, 30);
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 3));
  try {
    let most = 0;
    while (!pb.ended) most = Math.max(most, pb.update(0.2).length);
    assert.ok(most > 0 && most < 32, `${most} of 32 ticks in a frame`);
  } finally {
    clock.mockRestore();
  }
  assert.equal(pb.currentTick, 600);
  assert.equal(computeSimCheckpointHash(pb.sim), computeCheckpointHash(live));
  assert.deepEqual(mismatches, []);
});
