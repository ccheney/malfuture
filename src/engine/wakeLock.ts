/**
 * Screen Wake Lock API Manager (Issue #18).
 *
 * Wraps `navigator.wakeLock?.request('screen')` to keep the player's display
 * awake during active gameplay, P2P lobbies, and AI spectator matches while
 * releasing when paused, idle in offline menus, or hidden.
 *
 * Handles sentinel `release` events, `document` `visibilitychange` re-acquisition,
 * `NotAllowedError` (e.g. OS Low Power / Battery Saver mode), and unsupported
 * browsers gracefully with zero console errors or unhandled rejections.
 */

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release: () => Promise<void> | void;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request?: (type: 'screen') => Promise<WakeLockSentinelLike | null | undefined>;
  };
}

export interface WakeLockDocumentLike {
  visibilityState?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface WakeLockManagerOptions {
  enabled?: boolean;
  navigator?: WakeLockNavigatorLike | null;
  document?: WakeLockDocumentLike | null;
}

export interface WakeLockStateSnapshot {
  supported: boolean;
  enabled: boolean;
  wanted: boolean;
  active: boolean;
  reason: string;
}

export class WakeLockManager {
  private _customNavigator: WakeLockNavigatorLike | null | undefined;
  private _customDocument: WakeLockDocumentLike | null | undefined;
  private _enabled: boolean;
  private _wanted: boolean;
  private _reason: string;
  private _destroyed: boolean;
  private _sentinel: WakeLockSentinelLike | null;
  private _sentinelReleaseHandler: (() => void) | null;
  private _requestSeq: number;
  private _inFlightPromise: Promise<boolean> | null;
  private _inFlightSeq: number;
  private _boundDoc: WakeLockDocumentLike | null;
  private _onVisibilityChange: () => void;

  constructor(options: WakeLockManagerOptions = {}) {
    this._customNavigator = options.navigator !== undefined ? options.navigator : undefined;
    this._customDocument = options.document !== undefined ? options.document : undefined;

    this._enabled = options.enabled !== undefined ? Boolean(options.enabled) : true;
    this._wanted = false;
    this._reason = '';
    this._destroyed = false;

    this._sentinel = null;
    this._sentinelReleaseHandler = null;
    this._requestSeq = 0;
    this._inFlightPromise = null;
    this._inFlightSeq = 0;

    const doc = this._getDocument();
    this._boundDoc = doc && typeof doc.addEventListener === 'function' ? doc : null;
    this._onVisibilityChange = () => {
      if (this._destroyed) return;
      if (this._isVisible()) {
        void this._sync();
      } else {
        // Proactively clear any active sentinel when hidden (browsers also auto-release).
        this._requestSeq += 1;
        this._inFlightPromise = null;
        void this._releaseCurrentSentinel();
      }
    };

    if (this._boundDoc) {
      this._boundDoc.addEventListener?.('visibilitychange', this._onVisibilityChange);
    }
  }

  /**
   * Check whether the Screen Wake Lock API is supported in this environment.
   */
  isSupported(): boolean {
    const nav = this._getNavigator();
    return Boolean(nav && 'wakeLock' in nav && typeof nav.wakeLock?.request === 'function');
  }

  /**
   * Enable or disable wake lock acquisition (e.g., from Settings toggle).
   */
  setEnabled(enabled: boolean): Promise<boolean> {
    if (this._destroyed) return Promise.resolve(false);
    this._enabled = Boolean(enabled);
    return this._sync();
  }

  /**
   * Set whether the current application state wants the screen kept awake.
   */
  setWanted(wanted: boolean, reason?: string): Promise<boolean> {
    if (this._destroyed) return Promise.resolve(false);
    const nextWanted = Boolean(wanted);
    this._wanted = nextWanted;
    if (reason !== undefined) {
      this._reason = String(reason);
    } else if (!nextWanted) {
      this._reason = '';
    }
    return this._sync();
  }

  /**
   * Return current wake lock state snapshot.
   */
  getState(): WakeLockStateSnapshot {
    return {
      supported: this.isSupported(),
      enabled: this._enabled,
      wanted: this._wanted,
      active: Boolean(this._sentinel && !this._sentinel.released),
      reason: this._reason,
    };
  }

  /**
   * Release any held wake lock and detach document/sentinel listeners.
   */
  destroy(): Promise<void> {
    if (this._destroyed) return Promise.resolve();
    this._destroyed = true;
    this._wanted = false;
    this._reason = '';
    this._requestSeq += 1;
    this._inFlightPromise = null;

    if (this._boundDoc && typeof this._boundDoc.removeEventListener === 'function') {
      this._boundDoc.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    this._boundDoc = null;

    return this._releaseCurrentSentinel();
  }

  private _getNavigator(): WakeLockNavigatorLike | null {
    if (this._customNavigator !== undefined) return this._customNavigator;
    return typeof globalThis !== 'undefined'
      ? ((globalThis.navigator as WakeLockNavigatorLike | undefined) ?? null)
      : null;
  }

  private _getDocument(): WakeLockDocumentLike | null {
    if (this._customDocument !== undefined) return this._customDocument;
    return typeof globalThis !== 'undefined'
      ? ((globalThis.document as WakeLockDocumentLike | undefined) ?? null)
      : null;
  }

  private _isVisible(): boolean {
    const doc = this._getDocument();
    if (!doc || doc.visibilityState === undefined) return true;
    return doc.visibilityState === 'visible';
  }

  private _shouldHold(): boolean {
    return !this._destroyed && this._enabled && this._wanted && this._isVisible() && this.isSupported();
  }

  private _sync(): Promise<boolean> {
    if (!this._shouldHold()) {
      this._requestSeq += 1;
      this._inFlightPromise = null;
      return this._releaseCurrentSentinel().then(() => false);
    }

    if (this._sentinel && !this._sentinel.released) {
      return Promise.resolve(true);
    }

    if (this._inFlightPromise && this._inFlightSeq === this._requestSeq) {
      return this._inFlightPromise;
    }

    const seq = ++this._requestSeq;
    const nav = this._getNavigator();
    const wakeLock = nav?.wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') {
      return Promise.resolve(false);
    }
    const requestWakeLock = wakeLock.request.bind(wakeLock);

    const acquirePromise = Promise.resolve()
      .then(() => requestWakeLock('screen'))
      .then((sentinel) => {
        if (this._inFlightSeq === seq) {
          this._inFlightPromise = null;
        }
        if (!sentinel) return false;
        if (seq !== this._requestSeq || !this._shouldHold() || sentinel.released) {
          return this._safeRelease(sentinel).then(() => Boolean(this._sentinel && !this._sentinel.released));
        }

        this._attachSentinel(sentinel);
        return !sentinel.released;
      })
      .catch(() => {
        if (this._inFlightSeq === seq) {
          this._inFlightPromise = null;
        }
        // Swallow NotAllowedError (e.g., OS Low Power Mode) and environment rejections silently.
        return false;
      });

    this._inFlightSeq = seq;
    this._inFlightPromise = acquirePromise;
    return acquirePromise;
  }

  private _attachSentinel(sentinel: WakeLockSentinelLike): void {
    this._detachSentinelListeners();
    this._sentinel = sentinel;

    if (typeof sentinel.addEventListener === 'function') {
      const onRelease = () => {
        if (this._sentinel === sentinel) {
          this._detachSentinelListeners();
          this._sentinel = null;
        }
      };
      this._sentinelReleaseHandler = onRelease;
      sentinel.addEventListener('release', onRelease);
    }
  }

  private _detachSentinelListeners(): void {
    if (this._sentinel && this._sentinelReleaseHandler && typeof this._sentinel.removeEventListener === 'function') {
      this._sentinel.removeEventListener('release', this._sentinelReleaseHandler);
    }
    this._sentinelReleaseHandler = null;
  }

  private _releaseCurrentSentinel(): Promise<void> {
    const sentinel = this._sentinel;
    this._detachSentinelListeners();
    this._sentinel = null;
    if (!sentinel || sentinel.released) {
      return Promise.resolve();
    }
    return this._safeRelease(sentinel);
  }

  private _safeRelease(sentinel: WakeLockSentinelLike | null): Promise<void> {
    if (!sentinel || typeof sentinel.release !== 'function') {
      return Promise.resolve();
    }
    try {
      return Promise.resolve(sentinel.release()).catch(() => {});
    } catch (_err) {
      return Promise.resolve();
    }
  }
}
