/**
 * Deployment Update Notice Chip (`src/ui/updateNotice.ts`).
 *
 * Polls `./version.json` with `cache: 'no-store'` only when the player is on a non-gameplay screen
 * (home/skirmish lobby, endgame debrief, replay briefing card) and compares against the build ID
 * stamped into this bundle (`__MALFUTURE_BUILD_ID__`).
 *
 * When a newer deployment is detected, surfaces a persistent `popover="manual"` chip prompting the
 * player to refresh. It stays hidden (and skips polling) during live gameplay, re-homes inside the
 * topmost open non-gameplay `<dialog>` so modal-dialog inertness never blocks interaction, and never
 * steals focus on arrival.
 */

import { reserveButtonLabels } from './domUtils.js';
import { forgetAssetVersions, resolveAssetUrl } from '../engine/assetUrl.js';
import { t } from '../i18n/format.js';
import {
  createTauriDesktopUpdater,
  isTauriRuntime,
  type DesktopUpdateProgress,
  type DesktopUpdaterAdapter,
} from '../net/tauriRuntime.js';

export const DEFAULT_UPDATE_POLL_MS = 120_000;
export const DEFAULT_DESKTOP_UPDATE_POLL_MS = 300_000;
export const DEFAULT_UPDATE_MIN_CHECK_GAP_MS = 30_000;

export interface UpdateVersionPayload {
  buildId?: unknown;
  builtAt?: unknown;
}

export interface UpdateNoticeOptions {
  currentBuildId?: string;
  versionUrl?: string;
  pollMs?: number;
  minCheckGapMs?: number;
  isNonGameplayScreen?: () => boolean;
  getActiveModalHost?: () => HTMLElement | null;
  onReload?: () => void;
  fetchImpl?: typeof fetch;
  desktopUpdater?: DesktopUpdaterAdapter | null;
  now?: () => number;
}

let cachedDisplayTransitionSupport: boolean | undefined;

export function getCurrentBuildId(): string {
  try {
    return typeof __MALFUTURE_BUILD_ID__ === 'string' ? __MALFUTURE_BUILD_ID__ : 'dev';
  } catch {
    return 'dev';
  }
}

export function isNewerBuildId(currentBuildId: string | null | undefined, remoteBuildId: unknown): boolean {
  if (typeof remoteBuildId !== 'string') return false;
  const current = String(currentBuildId || '').trim();
  const remote = remoteBuildId.trim();
  if (!current || !remote || current === 'dev' || remote === 'dev') return false;
  return remote !== current;
}

export function shouldShowUpdateNotice(opts: {
  availableBuildId: string | null;
  dismissedBuildId: string | null;
  isNonGameplayScreen: boolean;
}): boolean {
  if (!opts.isNonGameplayScreen || !opts.availableBuildId) return false;
  return opts.availableBuildId !== opts.dismissedBuildId;
}

function supportsNativeManualPopover(el: HTMLElement): boolean {
  return (
    typeof HTMLElement !== 'undefined' &&
    'popover' in HTMLElement.prototype &&
    typeof (el as { showPopover?: unknown }).showPopover === 'function' &&
    typeof (el as { hidePopover?: unknown }).hidePopover === 'function'
  );
}

function canTransitionDisplay(doc: Document): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (
    typeof window === 'undefined' ||
    typeof CSS === 'undefined' ||
    typeof CSS.supports !== 'function' ||
    !CSS.supports('transition-behavior', 'allow-discrete') ||
    !doc.body
  ) {
    cachedDisplayTransitionSupport = false;
    return false;
  }
  const probe = doc.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  doc.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(doc: Document): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('overlay', 'auto') &&
    canTransitionDisplay(doc)
  );
}

export class UpdateNoticeController {
  private _currentBuildId: string;
  private _versionUrl: string;
  private _pollMs: number;
  private _minCheckGapMs: number;
  private _isNonGameplayScreen: () => boolean;
  private _getActiveModalHost: () => HTMLElement | null;
  private _onReload: () => void;
  private _fetch: typeof fetch | null;
  private _desktopUpdater: DesktopUpdaterAdapter | null;
  private _now: () => number;

  private _availableBuildId: string | null = null;
  private _dismissedBuildId: string | null = null;
  private _announcedBuildId: string | null = null;
  private _lastCheckedAt = -1;
  private _inFlight = false;
  private _installing = false;
  private _started = false;
  private _destroyed = false;
  private _visible = false;
  private _wasNonGameplay = false;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;

  private _regionEl: HTMLElement | null = null;
  private _chipEl: HTMLElement | null = null;
  private _liveEl: HTMLElement | null = null;
  private _titleEl: HTMLElement | null = null;
  private _refreshBtn: HTMLButtonElement | null = null;
  private _dismissBtn: HTMLButtonElement | null = null;
  private _priorFocusEl: HTMLElement | null = null;

  private _onVisibilityChange: (() => void) | null = null;
  private _onWindowFocus: (() => void) | null = null;

  constructor(opts: UpdateNoticeOptions = {}) {
    this._currentBuildId = opts.currentBuildId ?? getCurrentBuildId();
    this._versionUrl = opts.versionUrl ?? './version.json';
    this._desktopUpdater =
      opts.desktopUpdater !== undefined
        ? opts.desktopUpdater
        : !opts.fetchImpl && isTauriRuntime()
          ? createTauriDesktopUpdater()
          : null;
    const defaultPoll = this._desktopUpdater ? DEFAULT_DESKTOP_UPDATE_POLL_MS : DEFAULT_UPDATE_POLL_MS;
    this._pollMs = Math.max(10_000, Number(opts.pollMs) || defaultPoll);
    this._minCheckGapMs = Math.max(0, opts.minCheckGapMs ?? DEFAULT_UPDATE_MIN_CHECK_GAP_MS);
    this._isNonGameplayScreen = opts.isNonGameplayScreen ?? (() => true);
    this._getActiveModalHost = opts.getActiveModalHost ?? (() => null);
    this._onReload =
      opts.onReload ??
      (() => {
        if (typeof window !== 'undefined' && window.location) {
          window.location.reload();
        }
      });
    this._fetch = opts.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this._now = opts.now ?? (() => Date.now());
  }

  get availableBuildId(): string | null {
    return this._availableBuildId;
  }

  get isVisible(): boolean {
    return this._visible;
  }

  start(): void {
    if (this._started || this._destroyed) return;
    this._started = true;
    this._wasNonGameplay = Boolean(this._isNonGameplayScreen());

    if (typeof document !== 'undefined') {
      this._onVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          void this.checkNow();
        }
      };
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      this._onWindowFocus = () => {
        void this.checkNow();
      };
      window.addEventListener('focus', this._onWindowFocus);
    }

    if (this._canPoll()) {
      this._pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        if (!this._isNonGameplayScreen()) return;
        void this.checkNow();
      }, this._pollMs);

      if (this._desktopUpdater || this._isNonGameplayScreen()) {
        void this.checkNow({ force: true });
      }
    }
  }

  private _canPoll(): boolean {
    if (this._desktopUpdater) return true;
    return Boolean(this._currentBuildId && this._currentBuildId !== 'dev');
  }

  /** Re-evaluates whether the chip should show on the current screen; polls on transition into non-gameplay UI. */
  syncVisibility(): boolean {
    if (this._destroyed) return false;
    const nonGameplay = Boolean(this._isNonGameplayScreen());
    const enteredNonGameplay = nonGameplay && !this._wasNonGameplay;
    this._wasNonGameplay = nonGameplay;

    if (enteredNonGameplay && this._canPoll()) {
      void this.checkNow();
    }

    const shouldShow = shouldShowUpdateNotice({
      availableBuildId: this._availableBuildId,
      dismissedBuildId: this._dismissedBuildId,
      isNonGameplayScreen: nonGameplay,
    });
    if (shouldShow) {
      this._showChip();
    } else {
      this._hideChip({ restoreFocus: false });
    }
    return this._visible;
  }

  /** Fetches the latest deployment manifest (`version.json`) or checks Tauri's signed updater. */
  async checkNow(opts: { force?: boolean } = {}): Promise<boolean> {
    if (this._destroyed || this._installing) return false;
    if (!this._desktopUpdater && !this._fetch) return false;
    if (!this._canPoll()) return false;
    if (!opts.force && !this._isNonGameplayScreen()) return false;
    if (this._inFlight) return false;

    const now = this._now();
    if (!opts.force && this._lastCheckedAt >= 0 && now - this._lastCheckedAt < this._minCheckGapMs) {
      return false;
    }

    this._inFlight = true;
    this._lastCheckedAt = now;
    try {
      if (this._desktopUpdater) {
        const info = await this._desktopUpdater.check();
        const ver = info?.version?.trim();
        if (!ver) return false;
        const isNewBuild = this._availableBuildId !== ver;
        this._availableBuildId = ver;
        if (isNewBuild && this._dismissedBuildId && this._dismissedBuildId !== ver) {
          this._dismissedBuildId = null;
        }
        this._syncChipCopy();
        this.syncVisibility();
        return true;
      }

      if (!this._fetch) return false;
      const base = resolveAssetUrl(this._versionUrl);
      const sep = base.includes('?') ? '&' : '?';
      const resp = await this._fetch(`${base}${sep}t=${now}`, { cache: 'no-store' });
      if (!resp.ok) return false;
      const data = (await resp.json()) as UpdateVersionPayload | null;
      if (!data || !isNewerBuildId(this._currentBuildId, data.buildId)) return false;

      forgetAssetVersions();
      const remoteBuild = String(data.buildId).trim();
      const isNewBuild = this._availableBuildId !== remoteBuild;
      this._availableBuildId = remoteBuild;
      if (isNewBuild && this._dismissedBuildId && this._dismissedBuildId !== remoteBuild) {
        // A newer deployment supersedes an earlier dismissed update chip.
        this._dismissedBuildId = null;
      }
      this.syncVisibility();
      return true;
    } catch {
      return false;
    } finally {
      this._inFlight = false;
    }
  }

  private _syncChipCopy(): void {
    if (!this._desktopUpdater) return;
    if (this._titleEl && this._availableBuildId) {
      const cleanVer = this._availableBuildId.replace(/^v/i, '');
      this._titleEl.textContent = t('updateNotice.versionReady', { version: cleanVer }, `UPDATE v${cleanVer} READY`);
    }
    if (this._refreshBtn && !this._installing) {
      this._refreshBtn.textContent = t('updateNotice.updateBtn', undefined, 'UPDATE');
    }
  }

  private async _installDesktopUpdate(): Promise<void> {
    if (!this._desktopUpdater || this._installing || this._destroyed) return;
    this._installing = true;
    if (this._refreshBtn) {
      this._refreshBtn.disabled = true;
      this._refreshBtn.textContent = t('updateNotice.updatingBtn', undefined, 'UPDATING...');
    }
    if (this._dismissBtn) {
      this._dismissBtn.hidden = true;
    }

    let unlisten: (() => void) | null = null;
    try {
      if (typeof this._desktopUpdater.onProgress === 'function') {
        unlisten = await this._desktopUpdater.onProgress((p: DesktopUpdateProgress) => {
          if (!this._refreshBtn || !this._installing) return;
          if (p.phase === 'installing') {
            this._refreshBtn.textContent = t('updateNotice.installingBtn', undefined, 'INSTALLING...');
          } else if (p.total && p.total > 0) {
            const pct = Math.min(100, Math.max(0, Math.round((p.downloaded / p.total) * 100)));
            this._refreshBtn.textContent = t('updateNotice.updatingPct', { pct }, `UPDATING ${pct}%`);
          }
        });
      }
      await this._desktopUpdater.install();
    } catch {
      this._installing = false;
      if (this._refreshBtn) {
        this._refreshBtn.disabled = false;
        this._refreshBtn.textContent = t('updateNotice.retryBtn', undefined, 'RETRY');
      }
      if (this._dismissBtn) {
        this._dismissBtn.hidden = false;
      }
    } finally {
      try {
        unlisten?.();
      } catch {
        // Ignore unlisten cleanup errors
      }
    }
  }

  /** Test & runtime hook to trigger the update state explicitly (same path as a detected deploy). */
  notifyAvailableBuild(remoteBuildId: string): boolean {
    if (!isNewerBuildId(this._currentBuildId, remoteBuildId)) return false;
    const remote = remoteBuildId.trim();
    const isNewBuild = this._availableBuildId !== remote;
    this._availableBuildId = remote;
    if (isNewBuild && this._dismissedBuildId && this._dismissedBuildId !== remote) {
      this._dismissedBuildId = null;
    }
    this.syncVisibility();
    return true;
  }

  dismiss(): void {
    if (this._availableBuildId) {
      this._dismissedBuildId = this._availableBuildId;
    }
    this._hideChip({ restoreFocus: true });
  }

  private _ensureDom(): boolean {
    if (this._regionEl || typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return Boolean(this._regionEl);
    }

    const region = document.createElement('div');
    region.id = 'update-notice-region';
    region.className = 'update-notice-region';
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', t('updateNotice.regionLabel', undefined, 'Game Updates'));

    const live = document.createElement('div');
    live.id = 'update-notice-live';
    live.className = 'update-notice-live';
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');

    const chip = document.createElement('div');
    chip.id = 'update-notice-chip';
    chip.className = 'update-notice-chip';
    // Attribute setter rather than `.popover` IDL avoids breaking popover polyfill environments.
    chip.setAttribute('popover', 'manual');
    chip.hidden = true;

    chip.addEventListener('focusin', (ev) => {
      const related = (ev as FocusEvent).relatedTarget as HTMLElement | null;
      if (related && !chip.contains(related)) {
        this._priorFocusEl = related;
      }
    });

    chip.addEventListener('toggle', (ev) => {
      const te = ev as Event & { newState?: string };
      if (te.newState === 'closed' && this._visible) {
        this._visible = false;
        chip.classList.remove('is-open');
        chip.hidden = true;
      }
    });

    const dot = document.createElement('span');
    dot.className = 'update-notice-dot';
    dot.setAttribute('aria-hidden', 'true');

    const textCol = document.createElement('div');
    textCol.className = 'update-notice-copy';

    const title = document.createElement('span');
    title.className = 'update-notice-title';
    title.textContent = t('updateNotice.newUpdateReady', undefined, 'NEW UPDATE READY');

    textCol.append(title);

    const actions = document.createElement('div');
    actions.className = 'update-notice-actions';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.id = 'btn-update-refresh';
    refreshBtn.className = 'update-notice-refresh';
    refreshBtn.textContent = this._desktopUpdater
      ? t('updateNotice.updateBtn', undefined, 'UPDATE')
      : t('updateNotice.refreshBtn', undefined, 'REFRESH');
    if (this._desktopUpdater) {
      reserveButtonLabels(
        refreshBtn,
        refreshBtn.textContent,
        t('updateNotice.updatingBtn', undefined, 'UPDATING...'),
        t('updateNotice.installingBtn', undefined, 'INSTALLING...'),
        t('updateNotice.updatingPct', { pct: 100 }, 'UPDATING 100%'),
        t('updateNotice.retryBtn', undefined, 'RETRY')
      );
    }
    refreshBtn.addEventListener('click', () => {
      if (this._desktopUpdater) {
        void this._installDesktopUpdate();
      } else {
        this._onReload();
      }
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.id = 'btn-update-dismiss';
    dismissBtn.className = 'update-notice-dismiss';
    dismissBtn.setAttribute('aria-label', t('updateNotice.dismissAria', undefined, 'Dismiss update notification'));
    dismissBtn.setAttribute('popovertarget', 'update-notice-chip');
    dismissBtn.setAttribute('popovertargetaction', 'hide');
    dismissBtn.title = t('updateNotice.dismissTitle', undefined, 'Dismiss');
    dismissBtn.textContent = '×';
    dismissBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.dismiss();
    });

    actions.append(refreshBtn, dismissBtn);
    chip.append(dot, textCol, actions);
    region.append(live, chip);

    this._regionEl = region;
    this._liveEl = live;
    this._chipEl = chip;
    this._titleEl = title;
    this._refreshBtn = refreshBtn;
    this._dismissBtn = dismissBtn;
    return true;
  }

  private _mountRegion(): void {
    if (!this._regionEl || typeof document === 'undefined') return;
    const modalHost = this._getActiveModalHost();
    const targetParent: HTMLElement | null = modalHost || document.body || document.documentElement;
    if (!targetParent) return;
    if (this._regionEl.parentNode !== targetParent) {
      if (typeof targetParent.moveBefore === 'function' && this._regionEl.isConnected) {
        try {
          targetParent.moveBefore(this._regionEl, null);
          return;
        } catch {
          // Fall through to appendChild if moveBefore rejects across host types.
        }
      }
      targetParent.appendChild(this._regionEl);
    }
  }

  private _announceUpdate(): void {
    if (!this._availableBuildId || this._announcedBuildId === this._availableBuildId) return;
    this._announcedBuildId = this._availableBuildId;
    // The chip shows the title only; screen readers also hear what the Refresh action does.
    const actionDesc = this._desktopUpdater
      ? t('updateNotice.desktopActionDesc', undefined, 'Update to download and restart with the latest release.')
      : t('updateNotice.webActionDesc', undefined, 'Refresh to load the latest deployment.');
    const titleText = this._titleEl?.textContent || t('updateNotice.newUpdateReady', undefined, 'NEW UPDATE READY');
    const text = t(
      'updateNotice.announcement',
      { title: titleText, actionDesc },
      `${titleText}. ${actionDesc} Actions available`
    );
    if (typeof document !== 'undefined' && typeof document.ariaNotify === 'function') {
      try {
        document.ariaNotify(text, { priority: 'normal' });
        return;
      } catch {
        // Fall through to ARIA live region fallback.
      }
    }
    if (this._liveEl) {
      this._liveEl.textContent = '';
      this._liveEl.textContent = text;
    }
  }

  private _showChip(): void {
    if (!this._ensureDom() || !this._chipEl) return;
    this._syncChipCopy();
    this._mountRegion();
    const chip = this._chipEl;
    chip.removeAttribute('data-closing');
    chip.hidden = false;

    if (!this._visible) {
      const docActive = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      if (docActive && !chip.contains(docActive)) {
        this._priorFocusEl = docActive;
      }
    }

    if (supportsNativeManualPopover(chip)) {
      const alreadyOpen = typeof chip.matches === 'function' && chip.matches(':popover-open');
      if (!alreadyOpen) {
        try {
          chip.showPopover();
        } catch {
          chip.classList.add('is-open');
        }
      }
    } else {
      chip.classList.add('is-open');
    }

    this._visible = true;
    this._announceUpdate();
  }

  private _hideChip({ restoreFocus }: { restoreFocus: boolean }): void {
    const chip = this._chipEl;
    if (!chip) {
      this._visible = false;
      return;
    }
    const hadFocus =
      restoreFocus &&
      typeof document !== 'undefined' &&
      Boolean(document.activeElement && chip.contains(document.activeElement));

    this._visible = false;
    const finalizeHide = () => {
      if (this._visible) return;
      if (supportsNativeManualPopover(chip)) {
        try {
          if (typeof chip.matches !== 'function' || chip.matches(':popover-open')) {
            chip.hidePopover();
          }
        } catch {
          chip.classList.remove('is-open');
        }
      } else {
        chip.classList.remove('is-open');
      }
      chip.removeAttribute('data-closing');
      chip.hidden = true;
      if (
        hadFocus &&
        this._priorFocusEl &&
        this._priorFocusEl.isConnected &&
        typeof this._priorFocusEl.focus === 'function'
      ) {
        this._priorFocusEl.focus();
      }
    };

    if (
      typeof document !== 'undefined' &&
      !supportsTopLayerExit(document) &&
      typeof chip.getAnimations === 'function'
    ) {
      chip.setAttribute('data-closing', '');
      const anims = chip.getAnimations({ subtree: true });
      if (anims.length > 0) {
        void Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]).then(() => {
          if (chip.hasAttribute('data-closing')) {
            finalizeHide();
          }
        });
        return;
      }
    }

    finalizeHide();
  }

  destroy(): void {
    this._destroyed = true;
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (typeof document !== 'undefined' && this._onVisibilityChange) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (typeof window !== 'undefined' && this._onWindowFocus) {
      window.removeEventListener('focus', this._onWindowFocus);
      this._onWindowFocus = null;
    }
    this._hideChip({ restoreFocus: false });
    this._regionEl?.remove?.();
    this._regionEl = null;
    this._chipEl = null;
    this._liveEl = null;
    this._refreshBtn = null;
    this._dismissBtn = null;
  }
}
