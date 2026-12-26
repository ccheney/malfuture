import assert from 'node:assert/strict';
import { test, vi } from 'vite-plus/test';
import { PerfGovernor, type PerformanceObserverConstructorLike } from '../src/engine/perfGovernor.js';
import { runFrameTrace, type FrameTrace } from './frameTraceSim.js';

function exercise(run: (gov: PerfGovernor, longFrame: (ms: number) => void) => void) {
  vi.useFakeTimers();
  let deliver: ConstructorParameters<PerformanceObserverConstructorLike>[0];
  class LongFrames {
    static supportedEntryTypes = ['long-animation-frame'];
    constructor(callback: typeof deliver) {
      deliver = callback;
    }
    observe() {}
    disconnect() {}
  }
  const gov = new PerfGovernor({ now: Date.now, PerformanceObserverCtor: LongFrames, PressureObserverCtor: null });
  try {
    run(gov, (duration) => deliver({ getEntries: () => [{ duration }] }));
  } finally {
    gov.destroy();
    vi.useRealTimers();
  }
}

test('a loading stall cannot apply quality relief while the frame loop is silent or when it resumes', () => {
  exercise((gov, longFrame) => {
    longFrame(210);
    vi.advanceTimersByTime(5000);
    assert.equal(gov.getReliefState().level, 0);
    gov.recordFrameMs(16);
    assert.equal(gov.getReliefState().level, 0);
    assert.equal(gov.getReliefState().avgFrameMs, 16);
    gov.recordFrameMs(180);
    vi.advanceTimersByTime(5000);
    assert.equal(gov.getReliefState().level, 0);
    gov.recordFrameMs(5000);
    gov.recordFrameMs(16);
    assert.equal(gov.getReliefState().avgFrameMs, 16);
  });
});

test('a hidden-tab gap breaks the run of slow frames even when the timer callback was suspended', () => {
  const gov = new PerfGovernor({ autoStart: false });
  try {
    for (let t = 0; t < 3000; t += 100) gov.recordFrameMs(100, t);
    gov.recordFrameMs(100, 8200);
    assert.equal(gov.getReliefState().level, 0);
    for (let t = 8300; t <= 11200; t += 100) gov.recordFrameMs(100, t);
    assert.equal(gov.getReliefState().level, 4);
    assert.equal(gov.getReliefState().source, 'frame-time');
  } finally {
    gov.destroy();
  }
});

test('isolated long frames cannot accumulate across gaps, but sustained fallback stalls still trigger L4', () => {
  exercise((gov, longFrame) => {
    for (let i = 0; i < 6; i++) {
      longFrame(100);
      vi.advanceTimersByTime(1000);
    }
    assert.equal(gov.getReliefState().level, 0);
    for (let i = 0; i <= 30; i++) {
      longFrame(100);
      vi.advanceTimersByTime(100);
    }
    assert.equal(gov.getReliefState().level, 4);
    assert.equal(gov.getReliefState().source, 'long-animation-frame');
    gov.recordFrameMs(16);
    vi.advanceTimersByTime(60_000);
    assert.equal(gov.getReliefState().level, 4, 'silence is not evidence that the machine recovered');
    for (let t = 0; t <= 10_100; t += 16) {
      vi.advanceTimersByTime(16);
      gov.recordFrameMs(16);
    }
    assert.equal(gov.getReliefState().level, 3);
  });
});

test('visible rendering near one FPS still receives emergency relief on the next confirmed slow frame', () => {
  exercise((gov) => {
    let now = 0;
    for (const ms of [900, 1100, 900, 1100]) {
      now += ms;
      gov.recordFrameMs(ms, now);
      assert.equal(gov.getReliefState().level, 0, 'ignored gaps cannot trigger relief on their own');
    }
    gov.recordFrameMs(900, now + 900);
    assert.equal(gov.getReliefState().level, 4);
    assert.equal(gov.getReliefState().source, 'frame-time');
  });
});

test('compute pressure without slow frames never lowers quality, and cannot promote a stale frame spike', () => {
  exercise((gov, longFrame) => {
    longFrame(130);
    vi.advanceTimersByTime(2500);
    gov.recordPressureState('critical');
    vi.advanceTimersByTime(60_000);
    assert.equal(gov.getReliefState().level, 0);
    assert.equal(gov.getReliefState().pressureState, 'critical');
  });
});

test('direct frame pacing supersedes loading stalls and ignores duplicate long frame reports', () => {
  exercise((gov, longFrame) => {
    longFrame(220);
    for (let i = 0; i < 250; i++) {
      vi.advanceTimersByTime(16);
      gov.recordFrameMs(16);
      if (i % 10 === 0) longFrame(210);
    }
    assert.equal(gov.getReliefState().avgFrameMs, 16);
    assert.equal(gov.getReliefState().level, 0);
    for (let i = 0; i < 50; i++) {
      vi.advanceTimersByTime(100);
      gov.recordFrameMs(100);
      if (i % 10 === 0) gov.recordPressureState('nominal');
    }
    assert.equal(gov.getReliefState().level, 4);
    assert.equal(gov.getReliefState().source, 'frame-time');
  });
});

test('a held picture keeps the relief level: idle frames neither raise it nor count as recovery', () => {
  exercise((gov, longFrame) => {
    const play = (ms: number, frames: number) => {
      for (let i = 0; i < frames; i++) {
        vi.advanceTimersByTime(ms);
        gov.recordFrameMs(ms);
      }
    };
    play(40, 100);
    assert.equal(gov.getReliefState().level, 2);
    gov.setHeld(true);
    play(16, 2000);
    longFrame(300);
    gov.recordPressureState('nominal');
    vi.advanceTimersByTime(60_000);
    assert.equal(gov.getReliefState().level, 2);
    gov.setHeld(false);
    gov.recordFrameMs(40);
    assert.equal(gov.getReliefState().avgFrameMs, 40);
    // Recovery starts from here: the time spent held is not calm time.
    play(16, 300);
    assert.equal(gov.getReliefState().level, 2);
    play(16, 400);
    assert.equal(gov.getReliefState().level, 1);
  });
});

function simulate(trace: FrameTrace) {
  const gov = new PerfGovernor({ autoStart: false });
  try {
    return { ...runFrameTrace(gov, trace), state: gov.getReliefState() };
  } finally {
    gov.destroy();
  }
}

const RATES = [50, 60, 75, 90, 120, 144];

/** Plays a trace with pauses at random moments. While paused, frames arrive at an idle or a struggling pace. */
function simulateWithPauses(trace: FrameTrace, seed: number) {
  const noise = seededNoise(seed);
  let clock = 0;
  let pausedMs = 0;
  let nextPauseAt = 5000 + noise() * 60_000;
  let changes = 0;
  const gov = new PerfGovernor({ autoStart: false, now: () => clock });
  const pause = () => {
    const level = gov.getReliefState().level;
    const idleMs = [8.3, 16.7, 60, 200][Math.floor(noise() * 4)];
    const end = clock + [500, 3000, 20_000, 120_000][Math.floor(noise() * 4)];
    gov.setHeld(true);
    while (clock < end) {
      clock += idleMs;
      pausedMs += idleMs;
      gov.recordFrameMs(idleMs, clock);
      if (gov.getReliefState().level !== level) changes++;
    }
    gov.setHeld(false);
    if (gov.getReliefState().level !== level) changes++;
  };
  const run = runFrameTrace(
    {
      getReliefState: () => gov.getReliefState(),
      recordPressureState: (state, now = 0) => gov.recordPressureState(state, now + pausedMs),
      recordFrameMs: (ms, now = 0) => {
        clock = now + pausedMs;
        gov.recordFrameMs(ms, clock);
        if (now < nextPauseAt) return;
        pause();
        nextPauseAt = now + 2000 + noise() * 60_000;
      },
    },
    trace
  );
  gov.destroy();
  return { ...run, changes };
}

function seededNoise(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

test('pauses at random moments never change the level, and play stays as smooth as without them', () => {
  const seeds = 60;
  let extraSlow = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const noise = seededNoise(seed * 7919);
    const [before, after] = [4 + noise() * 60, 4 + noise() * 60];
    const trace: FrameTrace = {
      seconds: 300,
      hz: RATES[seed % RATES.length],
      gpu: (s) => (s < 120 ? before : after),
      seed,
    };
    const paused = simulateWithPauses(trace, seed + 1000);
    assert.equal(paused.changes, 0, `seed ${seed}: ${before.toFixed(1)} then ${after.toFixed(1)} ms at ${trace.hz} Hz`);
    extraSlow += paused.slowShare - simulate(trace).slowShare;
  }
  // One match can go either way, because a pause shifts the moment of the next try. The average must not.
  assert.ok(extraSlow / seeds < 0.03, `${((100 * extraSlow) / seeds).toFixed(1)}% more slow play`);
});

test('a busy CPU leaves the quality alone while frames arrive on time, on every display rate', () => {
  for (const hz of RATES) {
    for (const pressure of ['serious', 'critical'] as const) {
      const stall = (sec: number, prev: number) => (Math.floor(sec / 8) !== Math.floor(prev / 8) ? 200 : 0);
      const run = simulate({ seconds: 120, hz, pressure: () => pressure, stall });
      assert.deepEqual(run.steps, [], `${hz} Hz, ${pressure}`);
      assert.equal(run.state.pressureState, pressure);
    }
  }
});

test('CPU pressure does not change what slow frames do: the smallest cut comes first', () => {
  for (const gpu of [25, 32, 48]) {
    const [calm, busy] = (['nominal', 'critical'] as const).map((state) =>
      simulate({ seconds: 300, gpu: () => gpu, pressure: () => state })
    );
    assert.deepEqual(busy.steps, calm.steps);
  }
  assert.equal(simulate({ seconds: 20, gpu: () => 25, pressure: () => 'critical' }).steps[0][1], 1);
});

test('at 45 to 54 frames a second the picture stays at full quality, on every display rate', () => {
  for (const hz of RATES) {
    for (const gpu of [18.6, 20, 22]) {
      const run = simulate({ seconds: 300, hz, gpu: () => gpu });
      assert.deepEqual(run.steps, [], `${gpu} ms at ${hz} Hz`);
    }
  }
});

test('level 1 is kept when it lifts the game over 42 frames a second, almost without tries', () => {
  for (const hz of [60, 75, 90, 120, 144]) {
    for (const gpu of [26, 28]) {
      // The first seconds show how quick the display is, as the lobby does.
      const run = simulate({ seconds: 900, hz, gpu: (s) => (s < 3 ? 5 : gpu) });
      assert.ok(
        run.steps.every(([, level]) => level <= 1),
        JSON.stringify(run.steps)
      );
      assert.ok(run.steps.length <= 5, `${gpu} ms at ${hz} Hz: ${JSON.stringify(run.steps)}`);
      assert.equal(run.state.level, 1);
    }
  }
});

test('a browser that rounds its clock gets the same quality as one that does not', () => {
  for (const hz of [60, 120, 144]) {
    for (const [clockMs, limit] of [
      [1, 0],
      [1000 / 60, 0],
      [100, 0],
    ]) {
      const fast = simulate({ seconds: 60, hz, clockMs });
      assert.equal(fast.steps.length, limit, `${clockMs} ms clock at ${hz} Hz: ${JSON.stringify(fast.steps)}`);
      const slow = simulate({ seconds: 40, hz, clockMs, gpu: () => 32 });
      assert.equal(slow.levelAt(16), 2, `${clockMs} ms clock at ${hz} Hz: ${JSON.stringify(slow.steps)}`);
    }
  }
});

test('a real slowdown is answered as fast as before', () => {
  for (const [gpu, level] of [
    [28, 1],
    [40, 2],
    [60, 2],
    [90, 3],
  ]) {
    const run = simulate({ seconds: 25, gpu: (s) => (s < 20 ? 8 : gpu) });
    assert.equal(run.levelAt(24.3), level, `${gpu} ms: ${JSON.stringify(run.steps)}`);
  }
});

test('a GPU that is too slow for level 1 settles at level 2 and retries level 1 ever more rarely', () => {
  for (const strictVsync of [false, true]) {
    for (const hz of strictVsync ? [60, 120] : [60, 90, 120, 144]) {
      const run = simulate({ seconds: 2400, hz, gpu: () => 32, strictVsync });
      const tries = run.steps.filter(([, level]) => level === 1).map(([t]) => t);
      const gaps = tries.slice(2).map((t, i) => t - tries[i + 1]);
      assert.ok(run.slowShare < 0.02, `${hz} Hz: slow ${run.slowShare}`);
      assert.ok(run.steps.every(([t, level]) => t < 5 || level > 0));
      assert.ok(gaps[0] > 25 && gaps[1] > 75, `gaps ${gaps}`);
      assert.ok(gaps[2] > 240 && gaps.slice(3).every((gap) => gap > 595 && gap < 620), `bounded: ${gaps}`);
      assert.equal(run.state.level, 2);
      for (const [t, level] of run.steps) {
        if (level === 1 && t > 5) assert.equal(run.levelAt(t + 3), 2, `the failed try at ${t} s ends within 3 s`);
      }
    }
  }
});

test('a GPU that is too slow at every level settles instead of cycling through them', () => {
  const run = simulate({ seconds: 200, gpu: () => 130 });
  assert.ok(run.steps.length <= 7, JSON.stringify(run.steps));
});

function withPlay(run: (play: (ms: number, seconds: number) => number, gov: PerfGovernor) => void) {
  const gov = new PerfGovernor({ autoStart: false });
  let now = 0;
  try {
    run((ms, seconds) => {
      for (const end = now + seconds * 1000; now < end;) {
        now += ms;
        gov.recordFrameMs(ms, now);
      }
      return gov.getReliefState().level;
    }, gov);
  } finally {
    gov.destroy();
  }
}

test('an emergency during the trial of a raised level is answered, and undone when it ends by itself', () => {
  withPlay((play) => {
    assert.equal(play(40, 4), 2);
    assert.equal(play(16, 11), 1);
    assert.equal(play(30, 3), 2);
    assert.equal(play(16, 27.15), 1);
    // Frames this slow raise the alarm before two paces are complete.
    assert.equal(play(900, 5.5), 4);
    assert.equal(play(16, 5), 0);
  });
});

test('the failed level is tried again at once after a resize, a setting or a new match', () => {
  withPlay((play, gov) => {
    assert.equal(play(40, 4), 2);
    assert.equal(play(16, 11), 1);
    assert.equal(play(30, 3), 2);
    assert.equal(play(16, 20), 2, 'waits longer than the usual nine seconds');
    gov.forgetTrials();
    assert.equal(gov.getReliefState().level, 2, 'forgetting does not change the picture by itself');
    assert.equal(play(16, 11), 1);
    assert.equal(play(16, 11), 0);
  });
});

test('quality returns soon after the scene gets light, and the display shows it was not needed', () => {
  // At 120 Hz the frames show that level 1 has become cheap, so the long wait is dropped.
  const run = simulate({ seconds: 200, hz: 120, gpu: (s) => (s < 140 ? 34 : 6) });
  assert.equal(run.levelAt(139), 2);
  assert.ok(run.steps.some(([t, level]) => level === 0 && t < 170));
});

test('a 30 Hz display is found out once, not again in every match', () => {
  withPlay((play, gov) => {
    let steps = 0;
    gov.onChange(() => steps++);
    assert.equal(play(33.3, 40), 0);
    assert.equal(steps, 3);
    gov.forgetTrials();
    play(33.3, 300);
    assert.equal(steps, 3);
    // Quicker frames show that the display changed, so slow frames count again.
    play(16.7, 5);
    assert.equal(play(33.3, 6), 1);
  });
});

test('stalls while the picture is reduced do not keep it reduced', () => {
  for (const hz of [60, 120]) {
    const stall = (sec: number, prev: number) => (Math.floor(sec / 6) !== Math.floor(prev / 6) ? 230 : 0);
    const run = simulate({ seconds: 80, hz, gpu: (s) => (s < 8 ? 40 : 5), stall });
    assert.equal(run.state.level, 0, `${hz} Hz ${JSON.stringify(run.steps)}`);
  }
});

test('relief that does not speed up the frames is given back: 30 Hz displays, frame caps and a slow CPU', () => {
  const cases: FrameTrace[] = [
    { seconds: 600, hz: 30 },
    { seconds: 600, hz: 30, pressure: () => 'critical' },
    { seconds: 600, cpu: () => 28 },
    { seconds: 600, cpu: () => 45, pressure: () => 'critical' },
  ];
  for (const trace of cases) {
    const run = simulate(trace);
    assert.equal(run.state.level, 0, JSON.stringify(run.steps));
    assert.ok(run.steps.length <= 3 && run.steps.at(-1)![0] < 13, JSON.stringify(run.steps));
  }
});

test('a changing scene cannot make the level flap', () => {
  for (const every of [20, 40, 120]) {
    const wave = (sec: number) => (sec % every < every / 2 ? 0 : 1);
    for (const trace of [
      { gpu: (s: number) => 12 + 18 * wave(s) },
      { cpu: (s: number) => 5 + 35 * wave(s), pressure: () => 'critical' as const },
    ]) {
      const run = simulate({ seconds: 600, ...trace });
      assert.ok(run.steps.length <= 25, `every ${every} s: ${JSON.stringify(run.steps)}`);
    }
  }
});

test('time in a hidden tab is neither slow nor calm', () => {
  const run = simulate({ seconds: 330, gpu: () => 32, hidden: [100, 300] });
  assert.equal(run.levelAt(99), 2);
  assert.equal(run.levelAt(305), 2);
  const calm = simulate({ seconds: 320, hidden: [100, 300], pressure: () => 'critical' });
  assert.deepEqual(calm.steps, []);
});

test('after a slow load full quality is back even if a frame stalls now and then', () => {
  for (const hz of RATES) {
    const stall = (sec: number, prev: number) => (Math.floor(sec / 5) !== Math.floor(prev / 5) ? 50 : 0);
    const run = simulate({ seconds: 60, hz, gpu: (s) => (s < 6 ? 40 : 5), stall });
    assert.equal(run.steps[0][1], 2);
    assert.equal(run.levelAt(35), 0, `${hz} Hz ${JSON.stringify(run.steps)}`);
  }
});

test('300 random machines: those above 45 fps are never cut and none keeps switching', () => {
  let seed = 4242;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) {
    const base = 4 + 50 * random() ** 2;
    const cpu = 2 + 20 * random() ** 2;
    const swing = random() < 0.4 ? 0 : random();
    const phase = 20 + 200 * random();
    const wave = (sec: number) => (sec % phase < phase / 2 ? 0 : 1);
    const trace: FrameTrace = {
      seconds: 300,
      hz: RATES[Math.floor(random() * RATES.length)],
      strictVsync: random() < 0.25,
      seed: i + 1,
      gpu: (sec) => base * (1 + swing * wave(sec)),
      cpu: (sec) => cpu * (1 + swing * wave(sec)),
    };
    const run = simulate(trace);
    const what = `machine ${i}, ${JSON.stringify({ base, cpu, swing, phase, hz: trace.hz })}: ${JSON.stringify(run.steps)}`;
    // The frame time the player sees at full quality when the scene is at its heaviest.
    const period = 1000 / trace.hz!;
    const work = Math.max(base, cpu) * (1 + swing) * 1.06;
    const seen = trace.strictVsync ? Math.ceil(work / period) * period : Math.max(work, period);
    if (seen < 22) assert.deepEqual(run.steps, [], what);
    assert.ok(run.steps.length <= 20, what);
  }
});

test('full quality is kept as soon as a lighter scene runs at 42 frames a second or more', () => {
  for (const hz of [60, 120]) {
    const run = simulate({ seconds: 240, hz, gpu: (sec) => (sec < 60 ? 29 : 21) });
    assert.equal(run.levelAt(59), 1, `${hz} Hz: ${JSON.stringify(run.steps)}`);
    assert.ok(run.steps.at(-1)![0] < 80 && run.steps.at(-1)![1] === 0, `${hz} Hz: ${JSON.stringify(run.steps)}`);
  }
});

test('a very slow GPU stays at level 2 when that gives 28 frames a second, not at a quarter of the pixels', () => {
  for (const gpu of [55, 60, 65]) {
    const run = simulate({ seconds: 400, gpu: () => gpu });
    assert.equal(run.levelAt(400), 2, `${gpu} ms: ${JSON.stringify(run.steps)}`);
    assert.ok(run.steps.length <= 6, `${gpu} ms: ${JSON.stringify(run.steps)}`);
  }
});

test('regular stalls do not make a level look slower than it is and start a switching loop', () => {
  const every = (gapSec: number, ms: number) => (sec: number, prevSec: number) =>
    Math.floor(sec / gapSec) !== Math.floor(prevSec / gapSec) ? ms : 0;
  const busy = simulate({ seconds: 300, hz: 120, cpu: () => 31.2, gpu: () => 37.4, stall: every(5.1, 166) });
  assert.ok(busy.steps.length <= 6, JSON.stringify(busy.steps));
  const even = simulate({ seconds: 300, hz: 60, cpu: () => 31.5, gpu: () => 38.2, stall: every(3.7, 90) });
  assert.ok(even.steps.length <= 12, JSON.stringify(even.steps));
});

/** The seconds a run spent below full quality, and the lowest level. */
function cost(run: ReturnType<typeof simulate>, seconds: number) {
  let low = 0;
  let worst = 0;
  run.steps.forEach(([t, level], i) => {
    if (level > 0) low += (run.steps[i + 1]?.[0] ?? seconds) - t;
    worst = Math.max(worst, level);
  });
  return { low, worst, steps: JSON.stringify(run.steps) };
}

const EVERY_RATE = [30, 50, 60, 90, 120, 144, 240];

test('relief that does not help is given back from every level, and not tried again at the same pace', () => {
  for (const hz of EVERY_RATE) {
    for (const ms of [45, 60, 75, 90, 130, 300, 700]) {
      const { low, steps } = cost(simulate({ seconds: 600, hz, cpu: () => ms }), 600);
      assert.ok(low <= 7, `${ms} ms at ${hz} Hz: reduced for ${low} s, ${steps}`);
    }
  }
});

test('no deeper cut is made before the last one is known to help', () => {
  for (const ms of [62, 70, 74]) {
    const run = simulate({ seconds: 60, cpu: (s) => (s < 3 ? 5 : ms) });
    assert.ok(run.steps.length === 2 && run.state.level === 0, `${ms} ms: ${JSON.stringify(run.steps)}`);
  }
});

test('a burst of shader builds costs no sharpness for long after it ends', () => {
  for (const hz of EVERY_RATE.slice(1)) {
    for (const ms of [250, 400, 800]) {
      for (const length of [3, 8, 20]) {
        const noise = seededNoise(ms + length);
        const end = 4 + length;
        const run = simulate({
          seconds: 120,
          hz,
          stall: (s) => (s >= 4 && s < end ? ms * (0.3 + 1.4 * noise()) : 0),
        });
        // The shortest one can end just as the cut comes. Then the frames look as if the cut had helped.
        assert.equal(
          run.levelAt(end + (length > 3 ? 6 : 24)),
          0,
          `${ms} ms for ${length} s at ${hz} Hz: ${JSON.stringify(run.steps)}`
        );
        assert.equal(run.state.level, 0);
      }
    }
  }
});

test('single long stalls every second or so leave the quality alone', () => {
  for (const hz of EVERY_RATE.slice(1)) {
    for (const [gap, ms] of [
      [0.5, 250],
      [1, 300],
      [1, 700],
      [1.5, 900],
    ]) {
      const stall = (s: number, prev: number) => (Math.floor(s / gap) !== Math.floor(prev / gap) ? ms : 0);
      const run = simulate({ seconds: 200, hz, stall });
      assert.deepEqual(run.steps, [], `${ms} ms every ${gap} s at ${hz} Hz`);
    }
  }
});

test('other programs that hog the computer do not leave the picture blurred', () => {
  const noise = seededNoise(5);
  const hog = (s: number) => (s > 5 && s < 35 ? 30 + 90 * noise() : 4);
  const { low, steps } = cost(simulate({ seconds: 120, cpu: hog }), 120);
  assert.ok(low <= 8, `reduced for ${low} s: ${steps}`);
});

test('a weak chip gets relief as fast and as deep as it needs, with or without a busy page thread', () => {
  // The times and levels that the version before this one gave.
  for (const [gpu, script, level, by] of [
    [28, 5, 1, 4.2],
    [40, 5, 2, 3.2],
    [60, 5, 2, 3.2],
    [90, 5, 3, 3.2],
    [90, 40, 3, 3.2],
    [130, 5, 4, 3.3],
    [200, 50, 4, 3.4],
    [300, 5, 4, 3.7],
    [800, 5, 4, 4],
  ]) {
    for (const hz of [60, 144]) {
      const run = simulate({ seconds: 300, hz, gpu: () => gpu, cpu: () => script });
      const what = `${gpu} ms GPU, ${script} ms page, ${hz} Hz: ${JSON.stringify(run.steps)}`;
      assert.ok(run.levelAt(by) >= level, what);
      assert.ok(run.steps.every(([t, l]) => t < 5 || l > 0) || level === 1, what);
    }
  }
});

test('relief that seemed to help by chance is checked again even while the frames stay slow', () => {
  // The cause gets a little weaker just after the cut, so the cut looks useful at first.
  const run = simulate({ seconds: 120, cpu: (s) => (s < 3.3 ? 240 : 100) });
  assert.ok(run.steps[0][1] === 4 && run.levelAt(70) === 0, JSON.stringify(run.steps));
});

test('frames while the window edge is dragged do not add up to a cut', () => {
  withPlay((play, gov) => {
    play(16, 5);
    for (let i = 0; i < 100; i++) {
      gov.forgetTrials();
      assert.equal(play(120, 0.12), 0);
    }
  });
});

test('a minimised window that reports nothing and draws once a second is sharp again soon after it returns', () => {
  for (const ms of [500, 990]) {
    withPlay((play) => {
      play(16.7, 10);
      play(ms, 60);
      assert.equal(play(16.7, 6), 0, `${ms} ms`);
    });
  }
});

test('on a dense display relief can make frames six times quicker, and that is not taken for a burst that ended', () => {
  withPlay((play) => {
    assert.equal(play(100, 4), 4);
    assert.equal(play(16.7, 8), 4, 'full quality is not tried at once');
    assert.equal(play(16.7, 4), 3);
  });
});

test('uneven frames do not hold back the relief that their average asks for', () => {
  // 39 ms a frame on average. The quick frames in between keep setting back the alarm for level 2.
  const frames = [50, 50, 50, 50, 50, 50, 50, 50, 16.7, 16.7, 16.7, 16.7];
  const gov = new PerfGovernor({ autoStart: false });
  let now = 0;
  for (let i = 0; now < 4600; i++) {
    const ms = frames[i % frames.length];
    now += ms;
    gov.recordFrameMs(ms, now);
  }
  assert.equal(gov.getReliefState().level, 2);
  gov.destroy();
});
