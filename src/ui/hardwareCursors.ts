/**
 * Hardware-composited RTS tactical reticle cursors (`src/ui/hardwareCursors.ts`).
 *
 * Generates crisp 1× (24×24) and 2× Retina (48×48) PNG data URIs on an offscreen
 * canvas at startup and injects CSS custom properties (`--rts-cursor-*`) so macOS
 * WKWebView (AppKit `NSCursor`), Windows WebView2 (`HCURSOR`), Linux WebKitGTK,
 * and desktop browsers render the tactical reticle directly on the OS GPU cursor
 * plane with zero frame latency and full resilience across macOS Spaces swipes.
 */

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

/**
 * Generates and installs hardware-composited RTS tactical reticle cursors on `:root`.
 * Safe no-op in headless/Node environments without 2D canvas.
 */
export function installHardwareRtsCursors(): boolean {
  if (typeof document === 'undefined' || !document.documentElement) return false;
  const rootStyle = document.documentElement.style;
  if (!rootStyle || typeof rootStyle.setProperty !== 'function') return false;

  const supportsWebkitImageSet =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('cursor', '-webkit-image-set(url("data:image/png;base64,iVBORw0KGgo=") 1x) 0 0, auto');

  let installed = false;
  for (const mode of Object.keys(CURSOR_PALETTE) as HardwareCursorMode[]) {
    const spec = CURSOR_PALETTE[mode];
    const url1x = renderReticlePngDataUrl(spec.ring, spec.core, 1);
    if (!url1x) continue;
    const url2x = supportsWebkitImageSet ? renderReticlePngDataUrl(spec.ring, spec.core, 2) : null;
    const retinaCandidate = buildHardwareCursorCssValue(url1x, url2x, spec.fallback, supportsWebkitImageSet);
    const useRetina =
      supportsWebkitImageSet &&
      Boolean(url2x) &&
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('cursor', retinaCandidate);
    const finalValue = useRetina ? retinaCandidate : buildHardwareCursorCssValue(url1x, null, spec.fallback, false);
    rootStyle.setProperty(`--rts-cursor-${mode}`, finalValue);
    installed = true;
  }
  return installed;
}
