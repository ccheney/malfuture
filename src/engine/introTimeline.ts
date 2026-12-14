/**
 * Match intro timeline (#104, #108): the render-only curves the intro drives each frame.
 *
 * Pure functions of intro time. Nothing here reads or writes simulation state: the power-up wave and the
 * day-start grade are handed to the renderer as uniforms, and the simulation's time of day, saves, replays
 * and net snapshots never see them.
 */

import { clamp } from './math.js';

/** Length of the staged intro, in seconds. Also the multiplayer agreed-start timeout (#108). */
export const MATCH_INTRO_DURATION_SEC = 10;

// Cue the title as the curtain clears. The caption finishes fading in
// 0.76 s later, leaving six seconds to read before the fade at 8 s.
export const INTRO_TITLE_START_SEC = 1.2;
export const INTRO_TITLE_HOLD_MS = (8 - INTRO_TITLE_START_SEC) * 1000;

/** A skip cuts the intro stinger with this short fade (a natural ending lets it ring out). */
export const INTRO_STINGER_SKIP_FADE_SEC = 0.25;

/** The wave of lights powers up far to near along the road between these times (#104 table: 1 to 4 s). */
export const INTRO_WAVE_START_SEC = 1.0;
export const INTRO_WAVE_END_SEC = 4.0;
/** After the wave has reached the base, its weight fades so emissives settle at their normal level. */
export const INTRO_WAVE_FADE_SEC = 1.0;
/** Front position before the wave starts: behind the far end, so the whole road reads dark. */
export const INTRO_WAVE_PRE_FRONT = -30;
/** How far past the near end the front travels, so the last lights light fully. */
export const INTRO_WAVE_OVERSHOOT = 24;

/** The day-start grade holds while the wave runs, then releases back to the map's own time of day. */
export const INTRO_GRADE_HOLD_END_SEC = INTRO_WAVE_END_SEC;
export const INTRO_GRADE_RELEASE_END_SEC = 9.0;

/** Points of the road polyline the wave travels along (matches `uIntroWavePath[8]` in the shaders). */
export const INTRO_WAVE_PATH_MAX_POINTS = 8;

function smoothstep01(u: number): number {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Both the long and short opening moves start and end with zero velocity and acceleration. */
export function introGlideProgress(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * t * (10 + t * (6 * t - 15));
}

export interface IntroWaveState {
  /** Distance of the wave front along the road from its far end, in world units. */
  front: number;
  /** 0..1 blend of the wave into the emissive terms; 0 means the wave has no effect. */
  weight: number;
}

/**
 * Wave front along the road at intro time `tSec`, for a road of length `pathLength`.
 * Dark before 1 s, travels far to near from 1 s to 4 s, fades out over the next second.
 */
export function introWaveAt(tSec: number, pathLength: number): IntroWaveState {
  const len = Math.max(0, Number.isFinite(pathLength) ? pathLength : 0);
  if (!Number.isFinite(tSec) || tSec < 0) return { front: INTRO_WAVE_PRE_FRONT, weight: 1 };
  if (tSec < INTRO_WAVE_START_SEC) return { front: INTRO_WAVE_PRE_FRONT, weight: 1 };
  const endFront = len + INTRO_WAVE_OVERSHOOT;
  if (tSec <= INTRO_WAVE_END_SEC) {
    const u = smoothstep01((tSec - INTRO_WAVE_START_SEC) / (INTRO_WAVE_END_SEC - INTRO_WAVE_START_SEC));
    return { front: INTRO_WAVE_PRE_FRONT + (endFront - INTRO_WAVE_PRE_FRONT) * u, weight: 1 };
  }
  const fade = clamp((tSec - INTRO_WAVE_END_SEC) / INTRO_WAVE_FADE_SEC, 0, 1);
  return { front: endFront, weight: 1 - fade };
}

/**
 * Day-start grade at intro time `tSec` (owner decision on #104): 1 from the first frame and while the wave
 * runs, released smoothly to 0 by `INTRO_GRADE_RELEASE_END_SEC`. Returns 0 when no staged intro is playing
 * (intro off, skipped, replay, reconnect, loaded save or reduced motion).
 */
export function introDayGradeAt(tSec: number, introPlaying: boolean): number {
  if (!introPlaying || !Number.isFinite(tSec)) return 0;
  if (tSec <= INTRO_GRADE_HOLD_END_SEC) return 1;
  if (tSec >= INTRO_GRADE_RELEASE_END_SEC) return 0;
  const u = (tSec - INTRO_GRADE_HOLD_END_SEC) / (INTRO_GRADE_RELEASE_END_SEC - INTRO_GRADE_HOLD_END_SEC);
  return 1 - smoothstep01(u);
}

/**
 * Night blend the renderer uses while the intro grades a day start. Never brighter than the map's own
 * time of day, so night starts are unchanged and a released grade (0) is exactly the normal look.
 */
export function gradeIntroNight(baseNight: number, grade: number | null | undefined): number {
  const base = clamp(Number.isFinite(baseNight) ? baseNight : 0, 0, 1);
  const g = clamp(Number.isFinite(grade as number) ? (grade as number) : 0, 0, 1);
  return g > base ? g : base;
}

export interface IntroWavePath {
  /** `INTRO_WAVE_PATH_MAX_POINTS` vec4s: x, z, distance along the road at this point, 1 if the point is used. */
  data: Float32Array;
  /** Total length of the packed road, in world units. */
  length: number;
  /** Number of points packed. */
  count: number;
}

/**
 * Pack a road polyline (far end first) into the shader's wave-path uniform, resampled to at most
 * `INTRO_WAVE_PATH_MAX_POINTS` points evenly spaced by length.
 */
export function packIntroWavePath(
  polyline: ReadonlyArray<readonly [number, number]> | null | undefined,
  maxPoints = INTRO_WAVE_PATH_MAX_POINTS
): IntroWavePath {
  const cap = Math.max(2, Math.min(INTRO_WAVE_PATH_MAX_POINTS, Math.floor(maxPoints)));
  const data = new Float32Array(INTRO_WAVE_PATH_MAX_POINTS * 4);
  const pts: Array<[number, number]> = [];
  if (Array.isArray(polyline)) {
    for (let i = 0; i < polyline.length; i++) {
      const p = polyline[i];
      if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const prev = pts[pts.length - 1];
      if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 1e-3) continue;
      pts.push([p[0], p[1]]);
    }
  }
  if (pts.length < 2) return { data, length: 0, count: 0 };

  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const total = cum[cum.length - 1];
  const count = Math.min(cap, pts.length);
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = count === 1 ? 0 : (total * k) / (count - 1);
    while (seg < pts.length - 2 && cum[seg + 1] < target) seg++;
    const span = cum[seg + 1] - cum[seg];
    const u = span > 1e-6 ? clamp((target - cum[seg]) / span, 0, 1) : 0;
    data[k * 4] = pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * u;
    data[k * 4 + 1] = pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * u;
    data[k * 4 + 2] = target;
    data[k * 4 + 3] = 1;
  }
  return { data, length: total, count };
}

/**
 * CPU mirror of the shader's `introWaveRoadDistance`: distance along the packed road of the point on the
 * road nearest to (x, z). Used by tests; the shader does the same per fragment.
 */
export function introWaveRoadDistance(path: IntroWavePath, x: number, z: number): number {
  let bestD = Infinity;
  let bestArc = 0;
  for (let i = 0; i < INTRO_WAVE_PATH_MAX_POINTS - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    if (path.data[a + 3] < 0.5 || path.data[b + 3] < 0.5) break;
    const abx = path.data[b] - path.data[a];
    const abz = path.data[b + 1] - path.data[a + 1];
    const len2 = Math.max(abx * abx + abz * abz, 1e-4);
    const h = clamp(((x - path.data[a]) * abx + (z - path.data[a + 1]) * abz) / len2, 0, 1);
    const d = Math.hypot(x - (path.data[a] + abx * h), z - (path.data[a + 1] + abz * h));
    if (d < bestD) {
      bestD = d;
      bestArc = path.data[a + 2] + (path.data[b + 2] - path.data[a + 2]) * h;
    }
  }
  return bestArc;
}
