/**
 * WayfindingAtlas — Once-per-match 2048x2048 mipmapped worldGraph signage atlas (#94).
 *
 * Baked strictly once after map generation (halved to 1024x1024 at PerfGovernor level >= 2,
 * ~21.3 MB max at 2048x2048 w/ mipmaps, ~5.3 MB at 1024x1024) with ZERO per-frame repaints.
 *
 * Non-overlapping 2048x2048 slot partition (4,194,304 px):
 *   - Slots  0..47 : 48 Wide Plates     (512x128, 4 cols x 12 rows, y = 0..1536)
 *   - Slots 48..57 : 10 Square Plates   (256x256, 8 in the row at y = 1536, 2 at y = 1792)
 *   - Slots 58..81 : 24 Skyline Strips  (256x64, 6 cols x 4 rows, x = 512..2048, y = 1792..2048):
 *     one place name each, for the skyline tier (#95)
 *
 * Plate text comes exclusively from canonical seeded `worldGraph` places, links,
 * crossings, edgePortals, sceneSites (and their scene-kit hazard causes), and renders
 * the exact same words on both HTML-in-Canvas and Canvas2D fallback paths.
 */

import { TILE_SIZE, clamp } from './math.js';
import { createTexture2D } from './gl.js';
import { isHtmlInCanvasSupported } from './htmlSignageAtlas.js';
import {
  buildWayfindingSignList,
  destinationFaceForMountYaw,
  normalizeHazardKind,
  wayfindingPropKey,
  type WayfindingSignDestination,
  type WayfindingSignMapInput,
  type WayfindingSignSpec,
} from '../game/map/wayfindingSigns.js';
import type { SceneSite, WorldGraph } from '../game/types.js';

export const WAYFINDING_ATLAS_WIDTH = 2048;
export const WAYFINDING_ATLAS_HEIGHT = 2048;
export const WAYFINDING_WIDE_COUNT = 48;
export const WAYFINDING_SQUARE_COUNT = 10;
/** Place-name strips for the skyline tier (#95): bases, districts, portals, then scenes, by place id. */
export const WAYFINDING_SKYLINE_COUNT = 24;
export const WAYFINDING_SKYLINE_FIRST_SLOT = WAYFINDING_WIDE_COUNT + WAYFINDING_SQUARE_COUNT;
export const WAYFINDING_TOTAL_SLOTS = WAYFINDING_SKYLINE_FIRST_SLOT + WAYFINDING_SKYLINE_COUNT;

export type WayfindingPlateKind = 'destination' | 'gateway' | 'portal' | 'closed' | 'crossing' | 'hazard' | 'skyline';

export interface WayfindingSlotDef {
  index: number;
  kind: 'wide' | 'square' | 'skyline';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WayfindingPlateDescriptor {
  slotIndex: number;
  plateKind: WayfindingPlateKind;
  kicker: string;
  title: string;
  sub: string;
  border: string;
  accent: string;
  alert: boolean;
  anchorTx: number;
  anchorTz: number;
  linkId?: number;
  placeId?: number;
  siteId?: string;
  districtId?: string;
  crossingKind?: string;
  hazardKind?: string;
  /** Font sizes (px at 2048²) chosen so each line fits its plate, the same on both paint paths. */
  kickerPx: number;
  titlePx: number;
  subPx: number;
  /** Title split into lines (one line on wide plates, up to two on square plates). */
  titleLines: string[];
}

export interface WayfindingPropRef {
  type: string;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  yaw?: number;
}

export interface WayfindingPlan {
  mapId: string;
  mapSeed: number;
  plates: WayfindingPlateDescriptor[];
  wideUsed: number;
  squareUsed: number;
  /** The map's sign list this plan lays out (`buildWayfindingSignList`). */
  signs: WayfindingSignSpec[];
  /** Plate per sign face: key `${propKey}#${face}`, or `${propKey}#*` for every face of the prop. */
  slotBySignKey: Map<string, number>;
  signBySlot: Map<number, WayfindingSignSpec>;
  /** Skyline name strip per world-graph place id, in rank order (#95). */
  skylineSlotByPlaceId: Map<number, number>;
}

export interface WayfindingMapInput {
  id?: string;
  seed?: number;
  size?: number;
  worldGraph?: WorldGraph;
  urbanDistricts?: ReadonlyArray<{
    id?: string;
    kind?: string;
    cx: number;
    cz: number;
    radius?: number;
    label?: string;
  }>;
  edgePortals?: ReadonlyArray<{
    id?: string;
    tx: number;
    tz: number;
    yaw?: number;
    label?: string;
  }>;
  bridges?: ReadonlyArray<{
    id?: string;
    kind?: string;
    tx: number;
    tz: number;
    ax?: number;
    az?: number;
    bx?: number;
    bz?: number;
    length?: number;
  }>;
  viaducts?: ReadonlyArray<{
    id?: string;
    kind?: string;
    tx: number;
    tz: number;
    ax?: number;
    az?: number;
    bx?: number;
    bz?: number;
    length?: number;
  }>;
  tunnels?: ReadonlyArray<{
    id?: string;
    cx: number;
    cz: number;
    ax?: number;
    az?: number;
    bx?: number;
    bz?: number;
    length?: number;
  }>;
  sceneSites?: ReadonlyArray<SceneSite>;
  props?: ReadonlyArray<WayfindingPropRef>;
  tileSize?: number;
}

interface DrawableCanvasLike extends HTMLCanvasElement {
  requestPaint?: () => void;
}

interface DrawableWebGL2Context extends WebGL2RenderingContext {
  texElementSubImage2D?: (
    target: number,
    level: number,
    xoffset: number,
    yoffset: number,
    formatOrElement: number | HTMLElement,
    type?: number,
    element?: HTMLElement
  ) => void;
}

export const WAYFINDING_SLOTS: readonly WayfindingSlotDef[] = (() => {
  const slots: WayfindingSlotDef[] = [];
  // 48 wide plates (512x128): 4 cols x 12 rows -> y = 0..1536
  for (let i = 0; i < WAYFINDING_WIDE_COUNT; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    slots.push({
      index: i,
      kind: 'wide',
      x: col * 512,
      y: row * 128,
      w: 512,
      h: 128,
    });
  }
  // 10 square plates (256x256): 8 in the row at y = 1536, then 2 at y = 1792
  for (let i = 0; i < WAYFINDING_SQUARE_COUNT; i++) {
    const col = i % 8;
    const row = Math.floor(i / 8);
    slots.push({
      index: WAYFINDING_WIDE_COUNT + i,
      kind: 'square',
      x: col * 256,
      y: 1536 + row * 256,
      w: 256,
      h: 256,
    });
  }
  // 24 skyline strips (256x64): 6 cols x 4 rows beside the last two squares -> x = 512..2048
  for (let i = 0; i < WAYFINDING_SKYLINE_COUNT; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    slots.push({
      index: WAYFINDING_SKYLINE_FIRST_SLOT + i,
      kind: 'skyline',
      x: 512 + col * 256,
      y: 1792 + row * 64,
      w: 256,
      h: 64,
    });
  }
  return slots;
})();

const WAYFINDING_STYLE_ID = 'world-wayfinding-atlas-styles';

/**
 * Return normalized `[u0, v0, u1, v1]` texture coordinates for wayfinding slot `slotIndex`.
 */
export function getWayfindingSlotUv(slotIndex: number): [number, number, number, number] {
  const slot = WAYFINDING_SLOTS[slotIndex] || WAYFINDING_SLOTS[0];
  const padX = 2 / WAYFINDING_ATLAS_WIDTH;
  const padY = 2 / WAYFINDING_ATLAS_HEIGHT;
  return [
    slot.x / WAYFINDING_ATLAS_WIDTH + padX,
    slot.y / WAYFINDING_ATLAS_HEIGHT + padY,
    (slot.x + slot.w) / WAYFINDING_ATLAS_WIDTH - padX,
    (slot.y + slot.h) / WAYFINDING_ATLAS_HEIGHT - padY,
  ];
}

function cleanLabel(raw: unknown, fallback = 'SECTOR NODE'): string {
  if (raw == null) return fallback;
  const s = String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return s || fallback;
}

/** Hazard type label for every hazard kind (`SceneSite.hazardKind`) and rule hazard name. */
export function formatHazardTypeLabel(kind: string | undefined): string {
  switch (normalizeHazardKind(kind)) {
    case 'heat':
      return 'THERMAL';
    case 'cryo':
      return 'CRYO';
    case 'emp':
      return 'EMP GRID';
    case 'acid':
      return 'ACID CORROSIVE';
    case 'stealth':
      return 'STEALTH MASK';
    case 'choke':
      return 'COLLAPSE RISK';
    default:
      return 'HAZARD';
  }
}

function hazardColors(kind: string | undefined): { border: string; accent: string; alert: boolean } {
  switch (normalizeHazardKind(kind)) {
    case 'heat':
      return { border: '#ff9914', accent: '#ffe066', alert: true };
    case 'cryo':
      return { border: '#aaf4ff', accent: '#3ce8ff', alert: false };
    case 'emp':
      return { border: '#b34dff', accent: '#3ce8ff', alert: false };
    case 'acid':
      return { border: '#66ff33', accent: '#ffd666', alert: true };
    case 'stealth':
      return { border: '#52ff9c', accent: '#aaf4ff', alert: false };
    default:
      return { border: '#ffaa38', accent: '#ffd666', alert: true };
  }
}

// Plate typography, shared by the HTML and Canvas2D paths so both fit the same words the same way.
const PLATE_PAD = { wide: { x: 16, y: 10 }, square: { x: 18, y: 16 }, skyline: { x: 10, y: 6 } } as const;
const KICKER_PX = 16;
const TITLE_PX = { wide: 32, square: 28, skyline: 40 } as const;
const SUB_PX = 17;
const SKYLINE_TWO_LINE_PX = 26;
const MIN_TEXT_PX = 11;
// Monospace advance (0.6 em) plus each line's letter spacing, with a little slack.
const KICKER_ADVANCE_EM = (0.6 + 0.14) * 1.04;
const TITLE_ADVANCE_EM = (0.6 + 0.05) * 1.04;
const SUB_ADVANCE_EM = (0.6 + 0.06) * 1.04;

/** Largest font size (<= `basePx`) at which `text` fits `maxWidthPx`, never below `MIN_TEXT_PX`. */
export function fitPlateFontPx(text: string, basePx: number, maxWidthPx: number, advanceEm: number): number {
  const chars = Array.from(text).length;
  if (chars === 0) return basePx;
  const fit = Math.floor(maxWidthPx / (chars * advanceEm));
  return Math.max(MIN_TEXT_PX, Math.min(basePx, fit));
}

/** Split `text` into at most two lines at a space, keeping the longer line as short as possible. */
function splitTwoLines(text: string): string[] {
  const words = text.split(' ');
  if (words.length < 2) return [text];
  let best: string[] = [text];
  let bestLen = Array.from(text).length;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const len = Math.max(Array.from(a).length, Array.from(b).length);
    if (len < bestLen) {
      bestLen = len;
      best = [a, b];
    }
  }
  return best;
}

function routeTag(sign: WayfindingSignSpec): string {
  if (sign.linkId === undefined) return 'ARTERIAL CORRIDOR';
  const cls = sign.linkCls ? ` // ${cleanLabel(sign.linkCls)}` : '';
  return `RT-${String(sign.linkId + 1).padStart(2, '0')}${cls}`;
}

function destinationLine(d: WayfindingSignDestination): string {
  return `${d.arrow || '↑'} ${cleanLabel(d.placeName)} · ${Math.round(d.distanceTiles * TILE_SIZE)}M`;
}

type PlateText = Pick<
  WayfindingPlateDescriptor,
  'plateKind' | 'kicker' | 'title' | 'sub' | 'border' | 'accent' | 'alert'
>;

/** The words a sign shows. Pure formatting of the sign list entry; nothing is derived here. */
export function formatWayfindingPlateText(sign: WayfindingSignSpec): PlateText | null {
  switch (sign.kind) {
    case 'destination': {
      const dests = sign.destinations || [];
      if (dests.length === 0) return null;
      return {
        plateKind: 'destination',
        kicker: routeTag(sign),
        title: destinationLine(dests[0]),
        sub: dests[1] ? `NEXT: ${destinationLine(dests[1])}` : '',
        border: '#2eeeff',
        accent: '#ffd666',
        alert: false,
      };
    }
    case 'portal':
      return {
        plateKind: 'portal',
        kicker: 'PERIMETER EXIT // OFF-MAP LINK',
        title: `↑ ${cleanLabel(sign.placeName, 'PERIMETER GATE')}`,
        sub: 'SECTOR BORDER // CONVOY GATE',
        border: '#c842ff',
        accent: '#3ce8ff',
        alert: false,
      };
    case 'closed_road':
      return {
        plateKind: 'closed',
        kicker: `DETOUR // RT-${String((sign.closedLinkId ?? 0) + 1).padStart(2, '0')} SEVERED`,
        title: 'ROAD CLOSED',
        sub: `${cleanLabel(sign.fromName, 'SECTOR A')} — ${cleanLabel(sign.toName, 'SECTOR B')} SPAN OUT`,
        border: '#ff3850',
        accent: '#ffd666',
        alert: true,
      };
    case 'crossing': {
      const kind = cleanLabel(sign.crossingKind, 'BRIDGE');
      const meters = Math.max(8, Math.round((sign.spanTiles ?? 4) * TILE_SIZE));
      return {
        plateKind: 'crossing',
        kicker: `${kind} CROSSING`,
        title: cleanLabel(sign.placeName, kind),
        sub: `${sign.crossingKind === 'tunnel' ? 'BORE' : 'SPAN'} ${meters}M`,
        border: sign.crossingKind === 'tunnel' ? '#ffaa38' : '#2eeeff',
        accent: '#ffd666',
        alert: false,
      };
    }
    case 'gateway': {
      const type = cleanLabel(String(sign.districtKind || 'urban').replace(/_/g, ' '), 'URBAN');
      return sign.siteId
        ? {
            plateKind: 'gateway',
            kicker: `SITE ENTRANCE // ${type}`,
            title: cleanLabel(sign.placeName),
            sub: 'SITE ACCESS',
            border: '#3ce8ff',
            accent: '#62ff9c',
            alert: false,
          }
        : {
            plateKind: 'gateway',
            kicker: `DISTRICT GATEWAY // ${type}`,
            title: cleanLabel(sign.placeName),
            sub: `ENTER ${type} DISTRICT`,
            border: '#2eeeff',
            accent: '#ffd666',
            alert: false,
          };
    }
    case 'hazard': {
      // A board is shared by every hazard with the same type and cause, so it names no site.
      const colors = hazardColors(sign.hazardKind);
      return {
        plateKind: 'hazard',
        kicker: `HAZARD // ${formatHazardTypeLabel(sign.hazardKind)}`,
        title: `CAUSE: ${cleanLabel(sign.causeName, 'SECTOR HAZARD')}`,
        sub: 'KEEP CLEAR',
        border: colors.border,
        accent: colors.accent,
        alert: colors.alert,
      };
    }
    default:
      return null;
  }
}

function layoutPlateText(
  text: PlateText,
  slot: WayfindingSlotDef
): Pick<WayfindingPlateDescriptor, 'kickerPx' | 'titlePx' | 'subPx' | 'titleLines'> {
  const pad = PLATE_PAD[slot.kind];
  const maxW = slot.w - pad.x * 2;
  if (slot.kind === 'skyline') {
    // One line, or two when that sets the name larger (two lines fit a strip at up to 26 px).
    const one = fitPlateFontPx(text.title, TITLE_PX.skyline, maxW, TITLE_ADVANCE_EM);
    const lines = splitTwoLines(text.title);
    const two =
      lines.length === 2
        ? Math.min(
            SKYLINE_TWO_LINE_PX,
            ...lines.map((l) => fitPlateFontPx(l, TITLE_PX.skyline, maxW, TITLE_ADVANCE_EM))
          )
        : 0;
    return two > one
      ? { kickerPx: KICKER_PX, titlePx: two, subPx: SUB_PX, titleLines: lines }
      : { kickerPx: KICKER_PX, titlePx: one, subPx: SUB_PX, titleLines: [text.title] };
  }
  const titleLines = slot.kind === 'square' ? splitTwoLines(text.title) : [text.title];
  let titlePx: number = TITLE_PX[slot.kind];
  for (const line of titleLines) {
    titlePx = Math.min(titlePx, fitPlateFontPx(line, TITLE_PX[slot.kind], maxW, TITLE_ADVANCE_EM));
  }
  return {
    kickerPx: fitPlateFontPx(text.kicker, KICKER_PX, maxW, KICKER_ADVANCE_EM),
    titlePx,
    subPx: fitPlateFontPx(text.sub, SUB_PX, maxW, SUB_ADVANCE_EM),
    titleLines,
  };
}

/** Key of one sign face of one prop in `WayfindingPlan.slotBySignKey`. */
function signFaceKey(propKey: string, face: number | undefined): string {
  return face === undefined ? `${propKey}#*` : `${propKey}#${face}`;
}

/** Scene kit entrance plates are capped so destination signs keep most of the wide plates. */
export const WAYFINDING_SITE_GATEWAY_CAP = 8;

/** Which places get a skyline name strip first (#95); resource and junction places get none. */
export const SKYLINE_PLACE_RANK: Readonly<Record<string, number>> = { base: 0, district: 1, portal: 2, scene: 3 };
const SKYLINE_BORDER: Readonly<Record<string, string>> = {
  base: '#ffd666',
  district: '#2eeeff',
  portal: '#c842ff',
  scene: '#3ce8ff',
};

const WIDE_PRIORITY: Readonly<Record<string, number>> = {
  portal: 0,
  closed_road: 1,
  crossing: 2,
  gateway: 3,
  destination: 4,
};

/**
 * Lay out the map's sign list (`buildWayfindingSignList`) on the 64 plates. Signs with the same
 * words share a plate. When the plates run out, a sign gets no plate and its prop keeps its tile.
 */
export function buildWayfindingPlan(map: WayfindingMapInput | null | undefined): WayfindingPlan {
  const mapId = String(map?.id || 'unknown');
  const mapSeed = Number(map?.seed ?? 0);
  const signs = buildWayfindingSignList(map as WayfindingSignMapInput | null | undefined);
  const plates: WayfindingPlateDescriptor[] = [];
  const slotBySignKey = new Map<string, number>();
  const signBySlot = new Map<number, WayfindingSignSpec>();
  const slotByText = new Map<string, number>();
  let nextWide = 0;
  let nextSquare = WAYFINDING_WIDE_COUNT;
  let siteGatewayPlates = 0;

  const ordered = signs
    .map((sign, order) => ({ sign, order }))
    .sort((a, b) => {
      const pa = a.sign.kind === 'hazard' ? 9 : (WIDE_PRIORITY[a.sign.kind] ?? 8);
      const pb = b.sign.kind === 'hazard' ? 9 : (WIDE_PRIORITY[b.sign.kind] ?? 8);
      if (pa !== pb) return pa - pb;
      // Gateways: districts before scene kits. Destinations: the sign nearest its first place first.
      if (a.sign.kind === 'gateway')
        return Number(Boolean(a.sign.siteId)) - Number(Boolean(b.sign.siteId)) || a.order - b.order;
      if (a.sign.kind === 'destination') {
        const da = a.sign.destinations?.[0]?.distanceTiles ?? Infinity;
        const db = b.sign.destinations?.[0]?.distanceTiles ?? Infinity;
        return da - db || a.order - b.order;
      }
      return a.order - b.order;
    });

  for (const { sign } of ordered) {
    if (!sign.propKey) continue;
    const text = formatWayfindingPlateText(sign);
    if (!text) continue;
    const square = text.plateKind === 'hazard';
    const textKey = `${square ? 'sq' : 'wide'}|${text.plateKind}|${text.kicker}|${text.title}|${text.sub}`;
    let slotIndex = slotByText.get(textKey);
    if (slotIndex === undefined) {
      if (square ? nextSquare >= WAYFINDING_SKYLINE_FIRST_SLOT : nextWide >= WAYFINDING_WIDE_COUNT) continue;
      if (sign.kind === 'gateway' && sign.siteId && siteGatewayPlates >= WAYFINDING_SITE_GATEWAY_CAP) continue;
      if (sign.kind === 'gateway' && sign.siteId) siteGatewayPlates++;
      slotIndex = square ? nextSquare++ : nextWide++;
      const slot = WAYFINDING_SLOTS[slotIndex];
      plates.push({
        slotIndex,
        ...text,
        ...layoutPlateText(text, slot),
        anchorTx: sign.tx,
        anchorTz: sign.tz,
        linkId: sign.linkId,
        placeId: sign.destinations?.[0]?.placeId ?? sign.placeId,
        siteId: sign.siteId,
        crossingKind: sign.crossingKind,
        hazardKind: sign.hazardKind,
      });
      slotByText.set(textKey, slotIndex);
      signBySlot.set(slotIndex, sign);
    }
    slotBySignKey.set(signFaceKey(sign.propKey, sign.face), slotIndex);
  }

  // Skyline strips (#95): one place name each, bases and districts first, then portals and scenes.
  const skylineSlotByPlaceId = new Map<number, number>();
  const places = map?.worldGraph?.places ?? [];
  const ranked = places
    .filter((pl) => pl && SKYLINE_PLACE_RANK[pl.kind] !== undefined && cleanLabel(pl.name, ''))
    .sort((a, b) => SKYLINE_PLACE_RANK[a.kind] - SKYLINE_PLACE_RANK[b.kind] || a.id - b.id)
    .slice(0, WAYFINDING_SKYLINE_COUNT);
  for (let i = 0; i < ranked.length; i++) {
    const pl = ranked[i];
    const slotIndex = WAYFINDING_SKYLINE_FIRST_SLOT + i;
    const text: PlateText = {
      plateKind: 'skyline',
      kicker: '',
      title: cleanLabel(pl.name),
      sub: '',
      border: SKYLINE_BORDER[pl.kind] ?? '#2eeeff',
      accent: '#ffd666',
      alert: false,
    };
    plates.push({
      slotIndex,
      ...text,
      ...layoutPlateText(text, WAYFINDING_SLOTS[slotIndex]),
      anchorTx: pl.tx,
      anchorTz: pl.tz,
      placeId: pl.id,
    });
    skylineSlotByPlaceId.set(pl.id, slotIndex);
  }

  return {
    mapId,
    mapSeed,
    plates,
    wideUsed: nextWide,
    squareUsed: nextSquare - WAYFINDING_WIDE_COUNT,
    signs,
    slotBySignKey,
    signBySlot,
    skylineSlotByPlaceId,
  };
}

/** Aspect of a mount must be within this factor of its plate's aspect for the plate to show. */
export const WAYFINDING_MOUNT_ASPECT_TOLERANCE = 2.2;

/** True when a `w x h` mount can show `slotIndex` without stretching it more than the tolerance. */
export function isWayfindingMountCompatible(slotIndex: number, w: number, h: number): boolean {
  const slot = WAYFINDING_SLOTS[slotIndex];
  if (!slot || !(w > 0) || !(h > 0)) return false;
  const plateAspect = slot.w / slot.h;
  const mountAspect = w / h;
  return Math.max(plateAspect / mountAspect, mountAspect / plateAspect) <= WAYFINDING_MOUNT_ASPECT_TOLERANCE;
}

/**
 * The plate a prop's sign mount shows, or `-1` to keep the live `HtmlSignageAtlas` tile. A prop
 * shows a plate only when its own sign list entry put one there.
 */
export function resolveWayfindingSlotForProp(
  prop: WayfindingPropRef,
  plan: WayfindingPlan | null | undefined,
  _slotType?: string,
  mountYaw = 0
): number {
  if (!plan || plan.plates.length === 0 || !prop || typeof prop.type !== 'string') return -1;
  const key = wayfindingPropKey(prop);
  const anyFace = plan.slotBySignKey.get(signFaceKey(key, undefined));
  if (anyFace !== undefined) return anyFace;
  const face = destinationFaceForMountYaw(prop.type, mountYaw);
  return plan.slotBySignKey.get(signFaceKey(key, face)) ?? -1;
}

/** The sign list entry painted on a plate (the first sign that claimed it). */
export function getWayfindingSignForSlot(
  plan: WayfindingPlan | null | undefined,
  slotIndex: number
): WayfindingSignSpec | undefined {
  return plan?.signBySlot.get(slotIndex);
}

function injectWayfindingStylesOnce(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(WAYFINDING_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = WAYFINDING_STYLE_ID;
  // Zero CSS animations — wayfinding atlas bakes once per match with 0 per-frame repaints
  style.textContent = `
    #world-wayfinding-atlas {
      position: relative;
      width: ${WAYFINDING_ATLAS_WIDTH}px;
      height: ${WAYFINDING_ATLAS_HEIGHT}px;
      overflow: hidden;
      pointer-events: none;
      background: #060911;
      color: #eaf7ff;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      user-select: none;
    }
    #world-wayfinding-atlas .wf-plate {
      position: absolute;
      box-sizing: border-box;
      border: 4px solid var(--wf-border, #2eeeff);
      background: linear-gradient(135deg, rgba(14, 28, 48, 0.98) 0%, #070b14 90%);
      padding: 10px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
    }
    #world-wayfinding-atlas .wf-plate.wf-square {
      padding: 16px 18px;
    }
    #world-wayfinding-atlas .wf-plate.wf-skyline {
      padding: 6px 10px;
      justify-content: center;
      align-items: center;
    }
    #world-wayfinding-atlas .wf-plate.wf-skyline .wf-title {
      text-align: center;
      line-height: 1.08;
    }
    #world-wayfinding-atlas .wf-plate.is-alert {
      border-color: #ff3850;
      background: linear-gradient(135deg, rgba(84, 14, 20, 0.98) 0%, #140409 92%);
    }
    #world-wayfinding-atlas .wf-kicker {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--wf-accent, #ffd666);
      white-space: pre;
      overflow: hidden;
    }
    #world-wayfinding-atlas .wf-title {
      font-size: 32px;
      line-height: 1.08;
      font-weight: 900;
      letter-spacing: 0.05em;
      color: #f4fbff;
      white-space: pre;
      overflow: hidden;
    }
    #world-wayfinding-atlas .wf-sub {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #b9d6f0;
      white-space: pre;
      overflow: hidden;
      min-height: 1em;
    }
  `;
  document.head?.appendChild(style);
}

function createOffscreenOrDomCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  return null;
}

/**
 * Manages the second 2048x2048 (1024x1024 at PerfGovernor >= 2) mipmapped worldGraph wayfinding atlas.
 * Bakes once per match and never repaints per frame.
 */
export class WayfindingAtlas {
  gl: WebGL2RenderingContext;
  canvas: DrawableCanvasLike | null;
  width: number;
  height: number;
  texture: WebGLTexture | null;
  useHtmlInCanvas: boolean;
  plan: WayfindingPlan | null;
  bakeCount: number;
  paintCount: number;
  lastPerfLevel: number;
  lastMemoryBytes: number;
  private _lastMapRef: unknown;
  private _lastMapKey: string;
  private _lastHalfRes: boolean;
  private _atlasEl: HTMLDivElement | null;
  private _pendingHtmlUpload: boolean;
  private _plateEls: Set<unknown>;
  /** HTML-in-Canvas uploads that replaced the Canvas2D bake. */
  htmlUploadCount: number;
  private _boundOnPaint: ((ev?: Event & { changedElements?: unknown[] }) => void) | null;
  private _fallbackCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  private _fallbackCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;

  constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement | null = null) {
    this.gl = gl;
    this.canvas = canvas;
    this.width = WAYFINDING_ATLAS_WIDTH;
    this.height = WAYFINDING_ATLAS_HEIGHT;
    this.useHtmlInCanvas = false;
    this.plan = null;
    this.bakeCount = 0;
    this.paintCount = 0;
    this.lastPerfLevel = 0;
    this.lastMemoryBytes = Math.round(this.width * this.height * 4 * (4 / 3));
    this._lastMapRef = null;
    this._lastMapKey = '';
    this._lastHalfRes = false;
    this._atlasEl = null;
    this._pendingHtmlUpload = false;
    this._plateEls = new Set<unknown>();
    this.htmlUploadCount = 0;
    this._boundOnPaint = null;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;

    const glAny = gl as unknown as {
      LINEAR_MIPMAP_LINEAR?: number;
      LINEAR?: number;
    };
    const minFilter = glAny.LINEAR_MIPMAP_LINEAR ?? glAny.LINEAR ?? 0x2703;
    this.texture = createTexture2D(gl, this.width, this.height, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    this._applyAnisotropy();
    this._generateMipmapsSafe();
  }

  private _applyAnisotropy(): void {
    const gl = this.gl as WebGL2RenderingContext & {
      getExtension?: (name: string) => {
        TEXTURE_MAX_ANISOTROPY_EXT: number;
        MAX_TEXTURE_MAX_ANISOTROPY_EXT: number;
      } | null;
      getParameter?: (pname: number) => number;
    };
    if (!gl || !this.texture || gl.isContextLost?.()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const anisoExt =
      gl.getExtension?.('EXT_texture_filter_anisotropic') || gl.getExtension?.('WEBKIT_EXT_texture_filter_anisotropic');
    if (anisoExt && typeof gl.getParameter === 'function') {
      const maxAniso = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      if (Number.isFinite(maxAniso) && maxAniso >= 2) {
        gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private _generateMipmapsSafe(): void {
    const gl = this.gl;
    if (!gl || !this.texture || gl.isContextLost?.()) return;
    if (typeof gl.generateMipmap !== 'function') return;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private _resizeTextureIfNeeded(halfRes: boolean): void {
    const targetW = halfRes ? WAYFINDING_ATLAS_WIDTH / 2 : WAYFINDING_ATLAS_WIDTH;
    const targetH = halfRes ? WAYFINDING_ATLAS_HEIGHT / 2 : WAYFINDING_ATLAS_HEIGHT;
    this.lastMemoryBytes = Math.round(targetW * targetH * 4 * (4 / 3));
    if (this.width === targetW && this.height === targetH) return;
    this.width = targetW;
    this.height = targetH;
    const gl = this.gl;
    if (!gl || !this.texture || gl.isContextLost?.()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetW, targetH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this._applyAnisotropy();
    this._generateMipmapsSafe();
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /**
   * Ensure the wayfinding atlas is baked once for `map` at `perfLevel`.
   * Returns `true` only when a bake occurred; subsequent frames return `false` with zero repaints.
   *
   * The plan is built once per map. A change of resolution (PerfGovernor level 2) repaints the
   * same plan into the resized texture straight away on the Canvas2D path, so no frame shows an
   * empty plate.
   */
  ensureBaked(map: WayfindingMapInput | null | undefined, perfLevel = 0): boolean {
    if (!map || !map.worldGraph) return false;
    const halfRes = perfLevel >= 2;
    const mapKey = `${String(map.id || '')}:${Number(map.seed ?? 0)}:${map.worldGraph.places?.length ?? 0}:${map.worldGraph.links?.length ?? 0}`;
    const sameMap = this._lastMapRef === map && this._lastMapKey === mapKey && this.plan !== null;
    if (sameMap && this._lastHalfRes === halfRes && this.bakeCount > 0) {
      return false;
    }

    this._lastMapRef = map;
    this._lastMapKey = mapKey;
    this._lastHalfRes = halfRes;
    this.lastPerfLevel = perfLevel;
    this._resizeTextureIfNeeded(halfRes);
    if (!sameMap || !this.plan) {
      this.plan = buildWayfindingPlan(map);
    }
    this.bakeCount++;

    // Canvas2D first on every path, so the texture holds every plate from this frame on. The
    // HTML-in-Canvas paint then replaces it once the browser has painted the plate subtree.
    this._bakeCanvas2dOnce(this.plan);
    if (!halfRes && this.canvas && isHtmlInCanvasSupported(this.gl, this.canvas)) {
      this._bakeHtmlOnce(this.plan);
    } else if (this._atlasEl) {
      this._teardownHtmlBackend();
    }
    return true;
  }

  private _bakeHtmlOnce(plan: WayfindingPlan): void {
    const canvas = this.canvas;
    if (!canvas || typeof document === 'undefined') return;
    try {
      injectWayfindingStylesOnce();
      if (canvas.getAttribute('content') !== 'drawable') {
        canvas.setAttribute('content', 'drawable');
      }
      if (!this._atlasEl) {
        const root = document.createElement('div');
        root.id = 'world-wayfinding-atlas';
        root.setAttribute('drawable', '');
        root.setAttribute('aria-hidden', 'true');
        canvas.appendChild(root);
        this._atlasEl = root;
      }
      const root = this._atlasEl;
      // Clear previous match DOM nodes
      while (root.children.length > 0 && typeof root.removeChild === 'function') {
        root.removeChild(root.children[root.children.length - 1]);
      }
      this._plateEls = new Set<unknown>();

      for (let i = 0; i < plan.plates.length; i++) {
        const p = plan.plates[i];
        const slot = WAYFINDING_SLOTS[p.slotIndex];
        if (!slot) continue;
        const el = document.createElement('div');
        el.className = `wf-plate wf-${slot.kind}${p.alert ? ' is-alert' : ''}`;
        el.setAttribute('drawable', '');
        el.style.left = `${slot.x}px`;
        el.style.top = `${slot.y}px`;
        el.style.width = `${slot.w}px`;
        el.style.height = `${slot.h}px`;
        el.style.setProperty('--wf-border', p.border);
        el.style.setProperty('--wf-accent', p.accent);

        const kicker = document.createElement('div');
        kicker.className = 'wf-kicker';
        kicker.style.fontSize = `${p.kickerPx}px`;
        kicker.textContent = p.kicker;

        const title = document.createElement('div');
        title.className = 'wf-title';
        title.style.fontSize = `${p.titlePx}px`;
        title.textContent = p.titleLines.join('\n');

        const sub = document.createElement('div');
        sub.className = 'wf-sub';
        sub.style.fontSize = `${p.subPx}px`;
        sub.textContent = p.sub;

        if (slot.kind === 'skyline') {
          el.appendChild(title);
        } else {
          el.appendChild(kicker);
          el.appendChild(title);
          el.appendChild(sub);
        }
        root.appendChild(el);
        this._plateEls.add(el);
      }

      if (!this._boundOnPaint) {
        this._boundOnPaint = (ev?: Event & { changedElements?: unknown[] }) => {
          if (!this._pendingHtmlUpload || !this.texture || !this._atlasEl || this.gl.isContextLost?.()) return;
          // The canvas is shared with the live sign atlas, so most paint events are not ours.
          // Upload only once the browser reports the plate subtree painted; until then the
          // Canvas2D bake stays in the texture and the request stays pending.
          const changed = ev && Array.isArray(ev.changedElements) ? ev.changedElements : null;
          if (changed && !changed.some((el) => el === this._atlasEl || this._plateEls.has(el))) return;
          this._pendingHtmlUpload = false;
          try {
            const drawableGl = this.gl as DrawableWebGL2Context;
            this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
            drawableGl.texElementSubImage2D?.(this.gl.TEXTURE_2D, 0, 0, 0, this._atlasEl);
            if (typeof this.gl.generateMipmap === 'function') {
              this.gl.generateMipmap(this.gl.TEXTURE_2D);
            }
            this.gl.bindTexture(this.gl.TEXTURE_2D, null);
            this.paintCount++;
            this.htmlUploadCount++;
          } catch {
            this._teardownHtmlBackend();
            if (this.plan) {
              this._bakeCanvas2dOnce(this.plan);
            }
          }
        };
        canvas.addEventListener('paint', this._boundOnPaint);
      }

      this.useHtmlInCanvas = true;
      this._pendingHtmlUpload = true;
      canvas.requestPaint?.();
    } catch {
      this._teardownHtmlBackend();
      this._bakeCanvas2dOnce(plan);
    }
  }

  private _bakeCanvas2dOnce(plan: WayfindingPlan): void {
    this.useHtmlInCanvas = false;
    const w = this.width;
    const h = this.height;
    const scale = w / WAYFINDING_ATLAS_WIDTH;

    if (!this._fallbackCanvas || this._fallbackCanvas.width !== w || this._fallbackCanvas.height !== h) {
      this._fallbackCanvas = createOffscreenOrDomCanvas(w, h);
      this._fallbackCtx = this._fallbackCanvas ? this._fallbackCanvas.getContext('2d') : null;
    }
    const ctx = this._fallbackCtx;
    const gl = this.gl;
    if (!ctx || !gl || !this.texture || !this._fallbackCanvas || gl.isContextLost?.()) return;

    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < plan.plates.length; i++) {
      const p = plan.plates[i];
      const slot = WAYFINDING_SLOTS[p.slotIndex];
      if (!slot) continue;
      const sx = slot.x * scale;
      const sy = slot.y * scale;
      const sw = slot.w * scale;
      const sh = slot.h * scale;

      ctx.fillStyle = p.alert ? '#26080f' : '#0a1628';
      ctx.fillRect(sx + 2 * scale, sy + 2 * scale, sw - 4 * scale, sh - 4 * scale);

      ctx.strokeStyle = p.border;
      ctx.lineWidth = Math.max(1.5, 4 * scale);
      ctx.strokeRect(sx + 3 * scale, sy + 3 * scale, sw - 6 * scale, sh - 6 * scale);

      const pad = PLATE_PAD[slot.kind];
      const padX = pad.x * scale;
      const padY = pad.y * scale;
      const maxW = Math.max(16, sw - padX * 2);

      if (slot.kind === 'skyline') {
        // A place name alone, centred, as large as the strip allows.
        const px = Math.max(6, Math.round(p.titlePx * scale));
        ctx.fillStyle = '#f4fbff';
        ctx.font = `900 ${px}px monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const lineH = Math.round(px * 1.08);
        const top = sy + sh / 2 - ((p.titleLines.length - 1) * lineH) / 2;
        for (let li = 0; li < p.titleLines.length; li++) {
          ctx.fillText(p.titleLines[li], sx + sw / 2, top + li * lineH, maxW);
        }
        continue;
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.accent;
      ctx.font = `bold ${Math.max(6, Math.round(p.kickerPx * scale))}px monospace`;
      ctx.fillText(p.kicker, sx + padX, sy + padY, maxW);

      ctx.fillStyle = '#f4fbff';
      const titlePx = Math.max(6, Math.round(p.titlePx * scale));
      ctx.font = `900 ${titlePx}px monospace`;
      const lineH = Math.round(titlePx * 1.08);
      const titleTop = slot.kind === 'square' ? sy + sh * 0.3 : sy + sh * 0.36;
      for (let li = 0; li < p.titleLines.length; li++) {
        ctx.fillText(p.titleLines[li], sx + padX, titleTop + li * lineH, maxW);
      }

      if (p.sub) {
        ctx.fillStyle = '#b9d6f0';
        ctx.font = `bold ${Math.max(6, Math.round(p.subPx * scale))}px monospace`;
        ctx.fillText(p.sub, sx + padX, sy + sh - padY - Math.round(18 * scale), maxW);
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this._fallbackCanvas);
    if (typeof gl.generateMipmap === 'function') {
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.paintCount++;
  }

  private _teardownHtmlBackend(): void {
    if (this.canvas && this._boundOnPaint) {
      this.canvas.removeEventListener('paint', this._boundOnPaint);
    }
    this._boundOnPaint = null;
    if (this._atlasEl && this._atlasEl.parentNode) {
      this._atlasEl.parentNode.removeChild(this._atlasEl);
    }
    this._atlasEl = null;
    this._plateEls = new Set<unknown>();
    this._pendingHtmlUpload = false;
    this.useHtmlInCanvas = false;
  }

  dispose(): void {
    this._teardownHtmlBackend();
    if (this.texture && !this.gl.isContextLost?.()) {
      this.gl.deleteTexture(this.texture);
    }
    this.texture = null;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this.plan = null;
  }
}

export { clamp };
