import { GameApp } from '../src/app/gameApp.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import {
  DEBRIEF_GRACE_MS,
  FrameHold,
  HOLD_SAFETY_MS,
  HOLD_SETTLE_FRAMES,
  HOLD_SETTLE_MS,
  wakeOnEvents,
  type FrameHoldInput,
} from '../src/engine/frameHold.js';

const HZ60 = 1000 / 60;

function rig(hz = 60) {
  const hold = new FrameHold();
  const input: FrameHoldInput = {
    now: 5000,
    paused: false,
    debriefOpen: false,
    live: false,
    animating: false,
    view: new Float32Array(16),
    state: ['sim', 1],
  };
  const frame = (patch: Partial<FrameHoldInput> = {}) => {
    Object.assign(input, patch);
    input.now += 1000 / hz;
    return hold.step(input);
  };
  const run = (ms: number) => {
    let drawn = 0;
    for (let i = 0; i < Math.round((ms * hz) / 1000); i++) if (frame()) drawn++;
    return drawn;
  };
  /** Pauses, lets the picture settle and stops right after a safety drawing. */
  const hush = () => {
    frame({ paused: true });
    run(HOLD_SETTLE_MS + 100);
    let waited = 0;
    while (!frame()) expect((waited += 1000 / hz)).toBeLessThan(2 * HOLD_SAFETY_MS);
  };
  return { hold, input, frame, run, hush };
}

describe('FrameHold', () => {
  it('draws every frame while the match plays', () => {
    const { hold, run } = rig();
    expect(run(3000)).toBe(180);
    expect(hold.frozen).toBe(false);
  });

  it.each([60, 144])('draws about once a second in a paused match at %i Hz', (hz) => {
    const { run, hush } = rig(hz);
    hush();
    const drawn = run(10_000);
    expect(drawn).toBeGreaterThanOrEqual(9);
    expect(drawn).toBeLessThanOrEqual(10);
  });

  it('never leaves a forgotten change on screen for longer than the safety interval', () => {
    const { frame, hush } = rig();
    hush();
    let waited = 0;
    while (!frame() && waited < 5000) waited += HZ60;
    expect(waited).toBeLessThanOrEqual(HOLD_SAFETY_MS);
  });

  it('draws in the same frame as a camera move, at full rate, and then settles', () => {
    const { frame, input, run, hush } = rig();
    hush();
    expect(frame()).toBe(false);
    for (let i = 0; i < 30; i++) {
      const view = new Float32Array(16);
      view[12] = i + 1;
      expect(frame({ view })).toBe(true);
    }
    const settled = run(HOLD_SETTLE_MS + 50);
    expect(settled).toBeGreaterThanOrEqual(HOLD_SETTLE_FRAMES);
    expect(frame()).toBe(false);
    expect(input.view![12]).toBe(30);
  });

  it('sees a camera that is changed in place', () => {
    const { frame, input, hush } = rig();
    hush();
    (input.view as Float32Array)[3] = 0.5;
    expect(frame()).toBe(true);
  });

  it.each([
    ['another tick, as after a replay seek', ['sim', 2]],
    ['another match', ['other', 1]],
    ['a longer selection', ['sim', 1, 7]],
  ])('draws at once for %s', (_name, state) => {
    const { frame, hush } = rig();
    hush();
    expect(frame()).toBe(false);
    expect(frame({ state })).toBe(true);
  });

  it('draws the frame after a wake', () => {
    const { frame, hold, hush } = rig();
    hush();
    expect(frame()).toBe(false);
    hold.wake();
    expect(frame()).toBe(true);
  });

  it('settles for some frames even when each frame is slow', () => {
    const { frame, hold, hush } = rig(2);
    hush();
    hold.wake();
    for (let i = 0; i < HOLD_SETTLE_FRAMES; i++) expect(frame()).toBe(true);
  });

  it('draws at full rate while an order marker plays', () => {
    const { frame, run, hush } = rig();
    hush();
    frame({ animating: true });
    expect(run(1000)).toBe(60);
  });

  it('never holds online play, a film or a seek, and keeps their clock running', () => {
    const { hold, frame, run, input } = rig();
    frame({ paused: true, debriefOpen: true, live: true });
    expect(run(10_000)).toBe(600);
    expect(hold.frozen).toBe(false);
    expect(hold.timeSec(input.now)).toBe(input.now * 0.001);
  });

  it('lets the last explosions finish behind the debrief, then holds', () => {
    const { hold, frame, run } = rig();
    frame({ debriefOpen: true });
    const frames = Math.floor((DEBRIEF_GRACE_MS * 60) / 1000) - 2;
    expect(run((frames * 1000) / 60)).toBe(frames);
    expect(hold.debriefSettled).toBe(false);
    run(1000);
    expect(hold.debriefSettled).toBe(true);
    expect(run(5000)).toBeLessThanOrEqual(5);
    // Dismissing the debrief to look at the map brings the live picture back.
    expect(frame({ debriefOpen: false })).toBe(true);
    expect(hold.debriefSettled).toBe(false);
    expect(run(1000)).toBe(60);
  });
});

describe('FrameHold clock', () => {
  it('is the frame time until something was held', () => {
    const { hold, input, run } = rig();
    run(2000);
    expect(hold.timeSec(input.now)).toBe(input.now * 0.001);
  });

  it('stops in a pause and carries on without a leap, also after a hidden tab', () => {
    const { hold, input, frame, run } = rig();
    run(1000);
    const before = hold.timeSec(input.now);
    frame({ paused: true });
    expect(hold.timeSec(input.now)).toBeCloseTo(before, 6);
    run(3000);
    input.now += 3_600_000; // no frames while the tab is hidden
    run(1000);
    expect(hold.timeSec(input.now)).toBeCloseTo(before, 6);
    expect(frame({ paused: false })).toBe(true);
    expect(hold.timeSec(input.now) - before).toBeCloseTo(1 / 60, 6);
  });
});

describe('wakeOnEvents', () => {
  it('wakes on input, tab, window and canvas events, and ignores moves over a dialog', () => {
    const win = new EventTarget();
    const doc = new EventTarget();
    const canvas = new EventTarget();
    const saved = { window: globalThis.window, document: globalThis.document };
    Object.assign(globalThis, { window: win, document: doc });
    try {
      const { hold, frame, hush } = rig();
      let modal = false;
      const app = new GameApp();
      let disconnects = 0;
      app.watch({
        disconnect() {
          disconnects++;
        },
      });
      wakeOnEvents(hold, canvas as unknown as HTMLCanvasElement, () => modal, app.signal);
      const wakes = (target: EventTarget, type: string) => {
        hush();
        expect(frame()).toBe(false);
        target.dispatchEvent(new Event(type));
        return frame();
      };
      const pointer = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerout'];
      const mouse = ['click', 'dblclick', 'contextmenu', 'wheel'];
      const rest = ['keydown', 'keyup', 'input', 'change', 'focus', 'blur', 'resize', 'pageshow', 'message'];
      for (const type of [...pointer, ...mouse, ...rest]) expect(wakes(win, type), type).toBe(true);
      for (const type of ['visibilitychange', 'fullscreenchange', 'pointerlockchange']) {
        expect(wakes(doc, type), type).toBe(true);
      }
      for (const type of ['webglcontextrestored', 'paint', 'atlaschanged']) {
        expect(wakes(canvas, type), type).toBe(true);
      }
      modal = true;
      expect(wakes(win, 'pointermove')).toBe(false);
      expect(wakes(win, 'pointerdown')).toBe(true);
      app.dispose();
      app.dispose();
      expect(disconnects).toBe(1);
      expect(wakes(win, 'pointerdown')).toBe(false);
      expect(wakes(doc, 'visibilitychange')).toBe(false);
      expect(wakes(canvas, 'paint')).toBe(false);
      app.own(() => disconnects++);
      expect(disconnects).toBe(2);
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});

describe('the frame loop', () => {
  it('hands the hold what changes without an event: a track that starts late in a pause, and the relief level', () => {
    const main = readFileSync(new URL('../src/app/frameLoop.ts', import.meta.url), 'utf8');
    const from = main.indexOf('frameState[0]');
    const watched = main.slice(from, main.indexOf('});', main.indexOf('frameHold.step({', from)));
    for (const value of ['musicShown?.title', 'musicShown?.mode', 'relief.level', 'camera.viewProj', 'sim?.tick']) {
      expect(watched, value).toContain(value);
    }
  });
});
