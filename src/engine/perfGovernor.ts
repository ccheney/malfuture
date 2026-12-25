/**
 * Automatic Thermal & Performance Governor (Issue #11).
 *
 * Monitors CPU compute pressure via `PressureObserver` (`cpu`) with a rolling
 * frame-time EMA + Long Animation Frame fallback for browsers without Compute
 * Pressure support or when GPU/main-thread FPS drops chronically.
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

function pressureToDemand(state: PressureState): ReliefLevel {
  if (state === 'critical') return 2;
  if (state === 'serious') return 1;
  return 0;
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
  private _timerId: ReturnType<typeof setTimeout> | null;
  private _timerTargetMs: number | null;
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

    this._timerId = null;
    this._timerTargetMs = null;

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
      this._clearTimer();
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
    this._forgetFrames();
    this._calmSinceMs = null;
    this._clearEscalationsAbove(0);
    this._clearTimer();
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
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    this._expireFrames(now, source, dtMs);
    if (dtMs > this._ignoreDtAboveMs) return;

    const clamped = Math.min(dtMs, this._maxDtSampleMs);

    if (!this._hasFrameSample) {
      this._emaFrameMs = clamped;
      this._hasFrameSample = true;
    } else {
      this._emaFrameMs = this._emaFrameMs * (1 - this._emaAlpha) + clamped * this._emaAlpha;
    }
    this._lastFrameSampleMs = now;
    this._frameSource = source;
    this._evaluate(now, true);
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

    const emittedDuringEval = this._evaluate(now);
    if (!emittedDuringEval && this._snapshotKey() !== prevKey) {
      this._emitChange();
    }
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
    this._clearTimer();
    this._listeners.clear();
  }

  private _resetState(): void {
    this._level = 0;
    this._pressureState = 'nominal';
    this._hasPressureSample = false;
    this._emaFrameMs = 0;
    this._hasFrameSample = false;
    this._lastFrameSampleMs = -Infinity;
    this._frameSource = 'frame-time';
    this._activeReliefSource = 'none';
    this._l1SinceMs = null;
    this._l2SinceMs = null;
    this._l3SinceMs = null;
    this._l4SinceMs = null;
    this._calmSinceMs = null;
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
    // series. CPU pressure persists independently until its observer changes it.
    this._forgetFrames();
    this._clearEscalationsAbove(pressureToDemand(this._pressureState));
  }

  private _forgetFrames(): void {
    this._hasFrameSample = false;
    this._emaFrameMs = 0;
    this._lastFrameSampleMs = -Infinity;
  }

  private _clearEscalationsAbove(level: ReliefLevel): void {
    if (level < 4) this._l4SinceMs = null;
    if (level < 3) this._l3SinceMs = null;
    if (level < 2) this._l2SinceMs = null;
    if (level < 1) this._l1SinceMs = null;
  }

  private _computeFrameDemand(): ReliefLevel | null {
    if (!this._hasFrameSample) return 0;
    if (this._emaFrameMs >= this._l4FrameMs) return 4;
    if (this._emaFrameMs >= this._l3FrameMs) return 3;
    if (this._emaFrameMs >= this._l2FrameMs) return 2;
    if (this._emaFrameMs >= this._l1FrameMs) return 1;
    if (this._emaFrameMs <= this._calmFrameMs) return 0;
    return null; // Deadband between calmFrameMs and l1FrameMs
  }

  private _evaluate(now: number, newFrame = false): boolean {
    if (this._destroyed || !this._enabled || this._held) return false;

    const prevKey = this._snapshotKey();
    const pressureDemand = this._hasPressureSample ? pressureToDemand(this._pressureState) : 0;
    const frameDemand = this._computeFrameDemand();

    const effectiveFrameDemand = frameDemand === null ? Math.min(this._level, 1) : frameDemand;
    const desiredLevel = Math.max(pressureDemand, effectiveFrameDemand) as ReliefLevel;
    const frameAllowsStepDown = this._level >= 2 ? effectiveFrameDemand <= this._level - 1 : frameDemand === 0;
    const pressureAllowsStepDown = pressureDemand <= this._level - 1;

    this._clearEscalationsAbove(desiredLevel);
    if (desiredLevel > this._level) {
      this._calmSinceMs = null;
      if (desiredLevel >= 1 && this._l1SinceMs === null) this._l1SinceMs = now;
      if (desiredLevel >= 2 && this._l2SinceMs === null) this._l2SinceMs = now;
      if (desiredLevel >= 3 && this._l3SinceMs === null) this._l3SinceMs = now;
      if (desiredLevel >= 4 && this._l4SinceMs === null) this._l4SinceMs = now;

      // Only another frame can confirm sustained slow rendering. A timer or
      // pressure callback must never promote an isolated stall to L4.
      const confirmed = newFrame ? desiredLevel : pressureDemand;
      let nextLevel: ReliefLevel = this._level;
      if (confirmed >= 4 && this._l4SinceMs !== null && now - this._l4SinceMs >= this._criticalEscalateMs) {
        nextLevel = 4;
      } else if (confirmed >= 3 && this._l3SinceMs !== null && now - this._l3SinceMs >= this._criticalEscalateMs) {
        nextLevel = 3;
      } else if (confirmed >= 2 && this._l2SinceMs !== null && now - this._l2SinceMs >= this._criticalEscalateMs) {
        nextLevel = 2;
      } else if (
        confirmed >= 1 &&
        this._level === 0 &&
        this._l1SinceMs !== null &&
        now - this._l1SinceMs >= this._seriousEscalateMs
      ) {
        nextLevel = 1;
      }

      if (nextLevel > this._level) {
        this._level = nextLevel;
        this._activeReliefSource = pressureDemand >= nextLevel ? 'pressure-observer' : this._frameSource;
      }
    } else if (desiredLevel === this._level) {
      this._calmSinceMs = null;
    } else {
      // desiredLevel < this._level: step down one level at a time after sustained calm cooldown.
      if (pressureAllowsStepDown && frameAllowsStepDown) {
        if (this._calmSinceMs === null) {
          this._calmSinceMs = now;
        } else if (now - this._calmSinceMs >= this._cooldownMs) {
          this._level = Math.max(0, this._level - 1) as ReliefLevel;
          this._calmSinceMs = this._level > 0 ? now : null;
          if (this._level === 0) {
            this._activeReliefSource = 'none';
          }
        }
      } else {
        this._calmSinceMs = null;
      }
    }

    this._syncTimer(now, pressureDemand);

    if (this._snapshotKey() !== prevKey) {
      this._emitChange();
      return true;
    }
    return false;
  }

  private _syncTimer(now: number, pressureDemand: ReliefLevel): void {
    let nextTarget: number | null = null;

    if (pressureDemand >= 2 && this._l2SinceMs !== null && this._level < 2) {
      nextTarget = this._l2SinceMs + this._criticalEscalateMs;
    }
    if (pressureDemand >= 1 && this._l1SinceMs !== null && this._level < 1) {
      const l1Target = this._l1SinceMs + this._seriousEscalateMs;
      nextTarget = nextTarget === null ? l1Target : Math.min(nextTarget, l1Target);
    }
    if (this._calmSinceMs !== null && this._level > 0) {
      const calmTarget = this._calmSinceMs + this._cooldownMs;
      nextTarget = nextTarget === null ? calmTarget : Math.min(nextTarget, calmTarget);
    }

    if (nextTarget === null) {
      this._clearTimer();
      return;
    }

    if (this._timerId !== null && this._timerTargetMs !== null && Math.abs(this._timerTargetMs - nextTarget) < 25) {
      return;
    }

    this._clearTimer();
    const delayMs = Math.max(10, Math.ceil(nextTarget - now));
    this._timerTargetMs = nextTarget;
    this._timerId = setTimeout(() => {
      this._timerId = null;
      this._timerTargetMs = null;
      if (!this._destroyed && this._enabled) {
        const time = this._now();
        this._expireFrames(time);
        this._evaluate(time);
      }
    }, delayMs);
  }

  private _clearTimer(): void {
    if (this._timerId !== null) {
      clearTimeout(this._timerId);
      this._timerId = null;
    }
    this._timerTargetMs = null;
  }
}
