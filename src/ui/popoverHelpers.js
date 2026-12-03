/**
 * Native Popover API, Interest Invokers (`interestfor`), CSS Anchor Positioning
 * feature detection, Safari `popover="hint"` guard, WCAG 1.4.13 / 3.2.1 ARIA
 * wiring, and cross-browser positioning/sweep fallbacks.
 */

let _popoverUid = 0;
const _guardedRoots = new WeakSet();
const _anchoredStylesDocs = new WeakSet();
const _hoverControllers = new WeakMap();
const _activeAnchorByPopover = new WeakMap();

const ANCHORED_CONTAINER_CSS = `
@supports (container-type: anchored) {
  .build-info-card[popover],
  .hud-tooltip-popover[popover],
  .inspector-tooltip-popover[popover] {
    container-type: anchored;
  }

  @container anchored(fallback: flip-inline) {
    .build-info-card[data-placement='left']::after {
      left: auto;
      right: 100%;
      border-left-color: transparent;
      border-right-color: rgba(44, 246, 255, 0.55);
    }
  }

  @container anchored(fallback: flip-block) {
    .build-info-card[data-placement='top']::after,
    .hud-tooltip-popover[data-placement='top']::after,
    .inspector-tooltip-popover::after {
      top: auto;
      bottom: 100%;
      border-top-color: transparent;
      border-bottom-color: rgba(44, 246, 255, 0.55);
    }

    .hud-tooltip-popover[data-placement='bottom']::after {
      bottom: auto;
      top: 100%;
      border-bottom-color: transparent;
      border-top-color: rgba(44, 246, 255, 0.55);
    }
  }
}
`.trim();

/**
 * Installs `@container anchored(fallback: ...)` arrow-flipping CSS at runtime when
 * supported by the browser (kept out of static CSS bundle because Vite 8's
 * LightningCSS minifier does not yet parse `anchored(...)` function syntax).
 * @param {Document | null} [doc]
 * @returns {HTMLStyleElement | null}
 */
export function installAnchoredContainerQueries(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  if (_anchoredStylesDocs.has(doc)) {
    return /** @type {HTMLStyleElement | null} */ (doc.getElementById('hud-anchored-container-queries'));
  }
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || !CSS.supports('container-type', 'anchored')) {
    return null;
  }
  const existing = doc.getElementById('hud-anchored-container-queries');
  if (existing) {
    _anchoredStylesDocs.add(doc);
    return /** @type {HTMLStyleElement} */ (existing);
  }
  const style = doc.createElement('style');
  style.id = 'hud-anchored-container-queries';
  style.textContent = ANCHORED_CONTAINER_CSS;
  (doc.head || doc.documentElement)?.appendChild(style);
  _anchoredStylesDocs.add(doc);
  return style;
}

/**
 * Checks whether native Popover API (`showPopover`/`hidePopover`) is supported.
 * @param {HTMLElement | null} [el]
 * @returns {boolean}
 */
export function supportsNativePopover(el = null) {
  if (typeof HTMLElement === 'undefined' || !('popover' in HTMLElement.prototype)) {
    return false;
  }
  if (el) {
    return typeof el.showPopover === 'function' && typeof el.hidePopover === 'function';
  }
  return typeof HTMLElement.prototype.showPopover === 'function';
}

/**
 * Probes whether the runtime natively recognizes `popover="hint"`.
 * Safari currently falls back to `manual` for unrecognized popover values.
 * @param {Document | null} [doc]
 * @returns {boolean}
 */
export function supportsHintPopover(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.createElement !== 'function') return false;
  try {
    const probe = doc.createElement('div');
    probe.popover = 'hint';
    return probe.popover === 'hint';
  } catch {
    return false;
  }
}

/**
 * Checks whether CSS Anchor Positioning (`position-area` + `anchor-name`) is supported.
 * @returns {boolean}
 */
export function supportsAnchorPositioning() {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return CSS.supports('position-area', 'block-start') && CSS.supports('anchor-name', '--a');
}

/**
 * Checks whether HTML Interest Invokers (`interestfor`) are supported natively.
 * @returns {boolean}
 */
export function supportsInterestFor() {
  if (typeof HTMLButtonElement === 'undefined') return false;
  return 'interestForElement' in HTMLButtonElement.prototype;
}

/**
 * Returns whether a popover element is currently open via `:popover-open` or `.is-open` fallback.
 * @param {HTMLElement | null} popoverEl
 * @returns {boolean}
 */
export function isPopoverOpen(popoverEl) {
  if (!popoverEl) return false;
  try {
    if (typeof popoverEl.matches === 'function' && popoverEl.matches(':popover-open')) {
      return true;
    }
  } catch {
    // Ignore environments without :popover-open selector support
  }
  return popoverEl.classList?.contains('is-open') ?? false;
}

/**
 * Opens a popover natively (`showPopover({ source })` when supported), falling back to `.is-open`.
 * @param {HTMLElement | null} popoverEl
 * @param {HTMLElement | null} [triggerEl]
 * @returns {boolean}
 */
export function openPopover(popoverEl, triggerEl = null) {
  if (!popoverEl) return false;
  popoverEl.removeAttribute('hidden');
  if (supportsNativePopover(popoverEl)) {
    try {
      if (!isPopoverOpen(popoverEl)) {
        if (triggerEl) {
          try {
            popoverEl.showPopover({ source: triggerEl });
          } catch {
            popoverEl.showPopover();
          }
        } else {
          popoverEl.showPopover();
        }
      }
      return true;
    } catch {
      popoverEl.classList.add('is-open');
      return true;
    }
  }
  popoverEl.classList.add('is-open');
  return true;
}

/**
 * Closes a popover natively (`hidePopover()` when supported) and clears fallback `.is-open`.
 * @param {HTMLElement | null} popoverEl
 * @returns {boolean}
 */
export function closePopover(popoverEl) {
  if (!popoverEl) return false;
  popoverEl.classList.remove('is-open');
  if (supportsNativePopover(popoverEl)) {
    try {
      if (isPopoverOpen(popoverEl)) {
        popoverEl.hidePopover();
      }
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Toggles a popover natively (`togglePopover`) or via `.is-open` fallback.
 * @param {HTMLElement | null} popoverEl
 * @param {HTMLElement | null} [triggerEl]
 * @returns {boolean} Next open state.
 */
export function togglePopover(popoverEl, triggerEl = null) {
  if (!popoverEl) return false;
  if (isPopoverOpen(popoverEl)) {
    closePopover(popoverEl);
    return false;
  }
  openPopover(popoverEl, triggerEl);
  return true;
}

/**
 * Mandatory Safari `popover="hint"` guard.
 * When `popover="hint"` is unsupported (coerced to `manual` by Safari), installs a capturing
 * `beforetoggle` listener on `root` that upgrades `popover="hint"` elements to `popover="auto"`
 * before opening so light-dismiss and Escape never get stuck in `manual` mode.
 * @param {Document | HTMLElement | null} [root]
 * @returns {() => void} Cleanup callback.
 */
export function installSafariHintGuard(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.addEventListener !== 'function') {
    return () => {};
  }
  const doc = /** @type {Document} */ ('createElement' in root ? root : root.ownerDocument) || null;
  installAnchoredContainerQueries(doc);
  if (_guardedRoots.has(root)) {
    return () => {};
  }

  if (supportsHintPopover(doc)) {
    return () => {};
  }

  /** @param {Event} event */
  const onBeforeToggle = (event) => {
    const toggleEvt = /** @type {ToggleEvent} */ (event);
    if (toggleEvt.newState !== 'open') return;
    const target = /** @type {HTMLElement | null} */ (event.target);
    if (!target || typeof target.getAttribute !== 'function') return;
    const attr = target.getAttribute('popover');
    if (attr === 'hint' || target.dataset?.popoverOrig === 'hint') {
      if (target.dataset) {
        target.dataset.popoverOrig = 'hint';
        target.dataset.safariHintCoerced = '1';
      }
      target.setAttribute('popover', 'auto');
    }
  };

  root.addEventListener('beforetoggle', onBeforeToggle, { capture: true });
  _guardedRoots.add(root);

  return () => {
    root.removeEventListener('beforetoggle', onBeforeToggle, { capture: true });
    _guardedRoots.delete(root);
  };
}

/**
 * Wires upfront WCAG 1.4.13 / 3.2.1 ARIA attributes and capturing `toggle` listeners.
 * - For `kind: 'tooltip' | 'hint'`: ensures `role="tooltip"` on `popoverEl`, sets upfront
 *   `aria-describedby` on `triggerEl`, and syncs `aria-hidden` without moving focus.
 * - For `kind: 'auto' | 'dialog' | 'toggletip' | 'menu'`: sets `aria-controls` and
 *   `aria-expanded` upfront on `triggerEl` and syncs `aria-expanded` via a capturing `toggle`
 *   listener (because `toggle` events do not bubble).
 * @param {HTMLElement | null} triggerEl
 * @param {HTMLElement | null} popoverEl
 * @param {{ kind?: 'tooltip' | 'hint' | 'auto' | 'dialog' | 'toggletip' | 'menu' }} [options]
 * @returns {() => void} Cleanup callback.
 */
export function wirePopoverAria(triggerEl, popoverEl, { kind = 'tooltip' } = {}) {
  if (!triggerEl || !popoverEl) {
    return () => {};
  }

  if (!popoverEl.id) {
    popoverEl.id = `hud-popover-${++_popoverUid}`;
  }

  const isHint = kind === 'tooltip' || kind === 'hint';
  if (isHint) {
    if (!popoverEl.hasAttribute('role')) {
      popoverEl.setAttribute('role', 'tooltip');
    }
    const existingDesc = (triggerEl.getAttribute('aria-describedby') || '').trim();
    const tokens = existingDesc ? existingDesc.split(/\s+/) : [];
    if (!tokens.includes(popoverEl.id)) {
      tokens.push(popoverEl.id);
      triggerEl.setAttribute('aria-describedby', tokens.join(' '));
    }
    popoverEl.setAttribute('aria-hidden', isPopoverOpen(popoverEl) ? 'false' : 'true');

    /** @param {Event} event */
    const onHintToggle = (event) => {
      const toggleEvt = /** @type {ToggleEvent} */ (event);
      const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(popoverEl);
      popoverEl.setAttribute('aria-hidden', open ? 'false' : 'true');
    };
    popoverEl.addEventListener('toggle', onHintToggle, { capture: true });
    return () => {
      popoverEl.removeEventListener('toggle', onHintToggle, { capture: true });
    };
  }

  if (kind === 'dialog' && !popoverEl.hasAttribute('role')) {
    popoverEl.setAttribute('role', 'dialog');
  }
  if (!triggerEl.hasAttribute('aria-controls')) {
    triggerEl.setAttribute('aria-controls', popoverEl.id);
  }
  if (kind === 'dialog' && !triggerEl.hasAttribute('aria-haspopup')) {
    triggerEl.setAttribute('aria-haspopup', 'dialog');
  }
  triggerEl.setAttribute('aria-expanded', String(isPopoverOpen(popoverEl)));

  /** @param {Event} event */
  const onAutoToggle = (event) => {
    const toggleEvt = /** @type {ToggleEvent} */ (event);
    const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(popoverEl);
    triggerEl.setAttribute('aria-expanded', String(open));
    if (kind === 'toggletip') {
      popoverEl.setAttribute('aria-hidden', open ? 'false' : 'true');
    }
  };
  popoverEl.addEventListener('toggle', onAutoToggle, { capture: true });

  return () => {
    popoverEl.removeEventListener('toggle', onAutoToggle, { capture: true });
  };
}

/**
 * Computes and applies viewport-clamped fixed coordinates when CSS Anchor Positioning
 * (`position-area`) is unavailable (e.g. Firefox, Safari, JSDOM).
 * Also updates `data-fallback-placement` so directional pointer arrows flip cleanly.
 * @param {HTMLElement | null} triggerEl
 * @param {HTMLElement | null} popoverEl
 * @param {{ placement?: 'top' | 'bottom' | 'bottom-start' | 'bottom-end' | 'left' | 'right', gap?: number, margin?: number, rightReserve?: number }} [options]
 * @returns {{ left: number, top: number, placement: string } | null}
 */
export function positionAnchoredFallback(triggerEl, popoverEl, options = {}) {
  if (!triggerEl || !popoverEl || typeof triggerEl.getBoundingClientRect !== 'function') {
    return null;
  }
  const { placement = 'top', gap = 8, margin = 12, rightReserve = 0 } = options;

  const rect = triggerEl.getBoundingClientRect();
  const popRect = popoverEl.getBoundingClientRect();
  const popW = popoverEl.offsetWidth || popRect.width || 280;
  const popH = popoverEl.offsetHeight || popRect.height || 140;
  const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;

  let actualPlacement = placement;
  let left = rect.left;
  let top = rect.top;

  if (placement === 'left') {
    const maxRightX = vw - rightReserve - popW - margin;
    const preferredLeft = Math.min(rect.left - popW - gap, maxRightX);
    if (preferredLeft < margin && rect.right + gap + popW <= vw - margin) {
      actualPlacement = 'right';
      left = rect.right + gap;
    } else {
      actualPlacement = 'left';
      left = Math.max(margin, preferredLeft);
    }
    top = Math.min(Math.max(margin, rect.top - 8), Math.max(margin, vh - popH - margin));
  } else if (placement === 'right') {
    const preferredLeft = rect.right + gap;
    if (preferredLeft + popW > vw - margin && rect.left - gap - popW >= margin) {
      actualPlacement = 'left';
      left = rect.left - gap - popW;
    } else {
      actualPlacement = 'right';
      left = Math.min(Math.max(margin, preferredLeft), Math.max(margin, vw - popW - margin));
    }
    top = Math.min(Math.max(margin, rect.top - 8), Math.max(margin, vh - popH - margin));
  } else if (placement === 'bottom' || placement === 'bottom-start' || placement === 'bottom-end') {
    const preferredTop = rect.bottom + gap;
    if (preferredTop + popH > vh - margin && rect.top - gap - popH >= margin) {
      actualPlacement = 'top';
      top = rect.top - gap - popH;
    } else {
      actualPlacement = 'bottom';
      top = Math.min(Math.max(margin, preferredTop), Math.max(margin, vh - popH - margin));
    }
    const rawLeft =
      placement === 'bottom-end'
        ? rect.right - popW
        : placement === 'bottom-start'
          ? rect.left
          : rect.left + rect.width / 2 - popW / 2;
    left = Math.min(Math.max(margin, rawLeft), Math.max(margin, vw - popW - margin));
  } else {
    const preferredTop = rect.top - popH - gap;
    if (preferredTop < margin && rect.bottom + gap + popH <= vh - margin) {
      actualPlacement = 'bottom';
      top = rect.bottom + gap;
    } else {
      actualPlacement = 'top';
      top = Math.max(margin, preferredTop);
    }
    const rawLeft = rect.left + rect.width / 2 - popW / 2;
    left = Math.min(Math.max(margin, rawLeft), Math.max(margin, vw - popW - margin));
  }

  const roundedLeft = Math.round(left);
  const roundedTop = Math.round(top);
  popoverEl.dataset.fallbackPositioned = '1';
  popoverEl.dataset.fallbackPlacement = actualPlacement;
  popoverEl.style.left = `${roundedLeft}px`;
  popoverEl.style.top = `${roundedTop}px`;
  return { left: roundedLeft, top: roundedTop, placement: actualPlacement };
}

function getHoverController(popoverEl) {
  let ctrl = _hoverControllers.get(popoverEl);
  if (ctrl) return ctrl;

  ctrl = {
    triggers: new Map(),
    activeTrigger: null,
    showTimer: null,
    hideTimer: null,
    isOpen: false,
    lastClosedAt: 0,
    boundPopover: false,
  };
  _hoverControllers.set(popoverEl, ctrl);
  return ctrl;
}

function clearDynamicAnchor(popoverEl) {
  const prev = _activeAnchorByPopover.get(popoverEl);
  if (prev && prev.style) {
    prev.style.removeProperty('anchor-name');
  }
  _activeAnchorByPopover.delete(popoverEl);
}

function setDynamicAnchor(popoverEl, triggerEl) {
  const prev = _activeAnchorByPopover.get(popoverEl);
  if (prev && prev !== triggerEl && prev.style) {
    prev.style.removeProperty('anchor-name');
  }
  if (triggerEl && triggerEl.style) {
    triggerEl.style.setProperty('anchor-name', '--hud-active-anchor');
    _activeAnchorByPopover.set(popoverEl, triggerEl);
  }
}

/**
 * Attaches declarative `interestfor` + `popover="hint"` tooltip behavior with:
 * - Upfront ARIA wiring (`wirePopoverAria`)
 * - Native `interest` event content updating when `interestfor` is supported
 * - Clean JS hover/focus fallback with WCAG 1.4.13 hoverable + dismissible semantics
 * - Instant sibling hover sweep across triggers sharing the same `popoverEl`
 * - CSS Anchor Positioning (`--hud-active-anchor` / implicit anchor) or `positionAnchoredFallback`
 *
 * @param {HTMLElement | null} triggerEl
 * @param {HTMLElement | null} popoverEl
 * @param {((trigger: HTMLElement, popover: HTMLElement) => void) | null} [contentUpdater]
 * @param {{ placement?: 'top' | 'bottom' | 'bottom-start' | 'bottom-end' | 'left' | 'right', gap?: number, margin?: number, rightReserve?: number, startDelayMs?: number, endDelayMs?: number, sweepWindowMs?: number, toggletip?: boolean }} [options]
 * @returns {() => void} Cleanup callback.
 */
export function attachFallbackTooltip(triggerEl, popoverEl, contentUpdater = null, options = {}) {
  if (!triggerEl || !popoverEl) {
    return () => {};
  }

  const {
    placement = 'top',
    gap = 8,
    margin = 12,
    rightReserve = 0,
    startDelayMs = 180,
    endDelayMs = 100,
    sweepWindowMs = 220,
    toggletip = false,
  } = options;

  if (!popoverEl.hasAttribute('popover')) {
    popoverEl.setAttribute('popover', 'hint');
  }
  if (!popoverEl.id) {
    popoverEl.id = `hud-popover-${++_popoverUid}`;
  }

  triggerEl.setAttribute('interestfor', popoverEl.id);
  if (toggletip) {
    triggerEl.setAttribute('popovertarget', popoverEl.id);
    triggerEl.setAttribute('popovertargetaction', 'show');
  }
  if (triggerEl.hasAttribute('title')) {
    const nativeTitle = triggerEl.getAttribute('title');
    if (nativeTitle && !triggerEl.dataset.tooltip) {
      triggerEl.dataset.tooltip = nativeTitle;
    }
    triggerEl.removeAttribute('title');
  }

  const ariaCleanup = wirePopoverAria(triggerEl, popoverEl, { kind: toggletip ? 'toggletip' : 'tooltip' });
  const ctrl = getHoverController(popoverEl);
  const entry = { contentUpdater, options: { placement, gap, margin, rightReserve } };
  ctrl.triggers.set(triggerEl, entry);

  const nativeInterest = supportsInterestFor();
  const nativeAnchor = supportsAnchorPositioning();

  const applyContentAndPosition = (targetTrigger, triggerEntry) => {
    const opts = triggerEntry?.options || { placement, gap, margin, rightReserve };
    popoverEl.dataset.placement = opts.placement || 'top';
    triggerEntry?.contentUpdater?.(targetTrigger, popoverEl);
    if (nativeAnchor) {
      delete popoverEl.dataset.fallbackPositioned;
      delete popoverEl.dataset.fallbackPlacement;
      popoverEl.style.left = '';
      popoverEl.style.top = '';
      setDynamicAnchor(popoverEl, targetTrigger);
    } else {
      clearDynamicAnchor(popoverEl);
      positionAnchoredFallback(targetTrigger, popoverEl, opts);
    }
  };

  const hideNow = () => {
    if (ctrl.showTimer) {
      clearTimeout(ctrl.showTimer);
      ctrl.showTimer = null;
    }
    if (ctrl.hideTimer) {
      clearTimeout(ctrl.hideTimer);
      ctrl.hideTimer = null;
    }
    if (ctrl.activeTrigger) {
      ctrl.activeTrigger.classList.remove('interest-source');
    }
    ctrl.activeTrigger = null;
    if (ctrl.isOpen) {
      ctrl.lastClosedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
    ctrl.isOpen = false;
    clearDynamicAnchor(popoverEl);
    popoverEl.setAttribute('aria-hidden', 'true');
    closePopover(popoverEl);
  };

  const scheduleHide = () => {
    if (ctrl.showTimer) {
      clearTimeout(ctrl.showTimer);
      ctrl.showTimer = null;
    }
    if (ctrl.hideTimer) clearTimeout(ctrl.hideTimer);
    ctrl.hideTimer = setTimeout(() => {
      ctrl.hideTimer = null;
      hideNow();
    }, endDelayMs);
  };

  const showFor = (targetTrigger) => {
    const triggerEntry = ctrl.triggers.get(targetTrigger) || entry;
    if (ctrl.hideTimer) {
      clearTimeout(ctrl.hideTimer);
      ctrl.hideTimer = null;
    }
    if (ctrl.activeTrigger && ctrl.activeTrigger !== targetTrigger) {
      ctrl.activeTrigger.classList.remove('interest-source');
    }
    ctrl.activeTrigger = targetTrigger;
    targetTrigger.classList.add('interest-source');

    applyContentAndPosition(targetTrigger, triggerEntry);
    popoverEl.setAttribute('aria-hidden', 'false');
    openPopover(popoverEl, targetTrigger);
    if (!nativeAnchor) {
      positionAnchoredFallback(targetTrigger, popoverEl, triggerEntry.options);
    }
    ctrl.isOpen = true;
  };

  if (!ctrl.boundPopover) {
    ctrl.boundPopover = true;

    if (nativeInterest) {
      popoverEl.addEventListener('interest', (event) => {
        const source = /** @type {HTMLElement | null} */ (/** @type {any} */ (event).source || ctrl.activeTrigger);
        if (!source) return;
        const triggerEntry = ctrl.triggers.get(source);
        if (ctrl.activeTrigger && ctrl.activeTrigger !== source) {
          ctrl.activeTrigger.classList.remove('interest-source');
        }
        ctrl.activeTrigger = source;
        source.classList.add('interest-source');
        ctrl.isOpen = true;
        applyContentAndPosition(source, triggerEntry);
      });
      popoverEl.addEventListener('loseinterest', () => {
        if (ctrl.activeTrigger) {
          ctrl.activeTrigger.classList.remove('interest-source');
        }
        ctrl.activeTrigger = null;
        ctrl.isOpen = false;
        ctrl.lastClosedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        clearDynamicAnchor(popoverEl);
      });
    } else {
      popoverEl.addEventListener('pointerenter', () => {
        if (ctrl.hideTimer) {
          clearTimeout(ctrl.hideTimer);
          ctrl.hideTimer = null;
        }
      });
      popoverEl.addEventListener('pointerleave', () => {
        scheduleHide();
      });
      if (typeof document !== 'undefined') {
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && (ctrl.isOpen || isPopoverOpen(popoverEl))) {
            hideNow();
          }
        });
      }
    }

    popoverEl.addEventListener(
      'toggle',
      (event) => {
        const toggleEvt = /** @type {ToggleEvent} */ (event);
        const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(popoverEl);
        if (!open) {
          if (ctrl.activeTrigger) {
            ctrl.activeTrigger.classList.remove('interest-source');
          }
          ctrl.activeTrigger = null;
          ctrl.isOpen = false;
          ctrl.lastClosedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
          clearDynamicAnchor(popoverEl);
        }
      },
      { capture: true }
    );
  }

  const onPointerEnter = () => {
    if (nativeInterest) {
      if (ctrl.activeTrigger && ctrl.activeTrigger !== triggerEl) {
        ctrl.activeTrigger.classList.remove('interest-source');
      }
      ctrl.activeTrigger = triggerEl;
      triggerEl.classList.add('interest-source');
      return;
    }
    if (ctrl.hideTimer) {
      clearTimeout(ctrl.hideTimer);
      ctrl.hideTimer = null;
    }
    if (ctrl.showTimer) {
      clearTimeout(ctrl.showTimer);
      ctrl.showTimer = null;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const shouldSweepInstantly = ctrl.isOpen || now - ctrl.lastClosedAt <= sweepWindowMs || startDelayMs <= 0;
    if (shouldSweepInstantly) {
      showFor(triggerEl);
    } else {
      ctrl.showTimer = setTimeout(() => {
        ctrl.showTimer = null;
        showFor(triggerEl);
      }, startDelayMs);
    }
  };

  const onPointerLeave = () => {
    if (nativeInterest) return;
    scheduleHide();
  };

  const onFocusIn = () => {
    if (nativeInterest) {
      ctrl.activeTrigger = triggerEl;
      triggerEl.classList.add('interest-source');
      return;
    }
    showFor(triggerEl);
  };

  const onFocusOut = () => {
    if (nativeInterest) return;
    scheduleHide();
  };

  triggerEl.addEventListener('pointerenter', onPointerEnter);
  triggerEl.addEventListener('pointerleave', onPointerLeave);
  triggerEl.addEventListener('focusin', onFocusIn);
  triggerEl.addEventListener('focusout', onFocusOut);

  return () => {
    ariaCleanup();
    triggerEl.removeEventListener('pointerenter', onPointerEnter);
    triggerEl.removeEventListener('pointerleave', onPointerLeave);
    triggerEl.removeEventListener('focusin', onFocusIn);
    triggerEl.removeEventListener('focusout', onFocusOut);
    triggerEl.classList.remove('interest-source');
    ctrl.triggers.delete(triggerEl);
    if (ctrl.activeTrigger === triggerEl) {
      hideNow();
    }
  };
}

/**
 * Live-refreshes an open tooltip popover using its active trigger's registered `contentUpdater`.
 * @param {HTMLElement | null} popoverEl
 * @returns {boolean} True if refreshed.
 */
export function refreshActiveTooltip(popoverEl) {
  if (!popoverEl) return false;
  const ctrl = _hoverControllers.get(popoverEl);
  if (!ctrl || !ctrl.activeTrigger || (!ctrl.isOpen && !isPopoverOpen(popoverEl))) {
    return false;
  }
  const entry = ctrl.triggers.get(ctrl.activeTrigger);
  if (!entry?.contentUpdater) return false;
  entry.contentUpdater(ctrl.activeTrigger, popoverEl);
  if (!supportsAnchorPositioning()) {
    positionAnchoredFallback(ctrl.activeTrigger, popoverEl, entry.options);
  }
  return true;
}
