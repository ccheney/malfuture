import assert from 'node:assert/strict';
import { test, vi } from 'vite-plus/test';
import { PerfGovernor, type PerformanceObserverConstructorLike } from '../src/engine/perfGovernor.js';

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
    vi.advanceTimersByTime(9000);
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

test('compute pressure stays authoritative without frames and cannot promote a stale frame spike', () => {
  exercise((gov, longFrame) => {
    longFrame(130);
    vi.advanceTimersByTime(2500);
    gov.recordPressureState('critical');
    vi.advanceTimersByTime(2900);
    assert.equal(gov.getReliefState().level, 0);
    vi.advanceTimersByTime(100);
    assert.equal(gov.getReliefState().level, 2);
    assert.equal(gov.getReliefState().source, 'pressure-observer');
    gov.recordPressureState('nominal');
    vi.advanceTimersByTime(18000);
    assert.equal(gov.getReliefState().level, 0);
  });
});

test('unusable or sparse frame samples cannot delay sustained CPU pressure relief', () => {
  exercise((gov, longFrame) => {
    gov.recordPressureState('serious');
    longFrame(130);
    vi.advanceTimersByTime(2000);
    gov.recordFrameMs(2000);
    vi.advanceTimersByTime(1999);
    gov.recordFrameMs(16);
    assert.equal(gov.getReliefState().level, 0);
    vi.advanceTimersByTime(1);
    assert.equal(gov.getReliefState().level, 1);
    gov.recordPressureState('critical');
    vi.advanceTimersByTime(2999);
    gov.recordFrameMs(16);
    assert.equal(gov.getReliefState().level, 1);
    vi.advanceTimersByTime(1);
    assert.equal(gov.getReliefState().level, 2);
    assert.equal(gov.getReliefState().source, 'pressure-observer');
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
    play(40, 150);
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
