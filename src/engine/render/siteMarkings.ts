/**
 * Per-type ground markings for claimable and interactable map objects.
 *
 * Each object type gets its own painted stencil (`fxOverlay.frag` modes 18+), drawn like worn
 * road paint in a muted colour, oriented to the site's yaw. Ownership shows as a small inlay in
 * the owner's colour on the access side; a capture in progress adds a thin bar in the
 * capturing team's colour. The paint brightens only while the object is hovered, selected or
 * being captured.
 *
 * Callers pass the fog-remembered state (`getRemembered*` in `src/game/fogMemory.ts`), never the
 * live one, so a marking never reveals a change the local team cannot see. Render-only: nothing
 * here writes to simulation state.
 */

export type MarkingRgb = readonly [number, number, number] | number[] | Float32Array;

const _paintScratch: [number, number, number] = [0, 0, 0];

/** fxOverlay mode of the first marking kind; kind `i` draws with mode `SITE_MARKING_MODE_BASE + i`. */
export const SITE_MARKING_MODE_BASE = 18;

export const SITE_MARKING_KINDS = Object.freeze([
  'relay',
  'substation',
  'watch_post',
  'overwatch_spire',
  'nano_gantry',
  'skydrop_pad',
  'geo_reactor',
  'garrison',
  'waystation',
  'bridge',
  'choke',
  'cryo_pump',
  'stealth_park',
  'relic',
  'vault',
  'cache',
  'sacred_site',
] as const);

export type SiteMarkingKind = (typeof SITE_MARKING_KINDS)[number];

export interface SiteMarkingStyle {
  /** Muted paint colour of the stencil. */
  readonly paint: readonly [number, number, number];
  /** Half-size of the marking quad in world units. */
  readonly radius: number;
  /** What the stencil shows, for reviewers and the inspector. */
  readonly description: string;
}

export const SITE_MARKING_STYLES: Readonly<Record<SiteMarkingKind, SiteMarkingStyle>> = Object.freeze({
  relay: {
    paint: [0.74, 0.62, 0.38],
    radius: 3.6,
    description: 'loading-bay tread marks',
  },
  substation: {
    paint: [0.8, 0.7, 0.38],
    radius: 4.2,
    description: 'buried cable trench and a split conduit',
  },
  watch_post: {
    paint: [0.6, 0.72, 0.74],
    radius: 4.2,
    description: 'tripod anchors and bolt plates',
  },
  overwatch_spire: {
    paint: [0.64, 0.7, 0.78],
    radius: 4.4,
    description: 'antenna stays and bolt plates',
  },
  nano_gantry: {
    paint: [0.58, 0.72, 0.6],
    radius: 4.2,
    description: 'maintenance rails with door stops',
  },
  skydrop_pad: {
    paint: [0.78, 0.78, 0.72],
    radius: 4.4,
    description: 'runway lead-in lights',
  },
  geo_reactor: {
    paint: [0.78, 0.52, 0.36],
    radius: 4.2,
    description: 'thermal expansion grates',
  },
  garrison: {
    paint: [0.66, 0.62, 0.48],
    radius: 4.2,
    description: 'recessed entrance footplates',
  },
  waystation: {
    paint: [0.8, 0.72, 0.4],
    radius: 4.2,
    description: 'tactile platform strip',
  },
  bridge: {
    paint: [0.8, 0.8, 0.76],
    radius: 4.6,
    description: 'dashed centre line interrupted by damage',
  },
  choke: {
    paint: [0.84, 0.64, 0.3],
    radius: 4.2,
    description: 'traction strips disrupted by falling rock',
  },
  cryo_pump: {
    paint: [0.6, 0.76, 0.84],
    radius: 3.8,
    description: 'pump feed with frost at the elbow while leaking',
  },
  stealth_park: {
    paint: [0.46, 0.62, 0.5],
    radius: 4.6,
    description: 'leaves in the lee of the trunk',
  },
  relic: {
    paint: [0.68, 0.62, 0.8],
    radius: 3.4,
    description: 'shattered socket channels',
  },
  vault: {
    paint: [0.76, 0.44, 0.44],
    radius: 3.6,
    description: 'counterweight rails exposed by opening',
  },
  cache: {
    paint: [0.66, 0.72, 0.52],
    radius: 2.6,
    description: 'touchdown drag marks',
  },
  sacred_site: {
    paint: [0.84, 0.78, 0.6],
    radius: 4.4,
    description: 'fractured resonator stone',
  },
});

/** Layer of a marking quad, carried in the shader's `paramZ` (layer * 2 + emphasis). */
export const SITE_MARKING_LAYER = Object.freeze({ PAINT: 0, OWNER: 1, PROGRESS: 2 });

export function siteMarkingMode(kind: SiteMarkingKind): number {
  const idx = SITE_MARKING_KINDS.indexOf(kind);
  return SITE_MARKING_MODE_BASE + (idx >= 0 ? idx : 0);
}

const TECH_LANDMARK_MARKINGS: Readonly<Record<string, SiteMarkingKind>> = Object.freeze({
  substation: 'substation',
  watch_post: 'watch_post',
  overwatch_spire: 'overwatch_spire',
  nano_gantry: 'nano_gantry',
  skydrop_pad: 'skydrop_pad',
  geo_reactor: 'geo_reactor',
});

export function siteMarkingKindForTechLandmark(type: unknown): SiteMarkingKind {
  return TECH_LANDMARK_MARKINGS[String(type || '')] ?? 'overwatch_spire';
}

export interface SiteMarkingState {
  /** Remembered owner team, or -1. */
  owner: number;
  /** Remembered capturing team, or -1. */
  captureTeam?: number;
  /** Remembered capture progress, 0..1. */
  captureProgress?: number;
  /** Stencil variant, e.g. vault unlocked, choke collapsed, bridge destroyed, cryo leak sealed. */
  variant?: number;
  hovered?: boolean;
  selected?: boolean;
}

export function isSiteMarkingCapturing(state: SiteMarkingState): boolean {
  const captureTeam = state.captureTeam ?? -1;
  return captureTeam >= 0 && captureTeam !== state.owner && (state.captureProgress ?? 0) > 0.02;
}

/** 0 for a resting marking; higher while the object is hovered, selected or being captured. */
export function siteMarkingEmphasis(state: SiteMarkingState): number {
  if (state.selected) return 1.0;
  if (isSiteMarkingCapturing(state)) return 0.85;
  if (state.hovered) return 0.7;
  return 0;
}

export interface MapObjectFocusLike {
  hoveredMapObject?: { kind?: string; id?: unknown } | null;
  selectedMapObject?: { kind?: string; id?: unknown } | null;
}

/** Whether the inspector object `{ kind, id }` is the hovered or selected map object. */
export function siteMarkingFocus(
  uiState: MapObjectFocusLike | null | undefined,
  kind: string,
  id: unknown,
  out: { hovered: boolean; selected: boolean } = { hovered: false, selected: false }
): { hovered: boolean; selected: boolean } {
  if (!uiState || id === undefined || id === null) {
    out.hovered = false;
    out.selected = false;
    return out;
  }
  const h = uiState.hoveredMapObject;
  const s = uiState.selectedMapObject;
  out.hovered = Boolean(h && h.kind === kind && h.id === id);
  out.selected = Boolean(s && s.kind === kind && s.id === id);
  return out;
}

import type { FxQuadColorRawFn, FxQuadRawFn } from './subRendererCommon.js';

/** Receives one marking quad: corners (uv 0,0 / 1,0 / 1,1 / 0,1), colour, flags and params. */
export type SiteMarkingSink = FxQuadRawFn;

export function makeColorTupleSiteSink(pushColorRaw: FxQuadColorRawFn): SiteMarkingSink {
  return (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, emissive, alpha, mode, skipDepth, paramY, paramZ) =>
    pushColorRaw(
      x0,
      y0,
      z0,
      x1,
      y1,
      z1,
      x2,
      y2,
      z2,
      x3,
      y3,
      z3,
      [r, g, b],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
}

function emitQuad(
  sink: SiteMarkingSink,
  cx: number,
  cy: number,
  cz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  col: MarkingRgb,
  emissive: number,
  alpha: number,
  mode: number,
  paramY: number,
  paramZ: number
): void {
  sink(
    cx - ax - bx,
    cy,
    cz - az - bz,
    cx + ax - bx,
    cy,
    cz + az - bz,
    cx + ax + bx,
    cy,
    cz + az + bz,
    cx - ax + bx,
    cy,
    cz - az + bz,
    col[0],
    col[1],
    col[2],
    emissive,
    alpha,
    mode,
    0,
    paramY,
    paramZ
  );
}

/**
 * Emits a marking: the painted stencil, then an owner inlay when owned, then a capture bar while
 * a capture is under way. Quads are depth-tested so buildings and units cover them like paint.
 * The local +X of the stencil points along (cos yaw, -sin yaw), the side the old sign tell used.
 * Returns the number of quads emitted.
 */
export function emitSiteMarking(
  sink: SiteMarkingSink,
  cx: number,
  cy: number,
  cz: number,
  yaw: number,
  kind: SiteMarkingKind,
  state: SiteMarkingState,
  teamColor: (team: number) => MarkingRgb,
  radiusScale = 1.0
): number {
  const style = SITE_MARKING_STYLES[kind];
  if (!style || !Number.isFinite(cx) || !Number.isFinite(cz)) return 0;
  const radius = style.radius * (Number.isFinite(radiusScale) && radiusScale > 0 ? radiusScale : 1.0);
  const yawSafe = Number.isFinite(yaw) ? yaw : 0;
  const c = Math.cos(yawSafe);
  const s = Math.sin(yawSafe);
  const ax = c * radius;
  const az = -s * radius;
  const bx = s * radius;
  const bz = c * radius;
  const mode = siteMarkingMode(kind);
  const emphasis = siteMarkingEmphasis(state);
  const owner = Number.isFinite(state.owner) ? state.owner : -1;

  // Paint: muted, slightly pulled toward the owner's colour so a glance still reads the side.
  let paint: MarkingRgb = style.paint;
  if (owner >= 0) {
    const oc = teamColor(owner);
    _paintScratch[0] = style.paint[0] * 0.84 + oc[0] * 0.16;
    _paintScratch[1] = style.paint[1] * 0.84 + oc[1] * 0.16;
    _paintScratch[2] = style.paint[2] * 0.84 + oc[2] * 0.16;
    paint = _paintScratch;
  }
  const variant = state.variant ? 1 : 0;
  emitQuad(
    sink,
    cx,
    cy,
    cz,
    ax,
    az,
    bx,
    bz,
    paint,
    0.025 + 0.72 * emphasis,
    0.62 + 0.36 * emphasis,
    mode,
    variant,
    SITE_MARKING_LAYER.PAINT * 2 + emphasis
  );
  let quads = 1;

  if (owner >= 0) {
    emitQuad(
      sink,
      cx,
      cy + 0.01,
      cz,
      ax,
      az,
      bx,
      bz,
      teamColor(owner),
      0.42 + 0.56 * emphasis,
      0.74,
      mode,
      1,
      SITE_MARKING_LAYER.OWNER * 2 + emphasis
    );
    quads++;
  }

  if (isSiteMarkingCapturing(state)) {
    const progress = Math.min(1, Math.max(0, state.captureProgress ?? 0));
    emitQuad(
      sink,
      cx,
      cy + 0.02,
      cz,
      ax,
      az,
      bx,
      bz,
      teamColor(state.captureTeam ?? -1),
      1.0,
      0.86,
      mode,
      progress,
      SITE_MARKING_LAYER.PROGRESS * 2 + emphasis
    );
    quads++;
  }
  return quads;
}
