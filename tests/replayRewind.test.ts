import { afterEach, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  PlaybackController,
  ReplayManager,
  computeSimCheckpointHash,
  type PlaybackOptions,
  type ReplaySimLike,
} from '../src/game/replayManager.js';
import { MAX_PLAYBACK_KEYFRAMES, ReplayKeyframes } from '../src/game/replayKeyframes.js';
import { cloneSimGraph, type SimKeyframe } from '../src/game/sim/serialization.js';
import { Simulation } from '../src/game/simulation.js';
import { diffSimState } from './simStateCompare.js';

/** Virtual milliseconds: every tick and every piece of a capture takes a known time. */
const STEP_MS = 4;
const CAPTURE_PIECES = 20;
const CAPTURE_PIECE_MS = 2;
let clock = 0;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function playback(totalTicks: number, options: Partial<PlaybackOptions> = {}) {
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const recorder = new ReplayManager();
  recorder.startRecording({ mapId: 'rustbasin', seed: 1, teams: [{ id: 0 }, { id: 1 }] });
  const count = { steps: 0 };
  const sim = {
    tick: 0,
    step() {
      sim.tick++;
      count.steps++;
      clock += STEP_MS;
    },
    captureKeyframe: () => ({ kind: 'sim-keyframe', tick: sim.tick }) as SimKeyframe,
    *captureKeyframeSteps(): Generator<void, SimKeyframe> {
      const tick = sim.tick;
      for (let i = 0; i < CAPTURE_PIECES; i++) {
        assert.equal(sim.tick, tick, 'the sim stands still while its keyframe is captured');
        clock += CAPTURE_PIECE_MS;
        yield;
      }
      return { kind: 'sim-keyframe', tick } as SimKeyframe;
    },
    restoreKeyframe(kf: SimKeyframe) {
      sim.tick = kf.tick;
      return true;
    },
  };
  const pb = new PlaybackController(recorder.stopRecording(totalTicks), {
    sim: sim as unknown as ReplaySimLike,
    ...options,
  });
  return { pb, sim, count };
}

const sorted = (keyframes: ReplayKeyframes) => [...keyframes.keys()].sort((a, b) => a - b);

test('keyframes near the playhead stay when the others are thinned', () => {
  let playhead = 0;
  const keyframes = new ReplayKeyframes(() => playhead, MAX_PLAYBACK_KEYFRAMES);
  for (playhead = 0; playhead <= 72000; playhead += 200) keyframes.add(playhead, {});
  playhead = 72000;
  const ticks = sorted(keyframes);
  assert.ok(ticks.length <= MAX_PLAYBACK_KEYFRAMES + 8, `${ticks.length} keyframes`);
  assert.equal(ticks[0], 0);
  for (let t = 72000 - 7 * 200; t <= 72000; t += 200) assert.ok(keyframes.has(t), `keeps ${t}`);
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] - ticks[i - 1] <= 72000 / 5, 'the rest stay spread out');

  // The playhead moves back: the newest keyframe stays, for the jump back to where playback was.
  playhead = 20000;
  for (; playhead <= 24000; playhead += 200) keyframes.add(playhead, {});
  assert.ok(keyframes.has(72000));
});

test('going back 10 s again and again after a jump simulates almost nothing again', async () => {
  const { pb, sim, count } = playback(30000);
  await pb.seekToTickAsync(24011, pb.sim, { maxChunkMs: 28 });
  for (let i = 1; i <= 5; i++) {
    count.steps = 0;
    await pb.seekToTickAsync(24011 - 200 * i, pb.sim, { maxChunkMs: 28 });
    assert.equal(sim.tick, 24011 - 200 * i);
    assert.ok(count.steps < 100, `${count.steps} ticks for step ${i}`);
  }
});

test('going back 10 s during normal playback simulates less than 10 s again', async () => {
  const { pb, sim, count } = playback(6000, { autoPlay: true });
  while (pb.currentTick < 2590) pb.update(1 / 60);
  count.steps = 0;
  await pb.seekToTickAsync(pb.currentTick - 200, pb.sim, { maxChunkMs: 28 });
  assert.equal(sim.tick, 2390);
  assert.equal(count.steps, 190);
});

test('a seek gives the thread back when its time is up, also while it captures a keyframe', async () => {
  const { pb } = playback(6000);
  const start = clock;
  let last = clock;
  let longestAtFirst = 0;
  let longest = 0;
  await pb.seekToTickAsync(3000, pb.sim, {
    chunkSize: 120,
    maxChunkMs: 28,
    onProgress: () => {
      if (clock - start < 500) longestAtFirst = Math.max(longestAtFirst, clock - last);
      longest = Math.max(longest, clock - last);
      last = clock;
    },
  });
  assert.equal(pb.currentTick, 3000);
  assert.ok(longestAtFirst <= 28 + STEP_MS, `${longestAtFirst} ms without a break at the start`);
  // A long seek spends less of its time on frames, but it still draws them.
  assert.ok(longest >= 100 && longest <= 100 + STEP_MS, `${longest} ms without a break`);
});

test('a frame of playback spends only a little time on a keyframe', () => {
  const { pb } = playback(6000, { autoPlay: true });
  let longest = 0;
  while (pb.currentTick < 1000) {
    const start = clock;
    const stepped = pb.update(1 / 60).length;
    if (stepped === 0) longest = Math.max(longest, clock - start);
  }
  assert.ok(pb._keyframes.has(800));
  assert.ok(longest > 0 && longest <= 8, `${longest} ms`);
});

/**
 * The ticks of each frame while a replay plays. A frame lasts `drawMs` plus its ticks, `tickMs` each.
 * Without `limited` the clock stands still for playback, so nothing holds it back.
 */
function playFrames(speed: number, tickMs: number, drawMs: number, limited = true) {
  const { pb, sim } = playback(100000, { autoPlay: true, speed });
  const step = sim.step;
  sim.step = () => {
    step();
    clock += tickMs - STEP_MS;
  };
  if (!limited) vi.spyOn(performance, 'now').mockReturnValue(0);
  const frames: number[] = [];
  let next = 0;
  let playedMs = 0;
  let frameMs = drawMs;
  let longest = 0;
  for (let i = 0; i < 300; i++) {
    const stepped = pb.update(frameMs / 1000);
    for (const { tick } of stepped) assert.equal(tick, next++, 'no tick is skipped');
    assert.equal(sim.tick, next);
    playedMs += frameMs;
    frameMs = Math.max(1000 / 60, drawMs + stepped.length * tickMs);
    if (i > 100) longest = Math.max(longest, frameMs);
    frames.push(stepped.length);
  }
  return { frames, longest, speed: (next * 50) / playedMs };
}

test('fast playback that a computer cannot keep up with slows down and goes on drawing', () => {
  for (const speed of [2, 4, 8]) {
    const slow = playFrames(speed, 15, 30);
    assert.ok(slow.longest <= 80, `${slow.longest} ms for a frame at ${speed}x`);
    assert.ok(slow.speed >= 1 && slow.speed <= speed, `${slow.speed} at ${speed}x`);
  }
  assert.ok(playFrames(4, 15, 30, false).longest > 300, 'without the limit it hardly draws');
  // Ticks that take longer than the limit still run, at least one in each frame.
  assert.ok(playFrames(8, 90, 30).frames.every((ticks) => ticks > 0));
});

test('playback runs the same ticks in the same frames when the computer keeps up, and always at 1x', () => {
  for (const [speed, tickMs, drawMs] of [
    [0.5, 45, 30],
    [1, 15, 30],
    [1, 45, 30],
    [2, 4, 10],
    [4, 4, 10],
    [8, 4, 4],
  ]) {
    const frames = playFrames(speed, tickMs, drawMs).frames.slice(0, 200);
    const free = playFrames(speed, tickMs, drawMs, false).frames.slice(0, 200);
    assert.deepEqual(frames, free, `${speed}x, ${tickMs} ms a tick`);
  }
});

test('playback makes up for one slow frame, but not after a change of speed', () => {
  const { pb } = playback(6000, { autoPlay: true, speed: 8 });
  const step = pb.sim!.step!.bind(pb.sim);
  pb.sim!.step = (dt) => {
    step(dt);
    if (pb.currentTick === 50) clock += 100;
  };
  for (let i = 0; i < 60; i++) pb.update(1 / 60);
  assert.equal(pb.currentTick, 160);

  assert.equal(pb.update(0.2).length, 5, '27 more are owed');
  pb.setSpeed(1);
  let ticks = 0;
  for (let i = 0; i < 60; i++) ticks += pb.update(1 / 60).length;
  assert.ok(ticks === 20 || ticks === 21, `${ticks} ticks in a second at 1x`);

  pb.setSpeed(8);
  for (let i = 0; i < 20; i++) pb.update(0.2);
  assert.ok(pb.accumulator <= 2, `${pb.accumulator} s owed after 4 s of falling behind`);
});

test('a seek that a newer one replaced does not end it', async () => {
  const { pb, sim } = playback(6000);
  const token = { cancelled: false };
  const first = pb.seekToTickAsync(5000, pb.sim, { maxChunkMs: 28, signal: token });
  token.cancelled = true;
  const second = pb.seekToTickAsync(3000, pb.sim, { maxChunkMs: 28 });
  await first;
  assert.equal(pb.seeking, true);
  assert.equal(pb.seekTargetTick, 3000);
  await second;
  assert.equal(pb.seeking, false);
  assert.equal(sim.tick, 3000);
});

const keyframeAt = (tick: number) =>
  ({ kind: 'sim-keyframe', tick, graph: { units: [tick] } }) as unknown as SimKeyframe;

async function until(condition: () => boolean) {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 5));
}

test('packed keyframes stay every 30 s and unpack to what they were', async () => {
  let playhead = 0;
  const keyframes = new ReplayKeyframes(() => playhead, 3);
  for (; playhead <= 12000; playhead += 600) {
    keyframes.add(playhead, keyframeAt(playhead));
    const tick = playhead;
    if (tick > 0) await until(() => keyframes.get(tick) === undefined);
  }
  assert.deepEqual(
    sorted(keyframes),
    Array.from({ length: 21 }, (_, i) => i * 600)
  );
  assert.deepEqual(await keyframes.load(3600), keyframeAt(3600));
  assert.equal(keyframes.lastBefore(4000), 3600);
  assert.equal(keyframes.lastBefore(4000, true), 0, 'only tick 0 is ready without unpacking');
  keyframes.dispose();
  assert.equal(keyframes.size, 0);
});

test('a worker that fails leaves the keyframes as they are, and the next ones pack without it', async () => {
  let started = 0;
  class BrokenWorker {
    onerror: (() => void) | null = null;
    constructor() {
      started++;
    }
    postMessage() {
      setTimeout(() => this.onerror?.(), 0);
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', BrokenWorker);
  const keyframes = new ReplayKeyframes(() => 0, 12);
  keyframes.add(0, keyframeAt(0));
  keyframes.add(600, keyframeAt(600));
  await until(() => started === 1);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(await keyframes.load(600), keyframeAt(600));
  keyframes.add(1200, keyframeAt(1200));
  await until(() => keyframes.get(600) === undefined && keyframes.get(1200) === undefined);
  assert.equal(started, 1);
  assert.deepEqual(await keyframes.load(600), keyframeAt(600));
});

test('a seek goes to an earlier keyframe when one cannot be unpacked', async () => {
  const { pb, sim, count } = playback(6000);
  await pb.seekToTickAsync(3000, pb.sim, { maxChunkMs: 28 });
  await until(() => pb._keyframes.get(1800) === undefined && pb._keyframes.get(1200) === undefined);
  const load = pb._keyframes.load.bind(pb._keyframes);
  vi.spyOn(pb._keyframes, 'load').mockImplementation(async (tick) => {
    if (tick !== 1800) return load(tick);
    pb._keyframes.delete(tick);
    return undefined;
  });
  count.steps = 0;
  await pb.seekToTickAsync(1900, pb.sim, { maxChunkMs: 28 });
  assert.equal(sim.tick, 1900);
  assert.equal(count.steps, 700);
});

test('a worker that never answers does not hold up a seek for long', async () => {
  class SilentWorker {
    postMessage() {}
    terminate() {}
  }
  const keyframes = new ReplayKeyframes(() => 0, 12);
  keyframes.add(0, keyframeAt(0));
  keyframes.add(600, keyframeAt(600));
  await until(() => keyframes.get(600) === undefined);
  vi.stubGlobal('Worker', SilentWorker);
  const load = keyframes.load(600);
  assert.deepEqual(await load, keyframeAt(600), 'the page unpacks it instead');
  assert.deepEqual(sorted(keyframes), [0, 600]);
});

test('a browser that refuses to start a worker packs in the page', async () => {
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw new Error('refused');
      }
    }
  );
  const keyframes = new ReplayKeyframes(() => 0, 12);
  keyframes.add(0, keyframeAt(0));
  keyframes.add(600, keyframeAt(600));
  await until(() => keyframes.get(600) === undefined);
  assert.deepEqual(await keyframes.load(600), keyframeAt(600));
});

test('a damaged keyframe is dropped before it reaches the match', async () => {
  // Without compression nothing but our own checksum can tell.
  vi.stubGlobal('CompressionStream', undefined);
  const keyframes = new ReplayKeyframes(() => 0, 12);
  keyframes.add(0, keyframeAt(0));
  keyframes.add(600, keyframeAt(600));
  await until(() => keyframes.get(600) === undefined);
  const entry = (keyframes as unknown as { byTick: Map<number, { packed: Uint8Array }> }).byTick.get(600)!;
  entry.packed[entry.packed.length - 1] ^= 1;
  assert.equal(await keyframes.load(600), undefined);
  assert.deepEqual(sorted(keyframes), [0]);
});

/** Makes restoring any keyframe after tick 0 go wrong. */
function breakRestores(sim: { tick: number; restoreKeyframe(kf: SimKeyframe): boolean }, wrong: () => void) {
  const restore = sim.restoreKeyframe.bind(sim);
  sim.restoreKeyframe = (kf) => {
    restore(kf);
    if (kf.tick > 0) wrong();
    return true;
  };
}

test('a seek re-simulates when a keyframe restores another match or none', async () => {
  for (const wrong of ['differs', 'throws']) {
    const { pb, sim, count } = playback(6000);
    await pb.seekToTickAsync(3000, pb.sim, { maxChunkMs: 28 });
    breakRestores(sim, () => {
      sim.tick += 7;
      if (wrong === 'throws') throw new Error('cannot restore');
    });
    count.steps = 0;
    await pb.seekToTickAsync(1900, pb.sim, { maxChunkMs: 28 });
    assert.equal(sim.tick, 1900, wrong);
    assert.equal(count.steps, 1900, wrong);
    pb.seekToTick(1300);
    assert.equal(sim.tick, 1300, wrong);
    pb.dispose();
  }
});

/** A match whose hash depends on `credits`, with the checkpoints of a clean run. */
function checkedPlayback(options: Partial<PlaybackOptions> = {}, lie: (tick: number) => boolean = () => false) {
  const teams = [{ id: 0, credits: 100 }];
  const made = playback(6000);
  Object.assign(made.sim, { teams });
  const checkpoints = [];
  for (let tick = 600; tick <= 6000; tick += 600) {
    made.sim.tick = tick;
    const hash = lie(tick) ? 'deadbeef' : computeSimCheckpointHash(made.sim as unknown as ReplaySimLike);
    checkpoints.push({ tick, hash });
  }
  made.sim.tick = 0;
  const pb = new PlaybackController(
    { ...made.pb.replay, checkpoints },
    { sim: made.sim as unknown as ReplaySimLike, ...options }
  );
  return { ...made, pb, teams };
}

test('a match that a keyframe changed is played again from the start, without a warning', async () => {
  const mismatches: number[] = [];
  const { pb, sim, teams, count } = checkedPlayback({ onCheckpointMismatch: (i) => mismatches.push(i.tick) });
  await pb.seekToTickAsync(4000, pb.sim, { maxChunkMs: 28 });
  await pb.seekToTickAsync(1900, pb.sim, { maxChunkMs: 28 });
  // Something the checks at the restore could not see changes the match later on.
  teams[0].credits = 90;
  const step = sim.restoreKeyframe.bind(sim);
  sim.restoreKeyframe = (kf) => {
    if (kf.tick === 0) teams[0].credits = 100;
    return step(kf);
  };
  for (const tick of [...pb._keyframes.keys()]) if (tick > 1900) pb._keyframes.delete(tick);
  count.steps = 0;
  await pb.seekToTickAsync(3000, pb.sim, { maxChunkMs: 28 });
  assert.equal(sim.tick, 3000);
  assert.equal(teams[0].credits, 100);
  assert.equal(count.steps, 2400 - 1900 + 3000);
  assert.deepEqual(mismatches, []);
  assert.deepEqual(sorted(pb._keyframes), [0], 'keyframes are not trusted any more');

  // The same during playback: the page is asked to seek, and playback stands still until it does.
  const asked: number[] = [];
  const playing = checkedPlayback({ autoPlay: true, onReplayAgain: (tick) => asked.push(tick) });
  await playing.pb.seekToTickAsync(3000, playing.pb.sim, { maxChunkMs: 28 });
  await playing.pb.seekToTickAsync(1700, playing.pb.sim, { maxChunkMs: 28 });
  playing.teams[0].credits = 90;
  while (asked.length === 0) playing.pb.update(1 / 60);
  assert.deepEqual(asked, [1800]);
  assert.equal(playing.pb.currentTick, 1800);
});

test('a match that never fitted its recording warns once and keeps its keyframes', async () => {
  const mismatches: number[] = [];
  const { pb, sim, count } = checkedPlayback(
    { onCheckpointMismatch: (i) => mismatches.push(i.tick) },
    (tick) => tick >= 3600
  );
  await pb.seekToTickAsync(2500, pb.sim, { maxChunkMs: 28 });
  await pb.seekToTickAsync(2000, pb.sim, { maxChunkMs: 28 });
  // First seen after a keyframe, so playback makes sure by starting over.
  await pb.seekToTickAsync(5000, pb.sim, { maxChunkMs: 28 });
  assert.equal(sim.tick, 5000);
  assert.deepEqual(mismatches, [3600]);
  assert.equal(pb.diverged, true);
  assert.ok(pb._keyframes.has(4800));
  // Passing it again needs no second look, also from a keyframe before it.
  for (const from of [0, 3000]) {
    await pb.seekToTickAsync(3000, pb.sim, { maxChunkMs: 28 });
    assert.equal(pb.diverged, false);
    assert.equal(pb._fromKeyframe, from > 0);
    for (const tick of [...pb._keyframes.keys()]) if (tick > 3000) pb._keyframes.delete(tick);
    count.steps = 0;
    await pb.seekToTickAsync(4000, pb.sim, { maxChunkMs: 28 });
    assert.equal(count.steps, 1000);
  }
  assert.deepEqual(mismatches, [3600, 3600, 3600]);
  assert.ok(pb._keyframes.size > 1);
});

test('random seeks land on the same match as playing without a break', async () => {
  const TICKS = 1300;
  let state = 77;
  const random = (n: number) => (state = (Math.imul(state, 48271) >>> 0) % 0x7fffffff) % n;
  const match = (): Simulation & ReplaySimLike =>
    new Simulation({
      mapId: 'triad_foundry',
      seed: 77,
      enableAI: true,
      localTeam: -1,
      slots: [{ faction: 'ironbloom' }, { faction: 'chitin' }, { faction: 'helix' }],
    }) as unknown as Simulation & ReplaySimLike;
  const played = match();
  const recorder = new ReplayManager();
  recorder.startRecording({ mapId: 'triad_foundry', seed: 77, teams: played.teams.map(({ id }) => ({ id })) });
  const hashes = [computeSimCheckpointHash(played)];
  const states = new Map<number, Simulation>();
  for (let tick = 1; tick <= TICKS; tick++) {
    played.step(1 / 20);
    hashes.push(computeSimCheckpointHash(played));
    if (tick % 600 === 0) recorder.recordCheckpoint(tick, hashes[tick]);
    if (tick === 390 || tick === 1111) states.set(tick, cloneSimGraph(played));
  }
  const sim = match();
  const onCheckpointMismatch = vi.fn();
  const onReplayAgain = vi.fn();
  const pb = new PlaybackController(recorder.stopRecording(TICKS), {
    sim,
    onCheckpointMismatch,
    onReplayAgain,
  });
  const marks = [...states.keys()];
  for (let i = 0; i < 16; i++) {
    const target = i % 2 ? marks[random(marks.length)] : random(TICKS + 1);
    const how = random(4);
    if (how === 0) pb.seekToTick(target);
    else await pb.seekToTickAsync(target, undefined, { maxChunkMs: how * 14 });
    assert.equal(sim.tick, target);
    assert.equal(computeSimCheckpointHash(sim), hashes[target], `tick ${target}`);
    if (states.has(target)) assert.deepEqual(diffSimState(states.get(target)!, sim, 5), [], `tick ${target}`);
  }
  assert.equal(onCheckpointMismatch.mock.calls.length + onReplayAgain.mock.calls.length, 0);
  pb.dispose();
});
