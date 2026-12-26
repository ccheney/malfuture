/**
 * Unthrottled background ticker for multiplayer hosts (`src/net/hostHeartbeat.ts`).
 *
 * When a browser tab is hidden/backgrounded (e.g. multiple AI agents sharing one desktop),
 * `requestAnimationFrame` pauses and main-thread `setTimeout`/`setInterval` are clamped to >= 1s.
 * A dedicated inline Web Worker keeps a 50 ms (20 Hz) pulse alive so the host continues stepping
 * the authoritative simulation and broadcasting snapshots without freezing guest clients.
 *
 * Zero external dependencies; falls back cleanly to `setInterval` if `Worker` / `Blob` is unavailable.
 */

export interface HostBackgroundTickerOptions {
  intervalMs?: number;
  onTick: (dtSec: number, nowMs: number) => void;
  now?: () => number;
}

const WORKER_SOURCE = `
let timer = null;
self.onmessage = (e) => {
  const msg = e && e.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.cmd === 'start') {
    const ms = Math.max(20, Math.min(250, Number(msg.intervalMs) || 50));
    if (timer !== null) clearInterval(timer);
    timer = setInterval(() => {
      self.postMessage({ t: 'tick' });
    }, ms);
  } else if (msg.cmd === 'stop') {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }
};
`;

export class HostBackgroundTicker {
  private _intervalMs: number;
  private _onTick: (dtSec: number, nowMs: number) => void;
  private _now: () => number;
  private _running = false;
  private _lastTickAt = 0;
  private _worker: Worker | null = null;
  private _workerUrl: string | null = null;
  private _fallbackTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: HostBackgroundTickerOptions) {
    this._intervalMs = Math.max(20, Math.min(250, Number(opts.intervalMs) || 50));
    this._onTick = opts.onTick;
    this._now = opts.now ?? (() => performance.now());
  }

  isRunning(): boolean {
    return this._running;
  }

  start(): boolean {
    if (this._running) return true;
    this._running = true;
    this._lastTickAt = this._now();

    const worker = this._ensureWorker();
    if (worker) {
      try {
        worker.postMessage({ cmd: 'start', intervalMs: this._intervalMs });
        return true;
      } catch {
        this._disposeWorker();
      }
    }

    // Fallback when Worker/Blob is unavailable (e.g. Node unit tests or restricted CSP)
    this._fallbackTimer = setInterval(() => this._pulse(), this._intervalMs);
    const maybeTimer = this._fallbackTimer as { unref?: () => void } | null;
    maybeTimer?.unref?.();
    return true;
  }

  stop(): void {
    if (!this._running) return;
    this._running = false;
    if (this._worker) {
      try {
        this._worker.postMessage({ cmd: 'stop' });
      } catch {
        this._disposeWorker();
      }
    }
    if (this._fallbackTimer !== null) {
      clearInterval(this._fallbackTimer);
      this._fallbackTimer = null;
    }
  }

  destroy(): void {
    this.stop();
    this._disposeWorker();
  }

  private _pulse(): void {
    if (!this._running) return;
    const nowMs = this._now();
    const rawMs = this._lastTickAt > 0 ? Math.max(0, nowMs - this._lastTickAt) : this._intervalMs;
    this._lastTickAt = nowMs;
    // Cap dt per pulse to 0.25s (matching main frame loop) so wakeups never cause huge sim spikes.
    const dtSec = Math.min(rawMs * 0.001, 0.25);
    if (dtSec <= 0) return;
    try {
      this._onTick(dtSec, nowMs);
    } catch {
      // Never kill the ticker on transient callback exceptions
    }
  }

  private _ensureWorker(): Worker | null {
    if (this._worker) return this._worker;
    if (
      typeof globalThis.Worker !== 'function' ||
      typeof globalThis.Blob !== 'function' ||
      typeof globalThis.URL?.createObjectURL !== 'function'
    ) {
      return null;
    }
    try {
      const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = () => this._pulse();
      worker.onerror = () => {
        this._disposeWorker();
        if (this._running && this._fallbackTimer === null) {
          this._fallbackTimer = setInterval(() => this._pulse(), this._intervalMs);
        }
      };
      this._workerUrl = url;
      this._worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  private _disposeWorker(): void {
    if (this._worker) {
      try {
        this._worker.terminate();
      } catch {}
      this._worker = null;
    }
    if (this._workerUrl && typeof globalThis.URL?.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(this._workerUrl);
      } catch {}
      this._workerUrl = null;
    }
  }
}
