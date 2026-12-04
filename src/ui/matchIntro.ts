/**
 * Direct-DOM Match Intro Title Card, Letterbox Bars & Warmup Curtain Overlay (#105).
 *
 * Pure DOM with zero framework overhead and strict `.textContent` escaping.
 * Honors `prefers-reduced-motion`, fades the HUD in cleanly as bars retract,
 * and tears down synchronously (<1 ms) when skipped.
 */

export interface MatchIntroTitleOptions {
  mapName: string;
  themeLine: string;
  accentColor: string;
}

export interface MatchIntroOverlay {
  root: HTMLElement;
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

  const root = doc.createElement('div');
  root.id = 'match-intro-overlay';
  root.className = 'match-intro-overlay';
  root.hidden = true;
  root.setAttribute('aria-hidden', 'true');

  const curtain = doc.createElement('div');
  curtain.className = 'match-intro-curtain';

  const topBar = doc.createElement('div');
  topBar.className = 'match-intro-bar match-intro-bar--top';

  const bottomBar = doc.createElement('div');
  bottomBar.className = 'match-intro-bar match-intro-bar--bottom';

  const titleCard = doc.createElement('div');
  titleCard.className = 'match-intro-title-card';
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
  }

  let fadeOutTimer: ReturnType<typeof setTimeout> | null = null;
  let hideCardTimer: ReturnType<typeof setTimeout> | null = null;
  let hideRootTimer: ReturnType<typeof setTimeout> | null = null;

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
    ruleEl.style.backgroundColor = accent;
    titleEl.textContent = String(opts.mapName || '').trim() || 'SECTOR DEPLOYMENT';
    themeEl.textContent = String(opts.themeLine || '').trim();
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

    // Fast fade-in (~0.28s), hold ~2.0s, fade out over ~1.0s
    fadeOutTimer = setTimeout(() => {
      fadeOutTimer = null;
      titleCard.classList.remove('is-visible');
      titleCard.classList.add('is-fading-out');
      hideCardTimer = setTimeout(() => {
        hideCardTimer = null;
        titleCard.hidden = true;
        titleCard.classList.remove('is-fading-out');
        if (reducedMotion) {
          root.hidden = true;
          root.classList.remove('is-reduced-motion');
        }
      }, 1050);
    }, 2280);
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
    root.hidden = false;
    root.classList.remove('is-reduced-motion', 'is-retracting');
    root.classList.add('is-letterbox');
  };

  const showTitleCard = (opts: MatchIntroTitleOptions) => {
    showTitleWithHold(opts, false);
  };

  const showReducedMotionTitle = (opts: MatchIntroTitleOptions) => {
    root.classList.remove('is-letterbox', 'is-retracting');
    curtain.style.opacity = '0';
    curtain.hidden = true;
    doc.body?.classList?.remove('is-match-intro');
    showTitleWithHold(opts, true);
  };

  const retractLetterboxAndShowHud = () => {
    root.classList.remove('is-letterbox');
    root.classList.add('is-retracting');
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
    },
  };
}
