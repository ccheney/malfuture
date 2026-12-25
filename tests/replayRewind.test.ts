import { afterEach, test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  PlaybackController,
  ReplayManager,
  type PlaybackOptions,
  type ReplaySimLike,
} from '../src/game/replayManager.js';
import { MAX_PLAYBACK_KEYFRAMES, ReplayKeyframes } from '../src/game/replayKeyframes.js';
import type { SimKeyframe } from '../src/game/sim/serialization.js';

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
  let last = clock;
  let longest = 0;
  await pb.seekToTickAsync(3000, pb.sim, {
    chunkSize: 120,
    maxChunkMs: 28,
    onProgress: () => {
      longest = Math.max(longest, clock - last);
      last = clock;
    },
  });
  assert.equal(pb.currentTick, 3000);
  assert.ok(longest <= 28 + STEP_MS, `${longest} ms without a break`);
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
