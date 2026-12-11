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

function renderReticlePngDataUrl(ringColor: string, coreColor: string, scale: 1 | 2): string | null {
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

function buildDirectCursorStylesheet(values: Partial<Record<HardwareCursorMode, string>>): string {
  const rules: string[] = [];
  if (values.normal) {
    rules.push(
      `#game-canvas { cursor: ${values.normal}; }`,
      `html.is-tauri body, html.is-tauri .boot-splash, html.is-tauri #app, html.is-tauri #front-menu { cursor: ${values.normal}; }`
    );
  }
  if (values.attack) {
    rules.push(
      `#app[data-cursor='attack'] #game-canvas, #app[data-cursor='recon'] #game-canvas, #app[data-cursor='catalyst'] #game-canvas { cursor: ${values.attack}; }`
    );
  }
  const singleModes: HardwareCursorMode[] = ['attackMove', 'patrol', 'harvest', 'rally', 'repair', 'sell', 'place'];
  for (const mode of singleModes) {
    const val = values[mode];
    if (val) {
      rules.push(`#app[data-cursor='${mode}'] #game-canvas { cursor: ${val}; }`);
    }
  }
  return rules.join('\n');
}

/**
 * Generates and installs hardware-composited RTS tactical reticle cursors on `:root`
 * and a direct `<style id="malfuture-hw-cursors">` sheet (avoiding CSS `var()` cursor
 * indirection quirks in macOS WKWebView). Safe no-op in headless/Node environments.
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

  const resolvedValues: Partial<Record<HardwareCursorMode, string>> = {};
  let installed = false;
  for (const mode of Object.keys(CURSOR_PALETTE) as HardwareCursorMode[]) {
    const spec = CURSOR_PALETTE[mode];
    const url1x = renderReticlePngDataUrl(spec.ring, spec.core, 1);
    if (!url1x) continue;
    const url2x = allowImageSet ? renderReticlePngDataUrl(spec.ring, spec.core, 2) : null;
    const retinaCandidate = buildHardwareCursorCssValue(url1x, url2x, spec.fallback, allowImageSet);
    const useRetina =
      allowImageSet &&
      Boolean(url2x) &&
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('cursor', retinaCandidate);
    const finalValue = useRetina ? retinaCandidate : buildHardwareCursorCssValue(url1x, null, spec.fallback, false);
    rootStyle.setProperty(`--rts-cursor-${mode}`, finalValue);
    resolvedValues[mode] = finalValue;
    installed = true;
  }

  if (installed && document.head && typeof document.createElement === 'function') {
    let styleEl = document.getElementById(HW_CURSOR_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = HW_CURSOR_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDirectCursorStylesheet(resolvedValues);
  }

  return installed;
}

let refreshRafA: number | null = null;
let refreshRafB: number | null = null;
let refreshTimers: ReturnType<typeof setTimeout>[] = [];
let pendingPointerRefresh = false;
let refreshListenersInstalled = false;

/**
 * Forces macOS WKWebView / AppKit to re-bind the active custom hardware cursor by toggling
 * `html.hw-cursor-refresh` for a single animation frame so WebKit invalidates its cached
 * `m_lastSetCursor` state and re-invokes `[NSCursor set]`.
 */
export function refreshHardwareRtsCursor(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  if (typeof requestAnimationFrame !== 'function') {
    root.classList.remove('hw-cursor-refresh');
    return;
  }
  if (refreshRafA !== null) cancelAnimationFrame(refreshRafA);
  if (refreshRafB !== null) cancelAnimationFrame(refreshRafB);
  root.classList.add('hw-cursor-refresh');
  refreshRafA = requestAnimationFrame(() => {
    refreshRafA = null;
    refreshRafB = requestAnimationFrame(() => {
      refreshRafB = null;
      root.classList.remove('hw-cursor-refresh');
    });
  });
}

/**
 * Schedules immediate + delayed cursor refreshes (180ms & 650ms) to outlast macOS's ~500ms
 * native fullscreen / Spaces swipe animation, and arms a one-shot pointer re-entry pulse.
 */
export function scheduleHardwareCursorRefresh(): void {
  pendingPointerRefresh = true;
  for (const timer of refreshTimers) {
    clearTimeout(timer);
  }
  refreshTimers = [];
  refreshHardwareRtsCursor();
  if (typeof setTimeout === 'function') {
    refreshTimers.push(
      setTimeout(() => refreshHardwareRtsCursor(), 180),
      setTimeout(() => refreshHardwareRtsCursor(), 650)
    );
  }
}

/**
 * Binds window focus/resize/visibility/fullscreen and pointer re-entry listeners so the
 * custom hardware RTS reticle never stays stuck as the default macOS arrow cursor.
 */
export function installHardwareRtsCursorRefresh(): void {
  if (refreshListenersInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  refreshListenersInstalled = true;

  const trigger = () => scheduleHardwareCursorRefresh();
  window.addEventListener('focus', trigger);
  window.addEventListener('resize', trigger);
  window.addEventListener('pageshow', trigger);
  document.addEventListener('fullscreenchange', trigger);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) trigger();
  });

  const onPointerReenter = () => {
    if (!pendingPointerRefresh) return;
    pendingPointerRefresh = false;
    refreshHardwareRtsCursor();
  };
  window.addEventListener('pointerenter', onPointerReenter, { passive: true });
  window.addEventListener('pointermove', onPointerReenter, { passive: true });
}
