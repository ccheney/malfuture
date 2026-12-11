/**
 * Pure Canvas2D `worldGraph` mini-diagram & progressive road-network drawer (#109).
 *
 * Strictly renders ONLY:
 * - Urban districts (`place.kind === 'district'`)
 * - Highway / road network links (`highway`, `arterial`, `track` via `ROAD_LINK_CLASSES`)
 * - Player bases (`place.kind === 'base'`)
 *
 * Strictly EXCLUDES rule kits, caches/vaults, relics, landmarks, and hazards (`scene` places,
 * `sceneSites`, `vaultSpawns`, `cacheSpawns`, `stealthParks`, `cryoLeaks`, `geoVents`, etc.).
 */

import { MAP_SIZE, clamp } from '../engine/math.js';
import { ROAD_LINK_CLASSES } from '../game/map/worldGraph.js';
import type { MapTheme, Place, SiegePortalDef, WorldGraph } from '../game/types.js';
import { t } from '../i18n/format.js';
import { formatPlaceName } from '../i18n/simFormat.js';

export interface WorldGraphDiagramNode {
  id: number;
  kind: 'base' | 'district';
  tx: number;
  tz: number;
  name: string;
  baseIndex: number;
}

export interface WorldGraphDiagramPortal {
  id: string;
  name: string;
  tx: number;
  tz: number;
  sector?: string;
  laneTag?: string;
}

export interface WorldGraphDiagramLink {
  id: number;
  cls: 'highway' | 'arterial' | 'track';
  from: number;
  to: number;
  path: Array<[number, number]>;
}

export interface WorldGraphDiagramData {
  mapSize: number;
  bases: WorldGraphDiagramNode[];
  districts: WorldGraphDiagramNode[];
  links: WorldGraphDiagramLink[];
  breachPortals?: WorldGraphDiagramPortal[];
}

export type WorldGraphSource =
  | WorldGraph
  | {
      worldGraph?: WorldGraph | null;
      breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
      size?: number;
      mapSize?: number;
    }
  | null
  | undefined;

export interface WorldGraphDiagramOptions {
  x?: number;
  y?: number;
  width: number;
  height: number;
  mapSize?: number;
  /** Normalized [0..1] progress across filtered road links (default 1 = all links). */
  linkProgress?: number;
  /** Explicit (optionally fractional) link reveal count; overrides `linkProgress` when provided. */
  revealedLinks?: number;
  /** Padding inside the drawing bounds in CSS/canvas pixels. */
  padding?: number;
  /** Draw subtle dark tactical backdrop & radar grid (true for lobby cards, false for boot overlay). */
  drawBackdrop?: boolean;
  /** Compact mini-card styling (crisp thicker strokes & simpler markers). */
  compact?: boolean;
  /** Primary accent color (e.g. active MapTheme accent). */
  accentColor?: string;
  /** Secondary highlight color for districts. */
  districtColor?: string;
  /** Breach Portal marker accent color (defaults to crimson/vermilion '#ff4757'). */
  portalColor?: string;
  /** Optional explicit Breach Portals to overlay (overrides extracted portals when provided). */
  breachPortals?: ReadonlyArray<Partial<SiegePortalDef>> | null;
  /** Optional base palette per player index. */
  baseColors?: readonly string[];
  /** Optional overall opacity multiplier [0..1]. */
  alpha?: number;
  /** Optional pulse time in seconds for active link tracer dot. */
  pulseTimeSec?: number;
}

export interface WorldGraphDrawStats {
  totalLinks: number;
  drawnLinks: number;
  basesDrawn: number;
  districtsDrawn: number;
  portalsDrawn: number;
  activeTip: [number, number] | null;
}

const DEFAULT_BASE_COLORS = ['#2cf6ff', '#ff5b4d', '#f5b93b', '#9eff38', '#c842ff', '#7ec8ff'] as const;

const LINK_CLASS_ORDER: Record<'highway' | 'arterial' | 'track', number> = {
  highway: 0,
  arterial: 1,
  track: 2,
};

const DISALLOWED_PLACE_RE = /\b(vault|cache|relic|hazard|cryo|geo|stealth|choke|landmark|garrison|sacred)\b/i;
const DISALLOWED_PLACE_ID_RE =
  /(?:^|[_-])(vault|cache|relic|hazard|cryo|geo|stealth|choke|landmark|garrison|sacred)(?:$|[_-])/i;

function isDisallowedPlaceRecord(place: Place | undefined): boolean {
  if (!place) return false;
  if (place.kind === 'scene' || place.kind === 'resource') return true;
  const extra = place as unknown as Record<string, unknown>;
  if (
    extra.rule ||
    extra.hazardKind ||
    extra.cacheId ||
    extra.vaultId ||
    extra.isRuleKit ||
    extra.isHazard ||
    extra.disallowed
  ) {
    return true;
  }
  if (place.kind !== 'base' && place.kind !== 'district' && place.kind !== 'junction' && place.kind !== 'portal') {
    return true;
  }
  if ((place.kind as string) === 'junction' || (place.kind as string) === 'portal') {
    if (DISALLOWED_PLACE_ID_RE.test(String(place.id || ''))) return true;
    return DISALLOWED_PLACE_RE.test(String(place.name || ''));
  }
  return false;
}

function isRoadClass(cls: string): cls is 'highway' | 'arterial' | 'track' {
  return ROAD_LINK_CLASSES.has(cls as 'highway' | 'arterial' | 'track');
}

function unwrapWorldGraph(source: WorldGraphSource): { graph: WorldGraph | null; size: number } {
  if (!source || typeof source !== 'object') return { graph: null, size: MAP_SIZE };
  if ('worldGraph' in source) {
    const size =
      typeof source.size === 'number' && source.size > 0
        ? source.size
        : typeof source.mapSize === 'number' && source.mapSize > 0
          ? source.mapSize
          : MAP_SIZE;
    return { graph: source.worldGraph ?? null, size };
  }
  if ('places' in source && 'links' in source) {
    return { graph: source, size: MAP_SIZE };
  }
  return { graph: null, size: MAP_SIZE };
}

/**
 * Resolve a clean accent hex color for a MapTheme or theme id.
 */
export function resolveThemeAccentColor(theme?: MapTheme | string | null): string {
  const id = typeof theme === 'string' ? theme : theme?.id || '';
  if (id === 'wasteland' || id === 'rustbasin' || id === 'oasis_frontier') return '#f5b93b';
  if (
    id === 'acid_marsh' ||
    id === 'bridgehead' ||
    id === 'slag_delta' ||
    id === 'fourway_overpass' ||
    id === 'grand_causeway'
  ) {
    return '#6df28a';
  }
  if (
    id === 'voltaic_caldera' ||
    id === 'caldera' ||
    id === 'hex_crossing' ||
    id === 'vitrix_basin' ||
    id === 'spire_citadel_hex'
  ) {
    return '#df94ff';
  }
  if (id === 'megacity' || id === 'triad_foundry' || id === 'quadrant_megaplex' || id === 'six_sector_ring') {
    return '#2cf6ff';
  }
  if (typeof theme === 'object' && theme?.ground?.[2]) {
    return '#2cf6ff';
  }
  return '#2cf6ff';
}

function normalizeDiagramPortals(
  rawPortals: ReadonlyArray<Partial<SiegePortalDef>> | null | undefined,
  mapSize: number
): WorldGraphDiagramPortal[] {
  if (!Array.isArray(rawPortals) || rawPortals.length === 0) return [];
  const out: WorldGraphDiagramPortal[] = [];
  for (let i = 0; i < rawPortals.length; i++) {
    const p = rawPortals[i];
    if (!p || !Number.isFinite(p.tx) || !Number.isFinite(p.tz)) continue;
    out.push({
      id: String(p.id || `portal_${i + 1}`),
      name: String(p.name || p.sector || t('uiHud.worldGraph.breachFallback', { n: i + 1 }, `Breach ${i + 1}`)),
      tx: clamp(Number(p.tx), 0, mapSize),
      tz: clamp(Number(p.tz), 0, mapSize),
      ...(p.sector ? { sector: String(p.sector) } : {}),
      ...(p.laneTag ? { laneTag: String(p.laneTag) } : {}),
    });
  }
  return out;
}

/**
 * Extract strictly filtered `worldGraph` render data containing ONLY bases, districts,
 * highway/arterial/track road links, and explicit Breach Portals when present.
 * Rule kits, caches, vaults, and hazards are excluded.
 */
export function extractWorldGraphDiagramData(
  source: WorldGraphSource | WorldGraphDiagramData,
  mapSizeOverride?: number
): WorldGraphDiagramData {
  if (
    source &&
    typeof source === 'object' &&
    'bases' in source &&
    'districts' in source &&
    'links' in source &&
    Array.isArray(source.bases) &&
    Array.isArray(source.districts)
  ) {
    const mapSize = mapSizeOverride && mapSizeOverride > 0 ? mapSizeOverride : source.mapSize || MAP_SIZE;
    const portals = normalizeDiagramPortals(source.breachPortals, mapSize);
    return {
      mapSize,
      bases: source.bases,
      districts: source.districts,
      links: source.links,
      ...(portals.length > 0 ? { breachPortals: portals } : {}),
    };
  }

  const { graph, size } = unwrapWorldGraph(source as WorldGraphSource);
  const mapSize = mapSizeOverride && mapSizeOverride > 0 ? mapSizeOverride : size;
  const bases: WorldGraphDiagramNode[] = [];
  const districts: WorldGraphDiagramNode[] = [];
  const links: WorldGraphDiagramLink[] = [];
  const rawSourcePortals =
    source && typeof source === 'object' && 'breachPortals' in source ? source.breachPortals : undefined;
  const breachPortals = normalizeDiagramPortals(rawSourcePortals, mapSize);

  if (!graph) {
    return {
      mapSize,
      bases,
      districts,
      links,
      ...(breachPortals.length > 0 ? { breachPortals } : {}),
    };
  }

  const rawPlaces = Array.isArray(graph.places) ? graph.places : [];
  const placeById = new Map<number, Place>();
  let baseCounter = 0;

  for (let i = 0; i < rawPlaces.length; i++) {
    const p = rawPlaces[i];
    if (!p || !Number.isFinite(p.tx) || !Number.isFinite(p.tz)) continue;
    placeById.set(p.id, p);
    if (isDisallowedPlaceRecord(p)) continue;

    if (p.kind === 'base') {
      bases.push({
        id: p.id,
        kind: 'base',
        tx: clamp(p.tx, 0, mapSize),
        tz: clamp(p.tz, 0, mapSize),
        name: p.name
          ? formatPlaceName(p)
          : t('uiHud.worldGraph.baseFallback', { n: baseCounter + 1 }, `Base ${baseCounter + 1}`),
        baseIndex: baseCounter++,
      });
    } else if (p.kind === 'district') {
      districts.push({
        id: p.id,
        kind: 'district',
        tx: clamp(p.tx, 0, mapSize),
        tz: clamp(p.tz, 0, mapSize),
        name: p.name
          ? formatPlaceName(p)
          : t('uiHud.worldGraph.districtFallback', { n: districts.length + 1 }, `District ${districts.length + 1}`),
        baseIndex: -1,
      });
    }
  }

  const rawLinks = Array.isArray(graph.links) ? graph.links : [];
  const sortable: Array<{ order: number; origIdx: number; item: WorldGraphDiagramLink }> = [];

  for (let i = 0; i < rawLinks.length; i++) {
    const l = rawLinks[i];
    if (!l || !isRoadClass(l.cls)) continue;
    if (!Array.isArray(l.path) || l.path.length < 2) continue;

    const fromPlace = placeById.get(l.from);
    const toPlace = placeById.get(l.to);
    if (isDisallowedPlaceRecord(fromPlace) || isDisallowedPlaceRecord(toPlace)) continue;

    const cleanPath: Array<[number, number]> = [];
    for (let pi = 0; pi < l.path.length; pi++) {
      const pt = l.path[pi];
      if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      cleanPath.push([clamp(pt[0], 0, mapSize), clamp(pt[1], 0, mapSize)]);
    }
    if (cleanPath.length < 2) continue;

    sortable.push({
      order: LINK_CLASS_ORDER[l.cls],
      origIdx: i,
      item: {
        id: l.id,
        cls: l.cls,
        from: l.from,
        to: l.to,
        path: cleanPath,
      },
    });
  }

  sortable.sort((a, b) => a.order - b.order || a.origIdx - b.origIdx);
  for (let i = 0; i < sortable.length; i++) {
    links.push(sortable[i].item);
  }

  return {
    mapSize,
    bases,
    districts,
    links,
    ...(breachPortals.length > 0 ? { breachPortals } : {}),
  };
}

/**
 * Slice a polyline to fraction `t` in (0, 1] of its Euclidean length.
 */
export function slicePolylineByFraction(
  path: ReadonlyArray<readonly [number, number]>,
  fraction: number
): Array<[number, number]> {
  if (path.length < 2 || fraction <= 0) return [];
  if (fraction >= 1) return path.map(([x, y]) => [x, y]);

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const len = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen <= 1e-6)
    return [
      [path[0][0], path[0][1]],
      [path[path.length - 1][0], path[path.length - 1][1]],
    ];

  const targetLen = totalLen * clamp(fraction, 0, 1);
  const out: Array<[number, number]> = [[path[0][0], path[0][1]]];
  let accum = 0;

  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    if (accum + segLen >= targetLen) {
      const localT = segLen > 1e-6 ? clamp((targetLen - accum) / segLen, 0, 1) : 1;
      out.push([ax + (bx - ax) * localT, az + (bz - az) * localT]);
      break;
    }
    out.push([bx, bz]);
    accum += segLen;
  }

  return out.length >= 2
    ? out
    : [
        [path[0][0], path[0][1]],
        [path[0][0], path[0][1]],
      ];
}

/**
 * Render a crisp `worldGraph` diagram (districts, highway/road links, and player bases) onto a Canvas 2D context.
 * Supports progressive link-by-link rendering via `revealedLinks` or `linkProgress`.
 */
export function drawWorldGraphDiagram(
  ctx: CanvasRenderingContext2D | null | undefined,
  source: WorldGraphSource | WorldGraphDiagramData,
  options: WorldGraphDiagramOptions
): WorldGraphDrawStats {
  const data = extractWorldGraphDiagramData(source, options.mapSize);
  const totalLinks = data.links.length;
  const stats: WorldGraphDrawStats = {
    totalLinks,
    drawnLinks: 0,
    basesDrawn: 0,
    districtsDrawn: 0,
    portalsDrawn: 0,
    activeTip: null,
  };
  if (!ctx || options.width <= 0 || options.height <= 0) return stats;

  const ox = options.x ?? 0;
  const oy = options.y ?? 0;
  const w = options.width;
  const h = options.height;
  const compact = Boolean(options.compact);
  const pad = options.padding ?? (compact ? Math.max(4, Math.min(w, h) * 0.08) : Math.max(8, Math.min(w, h) * 0.06));
  const innerW = Math.max(1, w - pad * 2);
  const innerH = Math.max(1, h - pad * 2);
  const accent = options.accentColor || '#2cf6ff';
  const districtColor = options.districtColor || '#f5b93b';
  const baseColors = options.baseColors && options.baseColors.length > 0 ? options.baseColors : DEFAULT_BASE_COLORS;
  const alpha = options.alpha ?? 1;

  const toX = (tx: number): number => ox + pad + (tx / data.mapSize) * innerW;
  const toY = (tz: number): number => oy + pad + (tz / data.mapSize) * innerH;

  let revealFloat = totalLinks;
  if (typeof options.revealedLinks === 'number' && Number.isFinite(options.revealedLinks)) {
    revealFloat = clamp(options.revealedLinks, 0, totalLinks);
  } else if (typeof options.linkProgress === 'number' && Number.isFinite(options.linkProgress)) {
    revealFloat = clamp(options.linkProgress, 0, 1) * totalLinks;
  }

  ctx.save();
  if (alpha < 1) {
    ctx.globalAlpha = clamp(alpha, 0, 1);
  }

  if (options.drawBackdrop) {
    ctx.fillStyle = '#070d16';
    ctx.fillRect(ox, oy, w, h);

    // Subtle radar blueprint grid
    ctx.strokeStyle = 'rgba(124, 178, 218, 0.12)';
    ctx.lineWidth = 1;
    const gridSteps = compact ? 3 : 6;
    for (let g = 1; g < gridSteps; g++) {
      const gx = Math.round(ox + (w * g) / gridSteps) + 0.5;
      const gy = Math.round(oy + (h * g) / gridSteps) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, oy);
      ctx.lineTo(gx, oy + h);
      ctx.moveTo(ox, gy);
      ctx.lineTo(ox + w, gy);
      ctx.stroke();
    }
  }

  // 1. Road Links (drawn progressively link-by-link)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const fullCount = Math.floor(revealFloat);
  const partialFrac = revealFloat - fullCount;

  for (let i = 0; i < totalLinks; i++) {
    let pts: Array<[number, number]>;
    let isTipLink = false;
    if (i < fullCount) {
      pts = data.links[i].path;
    } else if (i === fullCount && partialFrac > 0.005) {
      pts = slicePolylineByFraction(data.links[i].path, partialFrac);
      isTipLink = true;
    } else {
      break;
    }
    if (pts.length < 2) continue;

    const cls = data.links[i].cls;
    if (cls === 'highway') {
      ctx.setLineDash?.([]);
      ctx.strokeStyle = accent;
      ctx.lineWidth = compact ? 2.1 : 2.6;
    } else if (cls === 'arterial') {
      ctx.setLineDash?.([]);
      ctx.strokeStyle = compact ? 'rgba(176, 224, 255, 0.58)' : 'rgba(176, 224, 255, 0.68)';
      ctx.lineWidth = compact ? 1.35 : 1.75;
    } else {
      ctx.setLineDash?.(compact ? [2, 2] : [4, 4]);
      ctx.strokeStyle = 'rgba(138, 178, 214, 0.42)';
      ctx.lineWidth = compact ? 0.95 : 1.15;
    }

    ctx.beginPath();
    ctx.moveTo(toX(pts[0][0]), toY(pts[0][1]));
    for (let pi = 1; pi < pts.length; pi++) {
      ctx.lineTo(toX(pts[pi][0]), toY(pts[pi][1]));
    }
    ctx.stroke();
    stats.drawnLinks++;

    if (isTipLink) {
      const tip = pts[pts.length - 1];
      stats.activeTip = [toX(tip[0]), toY(tip[1])];
    }
  }
  ctx.setLineDash?.([]);

  // Active progressive road-link tracer pulse dot
  if (stats.activeTip) {
    const [tx, ty] = stats.activeTip;
    const pulse = options.pulseTimeSec !== undefined ? 0.8 + 0.25 * Math.sin(options.pulseTimeSec * 8) : 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tx, ty, (compact ? 2.1 : 3.2) * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Districts (crisp urban blocks)
  const distHalf = compact ? Math.max(2.2, Math.min(w, h) * 0.036) : Math.max(4, Math.min(w, h) * 0.014);
  for (let i = 0; i < data.districts.length; i++) {
    const d = data.districts[i];
    const px = toX(d.tx);
    const py = toY(d.tz);
    ctx.fillStyle = 'rgba(245, 185, 59, 0.28)';
    ctx.fillRect(px - distHalf, py - distHalf, distHalf * 2, distHalf * 2);
    ctx.strokeStyle = districtColor;
    ctx.lineWidth = compact ? 1.1 : 1.4;
    ctx.strokeRect(px - distHalf, py - distHalf, distHalf * 2, distHalf * 2);
    stats.districtsDrawn++;
  }

  // 3. Player Bases (crisp command markers)
  const baseRadius = compact ? Math.max(2.6, Math.min(w, h) * 0.046) : Math.max(4.5, Math.min(w, h) * 0.017);
  for (let i = 0; i < data.bases.length; i++) {
    const b = data.bases[i];
    const px = toX(b.tx);
    const py = toY(b.tz);
    const baseColor = baseColors[b.baseIndex % baseColors.length];

    // Outer halo ring on non-compact view
    if (!compact) {
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, baseRadius * 1.65, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.arc(px, py, baseRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#050910';
    ctx.lineWidth = compact ? 1.1 : 1.5;
    ctx.stroke();
    stats.basesDrawn++;
  }

  // 4. Breach Portals (crisp crimson/amber ingress diamonds for Siege Protocol)
  const portals = options.breachPortals
    ? normalizeDiagramPortals(options.breachPortals, data.mapSize)
    : data.breachPortals || [];
  if (portals.length > 0) {
    const portalColor = options.portalColor || '#ff4757';
    const portalR = compact ? Math.max(2.9, Math.min(w, h) * 0.052) : Math.max(4.8, Math.min(w, h) * 0.019);
    const pulse = options.pulseTimeSec !== undefined ? 0.9 + 0.18 * Math.sin(options.pulseTimeSec * 4.5) : 1;
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      const px = toX(p.tx);
      const py = toY(p.tz);

      if (!compact) {
        const haloR = portalR * 1.65 * pulse;
        ctx.strokeStyle = 'rgba(255, 71, 87, 0.55)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(px, py - haloR);
        ctx.lineTo(px + haloR, py);
        ctx.lineTo(px, py + haloR);
        ctx.lineTo(px - haloR, py);
        ctx.lineTo(px, py - haloR);
        ctx.closePath?.();
        ctx.stroke();
      }

      ctx.fillStyle = portalColor;
      ctx.beginPath();
      ctx.moveTo(px, py - portalR);
      ctx.lineTo(px + portalR, py);
      ctx.lineTo(px, py + portalR);
      ctx.lineTo(px - portalR, py);
      ctx.lineTo(px, py - portalR);
      ctx.closePath?.();
      ctx.fill();

      ctx.strokeStyle = '#050910';
      ctx.lineWidth = compact ? 1.0 : 1.35;
      ctx.stroke();

      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(px, py, compact ? Math.max(0.9, portalR * 0.32) : Math.max(1.5, portalR * 0.34), 0, Math.PI * 2);
      ctx.fill();
      stats.portalsDrawn++;
    }
  }

  ctx.restore();
  return stats;
}
