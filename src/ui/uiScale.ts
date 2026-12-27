/**
 * Viewport-driven UI auto-scaling for MALFUTURE.
 *
 * The HUD, front-end views, and modal dialogs are authored against a 1440x900
 * reference canvas (matching the default desktop window) and scale down cleanly
 * to the 960x600 minimum desktop viewport (~0.67x) while capping upward growth
 * at 1.25x on 1440p/4K displays so the battlefield stays spacious.
 *
 * The player's Settings "HUD Scale" slider (0.75-1.15, default 1.0) acts as a
 * personal multiplier on top of the automatic viewport scale.
 */

export const UI_REF_WIDTH = 1440;
export const UI_REF_HEIGHT = 900;
export const UI_MIN_DESKTOP_WIDTH = 960;
export const UI_AUTO_SCALE_MIN = 0.67;
export const UI_AUTO_SCALE_MAX = 1.25;
export const UI_USER_SCALE_MIN = 0.75;
export const UI_USER_SCALE_MAX = 1.15;
export const UI_EFFECTIVE_SCALE_MIN = 0.5;
export const UI_EFFECTIVE_SCALE_MAX = 1.38;

export const UI_COMPACT_WIDTH_THRESHOLD = 1420;
export const UI_NARROW_WIDTH_THRESHOLD = 1180;
export const UI_COMPACT_HEIGHT_THRESHOLD = 850;

export interface UiScaleMetrics {
  viewportWidth: number;
  viewportHeight: number;
  autoScale: number;
  userScale: number;
  effectiveScale: number;
  virtualWidth: number;
  virtualHeight: number;
  compactWidth: boolean;
  narrowWidth: boolean;
  compactHeight: boolean;
}

export interface ComputeUiScaleOptions {
  /** When mobile spectate-bypass is active on <= 960px screens, keep native 1.0 auto scale so touch targets stay readable. */
  spectateBypass?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function computeUiScale(
  viewportWidth: number,
  viewportHeight: number,
  userScale = 1,
  options: ComputeUiScaleOptions = {}
): UiScaleMetrics {
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : UI_REF_WIDTH;
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : UI_REF_HEIGHT;
  const clampedUser = round3(
    clamp(Number.isFinite(userScale) && userScale > 0 ? userScale : 1, UI_USER_SCALE_MIN, UI_USER_SCALE_MAX)
  );

  const mobileBypass = Boolean(options.spectateBypass) && vw <= UI_MIN_DESKTOP_WIDTH;
  const rawAuto = mobileBypass ? 1 : Math.min(vw / UI_REF_WIDTH, vh / UI_REF_HEIGHT);
  const autoScale = round3(clamp(rawAuto, UI_AUTO_SCALE_MIN, UI_AUTO_SCALE_MAX));
  const effectiveScale = round3(clamp(autoScale * clampedUser, UI_EFFECTIVE_SCALE_MIN, UI_EFFECTIVE_SCALE_MAX));

  const virtualWidth = Math.round((vw / effectiveScale) * 100) / 100;
  const virtualHeight = Math.round((vh / effectiveScale) * 100) / 100;

  return {
    viewportWidth: vw,
    viewportHeight: vh,
    autoScale,
    userScale: clampedUser,
    effectiveScale,
    virtualWidth,
    virtualHeight,
    compactWidth: virtualWidth < UI_COMPACT_WIDTH_THRESHOLD,
    narrowWidth: virtualWidth < UI_NARROW_WIDTH_THRESHOLD,
    compactHeight: virtualHeight < UI_COMPACT_HEIGHT_THRESHOLD,
  };
}

export function applyUiScaleToDocument(
  doc: Document | null | undefined,
  viewportWidth: number,
  viewportHeight: number,
  userScale = 1,
  options: ComputeUiScaleOptions = {}
): UiScaleMetrics {
  const root = doc?.documentElement;
  const spectateBypass =
    options.spectateBypass !== undefined
      ? options.spectateBypass
      : Boolean(root?.classList?.contains('spectate-bypass'));
  const metrics = computeUiScale(viewportWidth, viewportHeight, userScale, { spectateBypass });

  if (root) {
    root.style.setProperty('--ui-viewport-scale', String(metrics.autoScale));
    root.style.setProperty('--menu-vw', `${metrics.viewportWidth / metrics.autoScale}px`);
    root.style.setProperty('--menu-vh', `${metrics.viewportHeight / metrics.autoScale}px`);
    root.style.setProperty('--user-hud-scale', String(metrics.userScale));
    root.style.setProperty('--hud-scale', String(metrics.effectiveScale));
    root.style.setProperty('--ui-vw', `${metrics.virtualWidth}px`);
    root.style.setProperty('--ui-vh', `${metrics.virtualHeight}px`);
    root.dataset.uiAutoScale = 'true';
    root.dataset.uiCompactW = metrics.compactWidth ? 'true' : 'false';
    root.dataset.uiNarrowW = metrics.narrowWidth ? 'true' : 'false';
    root.dataset.uiCompactH = metrics.compactHeight ? 'true' : 'false';
  }

  return metrics;
}

export function getActiveUiScale(
  doc: Document | null | undefined = typeof document !== 'undefined' ? document : null
): number {
  const raw = doc?.documentElement?.style?.getPropertyValue?.('--hud-scale');
  const parsed = raw ? Number.parseFloat(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** Room for the HUD bar on either side of a camera housing: the track title needs 'wide', the icons 'snug'. */
export function housingRoom(viewportWidth: number, housingWidth: number, scale: number): 'wide' | 'snug' | 'tight' {
  const side = (viewportWidth - housingWidth) / 2 / scale;
  return side >= 800 ? 'wide' : side >= 620 ? 'snug' : 'tight';
}
