import type { PerfGovernor, PressureState } from '../src/engine/perfGovernor.js';

/**
 * A deterministic model of a display, a GPU and a CPU that drives the quality governor.
 *
 * Frames are shown on refreshes only, so a GPU that needs 22 ms on a 60 Hz display alternates between
 * 16.7 and 33.3 ms. The GPU shares follow the frame rates measured at 8K on an M5 Max.
 */
export const GPU_SHARE = [1, 0.78, 0.47, 0.36, 0.27] as const;
export const CPU_SHARE = [1, 0.98, 0.94, 0.93, 0.92] as const;
export const PIXEL_SHARE = [1, 0.7225, 0.49, 0.36, 0.25] as const;

export interface FrameTrace {
  seconds: number;
  hz?: number;
  /** Milliseconds of GPU work per frame at full quality. */
  gpu?: (sec: number) => number;
  /** Milliseconds of main-thread work per frame at full quality. */
  cpu?: (sec: number) => number;
  pressure?: (sec: number) => PressureState;
  /** Extra milliseconds on the frame that starts at this time, such as a load or a stall. */
  stall?: (sec: number, prevSec: number) => number;
  /** A slow frame waits for the next refresh before the following one may start. */
  strictVsync?: boolean;
  /** No frames are delivered from the first to the second time. */
  hidden?: readonly [number, number];
  /** The browser rounds its clock down to this many milliseconds. */
  clockMs?: number;
  seed?: number;
}

export interface FrameTraceResult {
  /** [seconds, level] for every change. */
  steps: Array<[number, number]>;
  /** Share of the time spent in seconds that showed fewer than 55 frames (or 92% of a slower display). */
  slowShare: number;
  /** Average frames per second. */
  fps: number;
  /** Average share of the full-quality pixels that was drawn. */
  pixels: number;
  levelAt: (sec: number) => number;
}

/** Changing the level reallocates the render targets, which stalls one frame. */
const STEP_STALL_MS = 120;

export function runFrameTrace(
  gov: Pick<PerfGovernor, 'recordFrameMs' | 'recordPressureState' | 'getReliefState'>,
  trace: FrameTrace
): FrameTraceResult {
  const period = 1000 / (trace.hz ?? 60);
  let seed = trace.seed ?? 1;
  const noise = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const steps: Array<[number, number]> = [];
  let now = 0;
  let ready = 0;
  let level = 0;
  let pressure = '';
  let nextPressureAt = 0;
  let stepStall = 0;
  let pixelMs = 0;
  let slowMs = 0;
  let windowMs = 0;
  let windowFrames = 0;
  let totalMs = 0;
  let frames = 0;
  let prevSec = 0;
  let prevStamp = 0;
  const target = Math.min(55, 0.92 * (trace.hz ?? 60));
  while (now < trace.seconds * 1000) {
    const sec = now / 1000;
    if (now >= nextPressureAt) {
      nextPressureAt = now + 1000;
      const next = trace.pressure?.(sec) ?? 'nominal';
      // Like the browser: a record is delivered only when the state changes.
      if (next !== pressure) gov.recordPressureState(next, now);
      pressure = next;
    }
    const gpu = (trace.gpu?.(sec) ?? 5) * GPU_SHARE[level];
    const cpu = (trace.cpu?.(sec) ?? 3) * CPU_SHARE[level];
    const work = Math.max(gpu, cpu) * (0.94 + 0.12 * noise()) + (trace.stall?.(sec, prevSec) ?? 0) + stepStall;
    prevSec = sec;
    stepStall = 0;
    ready = Math.max(trace.strictVsync ? now : ready, now - period) + work;
    let shown = Math.max(now + period, Math.ceil(ready / period - 1e-6) * period);
    const away = trace.hidden && sec < trace.hidden[0] && shown / 1000 >= trace.hidden[0];
    if (away) shown = ready = trace.hidden![1] * 1000;
    const dt = shown - now;
    now = shown;
    const stamp = trace.clockMs ? Math.floor(now / trace.clockMs + 1e-6) * trace.clockMs : now;
    gov.recordFrameMs(stamp - prevStamp, stamp);
    prevStamp = stamp;
    if (!away) {
      totalMs += dt;
      frames++;
      pixelMs += dt * PIXEL_SHARE[level];
      windowMs += dt;
      windowFrames++;
      if (windowMs >= 1000) {
        if ((1000 * windowFrames) / windowMs < target) slowMs += windowMs;
        windowMs = 0;
        windowFrames = 0;
      }
    }
    const next = gov.getReliefState().level;
    if (next !== level) {
      level = next;
      stepStall = STEP_STALL_MS;
      steps.push([Math.round(now / 100) / 10, level]);
    }
  }
  return {
    steps,
    slowShare: slowMs / totalMs,
    fps: (1000 * frames) / totalMs,
    pixels: pixelMs / totalMs,
    levelAt: (sec) => steps.reduce((at, [t, l]) => (t <= sec ? l : at), 0),
  };
}
