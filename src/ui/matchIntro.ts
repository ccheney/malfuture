/**
 * Direct-DOM Match Intro Title Card, Letterbox Bars & Warmup Curtain Overlay (#105).
 *
 * Pure DOM with zero framework overhead and strict `.textContent` escaping.
 * Honors `prefers-reduced-motion`, fades the HUD in cleanly as bars retract,
 * and tears down synchronously (<1 ms) when skipped.
 */

import { INTRO_TITLE_HOLD_MS } from '../engine/introTimeline.js';
import { t } from '../i18n/format.js';

export interface MatchIntroTitleOptions {
  mapName: string;
  themeLine: string;
  accentColor: string;
  alignRight?: boolean;
}

export interface MatchIntroOverlay {
  root: HTMLElement;
  liveRegion: HTMLElement;
  curtain: HTMLElement;
  topBar: HTMLElement;
  bottomBar: HTMLElement;
  titleCard: HTMLElement;
  titleEl: HTMLElement;
  ruleEl: HTMLElement;
  themeEl: HTMLElement;
  setCurtainOpacity: (opacity: number) => void;
  showLetterbox: () => void;
  showTitleCard: (opts: MatchIntroTitleOptions) => void;
  showReducedMotionTitle: (opts: MatchIntroTitleOptions) => void;
  retractLetterboxAndShowHud: () => void;
  skipImmediate: () => void;
  reset: () => void;
  dispose: () => void;
}

/** HUD containers hidden (and made `inert`) while the intro owns the screen. */
export const MATCH_INTRO_HUD_IDS: readonly string[] = Object.freeze([
  'tactical-strip',
  'hud-status-chips',
  'top-left-hud',
  'hud-intel-column',
  'bottom-left-stack',
  'command-sidebar',
  'holo-comms-panel',
  // Built by the HUD at match start on maps with three or more players
  'hudv2-diplomacy-drawer',
  'hudv2-command-bar',
]);

/** Body class that carries the HUD fade-in transition; only a natural hand-over adds it, a skip never does. */
export const MATCH_INTRO_HANDOVER_CLASS = 'is-intro-handover';
const HANDOVER_FADE_MS = 800;

interface InertCapableElement {
  inert?: boolean;
  setAttribute?: (name: string, value: string) => void;
  removeAttribute?: (name: string) => void;
}

/** Make the intro-hidden HUD containers inert (no focus, no hit testing) or give them back. */
export function setMatchIntroHudInert(doc: Document | null | undefined, inert: boolean): number {
  if (!doc || typeof doc.getElementById !== 'function') return 0;
  let count = 0;
  for (let i = 0; i < MATCH_INTRO_HUD_IDS.length; i++) {
    const el = doc.getElementById(MATCH_INTRO_HUD_IDS[i]) as unknown as InertCapableElement | null;
    if (!el) continue;
    el.inert = inert;
    if (inert) el.setAttribute?.('inert', '');
    else el.removeAttribute?.('inert');
    count++;
  }
  return count;
}

const SAFE_HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function sanitizeAccentColor(color: string | undefined): string {
  if (typeof color === 'string') {
    const trimmed = color.trim();
    if (SAFE_HEX_COLOR_RE.test(trimmed)) return trimmed;
  }
  return '#2cf6ff';
}

export function createMatchIntroOverlay(parentEl?: HTMLElement | null): MatchIntroOverlay {
  const doc = parentEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    throw new Error('createMatchIntroOverlay requires a DOM document');
  }
  const mountTarget = parentEl || doc.getElementById('app') || doc.body;

  const existing = doc.getElementById('match-intro-overlay');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
  const existingLive = doc.getElementById('match-intro-live');
  if (existingLive && existingLive.parentNode) {
    existingLive.parentNode.removeChild(existingLive);
  }

  // Polite live region kept outside the (often hidden) overlay root so the title is announced when it lands.
  const liveRegion = doc.createElement('div');
  liveRegion.id = 'match-intro-live';
  liveRegion.className = 'match-intro-live';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');

  const root = doc.createElement('div');
  root.id = 'match-intro-overlay';
  root.className = 'match-intro-overlay';
  root.hidden = true;

  const curtain = doc.createElement('div');
  curtain.className = 'match-intro-curtain';
  curtain.setAttribute('aria-hidden', 'true');

  const topBar = doc.createElement('div');
  topBar.className = 'match-intro-bar match-intro-bar--top';
  topBar.setAttribute('aria-hidden', 'true');

  const bottomBar = doc.createElement('div');
  bottomBar.className = 'match-intro-bar match-intro-bar--bottom';
  bottomBar.setAttribute('aria-hidden', 'true');

  // The visual card is decorative for assistive technology; the always-present live region below announces it.
  const titleCard = doc.createElement('div');
  titleCard.className = 'match-intro-title-card';
  titleCard.setAttribute('aria-hidden', 'true');
  titleCard.hidden = true;

  const titleEl = doc.createElement('h1');
  titleEl.className = 'match-intro-title';

  const ruleEl = doc.createElement('div');
  ruleEl.className = 'match-intro-rule';

  const themeEl = doc.createElement('p');
  themeEl.className = 'match-intro-theme';

  titleCard.appendChild(titleEl);
  titleCard.appendChild(ruleEl);
  titleCard.appendChild(themeEl);

  root.appendChild(curtain);
  root.appendChild(topBar);
  root.appendChild(bottomBar);
  root.appendChild(titleCard);

  if (mountTarget) {
    mountTarget.appendChild(root);
    mountTarget.appendChild(liveRegion);
  }

  let fadeOutTimer: ReturnType<typeof setTimeout> | null = null;
  let hideCardTimer: ReturnType<typeof setTimeout> | null = null;
  let hideRootTimer: ReturnType<typeof setTimeout> | null = null;
  let handoverTimer: ReturnType<typeof setTimeout> | null = null;

  const clearHandover = () => {
    if (handoverTimer !== null) {
      clearTimeout(handoverTimer);
      handoverTimer = null;
    }
    doc.body?.classList?.remove(MATCH_INTRO_HANDOVER_CLASS);
  };

  const clearTimers = () => {
    if (fadeOutTimer !== null) {
      clearTimeout(fadeOutTimer);
      fadeOutTimer = null;
    }
    if (hideCardTimer !== null) {
      clearTimeout(hideCardTimer);
      hideCardTimer = null;
    }
    if (hideRootTimer !== null) {
      clearTimeout(hideRootTimer);
      hideRootTimer = null;
    }
  };

  const applyTitleContent = (opts: MatchIntroTitleOptions) => {
    const accent = sanitizeAccentColor(opts.accentColor);
    root.style.setProperty('--intro-accent', accent);
    titleCard.classList.toggle('is-right', Boolean(opts.alignRight));
    ruleEl.style.backgroundColor = accent;
    titleEl.textContent =
      String(opts.mapName || '').trim() || t('uiFront.intro.defaultTitle', undefined, 'SECTOR DEPLOYMENT');
    themeEl.textContent = String(opts.themeLine || '').trim();
    const spoken = themeEl.textContent ? `${titleEl.textContent}. ${themeEl.textContent}` : titleEl.textContent;
    liveRegion.textContent = spoken;
  };

  const showTitleWithHold = (opts: MatchIntroTitleOptions, reducedMotion: boolean) => {
    clearTimers();
    applyTitleContent(opts);
    root.hidden = false;
    root.classList.toggle('is-reduced-motion', reducedMotion);
    titleCard.hidden = false;
    titleCard.classList.remove('is-fading-out');
    // Force reflow when running in a browser so the fast fade-in transition always triggers cleanly
    void titleCard.offsetWidth;
    titleCard.classList.add('is-visible');

    // Both the flyover and the static reduced-motion card get the full reading window.
    fadeOutTimer = setTimeout(() => {
      fadeOutTimer = null;
      titleCard.classList.remove('is-visible');
      titleCard.classList.add('is-fading-out');
      hideCardTimer = setTimeout(() => {
        hideCardTimer = null;
        titleCard.hidden = true;
        titleCard.classList.remove('is-fading-out');
        if (reducedMotion || root.classList.contains('is-retracting')) {
          // A natural hand-over that landed while the title was still up hides the root here
          root.hidden = true;
          root.classList.remove('is-reduced-motion', 'is-retracting');
        }
      }, 1050);
    }, INTRO_TITLE_HOLD_MS);
  };

  const setCurtainOpacity = (opacity: number) => {
    const clamped = opacity <= 0 ? 0 : opacity >= 1 ? 1 : opacity;
    if (clamped > 0.001) {
      root.hidden = false;
    }
    curtain.style.opacity = clamped.toFixed(3);
    curtain.hidden = clamped <= 0.001;
  };

  const showLetterbox = () => {
    clearTimers();
    clearHandover();
    root.hidden = false;
    root.classList.remove('is-reduced-motion', 'is-retracting');
    root.classList.add('is-letterbox');
    setMatchIntroHudInert(doc, true);
  };

  const showTitleCard = (opts: MatchIntroTitleOptions) => {
    showTitleWithHold(opts, false);
  };

  const showReducedMotionTitle = (opts: MatchIntroTitleOptions) => {
    root.classList.remove('is-letterbox', 'is-retracting');
    setMatchIntroHudInert(doc, false);
    curtain.style.opacity = '0';
    curtain.hidden = true;
    doc.body?.classList?.remove('is-match-intro');
    showTitleWithHold(opts, true);
  };

  const retractLetterboxAndShowHud = () => {
    const wasLetterboxed = root.classList.contains('is-letterbox');
    root.classList.remove('is-letterbox');
    root.classList.add('is-retracting');
    setMatchIntroHudInert(doc, false);
    if (wasLetterboxed) {
      // Natural hand-over only: carry the HUD fade-in on a class that a skip never adds
      clearHandover();
      doc.body?.classList?.add(MATCH_INTRO_HANDOVER_CLASS);
      handoverTimer = setTimeout(() => {
        handoverTimer = null;
        doc.body?.classList?.remove(MATCH_INTRO_HANDOVER_CLASS);
      }, HANDOVER_FADE_MS);
    }
    doc.body?.classList?.remove('is-match-intro');
    if (hideRootTimer !== null) clearTimeout(hideRootTimer);
    hideRootTimer = setTimeout(() => {
      hideRootTimer = null;
      if (titleCard.hidden) {
        root.hidden = true;
        root.classList.remove('is-retracting');
      }
    }, 800);
  };

  const resetState = () => {
    clearTimers();
    clearHandover();
    setMatchIntroHudInert(doc, false);
    curtain.style.opacity = '0';
    curtain.hidden = true;
    root.classList.remove('is-letterbox', 'is-retracting', 'is-reduced-motion');
    root.hidden = true;
    titleCard.classList.remove('is-visible', 'is-fading-out');
    titleCard.hidden = true;
    doc.body?.classList?.remove('is-match-intro');
  };

  return {
    root,
    liveRegion,
    curtain,
    topBar,
    bottomBar,
    titleCard,
    titleEl,
    ruleEl,
    themeEl,
    setCurtainOpacity,
    showLetterbox,
    showTitleCard,
    showReducedMotionTitle,
    retractLetterboxAndShowHud,
    skipImmediate: resetState,
    reset: resetState,
    dispose: () => {
      resetState();
      if (root.parentNode) {
        root.parentNode.removeChild(root);
      }
      if (liveRegion.parentNode) {
        liveRegion.parentNode.removeChild(liveRegion);
      }
    },
  };
}

// ============================================================================
// Intro skip guard: the input that skips the intro does nothing else (#107)
// ============================================================================

export interface MatchIntroSkipGuardOptions {
  /** True while the intro owns input (HUD hidden). Events are swallowed only then. */
  isSwallowing: () => boolean;
  /** True once the intro accepts a skip (from the first frame). */
  canSkip: () => boolean;
  /** Ends the intro. Called synchronously from the skipping event. */
  onSkip: () => void;
  /** Clock in ms (defaults to `performance.now()`). */
  now?: () => number;
}

type SkipTrailKind = 'pointer' | 'key' | 'wheel';

interface SkipTrail {
  kind: SkipTrailKind;
  code: string;
  until: number;
}

/** Events the guard listens to, in the capture phase, non-passive. */
export const MATCH_INTRO_GUARD_EVENTS: readonly string[] = Object.freeze([
  'pointerdown',
  'mousedown',
  'touchstart',
  'pointerup',
  'mouseup',
  'touchend',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'wheel',
  'keydown',
  'keyup',
]);

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'OS',
  'CapsLock',
  'Fn',
  'FnLock',
  'NumLock',
  'ScrollLock',
  'Hyper',
  'Super',
  'Symbol',
  'SymbolLock',
]);

const POINTER_START_EVENTS: ReadonlySet<string> = new Set(['pointerdown', 'mousedown', 'touchstart']);
const POINTER_TRAIL_EVENTS: ReadonlySet<string> = new Set([
  'pointerdown',
  'mousedown',
  'touchstart',
  'pointerup',
  'mouseup',
  'touchend',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
]);

const POINTER_TRAIL_MS = 1000;
const KEY_TRAIL_MS = 1500;
const WHEEL_TRAIL_MS = 400;

interface GuardEventLike {
  type: string;
  key?: string;
  code?: string;
  repeat?: boolean;
  cancelable?: boolean;
  preventDefault?: () => void;
  stopImmediatePropagation?: () => void;
  stopPropagation?: () => void;
}

function swallowEvent(e: GuardEventLike): void {
  if (e.cancelable !== false) e.preventDefault?.();
  e.stopImmediatePropagation?.();
  e.stopPropagation?.();
}

/** A bare modifier or an auto-repeat never skips the intro. */
export function isIntroSkipKey(e: Pick<GuardEventLike, 'key' | 'repeat'>): boolean {
  if (e.repeat) return false;
  const key = typeof e.key === 'string' ? e.key : '';
  return !MODIFIER_KEYS.has(key);
}

function trailMatches(trail: SkipTrail, e: GuardEventLike): boolean {
  if (trail.kind === 'pointer') return POINTER_TRAIL_EVENTS.has(e.type);
  if (trail.kind === 'wheel') return e.type === 'wheel';
  return (e.type === 'keydown' || e.type === 'keyup') && String(e.code ?? e.key ?? '') === trail.code;
}

/**
 * Install a capture-phase, non-passive guard on `target` (normally `window`). While the intro owns input,
 * every pointer, wheel and key event is stopped before the game or the HUD sees it; a qualifying one also
 * skips the intro. The rest of the same gesture (the `mouseup`/`click` after a `pointerdown`, the `keyup`
 * and repeats of the skipping key, further wheel ticks) is swallowed too, so the skip changes nothing else.
 * Returns a function that removes the guard.
 */
export function installMatchIntroSkipGuard(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null | undefined,
  opts: MatchIntroSkipGuardOptions
): () => void {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const now =
    opts.now ??
    (() => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0));
  let trail: SkipTrail | null = null;

  const handler = (raw: Event) => {
    const e = raw as unknown as GuardEventLike;
    const t = now();
    if (trail) {
      if (t > trail.until) {
        trail = null;
      } else if (trailMatches(trail, e)) {
        swallowEvent(e);
        if (trail.kind === 'wheel') {
          trail.until = t + WHEEL_TRAIL_MS;
        } else if ((trail.kind === 'pointer' && e.type === 'click') || (trail.kind === 'key' && e.type === 'keyup')) {
          trail = null;
        }
        return;
      }
    }

    if (!opts.isSwallowing()) return;
    swallowEvent(e);

    let kind: SkipTrailKind | null = null;
    if (POINTER_START_EVENTS.has(e.type)) kind = 'pointer';
    else if (e.type === 'wheel') kind = 'wheel';
    else if (e.type === 'keydown' && isIntroSkipKey(e)) kind = 'key';
    if (!kind || !opts.canSkip()) return;

    const code = String(e.code ?? e.key ?? '');
    trail = {
      kind,
      code,
      until: t + (kind === 'pointer' ? POINTER_TRAIL_MS : kind === 'key' ? KEY_TRAIL_MS : WHEEL_TRAIL_MS),
    };
    opts.onSkip();
  };

  const listenerOpts: AddEventListenerOptions = { capture: true, passive: false };
  for (let i = 0; i < MATCH_INTRO_GUARD_EVENTS.length; i++) {
    target.addEventListener(MATCH_INTRO_GUARD_EVENTS[i], handler, listenerOpts);
  }
  return () => {
    for (let i = 0; i < MATCH_INTRO_GUARD_EVENTS.length; i++) {
      target.removeEventListener(MATCH_INTRO_GUARD_EVENTS[i], handler, listenerOpts);
    }
  };
}

/**
 * The guard the game installs (#152). While the intro owns input, every pointer, wheel and key event is
 * stopped before the game or the HUD sees it, and none of them ends the intro: the opening always plays to
 * the base. A loaded save or a net start still ends it through the intro's own finish path.
 */
export function installMatchIntroInputGuard(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null | undefined,
  opts: Pick<MatchIntroSkipGuardOptions, 'isSwallowing' | 'now'>
): () => void {
  return installMatchIntroSkipGuard(target, {
    isSwallowing: opts.isSwallowing,
    canSkip: () => false,
    onSkip: () => {},
    now: opts.now,
  });
}
