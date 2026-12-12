/**
 * Hardware-composited RTS tactical reticle cursors (`src/ui/hardwareCursors.ts`).
 *
 * Generates crisp 1× (24×24) and optional 2× Retina (48×48) PNG data URIs on an
 * offscreen canvas at startup, binds CSS custom properties (`--rts-cursor-*`) and
 * direct `<style id="malfuture-hw-cursors">` rules, and refreshes WebKit's cached
 * AppKit `NSCursor` binding whenever the window regains focus, resizes, exits/enters
 * native fullscreen, or returns from a macOS Spaces 3-finger swipe.
 */

import { isTauriRuntime } from '../net/tauriRuntime.js';

export type HardwareCursorMode =
  | 'normal'
  | 'attack'
  | 'attackMove'
  | 'place'
  | 'harvest'
  | 'rally'
  | 'repair'
  | 'sell'
  | 'patrol';

const CURSOR_PALETTE: Record<HardwareCursorMode, { ring: string; core: string; fallback: string }> = {
  normal: { ring: '#2cf6ff', core: '#a8ff4a', fallback: 'crosshair' },
  attack: { ring: '#ff4757', core: '#fff1f2', fallback: 'crosshair' },
  attackMove: { ring: '#ff6b4a', core: '#fff1f2', fallback: 'crosshair' },
  place: { ring: '#8bff54', core: '#eaffde', fallback: 'copy' },
  harvest: { ring: '#f5c438', core: '#fff8d6', fallback: 'crosshair' },
  rally: { ring: '#ffd166', core: '#fff9e6', fallback: 'crosshair' },
  repair: { ring: '#48dbfb', core: '#e6fbff', fallback: 'cell' },
  sell: { ring: '#ff9f43', core: '#fff3e0', fallback: 'alias' },
  patrol: { ring: '#c56cf0', core: '#f7e8ff', fallback: 'crosshair' },
};

const HW_CURSOR_STYLE_ID = 'malfuture-hw-cursors';
const HW_CURSOR_ALT_CLASS = 'hw-cursor-alt';

const TAURI_CURSOR_SURFACES = [
  'body',
  '.boot-splash',
  '#app',
  '#front-menu',
  '#skirmish-dialog',
  '#match-setup',
  '#front-multiplayer',
  '#front-maps',
  'dialog',
] as const;

const ATTACK_CURSOR_MODES = ['attack', 'recon', 'catalyst', 'emp_shockwave'] as const;
const SINGLE_CURSOR_MODES: readonly HardwareCursorMode[] = [
  'attackMove',
  'patrol',
  'harvest',
  'rally',
  'repair',
  'sell',
  'place',
];

function renderReticlePngDataUrl(
  ringColor: string,
  coreColor: string,
  scale: 1 | 2,
  variant: 0 | 1 = 0
): string | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  const size = 24 * scale;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext?.('2d');
  if (!ctx || typeof canvas.toDataURL !== 'function') return null;

  ctx.save();
  ctx.scale(scale, scale);

  const cx = 12;
  const cy = 12;
  const r = 8.5;

  // High-contrast dark tactical halo for readability on bright snow/bloom and dark streets
  ctx.strokeStyle = 'rgba(4, 10, 18, 0.88)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Outer reticle ring with cardinal micro-ticks
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  const drawTicks = (stroke: string, width: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(cx, 1.5);
    ctx.lineTo(cx, 5.2);
    ctx.moveTo(cx, 18.8);
    ctx.lineTo(cx, 22.5);
    ctx.moveTo(1.5, cy);
    ctx.lineTo(5.2, cy);
    ctx.moveTo(18.8, cy);
    ctx.lineTo(22.5, cy);
    ctx.stroke();
  };
  drawTicks('rgba(4, 10, 18, 0.88)', 3.0);
  drawTicks(ringColor, 1.4);

  // Center hotspot pip (exact 12,12)
  ctx.fillStyle = 'rgba(4, 10, 18, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(cx, cy, 1.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  // Variant 1 writes a single imperceptible (alpha ~2/255) corner pixel so WebKit sees two
  // distinct CachedImage / WebCore::Cursor identities when toggling `html.hw-cursor-alt`,
  // forcing `[NSCursor set]` without ever flashing an OS crosshair cursor.
  if (variant === 1) {
    ctx.fillStyle = 'rgba(1, 1, 1, 0.008)';
    ctx.fillRect(0, 0, 1, 1);
  }
  try {
    const url = canvas.toDataURL('image/png');
    return url.startsWith('data:image/png;base64,') ? url : null;
  } catch {
    return null;
  }
}

/**
 * WebKit (`WKWebView` on macOS, WebKitGTK on Linux, and Safari) has known decoding and
 * cursor-reset bugs when Base64 `data:` PNGs are wrapped in `-webkit-image-set()` for CSS
 * `cursor`. Prefer plain `url("data:image/png;base64,...") 12 12, <fallback>` in Tauri and
 * WebKit, reserving `-webkit-image-set()` for Chromium desktop browsers on the web.
 */
export function shouldUseWebkitImageSetCursor(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '',
  inTauri: boolean = isTauriRuntime()
): boolean {
  if (inTauri) return false;
  const ua = String(userAgent || '');
  const isChromium = /\b(?:Chrome|Chromium|Edg|OPR|Brave)\//i.test(ua);
  return isChromium;
}

export function buildHardwareCursorCssValue(
  url1x: string,
  url2x: string | null,
  fallback: string,
  useImageSet: boolean
): string {
  if (useImageSet && url2x) {
    return `-webkit-image-set(url("${url1x}") 1x, url("${url2x}") 2x) 12 12, ${fallback}`;
  }
  return `url("${url1x}") 12 12, ${fallback}`;
}

function appendCursorRules(
  rules: string[],
  values: Partial<Record<HardwareCursorMode, string>>,
  prefix: string,
  tauriPrefix: string
): void {
  if (values.normal) {
    rules.push(
      `${prefix}#game-canvas { cursor: ${values.normal}; }`,
      `${TAURI_CURSOR_SURFACES.map((sel) => `${tauriPrefix} ${sel}`).join(', ')} { cursor: ${values.normal}; }`
    );
  }
  if (values.attack) {
    rules.push(
      `${ATTACK_CURSOR_MODES.map((m) => `${prefix}#app[data-cursor='${m}'] #game-canvas`).join(', ')} { cursor: ${values.attack}; }`
    );
  }
  for (const mode of SINGLE_CURSOR_MODES) {
    const val = values[mode];
    if (val) {
      rules.push(`${prefix}#app[data-cursor='${mode}'] #game-canvas { cursor: ${val}; }`);
    }
  }
}

function buildDirectCursorStylesheet(
  primaryValues: Partial<Record<HardwareCursorMode, string>>,
  altValues: Partial<Record<HardwareCursorMode, string>>
): string {
  const rules: string[] = [];
  appendCursorRules(rules, primaryValues, '', 'html.is-tauri');
  appendCursorRules(rules, altValues, `html.${HW_CURSOR_ALT_CLASS} `, `html.is-tauri.${HW_CURSOR_ALT_CLASS}`);
  return rules.join('\n');
}

const retainedCursorImages: HTMLImageElement[] = [];

function preloadAndRetainCursorUrls(urls: readonly string[]): void {
  if (typeof Image !== 'function' || urls.length === 0) return;
  let pending = urls.length;
  const onOneDecoded = () => {
    pending--;
    if (pending === 0) {
      scheduleHardwareCursorRefresh();
    }
  };
  for (const url of urls) {
    const img = new Image();
    img.src = url;
    retainedCursorImages.push(img);
    if (typeof img.decode === 'function') {
      void img.decode().then(onOneDecoded, onOneDecoded);
    } else {
      onOneDecoded();
    }
  }
}

/**
 * Generates and installs hardware-composited RTS tactical reticle cursors on `:root`
 * and a direct `<style id="malfuture-hw-cursors">` sheet (avoiding CSS `var()` cursor
 * indirection quirks in macOS WKWebView). Preloads and retains decoded cursor images
 * and pairs each mode with a visually-identical alternate bitmap so cursor refreshes
 * force WebKit/AppKit `[NSCursor set]` with zero OS crosshair flicker.
 */
export function installHardwareRtsCursors(): boolean {
  if (typeof document === 'undefined' || !document.documentElement) return false;
  const rootStyle = document.documentElement.style;
  if (!rootStyle || typeof rootStyle.setProperty !== 'function') return false;

  const allowImageSet =
    shouldUseWebkitImageSetCursor() &&
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('cursor', '-webkit-image-set(url("data:image/png;base64,iVBORw0KGgo=") 1x) 0 0, auto');

  const resolvedPrimary: Partial<Record<HardwareCursorMode, string>> = {};
  const resolvedAlt: Partial<Record<HardwareCursorMode, string>> = {};
  const urlsToPreload: string[] = [];
  let installed = false;

  const buildVariantValue = (spec: { ring: string; core: string; fallback: string }, variant: 0 | 1): string | null => {
    const url1x = renderReticlePngDataUrl(spec.ring, spec.core, 1, variant);
    if (!url1x) return null;
    urlsToPreload.push(url1x);
    const url2x = allowImageSet ? renderReticlePngDataUrl(spec.ring, spec.core, 2, variant) : null;
    const retinaCandidate = buildHardwareCursorCssValue(url1x, url2x, spec.fallback, allowImageSet);
    const useRetina =
      allowImageSet &&
      Boolean(url2x) &&
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('cursor', retinaCandidate);
    if (useRetina && url2x) urlsToPreload.push(url2x);
    return useRetina ? retinaCandidate : buildHardwareCursorCssValue(url1x, null, spec.fallback, false);
  };

  for (const mode of Object.keys(CURSOR_PALETTE) as HardwareCursorMode[]) {
    const spec = CURSOR_PALETTE[mode];
    const primaryValue = buildVariantValue(spec, 0);
    if (!primaryValue) continue;
    const altValue = buildVariantValue(spec, 1) || primaryValue;
    rootStyle.setProperty(`--rts-cursor-${mode}`, primaryValue);
    resolvedPrimary[mode] = primaryValue;
    resolvedAlt[mode] = altValue;
    installed = true;
  }

  if (installed && document.head && typeof document.createElement === 'function') {
    let styleEl = document.getElementById(HW_CURSOR_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = HW_CURSOR_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDirectCursorStylesheet(resolvedPrimary, resolvedAlt);
  }

  if (installed) {
    preloadAndRetainCursorUrls(urlsToPreload);
  }

  return installed;
}

let refreshTimers: ReturnType<typeof setTimeout>[] = [];
let pendingPointerRefresh = false;
let refreshListenersInstalled = false;
let lastRefreshFlipAt = 0;
let lastPointerMoveAt = 0;

const MIN_REFRESH_FLIP_INTERVAL_MS = 60;
const IDLE_POINTER_REFRESH_MS = 1500;

/**
 * Forces macOS WKWebView / AppKit (and desktop browsers) to re-bind the active custom
 * hardware cursor by flipping `html.hw-cursor-alt` between two visually-identical
 * reticle PNG bitmaps so WebKit invalidates `m_lastSetCursor` and invokes `[NSCursor set]`
 * immediately with zero OS cursor flicker.
 */
export function refreshHardwareRtsCursor(force = false): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!force && now - lastRefreshFlipAt < MIN_REFRESH_FLIP_INTERVAL_MS) return;
  lastRefreshFlipAt = now;
  document.documentElement.classList.toggle(HW_CURSOR_ALT_CLASS);
}

/**
 * Schedules immediate + delayed cursor refreshes (180ms & 650ms) to outlast macOS's ~500ms
 * native fullscreen / Spaces swipe animation, and keeps a one-shot pointer re-entry pulse
 * armed so the first pointer event after the transition rebinds on a live hit-test.
 */
export function scheduleHardwareCursorRefresh(): void {
  pendingPointerRefresh = true;
  for (const timer of refreshTimers) {
    clearTimeout(timer);
  }
  refreshTimers = [];
  refreshHardwareRtsCursor(true);
  if (typeof setTimeout === 'function') {
    refreshTimers.push(
      setTimeout(() => {
        pendingPointerRefresh = true;
        refreshHardwareRtsCursor(true);
      }, 180),
      setTimeout(() => {
        pendingPointerRefresh = true;
        refreshHardwareRtsCursor(true);
      }, 650)
    );
  }
}

/**
 * Binds window focus/blur/resize/visibility/fullscreen, viewport leave/re-entry,
 * drag/contextmenu completion, dialog close, and canvas re-entry listeners so the
 * custom hardware RTS reticle never stays stuck as the default OS cursor.
 */
export function installHardwareRtsCursorRefresh(): void {
  if (refreshListenersInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  refreshListenersInstalled = true;

  const trigger = () => scheduleHardwareCursorRefresh();
  const armPointerRefresh = () => {
    pendingPointerRefresh = true;
  };
  const onViewportEnter = () => {
    pendingPointerRefresh = true;
    refreshHardwareRtsCursor();
  };

  window.addEventListener('focus', trigger);
  window.addEventListener('blur', armPointerRefresh);
  window.addEventListener('resize', trigger);
  window.addEventListener('pageshow', trigger);
  document.addEventListener('fullscreenchange', trigger);
  document.addEventListener('pointerlockchange', trigger);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) trigger();
    else armPointerRefresh();
  });
  document.addEventListener(
    'close',
    (ev) => {
      const target = ev.target as { tagName?: string } | null;
      if (target?.tagName === 'DIALOG') trigger();
    },
    true
  );

  // macOS fullscreen menu bar / Dock / second-display crossings trigger pointerleave/enter
  // on the root document without firing focus or resize.
  const rootEl = document.documentElement;
  rootEl?.addEventListener('pointerleave', armPointerRefresh, { passive: true });
  rootEl?.addEventListener('mouseleave', armPointerRefresh, { passive: true });
  rootEl?.addEventListener('pointerenter', onViewportEnter, { passive: true });
  rootEl?.addEventListener('mouseenter', onViewportEnter, { passive: true });

  // Box-select drag completion, right-click contextmenu, and keyboard activity can all
  // prompt macOS AppKit to reset NSCursor behind WebKit's cache.
  window.addEventListener('pointerup', armPointerRefresh, { capture: true, passive: true });
  window.addEventListener('contextmenu', armPointerRefresh, { passive: true });
  window.addEventListener('keydown', armPointerRefresh, { passive: true });

  // Moving off HUD buttons/minimap back onto the battlefield canvas — or off interactive
  // controls back onto Tauri lobby/dialog surfaces — rebinds immediately.
  const canvasEl = document.getElementById('game-canvas');
  canvasEl?.addEventListener('pointerenter', () => refreshHardwareRtsCursor(), { passive: true });
  const INTERACTIVE_CURSOR_SELECTOR =
    'button, a, input, select, textarea, [role="button"], [role="tab"], .minimap-wrap';
  let wasOverInteractive = false;
  document.addEventListener(
    'pointerover',
    (ev) => {
      const target = ev.target as Element | null;
      const isInteractive = Boolean(
        target && typeof target.closest === 'function' && target.closest(INTERACTIVE_CURSOR_SELECTOR)
      );
      if (wasOverInteractive && !isInteractive) {
        refreshHardwareRtsCursor();
      }
      wasOverInteractive = isInteractive;
    },
    { passive: true }
  );

  const onPointerMove = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const wasIdle = lastPointerMoveAt > 0 && now - lastPointerMoveAt >= IDLE_POINTER_REFRESH_MS;
    lastPointerMoveAt = now;
    if (!pendingPointerRefresh && !wasIdle) return;
    pendingPointerRefresh = false;
    refreshHardwareRtsCursor();
  };
  window.addEventListener('pointerenter', onViewportEnter, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
}
