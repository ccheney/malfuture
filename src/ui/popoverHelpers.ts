import { listenerOptions, disposeDom } from './lifetime.js';
/**
 * Native Popover API, Interest Invokers (`interestfor`), CSS Anchor Positioning
 * feature detection, Safari `popover="hint"` guard, WCAG 1.4.13 / 3.2.1 ARIA
 * wiring, and cross-browser positioning/sweep fallbacks.
 */

export type PopoverKind = 'tooltip' | 'hint' | 'auto' | 'dialog' | 'toggletip' | 'menu';
export type PopoverPlacement = 'top' | 'bottom' | 'bottom-start' | 'bottom-end' | 'left' | 'right';

export interface PopoverPositionOptions {
  placement?: PopoverPlacement;
  gap?: number;
  margin?: number;
  rightReserve?: number;
}

export interface AttachTooltipOptions extends PopoverPositionOptions {
  startDelayMs?: number;
  endDelayMs?: number;
  sweepWindowMs?: number;
  toggletip?: boolean;
}

export type TooltipContentUpdater = (trigger: HTMLElement, popover: HTMLElement) => void;

interface HoverTriggerEntry {
  contentUpdater: TooltipContentUpdater | null;
  options: PopoverPositionOptions;
}

interface SharedPopoverAriaState {
  hintRefs: number;
  expandedTriggers: Map<HTMLElement, PopoverKind>;
  bound: boolean;
  onToggle: (event: Event) => void;
}

interface HoverController {
  triggers: Map<HTMLElement, HoverTriggerEntry>;
  activeTrigger: HTMLElement | null;
  appliedSource: HTMLElement | null;
  activeIsNative: boolean;
  showTimer: ReturnType<typeof setTimeout> | null;
  hideTimer: ReturnType<typeof setTimeout> | null;
  isOpen: boolean;
  lastClosedAt: number;
  boundPopover: boolean;
}

let _popoverUid = 0;
const _guardedRoots = new WeakSet<Document | HTMLElement>();
const _anchoredStylesDocs = new WeakSet<Document>();
const _popoverAriaStates = new WeakMap<HTMLElement, SharedPopoverAriaState>();
const _hoverControllers = new WeakMap<HTMLElement, HoverController>();
const _activeAnchorByPopover = new WeakMap<HTMLElement, HTMLElement>();
const HUD_ACTIVE_ANCHOR = '--hud-active-anchor';

const ANCHORED_CONTAINER_CSS = `
@supports (container-type: anchored) {
  .build-info-card[popover],
  .hud-tooltip-popover[popover] {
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
    .hud-tooltip-popover[data-placement='top']::after {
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

  @container anchored(fallback: flip-inline flip-block) {
    .build-info-card[data-placement='left']::after {
      left: auto;
      right: 100%;
      top: auto;
      bottom: 16px;
      border-left-color: transparent;
      border-right-color: rgba(44, 246, 255, 0.55);
    }

    .build-info-card[data-placement='top']::after,
    .hud-tooltip-popover[data-placement='top']::after {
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

  @container anchored(fallback: flip-block flip-inline) {
    .build-info-card[data-placement='left']::after {
      left: auto;
      right: 100%;
      top: auto;
      bottom: 16px;
      border-left-color: transparent;
      border-right-color: rgba(44, 246, 255, 0.55);
    }

    .build-info-card[data-placement='top']::after,
    .hud-tooltip-popover[data-placement='top']::after {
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
export function installAnchoredContainerQueries(
  doc: Document | null = typeof document !== 'undefined' ? document : null
): HTMLStyleElement | null {
  if (!doc || typeof doc.createElement !== 'function') return null;
  if (_anchoredStylesDocs.has(doc)) {
    return doc.getElementById('hud-anchored-container-queries') as HTMLStyleElement | null;
  }
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function' || !CSS.supports('container-type', 'anchored')) {
    return null;
  }
  const existing = doc.getElementById('hud-anchored-container-queries');
  if (existing) {
    _anchoredStylesDocs.add(doc);
    return existing as HTMLStyleElement;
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
 */
export function supportsNativePopover(el: HTMLElement | null = null): boolean {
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
 */
export function supportsHintPopover(doc: Document | null = typeof document !== 'undefined' ? document : null): boolean {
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
 */
export function supportsAnchorPositioning(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return CSS.supports('position-area', 'block-start') && CSS.supports('anchor-name', '--a');
}

/**
 * Checks whether HTML Interest Invokers (`interestfor`) are supported natively.
 */
export function supportsInterestFor(): boolean {
  if (typeof HTMLButtonElement === 'undefined') return false;
  return 'interestForElement' in HTMLButtonElement.prototype;
}

/**
 * Returns whether a popover element is currently open via `:popover-open` or `.is-open` fallback.
 */
export function isPopoverOpen(popoverEl: HTMLElement | null): boolean {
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
 */
export function openPopover(popoverEl: HTMLElement | null, triggerEl: HTMLElement | null = null): boolean {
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
 */
export function closePopover(popoverEl: HTMLElement | null): boolean {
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
 */
export function togglePopover(popoverEl: HTMLElement | null, triggerEl: HTMLElement | null = null): boolean {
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
 */
export function installSafariHintGuard(
  root: Document | HTMLElement | null = typeof document !== 'undefined' ? document : null
): () => void {
  if (!root || typeof root.addEventListener !== 'function') {
    return () => {};
  }
  const doc: Document | null = ('createElement' in root ? root : root.ownerDocument) || null;
  installAnchoredContainerQueries(doc);
  if (_guardedRoots.has(root)) {
    return () => {};
  }

  if (supportsHintPopover(doc)) {
    return () => {};
  }

  const onBeforeToggle = (event: Event) => {
    const toggleEvt = event as ToggleEvent;
    if (toggleEvt.newState !== 'open') return;
    const target = event.target as HTMLElement | null;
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

function getSharedPopoverAriaState(popoverEl: HTMLElement): SharedPopoverAriaState {
  let state = _popoverAriaStates.get(popoverEl);
  if (state) return state;

  const expandedTriggers = new Map<HTMLElement, PopoverKind>();
  state = {
    hintRefs: 0,
    expandedTriggers,
    bound: false,
    onToggle: (event: Event) => {
      const toggleEvt = event as ToggleEvent & { source?: HTMLElement | null };
      const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(popoverEl);
      const current = _popoverAriaStates.get(popoverEl);
      if (!current) return;

      let hasToggletip = false;
      const source = toggleEvt.source ?? null;
      const sourceTracked = Boolean(source && current.expandedTriggers.has(source));

      for (const [trg, trgKind] of current.expandedTriggers) {
        if (trgKind === 'toggletip') hasToggletip = true;
        const expanded = open ? (sourceTracked ? trg === source : true) : false;
        trg.setAttribute('aria-expanded', String(expanded));
      }

      if (current.hintRefs > 0 || hasToggletip) {
        popoverEl.setAttribute('aria-hidden', open ? 'false' : 'true');
      }
    },
  };
  _popoverAriaStates.set(popoverEl, state);
  return state;
}

function maybeUnbindSharedPopoverAria(popoverEl: HTMLElement, state: SharedPopoverAriaState): void {
  if (state.hintRefs === 0 && state.expandedTriggers.size === 0 && state.bound) {
    popoverEl.removeEventListener('toggle', state.onToggle, { capture: true });
    state.bound = false;
  }
}

/**
 * Wires upfront WCAG 1.4.13 / 3.2.1 ARIA attributes and a single shared capturing `toggle` listener per popover.
 */
export function wirePopoverAria(
  triggerEl: HTMLElement | null,
  popoverEl: HTMLElement | null,
  { kind = 'tooltip' }: { kind?: PopoverKind } = {}
): () => void {
  if (!triggerEl || !popoverEl) {
    return () => {};
  }

  if (!popoverEl.id) {
    popoverEl.id = `hud-popover-${++_popoverUid}`;
  }

  const state = getSharedPopoverAriaState(popoverEl);
  if (!state.bound) {
    popoverEl.addEventListener('toggle', state.onToggle, { capture: true });
    state.bound = true;
  }

  const isHint = kind === 'tooltip' || kind === 'hint';
  let cleaned = false;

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
    state.hintRefs += 1;

    return () => {
      if (cleaned) return;
      cleaned = true;
      state.hintRefs = Math.max(0, state.hintRefs - 1);
      maybeUnbindSharedPopoverAria(popoverEl, state);
    };
  }

  if (kind === 'dialog' && !popoverEl.hasAttribute('role')) {
    popoverEl.setAttribute('role', 'dialog');
  } else if (kind === 'toggletip' && !popoverEl.hasAttribute('role')) {
    popoverEl.setAttribute('role', 'tooltip');
  }
  if (!triggerEl.hasAttribute('aria-controls')) {
    triggerEl.setAttribute('aria-controls', popoverEl.id);
  }
  if (kind === 'dialog' && !triggerEl.hasAttribute('aria-haspopup')) {
    triggerEl.setAttribute('aria-haspopup', 'dialog');
  }
  const currentlyOpen = isPopoverOpen(popoverEl);
  triggerEl.setAttribute('aria-expanded', String(currentlyOpen));
  if (kind === 'toggletip') {
    popoverEl.setAttribute('aria-hidden', currentlyOpen ? 'false' : 'true');
  }

  state.expandedTriggers.set(triggerEl, kind);

  return () => {
    if (cleaned) return;
    cleaned = true;
    state.expandedTriggers.delete(triggerEl);
    maybeUnbindSharedPopoverAria(popoverEl, state);
  };
}

/**
 * Computes and applies viewport-clamped fixed coordinates when CSS Anchor Positioning
 * (`position-area`) is unavailable (e.g. Firefox, Safari, JSDOM).
 * Also updates `data-fallback-placement` so directional pointer arrows flip cleanly.
 */
export function positionAnchoredFallback(
  triggerEl: HTMLElement | null,
  popoverEl: HTMLElement | null,
  options: PopoverPositionOptions = {}
): { left: number; top: number; placement: PopoverPlacement } | null {
  if (!triggerEl || !popoverEl || typeof triggerEl.getBoundingClientRect !== 'function') {
    return null;
  }
  const { placement = 'top', gap = 8, margin = 12, rightReserve = 0 } = options;

  const rect = triggerEl.getBoundingClientRect();
  const popRect = popoverEl.getBoundingClientRect();
  let popZoom = 1;
  let cssW = NaN;
  let cssH = NaN;
  if (typeof Element !== 'undefined' && popoverEl instanceof Element && typeof getComputedStyle === 'function') {
    try {
      const computed = getComputedStyle(popoverEl);
      const parsedZoom = Number.parseFloat(computed.zoom);
      if (Number.isFinite(parsedZoom) && parsedZoom > 0) popZoom = parsedZoom;
      if ((!popoverEl.offsetWidth && !popRect.width) || (!popoverEl.offsetHeight && !popRect.height)) {
        cssW = parseFloat(computed.width);
        cssH = parseFloat(computed.height) || parseFloat(computed.maxHeight);
      }
    } catch {
      // Ignore non-DOM mock elements
    }
  }
  const popW =
    popRect.width ||
    (popoverEl.offsetWidth ? popoverEl.offsetWidth * popZoom : 0) ||
    (Number.isFinite(cssW) && cssW > 0 ? cssW * popZoom : 280 * popZoom);
  const popH =
    popRect.height ||
    (popoverEl.offsetHeight ? popoverEl.offsetHeight * popZoom : 0) ||
    (Number.isFinite(cssH) && cssH > 0 ? cssH * popZoom : 140 * popZoom);
  const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;

  let actualPlacement: PopoverPlacement = placement;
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
  popoverEl.style.left = `${Math.round(left / popZoom)}px`;
  popoverEl.style.top = `${Math.round(top / popZoom)}px`;
  return { left: roundedLeft, top: roundedTop, placement: actualPlacement };
}

function getHoverController(popoverEl: HTMLElement): HoverController {
  let ctrl = _hoverControllers.get(popoverEl);
  if (ctrl) return ctrl;

  ctrl = {
    triggers: new Map(),
    activeTrigger: null,
    appliedSource: null,
    activeIsNative: false,
    showTimer: null,
    hideTimer: null,
    isOpen: false,
    lastClosedAt: 0,
    boundPopover: false,
  };
  _hoverControllers.set(popoverEl, ctrl);
  return ctrl;
}

function clearDynamicAnchor(popoverEl: HTMLElement): void {
  const prev = _activeAnchorByPopover.get(popoverEl);
  if (prev && prev.style) {
    prev.style.removeProperty('anchor-name');
  }
  _activeAnchorByPopover.delete(popoverEl);
}

/**
 * The anchor names a trigger already carries, without the shared tooltip name. A trigger that also opens its own
 * popover (the jukebox and alloy market buttons) names itself in the stylesheet, and that popover's
 * `position-anchor` needs the name to stay.
 */
function ownAnchorNames(triggerEl: HTMLElement): string[] {
  if (typeof getComputedStyle !== 'function') return [];
  let value = '';
  try {
    value = getComputedStyle(triggerEl).getPropertyValue('anchor-name') || '';
  } catch {
    return [];
  }
  return value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.startsWith('--') && name !== HUD_ACTIVE_ANCHOR);
}

function setDynamicAnchor(popoverEl: HTMLElement, triggerEl: HTMLElement): void {
  const prev = _activeAnchorByPopover.get(popoverEl);
  if (prev && prev !== triggerEl && prev.style) {
    prev.style.removeProperty('anchor-name');
  }
  if (triggerEl && triggerEl.style) {
    // An inline `anchor-name` replaces the stylesheet value, so keep the trigger's own names in the list.
    const names = [...ownAnchorNames(triggerEl), HUD_ACTIVE_ANCHOR];
    triggerEl.style.setProperty('anchor-name', names.join(', '));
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
 */
export function attachFallbackTooltip(
  triggerEl: HTMLElement | null,
  popoverEl: HTMLElement | null,
  contentUpdater: TooltipContentUpdater | null = null,
  options: AttachTooltipOptions = {}
): () => void {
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
  const entry: HoverTriggerEntry = { contentUpdater, options: { placement, gap, margin, rightReserve } };
  ctrl.triggers.set(triggerEl, entry);

  const nativeInterest = supportsInterestFor() && 'interestForElement' in triggerEl;
  const nativeAnchor = supportsAnchorPositioning();

  const applyContentAndPosition = (targetTrigger: HTMLElement, triggerEntry: HoverTriggerEntry | undefined) => {
    const opts = triggerEntry?.options || { placement, gap, margin, rightReserve };
    ctrl.appliedSource = targetTrigger;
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
    ctrl.appliedSource = null;
    ctrl.activeIsNative = false;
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

  const showFor = (targetTrigger: HTMLElement) => {
    const triggerEntry = ctrl.triggers.get(targetTrigger) || entry;
    if (ctrl.hideTimer) {
      clearTimeout(ctrl.hideTimer);
      ctrl.hideTimer = null;
    }
    if (ctrl.activeTrigger && ctrl.activeTrigger !== targetTrigger) {
      ctrl.activeTrigger.classList.remove('interest-source');
    }
    ctrl.activeTrigger = targetTrigger;
    ctrl.activeIsNative = false;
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

    const clearOpenPopoverState = () => {
      if (ctrl.activeTrigger) {
        ctrl.activeTrigger.classList.remove('interest-source');
      }
      ctrl.activeTrigger = null;
      ctrl.appliedSource = null;
      ctrl.activeIsNative = false;
      ctrl.isOpen = false;
      ctrl.lastClosedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      clearDynamicAnchor(popoverEl);
    };

    if (supportsInterestFor()) {
      popoverEl.addEventListener(
        'interest',
        (event: Event) => {
          const source = (event as Event & { source?: HTMLElement | null }).source;
          if (!source) return;
          const triggerEntry = ctrl.triggers.get(source);
          if (ctrl.activeTrigger && ctrl.activeTrigger !== source) {
            ctrl.activeTrigger.classList.remove('interest-source');
          }
          ctrl.activeTrigger = source;
          ctrl.activeIsNative = true;
          source.classList.add('interest-source');
          ctrl.isOpen = true;
          applyContentAndPosition(source, triggerEntry);
        },
        listenerOptions(ctrl)
      );
      popoverEl.addEventListener('loseinterest', clearOpenPopoverState, listenerOptions(ctrl));
    }

    popoverEl.addEventListener(
      'pointerenter',
      () => {
        if (ctrl.activeIsNative) return;
        if (ctrl.hideTimer) {
          clearTimeout(ctrl.hideTimer);
          ctrl.hideTimer = null;
        }
      },
      listenerOptions(ctrl)
    );
    popoverEl.addEventListener(
      'pointerleave',
      () => {
        if (ctrl.activeIsNative) return;
        if (ctrl.activeTrigger && !ctrl.activeIsNative) {
          scheduleHide();
        }
      },
      listenerOptions(ctrl)
    );
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'keydown',
        (event: KeyboardEvent) => {
          if (ctrl.activeIsNative) return;
          if (event.key === 'Escape' && (ctrl.isOpen || isPopoverOpen(popoverEl))) {
            hideNow();
          }
        },
        listenerOptions(ctrl)
      );
    }

    popoverEl.addEventListener(
      'beforetoggle',
      (event: Event) => {
        const toggleEvt = event as ToggleEvent & { source?: HTMLElement | null };
        if (toggleEvt.newState !== 'open') return;
        const source = toggleEvt.source || ctrl.activeTrigger;
        if (!source || !ctrl.triggers.has(source)) return;
        const triggerEntry = ctrl.triggers.get(source);
        ctrl.activeTrigger = source;
        ctrl.isOpen = true;
        if (ctrl.appliedSource !== source) {
          applyContentAndPosition(source, triggerEntry);
        } else if (!nativeAnchor) {
          positionAnchoredFallback(source, popoverEl, triggerEntry?.options);
        }
      },
      listenerOptions(ctrl, { capture: true })
    );

    popoverEl.addEventListener(
      'toggle',
      (event: Event) => {
        const toggleEvt = event as ToggleEvent;
        const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(popoverEl);
        if (!open) {
          clearOpenPopoverState();
        }
      },
      listenerOptions(ctrl, { capture: true })
    );
  }

  const onPointerEnter = (event: Event) => {
    if (nativeInterest && event.isTrusted) return;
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

  const onPointerLeave = (event: Event) => {
    if (nativeInterest && event.isTrusted) return;
    scheduleHide();
  };

  const onFocusIn = () => {
    if (nativeInterest) return;
    showFor(triggerEl);
  };

  const onFocusOut = () => {
    if (nativeInterest) return;
    scheduleHide();
  };

  triggerEl.addEventListener('pointerenter', onPointerEnter);
  triggerEl.addEventListener('pointerleave', onPointerLeave);
  if (!nativeInterest) {
    triggerEl.addEventListener('focusin', onFocusIn);
    triggerEl.addEventListener('focusout', onFocusOut);
  }

  return () => {
    ariaCleanup();
    triggerEl.removeEventListener('pointerenter', onPointerEnter);
    triggerEl.removeEventListener('pointerleave', onPointerLeave);
    if (!nativeInterest) {
      triggerEl.removeEventListener('focusin', onFocusIn);
      triggerEl.removeEventListener('focusout', onFocusOut);
    }
    triggerEl.classList.remove('interest-source');
    ctrl.triggers.delete(triggerEl);
    if (!ctrl.triggers.size) {
      disposeDom(ctrl);
      _hoverControllers.delete(popoverEl);
    }
    if (ctrl.activeTrigger === triggerEl) {
      hideNow();
    }
  };
}

/**
 * Wires a dedicated toggletip button (`interestfor` + `popovertarget="show"` + click fallback)
 * with Safari `popover="hint"` coercion guard and WCAG `aria-expanded` synchronization.
 */
export function wireToggletipButton(
  triggerEl: HTMLElement | null,
  popoverEl: HTMLElement | null,
  contentUpdater: TooltipContentUpdater | null = null,
  options: Omit<AttachTooltipOptions, 'toggletip'> = {}
): () => void {
  if (!triggerEl || !popoverEl) {
    return () => {};
  }

  const doc = triggerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  installSafariHintGuard(doc);

  const detachTooltip = attachFallbackTooltip(triggerEl, popoverEl, contentUpdater, {
    ...options,
    toggletip: true,
  });

  const onClick = () => {
    if (supportsNativePopover(popoverEl)) return;
    const ctrl = getHoverController(popoverEl);
    const entry = ctrl.triggers.get(triggerEl);
    if (ctrl.hideTimer) {
      clearTimeout(ctrl.hideTimer);
      ctrl.hideTimer = null;
    }
    if (ctrl.activeTrigger && ctrl.activeTrigger !== triggerEl) {
      ctrl.activeTrigger.classList.remove('interest-source');
    }
    ctrl.activeTrigger = triggerEl;
    ctrl.activeIsNative = false;
    triggerEl.classList.add('interest-source');
    const opts = entry?.options || options;
    popoverEl.dataset.placement = opts.placement || 'top';
    contentUpdater?.(triggerEl, popoverEl);
    if (supportsAnchorPositioning()) {
      setDynamicAnchor(popoverEl, triggerEl);
    } else {
      clearDynamicAnchor(popoverEl);
      positionAnchoredFallback(triggerEl, popoverEl, opts);
    }
    popoverEl.setAttribute('aria-hidden', 'false');
    openPopover(popoverEl, triggerEl);
    triggerEl.setAttribute('aria-expanded', 'true');
    ctrl.isOpen = true;
  };

  triggerEl.addEventListener('click', onClick);
  return () => {
    triggerEl.removeEventListener('click', onClick);
    detachTooltip();
  };
}

/**
 * Live-refreshes an open tooltip popover using its active trigger's registered `contentUpdater`.
 * @param {HTMLElement | null} popoverEl
 * @returns {boolean} True if refreshed.
 */
export function refreshActiveTooltip(popoverEl: HTMLElement | null): boolean {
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
