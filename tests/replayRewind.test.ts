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

afterEach(() => vi.restoreAllMocks());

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

test('going back 10 s again and again after a jump simulates nothing again', async () => {
  const { pb, sim, count } = playback(30000);
  await pb.seekToTickAsync(24011, pb.sim, { maxChunkMs: 28 });
  for (let i = 1; i <= 5; i++) {
    count.steps = 0;
    await pb.seekToTickAsync(24011 - 200 * i, pb.sim, { maxChunkMs: 28 });
    assert.equal(sim.tick, 24011 - 200 * i);
    assert.equal(count.steps, 0);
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
