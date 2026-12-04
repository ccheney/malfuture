/**
 * WayfindingAtlas — Once-per-match 2048x2048 mipmapped worldGraph signage atlas (#94).
 *
 * Baked strictly once after map generation (halved to 1024x1024 at PerfGovernor level >= 2,
 * ~21.3 MB max at 2048x2048 w/ mipmaps, ~5.3 MB at 1024x1024) with ZERO per-frame repaints.
 *
 * Non-overlapping 2048x2048 slot partition (64 plates * 65,536 px = 4,194,304 px):
 *   - Slots  0..47 : 48 Wide Plates   (512x128, 4 cols x 12 rows, y = 0..1536)
 *   - Slots 48..63 : 16 Square Plates (256x256, 8 cols x  2 rows, y = 1536..2048)
 *
 * Plate text comes exclusively from canonical seeded `worldGraph` places, links,
 * crossings, edgePortals, sceneSites (and their scene-kit hazard causes), and renders
 * the exact same words on both HTML-in-Canvas and Canvas2D fallback paths.
 */

import { TILE_SIZE, clamp } from './math.js';
import { createTexture2D } from './gl.js';
import { isHtmlInCanvasSupported } from './htmlSignageAtlas.js';
import { ROAD_LINK_CLASSES, distanceToPath, getPlaceById } from '../game/map/worldGraph.js';
import { getSceneKitById } from '../game/map/sceneKits/index.js';
import type { Crossing, Link, Place, SceneSite, WorldGraph } from '../game/types.js';

export const WAYFINDING_ATLAS_WIDTH = 2048;
export const WAYFINDING_ATLAS_HEIGHT = 2048;
export const WAYFINDING_WIDE_COUNT = 48;
export const WAYFINDING_SQUARE_COUNT = 16;
export const WAYFINDING_TOTAL_SLOTS = WAYFINDING_WIDE_COUNT + WAYFINDING_SQUARE_COUNT;

export type WayfindingPlateKind = 'destination' | 'gateway' | 'portal' | 'closed' | 'crossing' | 'hazard';

export interface WayfindingSlotDef {
  index: number;
  kind: 'wide' | 'square';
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
  portalSlotByAnchor: Array<{ tx: number; tz: number; slotIndex: number }>;
  closedSlotByLink: Array<{
    linkId: number;
    ax: number;
    az: number;
    bx: number;
    bz: number;
    mx: number;
    mz: number;
    slotIndex: number;
  }>;
  crossingSlotByAnchor: Array<{ tx: number; tz: number; kind: string; slotIndex: number }>;
  hazardSlotBySite: Array<{ siteId: string; tx: number; tz: number; radius: number; slotIndex: number }>;
  gatewaySlotByDistrict: Array<{ districtId: string; cx: number; cz: number; radius: number; slotIndex: number }>;
  gatewaySlotBySite: Array<{ siteId: string; tx: number; tz: number; slotIndex: number }>;
  destinationSlotByPoint: Array<{ tx: number; tz: number; yawKey: number; slotIndex: number }>;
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
  // 16 square plates (256x256): 8 cols x 2 rows -> y = 1536..2048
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

function cleanLabel(raw: unknown, maxLen = 30, fallback = 'SECTOR NODE'): string {
  if (raw == null) return fallback;
  const s = String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!s) return fallback;
  return s.length > maxLen ? `${s.slice(0, maxLen - 1).trimEnd()}…` : s;
}

function formatHazardTypeLabel(kind: string | undefined): string {
  switch (kind) {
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
      return 'CHECKPOINT';
    default:
      return 'HAZARD';
  }
}

function hazardColors(kind: string | undefined): { border: string; accent: string; alert: boolean } {
  switch (kind) {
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

function computeTurnArrow(fromTx: number, fromTz: number, yaw: number, toTx: number, toTz: number): string {
  const dx = toTx - fromTx;
  const dz = toTz - fromTz;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return '↑';
  const vx = dx / len;
  const vz = dz / len;
  // Prop forward (+Z in local rotated by yaw: (sin(yaw), cos(yaw)), right = (cos(yaw), -sin(yaw)))
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const fwd = vx * fx + vz * fz;
  const right = vx * rx + vz * rz;
  const angle = Math.atan2(right, fwd); // 0 = straight ahead, +PI/2 = right, -PI/2 = left
  const deg = (angle * 180) / Math.PI;
  if (deg >= -22.5 && deg < 22.5) return '↑';
  if (deg >= 22.5 && deg < 67.5) return '↗';
  if (deg >= 67.5 && deg < 112.5) return '→';
  if (deg >= 112.5 && deg < 157.5) return '↘';
  if (deg >= -67.5 && deg < -22.5) return '↖';
  if (deg >= -112.5 && deg < -67.5) return '←';
  if (deg >= -157.5 && deg < -112.5) return '↙';
  return '↓';
}

interface ReachablePlaceHit {
  place: Place;
  distTiles: number;
  arrow: string;
}

function findNextTwoPlacesAlongLink(
  graph: WorldGraph,
  tx: number,
  tz: number,
  yaw: number,
  primaryLink: Link | null
): ReachablePlaceHit[] {
  if (!graph || !Array.isArray(graph.places) || graph.places.length === 0) return [];

  // Build adjacency over road links (non-severed preferred)
  const adj = new Map<number, Array<{ to: number; link: Link; lenTiles: number }>>();
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (!ROAD_LINK_CLASSES.has(l.cls) || l.state === 'severed') continue;
    const fp = getPlaceById(graph, l.from);
    const tp = getPlaceById(graph, l.to);
    if (!fp || !tp) continue;
    const len = Math.max(4, Math.hypot(tp.tx - fp.tx, tp.tz - fp.tz));
    let a = adj.get(l.from);
    if (!a) {
      a = [];
      adj.set(l.from, a);
    }
    a.push({ to: l.to, link: l, lenTiles: len });
    let b = adj.get(l.to);
    if (!b) {
      b = [];
      adj.set(l.to, b);
    }
    b.push({ to: l.from, link: l, lenTiles: len });
  }

  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);

  // Start from primaryLink's forward endpoint (or nearest place)
  const seedIds: number[] = [];
  if (primaryLink) {
    const pFrom = getPlaceById(graph, primaryLink.from);
    const pTo = getPlaceById(graph, primaryLink.to);
    if (pFrom && pTo) {
      const dFrom = (pFrom.tx - tx) * fx + (pFrom.tz - tz) * fz;
      const dTo = (pTo.tx - tx) * fx + (pTo.tz - tz) * fz;
      if (dTo >= dFrom) {
        seedIds.push(pTo.id, pFrom.id);
      } else {
        seedIds.push(pFrom.id, pTo.id);
      }
    }
  }

  if (seedIds.length === 0) {
    // Pick nearest place in worldGraph
    let bestId = -1;
    let bestD = Infinity;
    for (let i = 0; i < graph.places.length; i++) {
      const p = graph.places[i];
      if (p.kind === 'resource') continue;
      const d = Math.hypot(p.tx - tx, p.tz - tz);
      if (d < bestD) {
        bestD = d;
        bestId = p.id;
      }
    }
    if (bestId >= 0) seedIds.push(bestId);
  }

  const visited = new Set<number>();
  const queue: Array<{ id: number; dist: number; hops: number }> = [];
  for (const id of seedIds) {
    const p = getPlaceById(graph, id);
    if (!p) continue;
    visited.add(id);
    queue.push({ id, dist: Math.hypot(p.tx - tx, p.tz - tz), hops: 0 });
  }

  const candidates: Array<{ place: Place; distTiles: number; score: number }> = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const p = getPlaceById(graph, cur.id);
    if (p && p.kind !== 'resource' && cur.dist >= 3.5) {
      const kindBonus =
        p.kind === 'district' || p.kind === 'base' ? 0 : p.kind === 'portal' || p.kind === 'scene' ? 8 : 22;
      const forwardDot = ((p.tx - tx) * fx + (p.tz - tz) * fz) / Math.max(1, Math.hypot(p.tx - tx, p.tz - tz));
      const dirPenalty = forwardDot < -0.35 ? 25 : 0;
      candidates.push({ place: p, distTiles: cur.dist, score: cur.dist + kindBonus + dirPenalty });
    }
    if (cur.hops >= 3 || candidates.length >= 16) continue;
    for (const edge of adj.get(cur.id) || []) {
      if (visited.has(edge.to)) continue;
      visited.add(edge.to);
      queue.push({ id: edge.to, dist: cur.dist + edge.lenTiles, hops: cur.hops + 1 });
    }
  }

  candidates.sort((a, b) => a.score - b.score || a.place.id - b.place.id);
  const out: ReachablePlaceHit[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < candidates.length && out.length < 2; i++) {
    const c = candidates[i];
    const key = c.place.name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    out.push({
      place: c.place,
      distTiles: Math.max(4, Math.round(c.distTiles)),
      arrow: computeTurnArrow(tx, tz, yaw, c.place.tx, c.place.tz),
    });
  }
  return out;
}

function quantizeYawKey(yaw: number): number {
  const twoPi = Math.PI * 2;
  const norm = ((yaw % twoPi) + twoPi) % twoPi;
  return Math.round((norm / twoPi) * 8) % 8;
}

/**
 * Pure deterministic builder extracting all 64 wayfinding plates from canonical
 * `worldGraph` places, links, crossings, edgePortals, districts, and `sceneSites`.
 */
export function buildWayfindingPlan(map: WayfindingMapInput | null | undefined): WayfindingPlan {
  const mapId = String(map?.id || 'unknown');
  const mapSeed = Number(map?.seed ?? 0);
  const graph: WorldGraph = map?.worldGraph || { places: [], links: [] };
  const plates: WayfindingPlateDescriptor[] = [];

  const portalSlotByAnchor: WayfindingPlan['portalSlotByAnchor'] = [];
  const closedSlotByLink: WayfindingPlan['closedSlotByLink'] = [];
  const crossingSlotByAnchor: WayfindingPlan['crossingSlotByAnchor'] = [];
  const hazardSlotBySite: WayfindingPlan['hazardSlotBySite'] = [];
  const gatewaySlotByDistrict: WayfindingPlan['gatewaySlotByDistrict'] = [];
  const gatewaySlotBySite: WayfindingPlan['gatewaySlotBySite'] = [];
  const destinationSlotByPoint: WayfindingPlan['destinationSlotByPoint'] = [];

  let nextWide = 0;
  let nextSquare = WAYFINDING_WIDE_COUNT;

  const pushWide = (plate: Omit<WayfindingPlateDescriptor, 'slotIndex'>): number => {
    if (nextWide >= WAYFINDING_WIDE_COUNT) return -1;
    const slotIndex = nextWide++;
    plates.push({ ...plate, slotIndex });
    return slotIndex;
  };

  const pushSquare = (plate: Omit<WayfindingPlateDescriptor, 'slotIndex'>): number => {
    if (nextSquare >= WAYFINDING_TOTAL_SLOTS) return -1;
    const slotIndex = nextSquare++;
    plates.push({ ...plate, slotIndex });
    return slotIndex;
  };

  // 1. Portal signs (wide): off-map destination from worldGraph 'portal' places / edgePortals
  const portalPlaces = graph.places.filter((p) => p.kind === 'portal').sort((a, b) => a.id - b.id);
  const edgePortals = Array.isArray(map?.edgePortals) ? map!.edgePortals! : [];
  if (edgePortals.length > 0) {
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      let matchedPlace: Place | null = null;
      let bestD = 8;
      for (const pp of portalPlaces) {
        const d = Math.hypot(pp.tx - ep.tx, pp.tz - ep.tz);
        if (d < bestD) {
          bestD = d;
          matchedPlace = pp;
        }
      }
      const destName = cleanLabel(matchedPlace?.name || ep.label || `PERIMETER GATE ${i + 1}`, 26);
      const slotIndex = pushWide({
        plateKind: 'portal',
        kicker: 'PERIMETER EXIT // OFF-MAP LINK',
        title: `↑ ${destName}`,
        sub: 'SECTOR BORDER // CONVOY GATE',
        border: '#c842ff',
        accent: '#3ce8ff',
        alert: false,
        anchorTx: ep.tx,
        anchorTz: ep.tz,
        placeId: matchedPlace?.id,
      });
      if (slotIndex >= 0) {
        portalSlotByAnchor.push({ tx: ep.tx, tz: ep.tz, slotIndex });
      }
    }
  } else {
    for (let i = 0; i < portalPlaces.length; i++) {
      const pp = portalPlaces[i];
      const destName = cleanLabel(pp.name, 26);
      const slotIndex = pushWide({
        plateKind: 'portal',
        kicker: 'PERIMETER EXIT // OFF-MAP LINK',
        title: `↑ ${destName}`,
        sub: 'SECTOR BORDER // CONVOY GATE',
        border: '#c842ff',
        accent: '#3ce8ff',
        alert: false,
        anchorTx: pp.tx,
        anchorTz: pp.tz,
        placeId: pp.id,
      });
      if (slotIndex >= 0) {
        portalSlotByAnchor.push({ tx: pp.tx, tz: pp.tz, slotIndex });
      }
    }
  }

  // 2. Closed-road boards (wide): "ROAD CLOSED" + severed link endpoints / reason
  const severedLinks = graph.links.filter((l) => l.state === 'severed').sort((a, b) => a.id - b.id);
  for (let i = 0; i < severedLinks.length; i++) {
    const l = severedLinks[i];
    const fp = getPlaceById(graph, l.from);
    const tp = getPlaceById(graph, l.to);
    const midPt = l.path.length > 0 ? l.path[Math.floor(l.path.length / 2)] : [fp?.tx ?? 0, fp?.tz ?? 0];
    const ax = l.path[0]?.[0] ?? fp?.tx ?? midPt[0];
    const az = l.path[0]?.[1] ?? fp?.tz ?? midPt[1];
    const bx = l.path[l.path.length - 1]?.[0] ?? tp?.tx ?? midPt[0];
    const bz = l.path[l.path.length - 1]?.[1] ?? tp?.tz ?? midPt[1];
    const fromLabel = cleanLabel(fp?.name || 'SECTOR A', 14);
    const toLabel = cleanLabel(tp?.name || 'SECTOR B', 14);
    const slotIndex = pushWide({
      plateKind: 'closed',
      kicker: `DETOUR // RT-${String(l.id + 1).padStart(2, '0')} SEVERED`,
      title: 'ROAD CLOSED',
      sub: `${fromLabel} — ${toLabel} SPAN OUT`,
      border: '#ff3850',
      accent: '#ffd666',
      alert: true,
      anchorTx: midPt[0],
      anchorTz: midPt[1],
      linkId: l.id,
    });
    if (slotIndex >= 0) {
      closedSlotByLink.push({
        linkId: l.id,
        ax,
        az,
        bx,
        bz,
        mx: midPt[0],
        mz: midPt[1],
        slotIndex,
      });
    }
  }

  // 3. Gateway signs (wide): Place name + district type (urbanDistricts + key sceneSites)
  const districts = Array.isArray(map?.urbanDistricts) ? map!.urbanDistricts! : [];
  const districtPlaces = graph.places.filter((p) => p.kind === 'district').sort((a, b) => a.id - b.id);
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    let matchedPlace: Place | null = null;
    let bestD = 8;
    for (const dp of districtPlaces) {
      const dist = Math.hypot(dp.tx - d.cx, dp.tz - d.cz);
      if (dist < bestD) {
        bestD = dist;
        matchedPlace = dp;
      }
    }
    const name = cleanLabel(matchedPlace?.name || d.label || `DISTRICT ${i + 1}`, 24);
    const dType = cleanLabel((d.kind || 'urban').replace(/_/g, ' '), 18, 'URBAN');
    const slotIndex = pushWide({
      plateKind: 'gateway',
      kicker: `DISTRICT GATEWAY // ${dType}`,
      title: name,
      sub: `ENTER ${dType} DISTRICT`,
      border: '#2eeeff',
      accent: '#ffd666',
      alert: false,
      anchorTx: d.cx,
      anchorTz: d.cz,
      placeId: matchedPlace?.id,
      districtId: d.id || `district_${i}`,
    });
    if (slotIndex >= 0) {
      gatewaySlotByDistrict.push({
        districtId: d.id || `district_${i}`,
        cx: d.cx,
        cz: d.cz,
        radius: d.radius ?? 14,
        slotIndex,
      });
    }
  }

  // Reserve up to 12 wide slots for scene-kit entrance gateways (prioritizing hero/major/non-hazard sites)
  const sites = Array.isArray(map?.sceneSites) ? map!.sceneSites! : [];
  const sortedGatewaySites = [...sites]
    .filter((s) => !s.hazardKind && s.rule?.host !== 'hazardSource' && s.kitId !== 'rule_severed_overpass')
    .sort((a, b) => {
      const tierRank = (t: string) => (t === 'hero' ? 0 : t === 'major' ? 1 : 2);
      return tierRank(a.tier) - tierRank(b.tier) || (a.placeId ?? 9999) - (b.placeId ?? 9999);
    });
  const gatewaySiteCap = Math.min(14, Math.max(0, WAYFINDING_WIDE_COUNT - nextWide - 12));
  for (let i = 0; i < sortedGatewaySites.length && i < gatewaySiteCap; i++) {
    const s = sortedGatewaySites[i];
    const linkedPlace = s.placeId != null ? getPlaceById(graph, s.placeId) : undefined;
    const siteName = cleanLabel(linkedPlace?.name || s.name || s.kitId, 24);
    const zoneLabel = cleanLabel(String(s.zone || 'sector').replace(/_/g, ' '), 18, 'SECTOR');
    const slotIndex = pushWide({
      plateKind: 'gateway',
      kicker: `SITE ENTRANCE // ${zoneLabel}`,
      title: siteName,
      sub: `${s.tier.toUpperCase()} SECTOR ACCESS`,
      border: '#3ce8ff',
      accent: '#62ff9c',
      alert: false,
      anchorTx: s.tx,
      anchorTz: s.tz,
      placeId: linkedPlace?.id,
      siteId: s.id,
    });
    if (slotIndex >= 0) {
      gatewaySlotBySite.push({ siteId: s.id, tx: s.tx, tz: s.tz, slotIndex });
    }
  }

  // 4. Destination signs (wide): next two places along link + distance + turn arrow for gantries & junctions
  const roadLinks = graph.links.filter((l) => ROAD_LINK_CLASSES.has(l.cls) && l.state !== 'severed');
  const gantryAndJunctionProps = (Array.isArray(map?.props) ? map!.props! : []).filter(
    (p) => p.type === 'highwayGantrySpan' || p.type === 'cantileverSignMast'
  );
  // Deterministic de-duplication by nearest road link + quantized direction so we fill remaining wide slots cleanly
  const destCandidates: Array<{ tx: number; tz: number; yaw: number; link: Link | null; hits: ReachablePlaceHit[] }> =
    [];
  for (let i = 0; i < gantryAndJunctionProps.length; i++) {
    const gp = gantryAndJunctionProps[i];
    const tx = gp.tx ?? (gp.x !== undefined ? gp.x / TILE_SIZE : 0);
    const tz = gp.tz ?? (gp.z !== undefined ? gp.z / TILE_SIZE : 0);
    const yaw = gp.yaw ?? 0;

    // Skip gantries sitting right at an edgePortal (they get Portal plates!)
    let nearPortal = false;
    for (const p of portalSlotByAnchor) {
      if (Math.hypot(p.tx - tx, p.tz - tz) <= 10) {
        nearPortal = true;
        break;
      }
    }
    if (nearPortal) continue;

    // Skip masts sitting right at a severed link (they get ROAD CLOSED!)
    let nearSevered = false;
    for (const c of closedSlotByLink) {
      if (
        Math.hypot(c.mx - tx, c.mz - tz) <= 10 ||
        Math.hypot(c.ax - tx, c.az - tz) <= 6 ||
        Math.hypot(c.bx - tx, c.bz - tz) <= 6
      ) {
        nearSevered = true;
        break;
      }
    }
    if (nearSevered) continue;

    let bestLink: Link | null = null;
    let bestD = 8;
    for (let li = 0; li < roadLinks.length; li++) {
      const l = roadLinks[li];
      const d = distanceToPath(tx, tz, l.path);
      if (d < bestD) {
        bestD = d;
        bestLink = l;
      }
    }
    const hits = findNextTwoPlacesAlongLink(graph, tx, tz, yaw, bestLink);
    if (hits.length > 0) {
      destCandidates.push({ tx, tz, yaw, link: bestLink, hits });
    }
  }

  // Group identical destination pairs + arrow combinations to maximize unique coverage in <= remaining wide slots
  const sigToSlot = new Map<string, number>();
  for (let i = 0; i < destCandidates.length; i++) {
    const dc = destCandidates[i];
    const h0 = dc.hits[0];
    const h1 = dc.hits[1];
    const routeTag = dc.link
      ? `RT-${String(dc.link.id + 1).padStart(2, '0')} // ${dc.link.cls.toUpperCase()}`
      : 'ARTERIAL CORRIDOR';
    const d0World = Math.round(h0.distTiles * TILE_SIZE);
    const title = `${h0.arrow} ${cleanLabel(h0.place.name, 19)} · ${d0World}M`;
    const sub = h1
      ? `NEXT: ${h1.arrow} ${cleanLabel(h1.place.name, 18)} · ${Math.round(h1.distTiles * TILE_SIZE)}M`
      : `${h0.place.kind.toUpperCase()} JUNCTION CORRIDOR`;
    const sig = `${routeTag}|${title}|${sub}`;

    let slotIndex = sigToSlot.get(sig);
    if (slotIndex === undefined) {
      if (nextWide < WAYFINDING_WIDE_COUNT) {
        slotIndex = pushWide({
          plateKind: 'destination',
          kicker: routeTag,
          title,
          sub,
          border: '#2eeeff',
          accent: '#ffd666',
          alert: false,
          anchorTx: dc.tx,
          anchorTz: dc.tz,
          linkId: dc.link?.id,
          placeId: h0.place.id,
        });
        if (slotIndex >= 0) sigToSlot.set(sig, slotIndex);
      } else {
        slotIndex = -1;
      }
    }
    if (slotIndex >= 0) {
      destinationSlotByPoint.push({
        tx: dc.tx,
        tz: dc.tz,
        yawKey: quantizeYawKey(dc.yaw),
        slotIndex,
      });
    }
  }

  // Also ensure every junction place has a destination fallback even if no gantry prop was near it
  const junctions = graph.places.filter((p) => p.kind === 'junction').sort((a, b) => a.id - b.id);
  for (let i = 0; i < junctions.length && nextWide < WAYFINDING_WIDE_COUNT; i++) {
    const jp = junctions[i];
    const hits = findNextTwoPlacesAlongLink(graph, jp.tx, jp.tz, 0, null);
    if (hits.length === 0) continue;
    const h0 = hits[0];
    const h1 = hits[1];
    const title = `${h0.arrow} ${cleanLabel(h0.place.name, 19)} · ${Math.round(h0.distTiles * TILE_SIZE)}M`;
    const sub = h1
      ? `NEXT: ${h1.arrow} ${cleanLabel(h1.place.name, 18)} · ${Math.round(h1.distTiles * TILE_SIZE)}M`
      : `${cleanLabel(jp.name, 22)} INTERCHANGE`;
    const sig = `JUNCTION|${title}|${sub}`;
    let slotIndex = sigToSlot.get(sig);
    if (slotIndex === undefined) {
      slotIndex = pushWide({
        plateKind: 'destination',
        kicker: `${cleanLabel(jp.name, 20)} // JUNCTION`,
        title,
        sub,
        border: '#2eeeff',
        accent: '#ffd666',
        alert: false,
        anchorTx: jp.tx,
        anchorTz: jp.tz,
        placeId: h0.place.id,
      });
      if (slotIndex >= 0) sigToSlot.set(sig, slotIndex);
    }
    if (slotIndex >= 0) {
      destinationSlotByPoint.push({ tx: jp.tx, tz: jp.tz, yawKey: 0, slotIndex });
    }
  }

  // 5. Crossing plates (square, slots 48..63): bridge, tunnel, viaduct, causeway, ford
  const crossingRecords: Array<{ kind: Crossing['kind']; tx: number; tz: number; name: string; span: string }> = [];
  const seenCrossKeys = new Set<string>();
  const addCrossing = (kind: Crossing['kind'], tx: number, tz: number, name: string, span: string): void => {
    const k = `${kind}:${Math.round(tx / 4)}:${Math.round(tz / 4)}`;
    if (seenCrossKeys.has(k)) return;
    seenCrossKeys.add(k);
    crossingRecords.push({ kind, tx, tz, name, span });
  };

  for (let li = 0; li < graph.links.length; li++) {
    const l = graph.links[li];
    const fp = getPlaceById(graph, l.from);
    const tp = getPlaceById(graph, l.to);
    for (let ci = 0; ci < l.crossings.length; ci++) {
      const cr = l.crossings[ci];
      const mx = (cr.a[0] + cr.b[0]) * 0.5;
      const mz = (cr.a[1] + cr.b[1]) * 0.5;
      const spanM = Math.max(8, Math.round(Math.hypot(cr.b[0] - cr.a[0], cr.b[1] - cr.a[1]) * TILE_SIZE));
      // Match a nearby named scene place if one exists, otherwise name from link destinations
      let nearName = '';
      let bestD = 12;
      for (const p of graph.places) {
        if (p.kind !== 'scene' && p.kind !== 'junction') continue;
        const d = Math.hypot(p.tx - mx, p.tz - mz);
        if (d < bestD) {
          bestD = d;
          nearName = p.name;
        }
      }
      const label =
        nearName || (fp && tp ? `${fp.name.split(' ')[0]}-${tp.name.split(' ')[0]} Span` : `${cr.kind} ${ci + 1}`);
      addCrossing(cr.kind, mx, mz, label, `SPAN ${spanM}M`);
    }
  }

  for (const br of [...(map?.bridges || []), ...(map?.viaducts || [])]) {
    const k = (br.kind === 'viaduct' ? 'viaduct' : br.kind === 'causeway' ? 'causeway' : 'bridge') as Crossing['kind'];
    addCrossing(
      k,
      br.tx,
      br.tz,
      `${k.toUpperCase()} ${br.id || ''}`.trim(),
      `SPAN ${Math.round((br.length || 8) * TILE_SIZE)}M`
    );
  }
  for (const tun of map?.tunnels || []) {
    const tunSite = sites.find((s) => s.kitId.includes('tunnel') && Math.hypot(s.tx - tun.cx, s.tz - tun.cz) <= 14);
    const tunPlace = tunSite?.placeId != null ? getPlaceById(graph, tunSite.placeId) : undefined;
    addCrossing(
      'tunnel',
      tun.cx,
      tun.cz,
      tunPlace?.name || tunSite?.name || `TUNNEL ${tun.id || ''}`.trim(),
      `BORE ${Math.round((tun.length || 10) * TILE_SIZE)}M`
    );
  }

  // Cap crossings at <= 8 square slots so >= 8 square slots remain for hazard boards
  const crossingCap = Math.min(8, crossingRecords.length);
  for (let i = 0; i < crossingCap; i++) {
    const cr = crossingRecords[i];
    const slotIndex = pushSquare({
      plateKind: 'crossing',
      kicker: `${cr.kind.toUpperCase()} CROSSING`,
      title: cleanLabel(cr.name, 16),
      sub: cr.span,
      border: cr.kind === 'tunnel' ? '#ffaa38' : '#2eeeff',
      accent: '#ffd666',
      alert: false,
      anchorTx: cr.tx,
      anchorTz: cr.tz,
      crossingKind: cr.kind,
    });
    if (slotIndex >= 0) {
      crossingSlotByAnchor.push({ tx: cr.tx, tz: cr.tz, kind: cr.kind, slotIndex });
    }
  }

  // 6. Hazard boards (square): hazard type + cause named by its scene kit
  const hazardSites = sites.filter((s) => Boolean(s.hazardKind) || s.rule?.host === 'hazardSource');
  const hazardSigToSlot = new Map<string, number>();
  for (let i = 0; i < hazardSites.length; i++) {
    const hs = hazardSites[i];
    const kit = getSceneKitById(hs.kitId);
    const hKind = hs.hazardKind || (hs.rule?.host === 'hazardSource' ? hs.rule.hazard : 'hazard');
    const causeName = cleanLabel(kit?.name || hs.kitId.replace(/^hazard_/, '').replace(/_/g, ' '), 20, 'SECTOR HAZARD');
    const siteName = cleanLabel(
      (hs.placeId != null ? getPlaceById(graph, hs.placeId)?.name : undefined) || hs.name || causeName,
      16
    );
    const sig = `${hKind}|${causeName}`;
    let slotIndex = hazardSigToSlot.get(sig);
    if (slotIndex === undefined && nextSquare < WAYFINDING_TOTAL_SLOTS) {
      const colors = hazardColors(hKind);
      slotIndex = pushSquare({
        plateKind: 'hazard',
        kicker: `HAZARD // ${formatHazardTypeLabel(hKind)}`,
        title: siteName,
        sub: `CAUSE: ${causeName}`,
        border: colors.border,
        accent: colors.accent,
        alert: colors.alert,
        anchorTx: hs.tx,
        anchorTz: hs.tz,
        siteId: hs.id,
        hazardKind: hKind,
      });
      if (slotIndex >= 0) {
        hazardSigToSlot.set(sig, slotIndex);
      }
    } else if (slotIndex === undefined && hazardSlotBySite.length > 0) {
      // Reuse closest matching hazardKind board if >8 distinct hazard variants exist
      const sameKind = plates.find((p) => p.plateKind === 'hazard' && p.hazardKind === hKind);
      slotIndex = sameKind ? sameKind.slotIndex : hazardSlotBySite[0].slotIndex;
    }
    if (slotIndex !== undefined && slotIndex >= 0) {
      hazardSlotBySite.push({
        siteId: hs.id,
        tx: hs.tx,
        tz: hs.tz,
        radius: Math.max(8, Math.max(hs.footprint?.[0] ?? 6, hs.footprint?.[1] ?? 6) + 3),
        slotIndex,
      });
    }
  }

  return {
    mapId,
    mapSeed,
    plates,
    wideUsed: nextWide,
    squareUsed: nextSquare - WAYFINDING_WIDE_COUNT,
    portalSlotByAnchor,
    closedSlotByLink,
    crossingSlotByAnchor,
    hazardSlotBySite,
    gatewaySlotByDistrict,
    gatewaySlotBySite,
    destinationSlotByPoint,
  };
}

const PORTAL_PROP_TYPES = new Set(['sectorEdgeBlastPortal']);
const CROSSING_PROP_TYPES = new Set([
  'bridgeSuspensionPylon',
  'tunnelPortalArch',
  'roofedTunnelPortal',
  'viaductPier',
  'viaductDeck',
  'causewayCulvert',
]);
const HAZARD_FENCE_PROP_TYPES = new Set([
  'jerseyBarrierRun',
  'checkpointBarricade',
  'concreteRetainingWall',
  'pipelineJunctionValve',
  'pipelineSegmentRun',
]);
const GATEWAY_PROP_TYPES = new Set([
  'cantileverSignMast',
  'holoBillboard',
  'neonSign',
  'neonLanternArch',
  'shrineGate',
]);
const DEST_PROP_TYPES = new Set(['highwayGantrySpan', 'cantileverSignMast']);

/**
 * Resolve which baked wayfinding plate slot (if any) should be shown on a given prop.
 * Returns `-1` when the prop should use the live reactive `HtmlSignageAtlas` instead.
 */
export function resolveWayfindingSlotForProp(
  prop: WayfindingPropRef,
  plan: WayfindingPlan | null | undefined,
  slotType?: string
): number {
  if (!plan || plan.plates.length === 0) return -1;
  const tx = prop.tx ?? (prop.x !== undefined ? prop.x / TILE_SIZE : 0);
  const tz = prop.tz ?? (prop.z !== undefined ? prop.z / TILE_SIZE : 0);
  const type = prop.type;

  // 1. Sector Edge Blast Portals & last gantry before map edge -> Portal sign
  if (PORTAL_PROP_TYPES.has(type) && plan.portalSlotByAnchor.length > 0) {
    let best = -1;
    let bestD = Infinity;
    for (const p of plan.portalSlotByAnchor) {
      const d = Math.hypot(p.tx - tx, p.tz - tz);
      if (d < bestD) {
        bestD = d;
        best = p.slotIndex;
      }
    }
    return best;
  }
  if (type === 'highwayGantrySpan' && plan.portalSlotByAnchor.length > 0) {
    let best = -1;
    let bestD = 16;
    for (const p of plan.portalSlotByAnchor) {
      const d = Math.hypot(p.tx - tx, p.tz - tz);
      if (d < bestD) {
        bestD = d;
        best = p.slotIndex;
      }
    }
    if (best >= 0) return best;
  }

  // 2. Closed-road boards on severed links
  if (
    (type === 'cantileverSignMast' || type === 'checkpointBarricade' || type === 'jerseyBarrierRun') &&
    plan.closedSlotByLink.length > 0
  ) {
    for (const c of plan.closedSlotByLink) {
      if (
        Math.hypot(c.mx - tx, c.mz - tz) <= 10 ||
        Math.hypot(c.ax - tx, c.az - tz) <= 6 ||
        Math.hypot(c.bx - tx, c.bz - tz) <= 6
      ) {
        return c.slotIndex;
      }
    }
  }

  // 3. Crossing plates on bridges, tunnels, viaducts, causeways
  if (CROSSING_PROP_TYPES.has(type) && plan.crossingSlotByAnchor.length > 0) {
    let best = -1;
    let bestD = 20;
    for (const c of plan.crossingSlotByAnchor) {
      const d = Math.hypot(c.tx - tx, c.tz - tz);
      if (d < bestD) {
        bestD = d;
        best = c.slotIndex;
      }
    }
    if (best >= 0) return best;
  }

  // 4. Hazard boards on hazard perimeter fences / masts inside hazard sites
  if ((HAZARD_FENCE_PROP_TYPES.has(type) || type === 'cantileverSignMast') && plan.hazardSlotBySite.length > 0) {
    for (const h of plan.hazardSlotBySite) {
      if (Math.hypot(h.tx - tx, h.tz - tz) <= h.radius) {
        return h.slotIndex;
      }
    }
  }

  // 5. Gateway signs at scene-kit entrances & first block of districts
  if (GATEWAY_PROP_TYPES.has(type) || slotType === 'wide') {
    for (const gs of plan.gatewaySlotBySite) {
      if (Math.hypot(gs.tx - tx, gs.tz - tz) <= 9) {
        return gs.slotIndex;
      }
    }
    if (GATEWAY_PROP_TYPES.has(type)) {
      for (const gd of plan.gatewaySlotByDistrict) {
        const d = Math.hypot(gd.cx - tx, gd.cz - tz);
        if (d <= gd.radius + 4) {
          return gd.slotIndex;
        }
      }
    }
  }

  // 6. Destination signs on highwayGantrySpan and junction cantileverSignMasts
  if (DEST_PROP_TYPES.has(type) && plan.destinationSlotByPoint.length > 0) {
    const yawKey = quantizeYawKey(prop.yaw ?? 0);
    let best = -1;
    let bestScore = Infinity;
    for (const dp of plan.destinationSlotByPoint) {
      const d = Math.hypot(dp.tx - tx, dp.tz - tz);
      if (d > 24) continue;
      const yawPen = dp.yawKey === yawKey ? 0 : 4;
      if (d + yawPen < bestScore) {
        bestScore = d + yawPen;
        best = dp.slotIndex;
      }
    }
    if (best >= 0) return best;
  }

  return -1;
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
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #world-wayfinding-atlas .wf-title {
      font-size: 32px;
      line-height: 1.08;
      font-weight: 900;
      letter-spacing: 0.05em;
      color: #f4fbff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #world-wayfinding-atlas .wf-square .wf-title {
      font-size: 28px;
      white-space: normal;
      word-break: break-word;
    }
    #world-wayfinding-atlas .wf-sub {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #b9d6f0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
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
  private _boundOnPaint: (() => void) | null;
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
   */
  ensureBaked(map: WayfindingMapInput | null | undefined, perfLevel = 0): boolean {
    if (!map || !map.worldGraph) return false;
    const halfRes = perfLevel >= 2;
    const mapKey = `${String(map.id || '')}:${Number(map.seed ?? 0)}:${map.worldGraph.places?.length ?? 0}:${map.worldGraph.links?.length ?? 0}`;
    if (
      this._lastMapRef === map &&
      this._lastMapKey === mapKey &&
      this._lastHalfRes === halfRes &&
      this.bakeCount > 0
    ) {
      return false;
    }

    this._lastMapRef = map;
    this._lastMapKey = mapKey;
    this._lastHalfRes = halfRes;
    this.lastPerfLevel = perfLevel;
    this._resizeTextureIfNeeded(halfRes);
    this.plan = buildWayfindingPlan(map);
    this.bakeCount++;

    // Always paint Canvas2D immediately so texture is populated on frame 0 even before async paint event,
    // and also support HTML-in-Canvas one-shot paint when supported at native resolution.
    if (!halfRes && this.canvas && isHtmlInCanvasSupported(this.gl, this.canvas)) {
      this._bakeHtmlOnce(this.plan);
    } else {
      this._bakeCanvas2dOnce(this.plan);
    }
    return true;
  }

  private _bakeHtmlOnce(plan: WayfindingPlan): void {
    const canvas = this.canvas;
    if (!canvas || typeof document === 'undefined') {
      this._bakeCanvas2dOnce(plan);
      return;
    }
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
        kicker.textContent = p.kicker;

        const title = document.createElement('div');
        title.className = 'wf-title';
        title.textContent = p.title;

        const sub = document.createElement('div');
        sub.className = 'wf-sub';
        sub.textContent = p.sub;

        el.appendChild(kicker);
        el.appendChild(title);
        el.appendChild(sub);
        root.appendChild(el);
      }

      if (!this._boundOnPaint) {
        this._boundOnPaint = () => {
          if (!this._pendingHtmlUpload || !this.texture || !this._atlasEl || this.gl.isContextLost?.()) return;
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

      const padX = (slot.kind === 'square' ? 18 : 16) * scale;
      const padY = (slot.kind === 'square' ? 16 : 10) * scale;
      const maxW = Math.max(16, sw - padX * 2);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.accent;
      ctx.font = `bold ${Math.max(8, Math.round(16 * scale))}px monospace`;
      ctx.fillText(p.kicker, sx + padX, sy + padY, maxW);

      ctx.fillStyle = '#f4fbff';
      const titlePx = Math.max(10, Math.round((slot.kind === 'square' ? 28 : 32) * scale));
      ctx.font = `900 ${titlePx}px monospace`;
      ctx.fillText(p.title, sx + padX, sy + sh * 0.36, maxW);

      ctx.fillStyle = '#b9d6f0';
      ctx.font = `bold ${Math.max(8, Math.round(17 * scale))}px monospace`;
      ctx.fillText(p.sub, sx + padX, sy + sh - padY - Math.round(18 * scale), maxW);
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
