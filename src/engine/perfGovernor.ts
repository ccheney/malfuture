/**
 * Automatic Thermal & Performance Governor (Issue #11).
 *
 * Only slow frames lower quality. CPU compute pressure (`PressureObserver`,
 * `cpu`) is reported but decides nothing: a machine that is busy with other
 * programs and still draws in time keeps its quality. Long Animation Frames
 * stand in while the frame loop is silent.
 *
 * Every step is checked against the frame pace that came before it. That gives
 * the cost of a level, so a step up is tried only when it can be expected to
 * hold, or when the display hides how much time is left. A step up that turns
 * out slow goes back and waits longer; relief at level 2 or lower that does not
 * speed up the frames is given back.
 *
 * Applies temporary relief overrides (DPR scale, particle budget, point light
 * cap, RT_GI, extra shadow cadence, ambient traffic) with hysteresis so quality
 * never flickers and persisted user settings are never mutated.
 */

export const PRESSURE_STATES = Object.freeze(['nominal', 'fair', 'serious', 'critical'] as const);
export type PressureState = (typeof PRESSURE_STATES)[number];
export type ReliefLevel = 0 | 1 | 2 | 3 | 4;
type FrameSource = 'long-animation-frame' | 'frame-time';
export type ReliefSource = 'none' | 'disabled' | 'pressure-observer' | FrameSource;

export interface PerfReliefSpec {
  readonly level: ReliefLevel;
  readonly dprCap: number | null;
  readonly maxParticles: number;
  readonly dprScale: number;
  readonly particleScale: number;
  readonly maxPointLights: number;
  readonly allowRtGi: boolean;
  readonly allowExtraShadows: boolean;
  readonly shadowCadence: number;
  readonly ambientTrafficScale: number;
  readonly signageIntervalMs: number;
  readonly maxEnvLights: number;
  readonly enableWetCurbSsr: boolean;
  readonly label: string;
}

export type PerfRelief = PerfReliefSpec;

export interface PerfReliefState extends PerfReliefSpec {
  enabled: boolean;
  pressureState: PressureState;
  source: ReliefSource;
  avgFrameMs: number;
  tooltip: string;
}

export interface PressureObserverInstanceLike {
  observe: (source: string, options?: { sampleInterval?: number }) => Promise<void> | void;
  disconnect: () => void;
}

export type PressureObserverConstructorLike = new (
  callback: (records: Array<{ state: string; source?: string; time?: number }>) => void
) => PressureObserverInstanceLike;

export interface PerformanceObserverInstanceLike {
  observe: (options: { type: string; buffered?: boolean }) => void;
  disconnect: () => void;
}

export interface PerformanceObserverConstructorLike {
  new (callback: (list: { getEntries?: () => Array<{ duration?: number }> }) => void): PerformanceObserverInstanceLike;
  supportedEntryTypes?: readonly string[];
}

export interface PerfGovernorOptions {
  enabled?: boolean;
  sampleInterval?: number;
  seriousEscalateMs?: number;
  criticalEscalateMs?: number;
  cooldownMs?: number;
  l1FrameMs?: number;
  l2FrameMs?: number;
  l3FrameMs?: number;
  l4FrameMs?: number;
  calmFrameMs?: number;
  emaAlpha?: number;
  maxDtSampleMs?: number;
  ignoreDtAboveMs?: number;
  now?: () => number;
  PressureObserverCtor?: PressureObserverConstructorLike | null;
  PerformanceObserverCtor?: PerformanceObserverConstructorLike | null;
  autoStart?: boolean;
}

export const DEFAULT_MAX_POINT_LIGHTS = 24;

export const PERF_RELIEF_LEVELS: Readonly<Record<ReliefLevel, PerfReliefSpec>> = Object.freeze({
  0: Object.freeze({
    level: 0 as const,
    dprCap: null,
    maxParticles: 900,
    dprScale: 1.0,
    particleScale: 1.0,
    maxPointLights: DEFAULT_MAX_POINT_LIGHTS,
    allowRtGi: true,
    allowExtraShadows: true,
    shadowCadence: 1,
    ambientTrafficScale: 1.0,
    signageIntervalMs: 110,
    maxEnvLights: 14,
    enableWetCurbSsr: true,
    label: '',
  }),
  1: Object.freeze({
    level: 1 as const,
    dprCap: 1.25,
    maxParticles: 500,
    dprScale: 0.85,
    particleScale: 0.6,
    maxPointLights: 18,
    allowRtGi: true,
    allowExtraShadows: false,
    shadowCadence: 2,
    ambientTrafficScale: 0.5,
    signageIntervalMs: 180,
    maxEnvLights: 10,
    enableWetCurbSsr: true,
    label: 'AUTO-TUNE · L1',
  }),
  2: Object.freeze({
    level: 2 as const,
    dprCap: 1.0,
    maxParticles: 250,
    dprScale: 0.7,
    particleScale: 0.35,
    maxPointLights: 12,
    allowRtGi: false,
    allowExtraShadows: false,
    shadowCadence: 2,
    ambientTrafficScale: 0.2,
    signageIntervalMs: 320,
    maxEnvLights: 6,
    enableWetCurbSsr: false,
    label: 'THERMAL RELIEF · L2',
  }),
  3: Object.freeze({
    level: 3 as const,
    dprCap: 0.9,
    maxParticles: 160,
    dprScale: 0.6,
    particleScale: 0.22,
    maxPointLights: 8,
    allowRtGi: false,
    allowExtraShadows: false,
    shadowCadence: 3,
    ambientTrafficScale: 0.1,
    signageIntervalMs: 500,
    maxEnvLights: 4,
    enableWetCurbSsr: false,
    label: 'THERMAL RELIEF · L3',
  }),
  4: Object.freeze({
    level: 4 as const,
    dprCap: 0.75,
    maxParticles: 100,
    dprScale: 0.5,
    particleScale: 0.12,
    maxPointLights: 6,
    allowRtGi: false,
    allowExtraShadows: false,
    shadowCadence: 4,
    ambientTrafficScale: 0.0,
    signageIntervalMs: 800,
    maxEnvLights: 2,
    enableWetCurbSsr: false,
    label: 'THERMAL RELIEF · L4',
  }),
});

const DEFAULT_OPTIONS = {
  enabled: true,
  sampleInterval: 1000,
  seriousEscalateMs: 4000,
  criticalEscalateMs: 3000,
  cooldownMs: 9000,
  l1FrameMs: 23.8, // < ~42 FPS
  l2FrameMs: 35.7, // < ~28 FPS
  l3FrameMs: 55.0, // < ~18 FPS
  l4FrameMs: 75.0, // < ~13 FPS
  calmFrameMs: 20.0, // >= 50 FPS
  emaAlpha: 0.15,
  maxDtSampleMs: 250,
  ignoreDtAboveMs: 1000,
};

// Frame pace is the plain average over this much drawing time. Unlike the EMA it
// does not jump about when a display alternates between one and two refreshes.
const PACE_WINDOW_MS = 1000;
// Every frame took about the same time, give or take a rounded clock: the display sets the pace.
const EVEN_PACE = 0.95;
// A pace change under 10% is noise: a step has to beat it to count as a gain or a loss.
const PACE_MARGIN = 1.1;
// Two levels or more cost much sharpness, so they have to gain more than chance can.
const BIG_STEP_MARGIN = 1.25;
// Two paces, because resizing the render targets stalls the first frames at a new level.
const PACES_TO_JUDGE = 2;
// A raised level that turns slow within this time never really held.
const TRIAL_MS = 30_000;
const RETRY_FACTOR = 3;
const MAX_RETRY_MS = 600_000;
const CHECK_COST_MS = 60_000;
// Frames that stay slow at a reduced level may have another cause by now: see whether the level is still needed.
const RECHECK_MS = 30_000;
// One level up never costs more than this; a bigger difference comes from the scene.
const MAX_LEVEL_COST = 1.7;
const MOST_GAIN = 3;
// The game draws at most this many pixels per CSS pixel each way, so there a level can cut the most.
const MAX_DPR = 2;
// Level 3 is enough for frames up to this many times the level 4 limit.
const L3_REACH = 4 / 3;
const QUICK_RETURN_MS = 2000;
// A frame this many times longer than the usual one is a stall. One or two in a pace say nothing about drawing.
const STALL_FACTOR = 3;
const MAX_STALLS = 2;
const MIN_FRAMES_BESIDE_STALLS = 3;
// A pace this much worse than the one relief could not improve is a new problem.
const MUCH_WORSE = 1.5;

// Allow for delayed callbacks. Long Animation Frames only report stalls, so a
// longer silence between them can also mean the intervening frames were fast.
const FRAME_GRACE_MS = 500;

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isValidPressureState(state: unknown): state is PressureState {
  return state === 'nominal' || state === 'fair' || state === 'serious' || state === 'critical';
}

function formatTooltip(
  level: ReliefLevel,
  enabled: boolean,
  pressureState: PressureState,
  source: ReliefSource,
  avgFrameMs: number
): string {
  if (!enabled) {
    return 'Automatic performance governor is disabled.';
  }
  const spec = PERF_RELIEF_LEVELS[level] || PERF_RELIEF_LEVELS[0];
  const fpsNote = avgFrameMs > 0 ? ` (~${Math.round(1000 / avgFrameMs)} FPS)` : '';
  const signalNote =
    source === 'pressure-observer'
      ? `CPU pressure: ${pressureState}`
      : source === 'long-animation-frame'
        ? `frame stalls detected${fpsNote}`
        : `frame pacing${fpsNote}`;

  if (level === 0) {
    return `System load nominal (${pressureState}) — full graphics settings active.`;
  }
  if (level === 1) {
    return (
      `High system load detected (${signalNote}) — temporarily scaled render resolution (${Math.round(spec.dprScale * 100)}%), ` +
      `particles (${Math.round(spec.particleScale * 100)}%), and extra shadows and traffic to keep FPS smooth. ` +
      'Restores automatically when load drops.'
    );
  }
  return (
    `Critical system load detected (${signalNote}) — temporarily scaled back render resolution (${Math.round(spec.dprScale * 100)}%), ` +
    `particles (${Math.round(spec.particleScale * 100)}%), dynamic lights, ` +
    'ambient traffic, and Neon RT GI to keep FPS smooth. Restores automatically when load drops.'
  );
}

export class PerfGovernor {
  private _now: () => number;
  private _sampleInterval: number;
  private _seriousEscalateMs: number;
  private _criticalEscalateMs: number;
  private _cooldownMs: number;
  private _l1FrameMs: number;
  private _l2FrameMs: number;
  private _l3FrameMs: number;
  private _l4FrameMs: number;
  private _calmFrameMs: number;
  private _emaAlpha: number;
  private _maxDtSampleMs: number;
  private _ignoreDtAboveMs: number;
  private _PressureObserverCtor: PressureObserverConstructorLike | null;
  private _PerformanceObserverCtor: PerformanceObserverConstructorLike | null;
  private _enabled: boolean;
  private _destroyed: boolean;
  private _held = false;
  private _level!: ReliefLevel;
  private _pressureState!: PressureState;
  private _hasPressureSample!: boolean;
  private _emaFrameMs!: number;
  private _hasFrameSample!: boolean;
  private _lastFrameSampleMs!: number;
  private _frameSource!: FrameSource;
  private _activeReliefSource!: ReliefSource;
  private _l1SinceMs!: number | null;
  private _l2SinceMs!: number | null;
  private _l3SinceMs!: number | null;
  private _l4SinceMs!: number | null;
  private _calmSinceMs!: number | null;
  private _paceMs!: number;
  private _paceSumMs!: number;
  private _paceFramesMs!: number[];
  /** The better of the last two paces, so that one stalled frame does not decide a comparison. */
  private _steadyPaceMs!: number;
  private _paceEvenness!: number;
  /** Frames that came with the same time stamp as the one before, in browsers that round it. */
  private _sameTimeFrames = 0;
  private _previousDtMs = Infinity;
  /** The shortest pair of frames so far: the display is at least this fast. */
  private _quickestMs = Infinity;
  /** An even pace that relief could not improve, such as 33 ms at 30 Hz. Kept until quicker frames come. */
  private _displayLimitMs = 0;
  private _pacesAtLevel!: number;
  private _slowPaces!: number;
  /** The last step up, until it has held: where it came from and the pace there. */
  private _raised!: { from: ReliefLevel; paceMs: number; atMs: number } | null;
  /** The last step down, until it is known to help: where it came from and the pace there. */
  private _lowered!: { from: ReliefLevel; paceMs: number } | null;
  /** Least relief that failed after a step up, or null. */
  private _failedLevel!: ReliefLevel | null;
  /** How much longer a frame takes at this level than at the next one, once measured. */
  private _levelCost!: Partial<Record<ReliefLevel, number>>;
  private _raiseWaitMs!: number;
  private _raiseAfterMs!: number;
  /** The pace that led to the last relief. */
  private _reliefPaceMs!: number;
  /** The slow frames ended by themselves: full quality is tried soon, in one step. */
  private _quickReturn!: boolean;
  /** A pace that relief did not improve: a display or CPU limit, not a GPU one. 0 when unknown. */
  private _limitPaceMs!: number;
  private _reliefWaitMs!: number;
  private _reliefAfterMs!: number;
  /** The pace that the last relief could not improve. Unlike the limit it stays when the frames get quicker. */
  private _unhelpedPaceMs!: number;
  private _levelSinceMs!: number | null;
  private _pressureObserver: PressureObserverInstanceLike | null;
  private _loafObserver: PerformanceObserverInstanceLike | null;
  private _listeners: Set<(state: PerfReliefState) => void>;

  constructor(options: PerfGovernorOptions = {}) {
    this._now = typeof options.now === 'function' ? options.now : defaultNow;
    this._sampleInterval = Math.max(250, Number(options.sampleInterval) || DEFAULT_OPTIONS.sampleInterval);
    this._seriousEscalateMs = Math.max(0, options.seriousEscalateMs ?? DEFAULT_OPTIONS.seriousEscalateMs);
    this._criticalEscalateMs = Math.max(0, options.criticalEscalateMs ?? DEFAULT_OPTIONS.criticalEscalateMs);
    this._cooldownMs = Math.max(0, options.cooldownMs ?? DEFAULT_OPTIONS.cooldownMs);
    this._l1FrameMs = options.l1FrameMs ?? DEFAULT_OPTIONS.l1FrameMs;
    this._l2FrameMs = options.l2FrameMs ?? DEFAULT_OPTIONS.l2FrameMs;
    this._l3FrameMs = options.l3FrameMs ?? DEFAULT_OPTIONS.l3FrameMs;
    this._l4FrameMs = options.l4FrameMs ?? DEFAULT_OPTIONS.l4FrameMs;
    this._calmFrameMs = options.calmFrameMs ?? DEFAULT_OPTIONS.calmFrameMs;
    this._emaAlpha = options.emaAlpha ?? DEFAULT_OPTIONS.emaAlpha;
    this._maxDtSampleMs = options.maxDtSampleMs ?? DEFAULT_OPTIONS.maxDtSampleMs;
    this._ignoreDtAboveMs = options.ignoreDtAboveMs ?? DEFAULT_OPTIONS.ignoreDtAboveMs;

    this._PressureObserverCtor =
      options.PressureObserverCtor !== undefined
        ? options.PressureObserverCtor
        : typeof globalThis !== 'undefined' && typeof globalThis.PressureObserver === 'function'
          ? (globalThis.PressureObserver as unknown as PressureObserverConstructorLike)
          : null;

    this._PerformanceObserverCtor =
      options.PerformanceObserverCtor !== undefined
        ? options.PerformanceObserverCtor
        : typeof globalThis !== 'undefined' && typeof globalThis.PerformanceObserver === 'function'
          ? (globalThis.PerformanceObserver as unknown as PerformanceObserverConstructorLike)
          : null;

    this._enabled = options.enabled !== undefined ? Boolean(options.enabled) : DEFAULT_OPTIONS.enabled;
    this._destroyed = false;

    this._resetState();

    this._pressureObserver = null;
    this._loafObserver = null;
    this._listeners = new Set();

    if (this._enabled && options.autoStart !== false) {
      this._startObservers();
    }
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  /**
   * Enable or disable automatic performance relief.
   * Turning off immediately restores Level 0 without touching saved user settings.
   */
  setEnabled(enabled: boolean): void {
    if (this._destroyed) return;
    const next = Boolean(enabled);
    if (next === this._enabled) return;

    const prevSnapshot = this._snapshotKey();
    this._enabled = next;

    if (!next) {
      this._stopObservers();
      this._resetState();
    } else {
      this._startObservers();
    }

    if (this._snapshotKey() !== prevSnapshot) {
      this._emitChange();
    }
  }

  /**
   * Hold the current level while the picture stands still. Frames that are not drawn say nothing
   * about how fast drawing is, so they must neither raise the relief nor count as recovery.
   */
  setHeld(held: boolean): void {
    if (this._destroyed || held === this._held) return;
    this._held = held;
    this._startOver();
    // The time on hold does not count towards the trial of a raised level.
    if (!held && this._raised) this._raised.atMs = this._now();
  }

  /**
   * Forget which levels worked. Call when the cost of a frame changes for a known reason: a new
   * match, a resize or a graphics setting. The frames so far no longer count either, so the stalls of
   * a load or of dragging the window edge do not add up. The current level stays until new frames
   * say otherwise.
   */
  forgetTrials(): void {
    this._raised = null;
    this._lowered = null;
    this._failedLevel = null;
    this._levelCost = {};
    this._raiseWaitMs = this._cooldownMs;
    this._raiseAfterMs = -Infinity;
    this._limitPaceMs = 0;
    this._reliefWaitMs = this._cooldownMs;
    this._reliefAfterMs = -Infinity;
    this._unhelpedPaceMs = 0;
    this._reliefPaceMs = 0;
    this._quickReturn = false;
    this._startOver();
  }

  /**
   * Record a rendered frame delta in milliseconds for the cross-browser EMA fallback.
   */
  recordFrameMs(dtMs: number, nowMs?: number): void {
    if (this._destroyed || !this._enabled) return;
    const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : this._now();
    this._recordSample(dtMs, now, 'frame-time');
  }

  private _recordSample(dtMs: number, now: number, source: FrameSource): void {
    if (dtMs === 0) this._sameTimeFrames++;
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    this._expireFrames(now, source, dtMs);
    const frames = this._sameTimeFrames + 1;
    this._sameTimeFrames = 0;
    if (dtMs > this._ignoreDtAboveMs) return;

    const clamped = Math.min(dtMs / frames, this._maxDtSampleMs);
    if (source === 'frame-time') {
      const pairMs = Math.max(this._previousDtMs, clamped);
      this._quickestMs = Math.min(this._quickestMs, pairMs);
      if (pairMs * PACE_MARGIN < this._displayLimitMs) this._displayLimitMs = 0;
      this._previousDtMs = clamped;
    }

    if (!this._hasFrameSample) {
      this._emaFrameMs = clamped;
      this._hasFrameSample = true;
    } else {
      this._emaFrameMs = this._emaFrameMs * (1 - this._emaAlpha) + clamped * this._emaAlpha;
    }
    this._lastFrameSampleMs = now;
    this._frameSource = source;
    this._evaluate(now, this._recordPace(dtMs, frames));
  }

  /**
   * Manually push a compute pressure state (used internally by PressureObserver and helpful for diagnostics).
   */
  recordPressureState(state: PressureState, nowMs?: number): void {
    if (this._destroyed || !this._enabled) return;
    if (!isValidPressureState(state)) return;

    const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : this._now();
    const prevKey = this._snapshotKey();
    this._expireFrames(now);
    this._pressureState = state;
    this._hasPressureSample = true;

    // Pressure alone never changes the level: the next frames decide whether it matters.
    if (this._snapshotKey() !== prevKey) this._emitChange();
  }

  /**
   * Return current relief state and overrides (never mutates user settings).
   */
  getReliefState(): PerfReliefState {
    const level: ReliefLevel = this._enabled ? this._level : 0;
    const spec = PERF_RELIEF_LEVELS[level] || PERF_RELIEF_LEVELS[0];
    const pressureState = this._enabled ? this._pressureState : 'nominal';
    const source: ReliefSource = !this._enabled
      ? 'disabled'
      : level > 0
        ? this._activeReliefSource
        : this._hasPressureSample
          ? 'pressure-observer'
          : this._hasFrameSample
            ? 'frame-time'
            : 'none';

    return {
      level: spec.level,
      enabled: this._enabled,
      pressureState,
      source,
      dprCap: spec.dprCap,
      maxParticles: spec.maxParticles,
      dprScale: spec.dprScale,
      particleScale: spec.particleScale,
      maxPointLights: spec.maxPointLights,
      allowRtGi: spec.allowRtGi,
      allowExtraShadows: spec.allowExtraShadows,
      shadowCadence: spec.shadowCadence,
      ambientTrafficScale: spec.ambientTrafficScale,
      signageIntervalMs: spec.signageIntervalMs,
      maxEnvLights: spec.maxEnvLights,
      enableWetCurbSsr: spec.enableWetCurbSsr,
      avgFrameMs: this._hasFrameSample ? Math.round(this._emaFrameMs * 10) / 10 : 0,
      label: spec.label,
      tooltip: formatTooltip(spec.level, this._enabled, pressureState, source, this._emaFrameMs),
    };
  }

  /**
   * Subscribe to relief state changes (level, enabled, or pressureState transitions).
   * Returns an unsubscribe function.
   */
  onChange(cb: (state: PerfReliefState) => void): () => void {
    if (typeof cb !== 'function') {
      return () => {};
    }
    this._listeners.add(cb);
    return () => {
      this._listeners.delete(cb);
    };
  }

  /**
   * Clean up observers, pending timers, and listeners.
   */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._stopObservers();
    this._listeners.clear();
  }

  private _resetState(): void {
    this._level = 0;
    this._pressureState = 'nominal';
    this._hasPressureSample = false;
    this._frameSource = 'frame-time';
    this._activeReliefSource = 'none';
    this.forgetTrials();
  }

  private _snapshotKey(): string {
    return `${this._enabled ? 1 : 0}:${this._level}:${this._pressureState}`;
  }

  private _emitChange(): void {
    const state = this.getReliefState();
    for (const cb of [...this._listeners]) {
      try {
        cb(state);
      } catch (_err) {
        // Isolate listener failures so governor state machine never breaks.
      }
    }
  }

  private _startObservers(): void {
    if (this._destroyed) return;
    this._startPressureObserver();
    this._startLoafObserver();
  }

  private _stopObservers(): void {
    if (this._pressureObserver) {
      try {
        this._pressureObserver.disconnect();
      } catch (_err) {
        // Ignore disconnect errors.
      }
      this._pressureObserver = null;
    }
    if (this._loafObserver) {
      try {
        this._loafObserver.disconnect();
      } catch (_err) {
        // Ignore disconnect errors.
      }
      this._loafObserver = null;
    }
  }

  private _startPressureObserver(): void {
    if (this._pressureObserver || !this._PressureObserverCtor) return;
    try {
      const observer = new this._PressureObserverCtor((records) => {
        if (this._destroyed || !this._enabled) return;
        if (!Array.isArray(records) || records.length === 0) return;
        const latest = records[records.length - 1];
        if (latest && isValidPressureState(latest.state)) {
          this.recordPressureState(latest.state, this._now());
        }
      });
      this._pressureObserver = observer;

      const maybePromise = observer.observe('cpu', { sampleInterval: this._sampleInterval });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.catch(() => {
          this._teardownFailedPressureObserver(observer);
        });
      }
    } catch (_err) {
      this._teardownFailedPressureObserver(this._pressureObserver);
    }
  }

  private _teardownFailedPressureObserver(observer: PressureObserverInstanceLike | null): void {
    if (observer) {
      try {
        observer.disconnect();
      } catch (_err) {
        // Ignore.
      }
    }
    if (this._pressureObserver === observer) {
      this._pressureObserver = null;
    }
  }

  private _startLoafObserver(): void {
    if (this._loafObserver || !this._PerformanceObserverCtor) return;
    const supported = this._PerformanceObserverCtor.supportedEntryTypes;
    if (!Array.isArray(supported) || !supported.includes('long-animation-frame')) {
      return;
    }
    try {
      const observer = new this._PerformanceObserverCtor((list) => {
        if (this._destroyed || !this._enabled) return;
        const entries = typeof list?.getEntries === 'function' ? list.getEntries() : [];
        if (!entries.length) return;
        const now = this._now();
        // Only act as a fallback signal when RAF recordFrameMs() is not actively feeding samples.
        if (this._frameSource === 'frame-time' && now - this._lastFrameSampleMs < this._ignoreDtAboveMs) {
          return;
        }
        for (const entry of entries) {
          this._recordSample(Number(entry?.duration), now, 'long-animation-frame');
        }
      });
      observer.observe({ type: 'long-animation-frame', buffered: false });
      this._loafObserver = observer;
    } catch (_err) {
      this._loafObserver = null;
    }
  }

  private _expireFrames(now: number, source = this._frameSource, duration = 0): void {
    if (!this._hasFrameSample) return;
    const maxGap = FRAME_GRACE_MS + (source === 'frame-time' ? this._ignoreDtAboveMs : duration);
    if (source === this._frameSource && now - this._lastFrameSampleMs <= maxGap) {
      if (duration <= this._ignoreDtAboveMs) return;
      // At roughly 1 FPS, alternating just above and below the suspension
      // cutoff must not keep resetting an already critical run. The outlier
      // itself is still excluded from the average and cannot raise relief.
      if (
        source === 'frame-time' &&
        duration <= maxGap &&
        this._emaFrameMs >= this._l4FrameMs &&
        (typeof document === 'undefined' || !document.hidden)
      ) {
        this._lastFrameSampleMs = now;
        return;
      }
    }
    // A loading frame, a suspended tab or a switch back to RAF starts a new
    // series: the gap counts as neither slow nor calm.
    this._startOver();
  }

  /** Forget the frames so far, but not the level or what was learned about it. */
  private _startOver(): void {
    this._hasFrameSample = false;
    this._emaFrameMs = 0;
    this._lastFrameSampleMs = -Infinity;
    this._calmSinceMs = null;
    this._levelSinceMs = null;
    this._clearEscalationsAbove(0);
    this._restartPace();
  }

  private _restartPace(): void {
    this._paceMs = 0;
    this._steadyPaceMs = 0;
    this._paceSumMs = 0;
    this._paceFramesMs = [];
    this._paceEvenness = 1;
    this._pacesAtLevel = 0;
    this._slowPaces = 0;
  }

  /** Returns true when this frame completed a pace. */
  private _recordPace(dtMs: number, frames: number): boolean {
    this._paceSumMs += dtMs;
    for (let i = 0; i < frames; i++) this._paceFramesMs.push(dtMs / frames);
    if (this._paceSumMs < PACE_WINDOW_MS) return false;
    const usual = this._withoutStalls(this._paceFramesMs.sort((a, b) => a - b));
    const previousPaceMs = this._paceMs || Infinity;
    this._paceMs = usual.reduce((sum, ms) => sum + ms, 0) / usual.length;
    this._steadyPaceMs = Math.min(previousPaceMs, this._paceMs);
    this._paceEvenness = usual[0] / this._paceMs;
    this._paceSumMs = 0;
    this._paceFramesMs = [];
    this._pacesAtLevel++;
    this._slowPaces = this._paceMs > this._slowMs(this._level) ? this._slowPaces + 1 : 0;
    return true;
  }

  private _withoutStalls(sortedMs: number[]): number[] {
    const longestMs = sortedMs[(sortedMs.length - 1) >> 1] * STALL_FACTOR;
    const usual = sortedMs.filter((ms) => ms <= longestMs);
    const stalls = sortedMs.length - usual.length;
    return stalls <= MAX_STALLS && usual.length >= MIN_FRAMES_BESIDE_STALLS ? usual : sortedMs;
  }

  /** The pace that is too slow for a level. The low levels are a last resort, so they hold on longer. */
  private _slowMs(level: ReliefLevel): number {
    return level >= 2 ? this._l2FrameMs : this._l1FrameMs;
  }

  /** Relief was tried at this pace and did not make it better. */
  private _isAtLimit(): boolean {
    return this._paceMs > 0 && this._paceMs <= Math.max(this._limitPaceMs, this._displayLimitMs) * PACE_MARGIN;
  }

  /** Relief did not help a moment ago, and the frames are not much worse now. */
  private _isTooSoon(now: number): boolean {
    return now < this._reliefAfterMs && this._paceMs < this._unhelpedPaceMs * MUCH_WORSE;
  }

  private _learnCost(level: ReliefLevel, paceMs: number, lowerPaceMs: number): void {
    this._levelCost[level] = Math.min(MAX_LEVEL_COST, Math.max(1, paceMs / lowerPaceMs));
  }

  /** Whether to try the level above after a calm time. */
  private _mayRaise(next: ReliefLevel, now: number, calmMs: number): boolean {
    const cost = this._levelCost[next];
    if (cost !== undefined && this._paceMs > 0) {
      if (cost < PACE_MARGIN || this._paceMs * cost * PACE_MARGIN <= this._slowMs(next)) return true;
      // The frames show what drawing costs, so the outcome is known. The scene may have changed while the
      // cost was measured, so check it once after a minute, and now and then after that.
      if (this._paceMs > this._quickestMs * PACE_MARGIN) {
        return calmMs >= (this._failedLevel === next ? MAX_RETRY_MS : CHECK_COST_MS);
      }
    }
    return this._failedLevel === null || next > this._failedLevel || now >= this._raiseAfterMs;
  }

  private _setLevel(level: ReliefLevel): void {
    this._level = level;
    if (level === 0) {
      this._activeReliefSource = 'none';
      this._reliefPaceMs = 0;
    }
    this._calmSinceMs = null;
    this._levelSinceMs = null;
    this._restartPace();
  }

  private _longerWait(waitMs: number): number {
    return Math.min(waitMs * RETRY_FACTOR, Math.max(MAX_RETRY_MS, this._cooldownMs));
  }

  private _rememberFailedRaise(now: number): void {
    if (!this._raised) return;
    this._raiseWaitMs = this._longerWait(this._raiseWaitMs);
    this._raiseAfterMs = now + this._raiseWaitMs;
    this._failedLevel = this._level;
    this._raised = null;
  }

  /** Check the last step against the pace before it. Returns true when the level changed. */
  private _judgeLastStep(now: number): boolean {
    const slow = this._slowPaces >= PACES_TO_JUDGE;
    if (this._paceMs < this._limitPaceMs / PACE_MARGIN) this._limitPaceMs = 0;
    // Drawing time falls with the number of pixels at best. Frames that got even quicker were slow for
    // another reason that has ended, such as shader builds.
    const { dprCap, dprScale } = PERF_RELIEF_LEVELS[this._level];
    const sharpness = Math.min(dprScale, (dprCap ?? MAX_DPR) / MAX_DPR);
    const mostGain = Math.max(MOST_GAIN, PACE_MARGIN / sharpness ** 2);
    if (this._paceMs * mostGain <= this._reliefPaceMs) {
      this._quickReturn = true;
      this._reliefPaceMs = 0;
    }
    const raised = this._raised;
    if (raised) {
      if (now - raised.atMs >= Math.max(TRIAL_MS, this._raiseWaitMs)) {
        this._raised = null;
        this._failedLevel = null;
        this._raiseWaitMs = this._cooldownMs;
      } else if (slow && this._steadyPaceMs > raised.paceMs * PACE_MARGIN) {
        if (raised.from === this._level + 1) this._learnCost(this._level, this._steadyPaceMs, raised.paceMs);
        this._rememberFailedRaise(now);
        // An alarm keeps running: the level below may not be enough either.
        this._setLevel(raised.from);
        this._activeReliefSource = this._frameSource;
        return true;
      } else if (slow) {
        this._limitPaceMs = Math.max(this._limitPaceMs, this._steadyPaceMs);
      }
      return false;
    }

    const lowered = this._lowered;
    if (!lowered || this._pacesAtLevel < PACES_TO_JUDGE) return false;
    const margin = this._level - lowered.from > 1 ? BIG_STEP_MARGIN : PACE_MARGIN;
    if (this._steadyPaceMs * margin < lowered.paceMs) {
      // It helped. Level 1 may still be too slow; the next step is then judged against this pace.
      if (lowered.from === this._level - 1 && !this._quickReturn) {
        this._learnCost(lowered.from, lowered.paceMs, this._steadyPaceMs);
      }
      this._lowered = null;
    } else if (this._level >= 2) {
      this._lowered = null;
      this._limitPaceMs = this._unhelpedPaceMs = Math.max(this._paceMs, lowered.paceMs);
      if (this._paceEvenness >= EVEN_PACE) this._displayLimitMs = this._paceMs;
      this._reliefWaitMs = this._longerWait(this._reliefWaitMs);
      this._reliefAfterMs = now + this._reliefWaitMs;
      this._clearEscalationsAbove(0);
      this._setLevel(lowered.from);
      return true;
    }
    return false;
  }

  private _clearEscalationsAbove(level: ReliefLevel): void {
    if (level < 4) this._l4SinceMs = null;
    if (level < 3) this._l3SinceMs = null;
    if (level < 2) this._l2SinceMs = null;
    if (level < 1) this._l1SinceMs = null;
  }

  private _frameDemand(frameMs: number): ReliefLevel | null {
    if (frameMs >= this._l4FrameMs) return 4;
    if (frameMs >= this._l3FrameMs) return 3;
    if (frameMs >= this._l2FrameMs) return 2;
    if (frameMs >= this._l1FrameMs) return 1;
    if (frameMs <= this._calmFrameMs) return 0;
    return null; // Deadband between calmFrameMs and l1FrameMs
  }

  private _evaluate(now: number, newPace: boolean): void {
    if (this._held) return;
    const prevKey = this._snapshotKey();
    if (!newPace || !this._judgeLastStep(now)) this._followDemand(now);
    if (this._snapshotKey() !== prevKey) this._emitChange();
  }

  private _followDemand(now: number): void {
    const slow = this._paceMs > this._l1FrameMs;
    const frameDemand = this._frameDemand(this._emaFrameMs);
    const effectiveFrameDemand = frameDemand === null ? Math.min(this._level, 1) : frameDemand;
    // Slow at level 0 or 1: go one further, as far as level 2. Levels 3 and 4 are for emergencies.
    const stepDemand = slow ? Math.min(2, this._level + 1) : 0;
    let desiredLevel = Math.max(effectiveFrameDemand, stepDemand) as ReliefLevel;
    if (desiredLevel > this._level && (this._isTooSoon(now) || this._isAtLimit())) {
      desiredLevel = this._level;
    }

    this._clearEscalationsAbove(desiredLevel);
    if (desiredLevel > this._level) {
      if (slow) this._calmSinceMs = null;
      if (desiredLevel >= 1 && this._l1SinceMs === null) this._l1SinceMs = now;
      if (desiredLevel >= 2 && this._l2SinceMs === null) this._l2SinceMs = now;
      if (desiredLevel >= 3 && this._l3SinceMs === null) this._l3SinceMs = now;
      if (desiredLevel >= 4 && this._l4SinceMs === null) this._l4SinceMs = now;

      // The last step comes first: does it help at all?
      if (this._level >= 2 && this._lowered) return;
      const alarmMs = this._criticalEscalateMs;
      let nextLevel = 0;
      if (this._l4SinceMs !== null && now - this._l4SinceMs >= alarmMs) nextLevel = 4;
      else if (this._l3SinceMs !== null && now - this._l3SinceMs >= alarmMs) nextLevel = 3;
      else if (this._l2SinceMs !== null && now - this._l2SinceMs >= alarmMs) nextLevel = 2;
      else if (this._level === 0 && this._l1SinceMs !== null && now - this._l1SinceMs >= this._seriousEscalateMs) {
        nextLevel = 1;
      }
      // The alarms start one after the other while the average climbs, and uneven frames set them back.
      // Once the first one is due, the pace shows how much is needed.
      if (nextLevel > 0) {
        const pace = this._steadyPaceMs;
        if (pace >= this._l4FrameMs) nextLevel = Math.max(nextLevel, pace < this._l4FrameMs * L3_REACH ? 3 : 4);
        else if (pace >= this._l2FrameMs) nextLevel = Math.max(nextLevel, 2);
      }
      // Stalls raise alarms too, so the usual pace has the last word.
      nextLevel = Math.min(nextLevel, Math.max(this._frameDemand(this._steadyPaceMs) ?? 0, stepDemand));
      if (nextLevel > this._level) {
        this._lowered ??= { from: this._level, paceMs: this._steadyPaceMs };
        this._rememberFailedRaise(now);
        this._reliefPaceMs = Math.max(this._reliefPaceMs, this._steadyPaceMs);
        this._quickReturn = false;
        this._setLevel(nextLevel as ReliefLevel);
        this._activeReliefSource = this._frameSource;
      }
      return;
    }

    // Step up one level at a time after a sustained calm cooldown.
    const calmBelowMs = [0, this._l1FrameMs, this._l2FrameMs, this._l3FrameMs, this._l4FrameMs][this._level];
    const calm = this._paceMs > 0 && (this._paceMs <= calmBelowMs || this._isAtLimit());
    if (this._level === 0) {
      this._calmSinceMs = null;
      return;
    }
    this._levelSinceMs ??= now;
    if (!calm) this._calmSinceMs = null;
    else this._calmSinceMs ??= now;
    const waitedMs = now - (this._calmSinceMs ?? this._levelSinceMs);
    const neededMs = !calm ? RECHECK_MS : Math.min(this._cooldownMs, this._quickReturn ? QUICK_RETURN_MS : Infinity);
    if (waitedMs < neededMs || this._paceMs === 0) return;
    const next = (this._quickReturn ? 0 : this._level - 1) as ReliefLevel;
    if (!this._quickReturn && !this._mayRaise(next, now, waitedMs)) return;
    this._quickReturn = false;
    this._raised = { from: this._level, paceMs: this._steadyPaceMs || this._emaFrameMs, atMs: now };
    this._lowered = null;
    this._clearEscalationsAbove(0);
    this._setLevel(next);
  }
}
