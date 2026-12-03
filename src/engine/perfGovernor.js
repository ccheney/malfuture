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

export const PRESSURE_STATES = Object.freeze(['nominal', 'fair', 'serious', 'critical']);

export const DEFAULT_MAX_POINT_LIGHTS = 24;

export const PERF_RELIEF_LEVELS = Object.freeze({
  0: Object.freeze({
    level: 0,
    dprScale: 1.0,
    particleScale: 1.0,
    maxPointLights: DEFAULT_MAX_POINT_LIGHTS,
    allowRtGi: true,
    allowExtraShadows: true,
    shadowCadence: 1,
    ambientTrafficScale: 1.0,
    label: '',
  }),
  1: Object.freeze({
    level: 1,
    dprScale: 0.85,
    particleScale: 0.6,
    maxPointLights: DEFAULT_MAX_POINT_LIGHTS,
    allowRtGi: true,
    allowExtraShadows: false,
    shadowCadence: 2,
    ambientTrafficScale: 0.5,
    label: 'AUTO-TUNE · L1',
  }),
  2: Object.freeze({
    level: 2,
    dprScale: 0.7,
    particleScale: 0.35,
    maxPointLights: 10,
    allowRtGi: false,
    allowExtraShadows: false,
    shadowCadence: 2,
    ambientTrafficScale: 0.2,
    label: 'THERMAL RELIEF · L2',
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
  calmFrameMs: 20.0, // >= 50 FPS
  emaAlpha: 0.15,
  maxDtSampleMs: 250,
  ignoreDtAboveMs: 1000,
};

function defaultNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isValidPressureState(state) {
  return state === 'nominal' || state === 'fair' || state === 'serious' || state === 'critical';
}

function pressureToDemand(state) {
  if (state === 'critical') return 2;
  if (state === 'serious') return 1;
  return 0;
}

function formatTooltip(level, enabled, pressureState, source, avgFrameMs) {
  if (!enabled) {
    return 'Automatic performance governor is disabled.';
  }
  const spec = PERF_RELIEF_LEVELS[level] || PERF_RELIEF_LEVELS[0];
  const fpsNote = avgFrameMs > 0 ? ` (~${Math.round(1000 / avgFrameMs)} FPS)` : '';
  const signalNote =
    source === 'pressure-observer'
      ? `CPU pressure: ${pressureState}`
      : source === 'long-animation-frame'
        ? `main-thread stalls detected${fpsNote}`
        : `frame pacing${fpsNote}`;

  if (level === 0) {
    return `System load nominal (${pressureState}) — full graphics settings active.`;
  }
  if (level === 1) {
    return (
      `High system load detected (${signalNote}) — temporarily scaled DPR (${Math.round(spec.dprScale * 100)}%), ` +
      `particles (${Math.round(spec.particleScale * 100)}%), and extra shadow/traffic passes to keep FPS smooth. ` +
      'Restores automatically when load drops.'
    );
  }
  return (
    `Critical system load detected (${signalNote}) — temporarily scaled back DPR (${Math.round(spec.dprScale * 100)}%), ` +
    `particles (${Math.round(spec.particleScale * 100)}%), point lights (max ${spec.maxPointLights}), ` +
    'ambient traffic, and Neon RT GI to keep FPS smooth. Restores automatically when load drops.'
  );
}

export class PerfGovernor {
  /**
   * @param {object} [options]
   * @param {boolean} [options.enabled=true]
   * @param {number} [options.sampleInterval=1000]
   * @param {number} [options.seriousEscalateMs=4000]
   * @param {number} [options.criticalEscalateMs=3000]
   * @param {number} [options.cooldownMs=9000]
   * @param {number} [options.l1FrameMs=23.8]
   * @param {number} [options.l2FrameMs=35.7]
   * @param {number} [options.calmFrameMs=20.0]
   * @param {number} [options.emaAlpha=0.15]
   * @param {number} [options.maxDtSampleMs=250]
   * @param {number} [options.ignoreDtAboveMs=1000]
   * @param {() => number} [options.now]
   * @param {typeof PressureObserver | null} [options.PressureObserverCtor]
   * @param {typeof PerformanceObserver | null} [options.PerformanceObserverCtor]
   * @param {boolean} [options.autoStart=true]
   */
  constructor(options = {}) {
    this._now = typeof options.now === 'function' ? options.now : defaultNow;
    this._sampleInterval = Math.max(250, Number(options.sampleInterval) || DEFAULT_OPTIONS.sampleInterval);
    this._seriousEscalateMs = Math.max(0, options.seriousEscalateMs ?? DEFAULT_OPTIONS.seriousEscalateMs);
    this._criticalEscalateMs = Math.max(0, options.criticalEscalateMs ?? DEFAULT_OPTIONS.criticalEscalateMs);
    this._cooldownMs = Math.max(0, options.cooldownMs ?? DEFAULT_OPTIONS.cooldownMs);
    this._l1FrameMs = options.l1FrameMs ?? DEFAULT_OPTIONS.l1FrameMs;
    this._l2FrameMs = options.l2FrameMs ?? DEFAULT_OPTIONS.l2FrameMs;
    this._calmFrameMs = options.calmFrameMs ?? DEFAULT_OPTIONS.calmFrameMs;
    this._emaAlpha = options.emaAlpha ?? DEFAULT_OPTIONS.emaAlpha;
    this._maxDtSampleMs = options.maxDtSampleMs ?? DEFAULT_OPTIONS.maxDtSampleMs;
    this._ignoreDtAboveMs = options.ignoreDtAboveMs ?? DEFAULT_OPTIONS.ignoreDtAboveMs;

    this._PressureObserverCtor =
      options.PressureObserverCtor !== undefined
        ? options.PressureObserverCtor
        : typeof globalThis !== 'undefined' && typeof globalThis.PressureObserver === 'function'
          ? globalThis.PressureObserver
          : null;

    this._PerformanceObserverCtor =
      options.PerformanceObserverCtor !== undefined
        ? options.PerformanceObserverCtor
        : typeof globalThis !== 'undefined' && typeof globalThis.PerformanceObserver === 'function'
          ? globalThis.PerformanceObserver
          : null;

    this._enabled = options.enabled !== undefined ? Boolean(options.enabled) : DEFAULT_OPTIONS.enabled;
    this._destroyed = false;

    this._level = 0;
    this._pressureState = 'nominal';
    this._hasPressureSample = false;
    this._emaFrameMs = 0;
    this._hasFrameSample = false;
    this._lastFrameSampleMs = -Infinity;
    this._lastSource = 'none';
    this._activeReliefSource = 'none';

    this._l1SinceMs = null;
    this._l2SinceMs = null;
    this._calmSinceMs = null;

    this._timerId = null;
    this._timerTargetMs = null;

    this._pressureObserver = null;
    this._loafObserver = null;
    this._listeners = new Set();

    if (this._enabled && options.autoStart !== false) {
      this._startObservers();
    }
  }

  /** @returns {boolean} */
  isEnabled() {
    return this._enabled;
  }

  /**
   * Enable or disable automatic performance relief.
   * Turning off immediately restores Level 0 without touching saved user settings.
   * @param {boolean} enabled
   */
  setEnabled(enabled) {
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
   * Record a rendered frame delta in milliseconds for the cross-browser EMA fallback.
   * @param {number} dtMs
   * @param {number} [nowMs]
   */
  recordFrameMs(dtMs, nowMs) {
    if (this._destroyed || !this._enabled) return;
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;
    if (dtMs > this._ignoreDtAboveMs) return;

    const now = Number.isFinite(nowMs) ? nowMs : this._now();
    const clamped = Math.min(dtMs, this._maxDtSampleMs);

    if (!this._hasFrameSample) {
      this._emaFrameMs = clamped;
      this._hasFrameSample = true;
    } else {
      this._emaFrameMs = this._emaFrameMs * (1 - this._emaAlpha) + clamped * this._emaAlpha;
    }
    this._lastFrameSampleMs = now;
    if (this._lastSource === 'none') {
      this._lastSource = 'frame-time';
    }

    this._evaluate(now);
  }

  /**
   * Manually push a compute pressure state (used internally by PressureObserver and helpful for diagnostics).
   * @param {'nominal' | 'fair' | 'serious' | 'critical'} state
   * @param {number} [nowMs]
   */
  recordPressureState(state, nowMs) {
    if (this._destroyed || !this._enabled) return;
    if (!isValidPressureState(state)) return;

    const now = Number.isFinite(nowMs) ? nowMs : this._now();
    const prevKey = this._snapshotKey();
    this._pressureState = state;
    this._hasPressureSample = true;
    this._lastSource = 'pressure-observer';

    const emittedDuringEval = this._evaluate(now);
    if (!emittedDuringEval && this._snapshotKey() !== prevKey) {
      this._emitChange();
    }
  }

  /**
   * Return current relief state and overrides (never mutates user settings).
   */
  getReliefState() {
    const level = this._enabled ? this._level : 0;
    const spec = PERF_RELIEF_LEVELS[level] || PERF_RELIEF_LEVELS[0];
    const pressureState = this._enabled ? this._pressureState : 'nominal';
    const source = !this._enabled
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
      dprScale: spec.dprScale,
      particleScale: spec.particleScale,
      maxPointLights: spec.maxPointLights,
      allowRtGi: spec.allowRtGi,
      allowExtraShadows: spec.allowExtraShadows,
      shadowCadence: spec.shadowCadence,
      ambientTrafficScale: spec.ambientTrafficScale,
      avgFrameMs: this._hasFrameSample ? Math.round(this._emaFrameMs * 10) / 10 : 0,
      label: spec.label,
      tooltip: formatTooltip(spec.level, this._enabled, pressureState, source, this._emaFrameMs),
    };
  }

  /**
   * Subscribe to relief state changes (level, enabled, or pressureState transitions).
   * Returns an unsubscribe function.
   * @param {(state: ReturnType<PerfGovernor['getReliefState']>) => void} cb
   * @returns {() => void}
   */
  onChange(cb) {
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
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._stopObservers();
    this._clearTimer();
    this._listeners.clear();
  }

  _resetState() {
    this._level = 0;
    this._pressureState = 'nominal';
    this._hasPressureSample = false;
    this._emaFrameMs = 0;
    this._hasFrameSample = false;
    this._lastFrameSampleMs = -Infinity;
    this._lastSource = 'none';
    this._activeReliefSource = 'none';
    this._l1SinceMs = null;
    this._l2SinceMs = null;
    this._calmSinceMs = null;
  }

  _snapshotKey() {
    return `${this._enabled ? 1 : 0}:${this._level}:${this._pressureState}`;
  }

  _emitChange() {
    const state = this.getReliefState();
    for (const cb of [...this._listeners]) {
      try {
        cb(state);
      } catch (_err) {
        // Isolate listener failures so governor state machine never breaks.
      }
    }
  }

  _startObservers() {
    if (this._destroyed) return;
    this._startPressureObserver();
    this._startLoafObserver();
  }

  _stopObservers() {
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

  _startPressureObserver() {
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

  _teardownFailedPressureObserver(observer) {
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

  _startLoafObserver() {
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
        if (this._hasFrameSample && now - this._lastFrameSampleMs < 500) {
          return;
        }
        for (const entry of entries) {
          const duration = Number(entry?.duration);
          if (Number.isFinite(duration) && duration > 0) {
            this._lastSource = 'long-animation-frame';
            this.recordFrameMs(duration, now);
          }
        }
      });
      observer.observe({ type: 'long-animation-frame', buffered: false });
      this._loafObserver = observer;
    } catch (_err) {
      this._loafObserver = null;
    }
  }

  _computeFrameDemand() {
    if (!this._hasFrameSample) return 0;
    if (this._emaFrameMs >= this._l2FrameMs) return 2;
    if (this._emaFrameMs >= this._l1FrameMs) return 1;
    if (this._emaFrameMs <= this._calmFrameMs) return 0;
    return null; // Deadband between calmFrameMs and l1FrameMs
  }

  _evaluate(now) {
    if (this._destroyed || !this._enabled) return false;

    const prevKey = this._snapshotKey();
    const pressureDemand = this._hasPressureSample ? pressureToDemand(this._pressureState) : 0;
    const frameDemand = this._computeFrameDemand();

    const effectiveFrameDemand = frameDemand === null ? Math.min(this._level, 1) : frameDemand;
    const desiredLevel = Math.max(pressureDemand, effectiveFrameDemand);
    const frameIsCalm = frameDemand === 0;
    const pressureIsCalm = pressureDemand < this._level;

    if (desiredLevel > this._level) {
      this._calmSinceMs = null;

      if (desiredLevel >= 2) {
        if (this._l2SinceMs === null) this._l2SinceMs = now;
        if (this._l1SinceMs === null) this._l1SinceMs = now;

        if (now - this._l2SinceMs >= this._criticalEscalateMs) {
          this._level = 2;
          this._activeReliefSource =
            pressureDemand >= 2
              ? 'pressure-observer'
              : this._lastSource === 'long-animation-frame'
                ? 'long-animation-frame'
                : 'frame-time';
        } else if (this._level === 0 && now - this._l1SinceMs >= this._seriousEscalateMs) {
          this._level = 1;
          this._activeReliefSource =
            pressureDemand >= 1
              ? 'pressure-observer'
              : this._lastSource === 'long-animation-frame'
                ? 'long-animation-frame'
                : 'frame-time';
        }
      } else {
        this._l2SinceMs = null;
        if (this._l1SinceMs === null) this._l1SinceMs = now;

        if (this._level < 1 && now - this._l1SinceMs >= this._seriousEscalateMs) {
          this._level = 1;
          this._activeReliefSource =
            pressureDemand >= 1
              ? 'pressure-observer'
              : this._lastSource === 'long-animation-frame'
                ? 'long-animation-frame'
                : 'frame-time';
        }
      }
    } else if (desiredLevel === this._level) {
      if (desiredLevel < 2) this._l2SinceMs = null;
      if (desiredLevel < 1) this._l1SinceMs = null;
      this._calmSinceMs = null;
    } else {
      // desiredLevel < this._level: step down one level at a time after sustained calm cooldown.
      this._l2SinceMs = null;
      if (desiredLevel === 0) this._l1SinceMs = null;

      if (pressureIsCalm && frameIsCalm) {
        if (this._calmSinceMs === null) {
          this._calmSinceMs = now;
        } else if (now - this._calmSinceMs >= this._cooldownMs) {
          this._level = Math.max(0, this._level - 1);
          this._calmSinceMs = this._level > 0 ? now : null;
          if (this._level === 0) {
            this._activeReliefSource = 'none';
          }
        }
      } else {
        this._calmSinceMs = null;
      }
    }

    this._syncTimer(now);

    if (this._snapshotKey() !== prevKey) {
      this._emitChange();
      return true;
    }
    return false;
  }

  _syncTimer(now) {
    let nextTarget = null;

    if (this._l2SinceMs !== null && this._level < 2) {
      nextTarget = this._l2SinceMs + this._criticalEscalateMs;
    }
    if (this._l1SinceMs !== null && this._level < 1) {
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
        this._evaluate(this._now());
      }
    }, delayMs);
  }

  _clearTimer() {
    if (this._timerId !== null) {
      clearTimeout(this._timerId);
      this._timerId = null;
    }
    this._timerTargetMs = null;
  }
}
