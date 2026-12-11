/**
 * Wayfinding sign list (#94, #100): one list of what every sign prop says, built from the
 * world graph with no renderer.
 *
 * The wayfinding atlas lays out and paints this list and derives nothing; the map audit checks
 * the same list (`auditSignTruth`). Each entry belongs to one sign face of one prop, with its
 * places, road distances in tiles from that prop's own position, and turn arrows.
 *
 * Positions: a prop at world `(x, z)` sits at tile coordinate `x / tileSize - 0.5`, the same
 * frame as link paths (tile centres at integers). Handedness: +X is east and +Z is south, so the
 * right-hand side of a heading `(dx, dz)` is `(-dz, dx)`.
 */

import type { Link, Place, SceneSite, WorldGraph } from '../types.js';
import { pushMapList } from './constants.js';
import { ROAD_LINK_CLASSES, getPlaceById } from './worldGraph.js';
import { getSceneKitById } from './sceneKits/index.js';

export type WayfindingSignKind = 'destination' | 'gateway' | 'crossing' | 'portal' | 'hazard' | 'closed_road';

export interface WayfindingSignDestination {
  placeName: string;
  placeId?: number;
  distanceTiles: number;
  /** Turn arrow for this line (`↑ ↗ → ↖ ←`); never a backward arrow. */
  arrow?: string;
}

export interface WayfindingSignSpec {
  id: string;
  kind: WayfindingSignKind;
  tx: number;
  tz: number;
  propType?: string;
  /** Stable key of the prop this sign stands on (`wayfindingPropKey`). */
  propKey?: string;
  /** Sign face: 0 = the mount facing the prop's yaw, 1 = the mount facing the opposite way. */
  face?: number;
  destinations?: WayfindingSignDestination[];
  hazardKind?: string;
  hazardId?: string | number;
  causeName?: string;
  closedLinkId?: number;
  /** Place, site, crossing or portal name shown on gateway / crossing / portal / closed boards. */
  placeName?: string;
  placeId?: number;
  siteId?: string;
  districtKind?: string;
  crossingKind?: string;
  spanTiles?: number;
  linkId?: number;
  linkCls?: string;
  fromName?: string;
  toName?: string;
}

export interface WayfindingPropLike {
  id?: number;
  type: string;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  yaw?: number;
}

export interface WayfindingHazardAnchorLike {
  id?: string | number;
  tx: number;
  tz: number;
  pumpTx?: number;
  pumpTz?: number;
}

export interface WayfindingSignMapInput {
  tileSize?: number;
  worldGraph?: WorldGraph;
  props?: ReadonlyArray<WayfindingPropLike>;
  sceneSites?: ReadonlyArray<SceneSite>;
  urbanDistricts?: ReadonlyArray<{ id?: string; kind?: string; cx: number; cz: number; radius?: number }>;
  edgePortals?: ReadonlyArray<{ id?: string; tx: number; tz: number; label?: string }>;
  tunnels?: ReadonlyArray<{ id?: string; cx: number; cz: number }>;
  geoVents?: ReadonlyArray<WayfindingHazardAnchorLike>;
  cryoLeaks?: ReadonlyArray<WayfindingHazardAnchorLike>;
  streetTransformers?: ReadonlyArray<WayfindingHazardAnchorLike>;
  stealthParks?: ReadonlyArray<WayfindingHazardAnchorLike>;
  collapsibleChokes?: ReadonlyArray<WayfindingHazardAnchorLike>;
  seepNodes?: ReadonlyArray<WayfindingHazardAnchorLike>;
}

/** Destination sign props and the yaw offsets of their sign faces (from the signage mount table). */
export const DESTINATION_SIGN_FACES: Readonly<Record<string, readonly number[]>> = Object.freeze({
  highwayGantrySpan: [0, Math.PI],
  cantileverSignMast: [0],
  highwayTollBooth: [0],
  spVinePergolaArch: [0, Math.PI],
  spCivicMosaicArch: [0, Math.PI],
  spBotanicalSignpost: [0],
});
export const PORTAL_SIGN_PROPS: ReadonlySet<string> = new Set(['sectorEdgeBlastPortal', 'spGardenGatewayPortal']);
export const CROSSING_SIGN_PROPS: ReadonlySet<string> = new Set([
  'bridgeSuspensionPylon',
  'tunnelPortalArch',
  'roofedTunnelPortal',
  'viaductPier',
  'viaductDeck',
  'causewayCulvert',
  'spStoneArchBridgePylon',
  'spCanalMarkerPost',
  'spTimberFootbridge',
]);
/**
 * Props whose sign mount carries a hazard board (#100): the barrier and pipe fences and the passable
 * chevron warning row. Map generation stands a warning row beside any hazard with none of these within
 * `HAZARD_BOARD_RADIUS`, so every hazard has a board.
 */
export const HAZARD_WARNING_BOARD_PROPS: ReadonlySet<string> = new Set([
  'jerseyBarrierRun',
  'checkpointBarricade',
  'concreteRetainingWall',
  'pipelineJunctionValve',
  'pipelineSegmentRun',
  'chevronPostRow',
  'spSolarBollardRow',
  'spNoticeBoard',
  'spAqueductSegment',
]);
/** Props that carry a hazard board in the sign list: the same props, so every listed board is drawn. */
export const HAZARD_BOARD_PROPS: ReadonlySet<string> = HAZARD_WARNING_BOARD_PROPS;
export const CLOSED_ROAD_SIGN_PROPS: ReadonlySet<string> = new Set([
  'cantileverSignMast',
  'checkpointBarricade',
  'jerseyBarrierRun',
  'highwayGantrySpan',
  'spBotanicalSignpost',
  'spVinePergolaArch',
  'spSolarBollardRow',
]);
/** Gateway mounts whose aspect is close to a 4:1 wide plate (billboards and tall neon keep their tiles). */
export const GATEWAY_SIGN_PROPS: ReadonlySet<string> = new Set([
  'neonLanternArch',
  'shrineGate',
  'cantileverSignMast',
  'spCivicMosaicArch',
  'spBotanicalSignpost',
  'spNoticeBoard',
  'spVinePergolaArch',
]);

/** A closed-road board stands within this many tiles of one end of its severed link's path. */
export const CLOSED_ROAD_END_RADIUS = 6.5;
/** A sign reads a road when it stands within this many tiles of the road's path. */
export const SIGN_ROAD_RADIUS = 7.5;
/** A hazard board stands within this many tiles of its hazard. */
export const HAZARD_BOARD_RADIUS = 8;
const PORTAL_GANTRY_RADIUS = 16;
const CROSSING_PROP_RADIUS = 20;
const GATEWAY_APPROACH_RADIUS = 6;
const SITE_GATEWAY_RADIUS = 9;

/** Stable key for a prop: type plus world position to 1/100 unit. */
export function wayfindingPropKey(prop: WayfindingPropLike, tileSize = 2): string {
  const wx = prop.x ?? prop.wx ?? ((prop.tx ?? 0) + 0.5) * tileSize;
  const wz = prop.z ?? prop.wz ?? ((prop.tz ?? 0) + 0.5) * tileSize;
  return `${prop.type}@${Math.round(wx * 100)},${Math.round(wz * 100)}`;
}

/** Tile coordinate (tile centres at integers) of a prop. */
export function wayfindingPropTile(prop: WayfindingPropLike, tileSize = 2): { tx: number; tz: number } {
  if (prop.x === undefined && prop.wx === undefined && typeof prop.tx === 'number') {
    return { tx: prop.tx, tz: prop.tz ?? 0 };
  }
  const wx = prop.x ?? prop.wx ?? 0;
  const wz = prop.z ?? prop.wz ?? 0;
  return { tx: wx / tileSize - 0.5, tz: wz / tileSize - 0.5 };
}

// ---------------------------------------------------------------------------------------------
// Road graph queries (shared with the audit)
// ---------------------------------------------------------------------------------------------

export function computePolylineLengthTiles(path: ReadonlyArray<readonly [number, number]>): number {
  let len = 0;
  for (let i = 0; i < path.length - 1; i++) {
    len += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  }
  return len;
}

export interface PolylineProjection {
  distFromStart: number;
  distToEnd: number;
  perpDist: number;
  /** Unit tangent of the closest segment, pointing from path start toward path end. */
  tanX: number;
  tanZ: number;
}

export function projectPointAlongPolyline(
  tx: number,
  tz: number,
  path: ReadonlyArray<readonly [number, number]>
): PolylineProjection {
  if (path.length === 0) return { distFromStart: 0, distToEnd: 0, perpDist: Infinity, tanX: 0, tanZ: 0 };
  if (path.length === 1) {
    const d = Math.hypot(tx - path[0][0], tz - path[0][1]);
    return { distFromStart: 0, distToEnd: 0, perpDist: d, tanX: 0, tanZ: 0 };
  }
  const totalLen = computePolylineLengthTiles(path);
  let accum = 0;
  let bestPerp = Infinity;
  let bestAlong = 0;
  let bestTx = 0;
  let bestTz = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const pA = path[i];
    const pB = path[i + 1];
    const dx = pB[0] - pA[0];
    const dz = pB[1] - pA[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-6) continue;
    const rawT = ((tx - pA[0]) * dx + (tz - pA[1]) * dz) / (segLen * segLen);
    const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
    const px = pA[0] + dx * t;
    const pz = pA[1] + dz * t;
    const perp = Math.hypot(tx - px, tz - pz);
    if (perp < bestPerp) {
      bestPerp = perp;
      bestAlong = accum + t * segLen;
      bestTx = dx / segLen;
      bestTz = dz / segLen;
    }
    accum += segLen;
  }
  return {
    distFromStart: bestAlong,
    distToEnd: Math.max(0, totalLen - bestAlong),
    perpDist: bestPerp,
    tanX: bestTx,
    tanZ: bestTz,
  };
}

type RoadAdjMap = Map<number, Array<{ to: number; weight: number }>>;

function isIntactRoad(l: Link | null | undefined): l is Link {
  return Boolean(
    l && l.state === 'intact' && ROAD_LINK_CLASSES.has(l.cls) && Array.isArray(l.path) && l.path.length >= 2
  );
}

function buildIntactRoadAdjacency(graph: WorldGraph): RoadAdjMap {
  const adj: RoadAdjMap = new Map();
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (!isIntactRoad(l)) continue;
    const w = computePolylineLengthTiles(l.path);
    pushMapList(adj, l.from, { to: l.to, weight: w });
    if (l.to !== l.from) {
      pushMapList(adj, l.to, { to: l.from, weight: w });
    }
  }
  return adj;
}

function computeRoadDistancesFromPlace(adj: RoadAdjMap, startPlaceId: number): Map<number, number> {
  const dist = new Map<number, number>();
  dist.set(startPlaceId, 0);
  if (!adj.has(startPlaceId)) return dist;
  const visited = new Set<number>();
  const pq: Array<{ id: number; d: number }> = [{ id: startPlaceId, d: 0 }];
  while (pq.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < pq.length; i++) {
      if (pq[i].d < pq[minIdx].d) minIdx = i;
    }
    const cur = pq.splice(minIdx, 1)[0];
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    const edges = adj.get(cur.id);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const nd = cur.d + e.weight;
      const prev = dist.get(e.to);
      if (prev === undefined || nd < prev) {
        dist.set(e.to, nd);
        pq.push({ id: e.to, d: nd });
      }
    }
  }
  return dist;
}

export interface RoadLinkProjectionHit extends PolylineProjection {
  link: Link;
}

export function findNearestIntactRoadLink(
  intactRoadLinks: ReadonlyArray<Link>,
  tx: number,
  tz: number,
  maxDist = 6.5
): RoadLinkProjectionHit | null {
  let best: RoadLinkProjectionHit | null = null;
  let bestPerp = maxDist;
  for (let i = 0; i < intactRoadLinks.length; i++) {
    const link = intactRoadLinks[i];
    const proj = projectPointAlongPolyline(tx, tz, link.path);
    if (proj.perpDist <= bestPerp) {
      bestPerp = proj.perpDist;
      best = { link, ...proj };
    }
  }
  return best;
}

export interface RoadGraphQueryCtx {
  graph: WorldGraph;
  adj: RoadAdjMap;
  intactRoadLinks: Link[];
  distCache: Map<number, Map<number, number>>;
}

export function createRoadGraphQueryCtx(graph: WorldGraph): RoadGraphQueryCtx {
  return {
    graph,
    adj: buildIntactRoadAdjacency(graph),
    intactRoadLinks: graph.links.filter(isIntactRoad),
    distCache: new Map<number, Map<number, number>>(),
  };
}

function getCachedRoadDists(ctx: RoadGraphQueryCtx, pid: number): Map<number, number> {
  let cached = ctx.distCache.get(pid);
  if (!cached) {
    cached = computeRoadDistancesFromPlace(ctx.adj, pid);
    ctx.distCache.set(pid, cached);
  }
  return cached;
}

export interface SignRoadAnchor {
  nearPlaceDists: Map<number, number> | null;
  fromDists: Map<number, number> | null;
  distFromStart: number;
  toDists: Map<number, number> | null;
  distToEnd: number;
}

/** Where a sign at `(signTx, signTz)` joins the intact road graph. */
export function resolveSignRoadAnchor(ctx: RoadGraphQueryCtx, signTx: number, signTz: number): SignRoadAnchor {
  let nearPlace: Place | null = null;
  let nearPlaceDist = 3.0;
  for (let i = 0; i < ctx.graph.places.length; i++) {
    const p = ctx.graph.places[i];
    if (!ctx.adj.has(p.id)) continue;
    const d = Math.hypot(p.tx - signTx, p.tz - signTz);
    if (d <= nearPlaceDist) {
      nearPlaceDist = d;
      nearPlace = p;
    }
  }
  const roadHit = findNearestIntactRoadLink(ctx.intactRoadLinks, signTx, signTz, SIGN_ROAD_RADIUS);
  return {
    nearPlaceDists: nearPlace ? getCachedRoadDists(ctx, nearPlace.id) : null,
    fromDists: roadHit ? getCachedRoadDists(ctx, roadHit.link.from) : null,
    distFromStart: roadHit ? roadHit.distFromStart : 0,
    toDists: roadHit ? getCachedRoadDists(ctx, roadHit.link.to) : null,
    distToEnd: roadHit ? roadHit.distToEnd : 0,
  };
}

/** Shortest intact-road distance in tiles from a sign anchor to a place (`Infinity` if unreachable). */
export function getAnchoredSignToPlaceDistance(anchor: SignRoadAnchor, targetPlaceId: number): number {
  let bestDist = Infinity;
  if (anchor.nearPlaceDists) {
    const d = anchor.nearPlaceDists.get(targetPlaceId);
    if (d !== undefined) bestDist = Math.min(bestDist, d);
  }
  if (anchor.fromDists) {
    const dFrom = anchor.fromDists.get(targetPlaceId);
    if (dFrom !== undefined) bestDist = Math.min(bestDist, anchor.distFromStart + dFrom);
  }
  if (anchor.toDists) {
    const dTo = anchor.toDists.get(targetPlaceId);
    if (dTo !== undefined) bestDist = Math.min(bestDist, anchor.distToEnd + dTo);
  }
  return bestDist;
}

// ---------------------------------------------------------------------------------------------
// Hazards
// ---------------------------------------------------------------------------------------------

export interface HazardAnchorSpec {
  id: string;
  kind: string;
  tx: number;
  tz: number;
}

/** Every map hazard the audit expects a board for. */
export function collectMapHazards(mapData: WayfindingSignMapInput): HazardAnchorSpec[] {
  const hazards: HazardAnchorSpec[] = [];
  const push = (arr: ReadonlyArray<WayfindingHazardAnchorLike> | undefined, kind: string, prefix: string): void => {
    const list = arr || [];
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (!h) continue;
      hazards.push({
        id: String(h.id ?? `${prefix}_${i}`),
        kind,
        tx: kind === 'cryo' ? (h.pumpTx ?? h.tx) : h.tx,
        tz: kind === 'cryo' ? (h.pumpTz ?? h.tz) : h.tz,
      });
    }
  };
  push(mapData.geoVents, 'heat', 'geo_vent');
  push(mapData.cryoLeaks, 'cryo', 'cryo_leak');
  push(mapData.streetTransformers, 'emp', 'transformer');
  push(mapData.stealthParks, 'stealth', 'stealth_park');
  push(mapData.collapsibleChokes, 'choke', 'choke');
  push(mapData.seepNodes, 'acid', 'seep');
  const sites = mapData.sceneSites || [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || !s.hazardKind) continue;
    // A grounding site carries its hazard's id as `anchorId`; it is the same hazard, not a second one.
    if (s.anchorId !== undefined && hazards.some((h) => h.id === String(s.anchorId))) continue;
    if (hazards.some((h) => h.kind === s.hazardKind && Math.hypot(h.tx - s.tx, h.tz - s.tz) <= 5.0)) continue;
    hazards.push({ id: String(s.anchorId ?? s.id), kind: s.hazardKind, tx: s.tx, tz: s.tz });
  }
  return hazards;
}

/** Hazard kind of a scene site: its `hazardKind`, or its hazard-source rule mapped onto the same kinds. */
export function siteHazardKind(site: SceneSite): string | null {
  if (site.hazardKind) return site.hazardKind;
  if (site.rule?.host === 'hazardSource') return normalizeHazardKind(site.rule.hazard);
  return null;
}

/** Map rule hazard names (`cryo_leak`, `geo_vent`, ...) onto the hazard kinds. */
export function normalizeHazardKind(raw: string | undefined | null): string {
  const s = String(raw || '').toLowerCase();
  if (s.startsWith('cryo')) return 'cryo';
  if (s.startsWith('geo') || s.startsWith('heat') || s.includes('vent') || s.includes('thermal')) return 'heat';
  if (s.startsWith('emp') || s.includes('transformer')) return 'emp';
  if (s.startsWith('acid')) return 'acid';
  if (s.startsWith('stealth')) return 'stealth';
  if (s.startsWith('choke') || s.includes('collapse')) return 'choke';
  return s || 'hazard';
}

const DEFAULT_HAZARD_CAUSE: Readonly<Record<string, string>> = Object.freeze({
  heat: 'Geothermal Vent',
  cryo: 'Cryo Leak',
  emp: 'Street Transformer',
  acid: 'Acid Spill',
  stealth: 'Stealth Canopy',
  choke: 'Collapsing Overpass',
});

function hazardCause(map: WayfindingSignMapInput, hz: HazardAnchorSpec): string {
  let best: SceneSite | null = null;
  let bestD = 6;
  for (const s of map.sceneSites || []) {
    if (!s || siteHazardKind(s) !== hz.kind) continue;
    const d = Math.hypot(s.tx - hz.tx, s.tz - hz.tz);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  }
  const kitName = best ? getSceneKitById(best.kitId)?.name : undefined;
  return kitName || DEFAULT_HAZARD_CAUSE[hz.kind] || 'Sector Hazard';
}

// ---------------------------------------------------------------------------------------------
// Turn arrows
// ---------------------------------------------------------------------------------------------

/**
 * Arrow for leaving along heading `(ox, oz)` after arriving along `(ix, iz)`, in a frame where +X
 * is east and +Z is south (right of a heading `(dx, dz)` is `(-dz, dx)`). Returns null for turns
 * sharper than 120 degrees.
 */
export function turnArrowForHeadings(ix: number, iz: number, ox: number, oz: number): string | null {
  const il = Math.hypot(ix, iz);
  const ol = Math.hypot(ox, oz);
  if (il < 1e-6 || ol < 1e-6) return '↑';
  const fx = ix / il;
  const fz = iz / il;
  const vx = ox / ol;
  const vz = oz / ol;
  const fwd = vx * fx + vz * fz;
  const right = vx * -fz + vz * fx;
  const deg = (Math.atan2(right, fwd) * 180) / Math.PI;
  if (Math.abs(deg) > 120) return null;
  if (deg > -22.5 && deg < 22.5) return '↑';
  if (deg >= 22.5 && deg < 67.5) return '↗';
  if (deg >= 67.5) return '→';
  if (deg <= -22.5 && deg > -67.5) return '↖';
  return '←';
}

function linkHeadingFromPlace(link: Link, placeId: number, lookTiles = 4): { x: number; z: number } {
  const path = link.from === placeId ? link.path : [...link.path].reverse();
  const a = path[0];
  let b = path[path.length - 1];
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    acc += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    if (acc >= lookTiles) {
      b = path[i];
      break;
    }
  }
  return { x: b[0] - a[0], z: b[1] - a[1] };
}

function linkHeadingIntoPlace(link: Link, placeId: number, lookTiles = 4): { x: number; z: number } {
  const out = linkHeadingFromPlace(link, placeId, lookTiles);
  return { x: -out.x, z: -out.z };
}

// ---------------------------------------------------------------------------------------------
// Destination walk
// ---------------------------------------------------------------------------------------------

/**
 * The next two places along the road a sign face is read from, continuing in the direction of
 * travel. The reader faces the plate, so travel is opposite the face normal
 * `(sin(yaw + faceYaw), cos(yaw + faceYaw))`. Each distance is the road path length from the sign.
 */
export function walkDestinationsForFace(
  ctx: RoadGraphQueryCtx,
  signTx: number,
  signTz: number,
  faceYaw: number
): { link: Link; destinations: WayfindingSignDestination[] } | null {
  const hit = findNearestIntactRoadLink(ctx.intactRoadLinks, signTx, signTz, SIGN_ROAD_RADIUS);
  if (!hit) return null;
  const travelX = -Math.sin(faceYaw);
  const travelZ = -Math.cos(faceYaw);
  const along = travelX * hit.tanX + travelZ * hit.tanZ;
  // A face read across the road names nothing: its direction of travel is not along the link.
  if (Math.abs(along) < 0.5) return null;
  const forward = along > 0;
  const link = hit.link;
  const p1Id = forward ? link.to : link.from;
  const d1 = forward ? hit.distToEnd : hit.distFromStart;
  const p1 = getPlaceById(ctx.graph, p1Id);
  if (!p1 || p1.kind === 'resource' || d1 < 3) return null;

  const destinations: WayfindingSignDestination[] = [
    { placeName: p1.name, placeId: p1.id, distanceTiles: d1, arrow: '↑' },
  ];

  // Continue through p1 on the intact road link that turns least.
  const arrive = linkHeadingIntoPlace(link, p1Id);
  let bestNext: { link: Link; arrow: string; turn: number } | null = null;
  for (const l of ctx.intactRoadLinks) {
    if (l.id === link.id || (l.from !== p1Id && l.to !== p1Id) || l.from === l.to) continue;
    const leave = linkHeadingFromPlace(l, p1Id);
    const arrow = turnArrowForHeadings(arrive.x, arrive.z, leave.x, leave.z);
    if (!arrow) continue;
    const al = Math.hypot(arrive.x, arrive.z) || 1;
    const ll = Math.hypot(leave.x, leave.z) || 1;
    const turn = 1 - (arrive.x * leave.x + arrive.z * leave.z) / (al * ll);
    if (
      !bestNext ||
      turn < bestNext.turn - 1e-9 ||
      (Math.abs(turn - bestNext.turn) <= 1e-9 && l.id < bestNext.link.id)
    ) {
      bestNext = { link: l, arrow, turn };
    }
  }
  if (bestNext) {
    const p2Id = bestNext.link.from === p1Id ? bestNext.link.to : bestNext.link.from;
    const p2 = getPlaceById(ctx.graph, p2Id);
    if (p2 && p2.kind !== 'resource' && p2.name.trim().toLowerCase() !== p1.name.trim().toLowerCase()) {
      destinations.push({
        placeName: p2.name,
        placeId: p2.id,
        distanceTiles: d1 + computePolylineLengthTiles(bestNext.link.path),
        arrow: bestNext.arrow,
      });
    }
  }

  // A line is kept only when its walked distance is the road distance the audit measures.
  const anchor = resolveSignRoadAnchor(ctx, signTx, signTz);
  const kept: WayfindingSignDestination[] = [];
  for (const d of destinations) {
    const shortest = getAnchoredSignToPlaceDistance(anchor, d.placeId ?? -1);
    if (!Number.isFinite(shortest) || Math.abs(shortest - d.distanceTiles) > 1) break;
    kept.push(d);
  }
  if (kept.length === 0) return null;
  return { link, destinations: kept };
}

// ---------------------------------------------------------------------------------------------
// Sign list
// ---------------------------------------------------------------------------------------------

const PORTAL_GANTRIES = new Set(['highwayGantrySpan', 'spVinePergolaArch']);
const SIGN_MOUNTS = new Set([
  ...PORTAL_SIGN_PROPS,
  ...CROSSING_SIGN_PROPS,
  ...HAZARD_BOARD_PROPS,
  ...PORTAL_GANTRIES,
  ...CLOSED_ROAD_SIGN_PROPS,
  ...GATEWAY_SIGN_PROPS,
  ...Object.keys(DESTINATION_SIGN_FACES),
]);

interface PropEntry {
  prop: WayfindingPropLike;
  key: string;
  tx: number;
  tz: number;
}

function nearestProp(
  entries: ReadonlyArray<PropEntry>,
  tx: number,
  tz: number,
  radius: number,
  taken: ReadonlySet<string>
): PropEntry | null {
  let best: PropEntry | null = null;
  let bestD = radius;
  for (const e of entries) {
    if (Math.abs(e.tx - tx) > bestD || Math.abs(e.tz - tz) > bestD || taken.has(e.key)) continue;
    const d = Math.hypot(e.tx - tx, e.tz - tz);
    if (d <= bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * Display name of crossing `index` on `link` (#99): the scene or junction place it belongs to, or the two
 * places it joins. The crossing plate, the inspector card and the map tools all show this name.
 */
export function crossingDisplayName(graph: WorldGraph, link: Link, index: number): string {
  const cr = link.crossings[index];
  return crossingName(graph, link, (cr.a[0] + cr.b[0]) * 0.5, (cr.a[1] + cr.b[1]) * 0.5, index, cr.kind);
}

/** Display name of the crossing a bridge spans (`Crossing.bridgeId`), or null when no link crosses there. */
export function bridgeDisplayName(graph: WorldGraph | null | undefined, bridgeId: string | number): string | null {
  if (!graph || !Array.isArray(graph.links)) return null;
  const id = String(bridgeId);
  for (const l of graph.links) {
    const crossings = Array.isArray(l?.crossings) ? l.crossings : [];
    for (let ci = 0; ci < crossings.length; ci++) {
      if (crossings[ci].bridgeId !== undefined && String(crossings[ci].bridgeId) === id) {
        return crossingDisplayName(graph, l, ci);
      }
    }
  }
  return null;
}

function crossingName(graph: WorldGraph, link: Link, mx: number, mz: number, index: number, kind: string): string {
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
  if (nearName) return nearName;
  const fp = getPlaceById(graph, link.from);
  const tp = getPlaceById(graph, link.to);
  return fp && tp ? `${fp.name.split(' ')[0]}-${tp.name.split(' ')[0]} Span` : `${kind} ${index + 1}`;
}

/**
 * Build the list of what every sign prop on the map says. Each prop gets at most one kind, in
 * this order: portal, closed road, crossing, hazard, gateway, destination. Props not in the list
 * keep their existing sign tile.
 */
export function buildWayfindingSignList(map: WayfindingSignMapInput | null | undefined): WayfindingSignSpec[] {
  const signs: WayfindingSignSpec[] = [];
  if (!map) return signs;
  const tileSize = map.tileSize || 2;
  const graph: WorldGraph = map.worldGraph || { places: [], links: [] };
  const props = Array.isArray(map.props) ? map.props : [];
  // Keep map order within each group: nearestProp breaks ties in favor of
  // the last matching mount. One shared taken set preserves sign priority.
  const entries: PropEntry[] = [];
  const gantries: PropEntry[] = [];
  const closedRoads: PropEntry[] = [];
  const gateways: PropEntry[] = [];
  for (const prop of props) {
    if (!prop || !SIGN_MOUNTS.has(prop.type)) continue;
    const t = wayfindingPropTile(prop, tileSize);
    const entry = { prop, key: wayfindingPropKey(prop, tileSize), tx: t.tx, tz: t.tz };
    entries.push(entry);
    if (PORTAL_GANTRIES.has(prop.type)) gantries.push(entry);
    if (CLOSED_ROAD_SIGN_PROPS.has(prop.type)) closedRoads.push(entry);
    if (GATEWAY_SIGN_PROPS.has(prop.type)) gateways.push(entry);
  }
  const taken = new Set<string>();
  const take = (e: PropEntry): void => {
    taken.add(e.key);
  };

  // 1. Portal signs: blast portals and the gantry nearest each edge portal.
  const portalPlaces = graph.places.filter((p) => p.kind === 'portal');
  const portals = (map.edgePortals || []).map((ep, i) => {
    let matched: Place | null = null;
    let bestD = 8;
    for (const pp of portalPlaces) {
      const d = Math.hypot(pp.tx - ep.tx, pp.tz - ep.tz);
      if (d < bestD) {
        bestD = d;
        matched = pp;
      }
    }
    return {
      tx: ep.tx,
      tz: ep.tz,
      name: (matched as Place | null)?.name || ep.label || `Perimeter Gate ${i + 1}`,
      placeId: (matched as Place | null)?.id,
    };
  });
  if (portals.length === 0) {
    for (const pp of portalPlaces) portals.push({ tx: pp.tx, tz: pp.tz, name: pp.name, placeId: pp.id });
  }
  for (const e of entries) {
    if (!PORTAL_SIGN_PROPS.has(e.prop.type) || portals.length === 0) continue;
    let best = portals[0];
    let bestD = Infinity;
    for (const p of portals) {
      const d = Math.hypot(p.tx - e.tx, p.tz - e.tz);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    take(e);
    signs.push({
      id: `sign_portal_${e.key}`,
      kind: 'portal',
      tx: e.tx,
      tz: e.tz,
      propType: e.prop.type,
      propKey: e.key,
      placeName: best.name,
      placeId: best.placeId,
    });
  }
  for (const p of portals) {
    const gantry = nearestProp(gantries, p.tx, p.tz, PORTAL_GANTRY_RADIUS, taken);
    if (!gantry) continue;
    take(gantry);
    signs.push({
      id: `sign_portal_${gantry.key}`,
      kind: 'portal',
      tx: gantry.tx,
      tz: gantry.tz,
      propType: gantry.prop.type,
      propKey: gantry.key,
      placeName: p.name,
      placeId: p.placeId,
    });
  }

  // 2. Closed-road boards at each end of a severed link.
  for (const l of graph.links) {
    if (!l || l.state !== 'severed' || !Array.isArray(l.path) || l.path.length < 2) continue;
    const fp = getPlaceById(graph, l.from);
    const tp = getPlaceById(graph, l.to);
    const ends = [l.path[0], l.path[l.path.length - 1]];
    for (const end of ends) {
      const e = nearestProp(closedRoads, end[0], end[1], CLOSED_ROAD_END_RADIUS, taken);
      if (!e) continue;
      take(e);
      signs.push({
        id: `sign_closed_${l.id}_${e.key}`,
        kind: 'closed_road',
        tx: e.tx,
        tz: e.tz,
        propType: e.prop.type,
        propKey: e.key,
        closedLinkId: l.id,
        linkId: l.id,
        fromName: fp?.name,
        toName: tp?.name,
      });
    }
  }

  // 3. Crossing plates on the props standing at each crossing.
  const crossingRecords: Array<{
    kind: string;
    tx: number;
    tz: number;
    name: string;
    spanTiles: number;
    linkId: number;
  }> = [];
  for (const l of graph.links) {
    const crossings = Array.isArray(l?.crossings) ? l.crossings : [];
    for (let ci = 0; ci < crossings.length; ci++) {
      const cr = crossings[ci];
      const mx = (cr.a[0] + cr.b[0]) * 0.5;
      const mz = (cr.a[1] + cr.b[1]) * 0.5;
      if (crossingRecords.some((r) => r.kind === cr.kind && Math.hypot(r.tx - mx, r.tz - mz) < 4)) continue;
      crossingRecords.push({
        kind: cr.kind,
        tx: mx,
        tz: mz,
        name: crossingName(graph, l, mx, mz, ci, cr.kind),
        spanTiles: Math.hypot(cr.b[0] - cr.a[0], cr.b[1] - cr.a[1]),
        linkId: l.id,
      });
    }
  }
  for (const e of entries) {
    if (!CROSSING_SIGN_PROPS.has(e.prop.type) || taken.has(e.key)) continue;
    let best: (typeof crossingRecords)[number] | null = null;
    let bestD = CROSSING_PROP_RADIUS;
    for (const r of crossingRecords) {
      const d = Math.hypot(r.tx - e.tx, r.tz - e.tz);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    if (!best) continue;
    take(e);
    signs.push({
      id: `sign_crossing_${e.key}`,
      kind: 'crossing',
      tx: e.tx,
      tz: e.tz,
      propType: e.prop.type,
      propKey: e.key,
      placeName: best.name,
      crossingKind: best.kind,
      spanTiles: best.spanTiles,
      linkId: best.linkId,
    });
  }

  // 4. Hazard boards: each fence, pipe or warning row near a hazard names that hazard's type and cause.
  // First hazards and board props within HAZARD_BOARD_RADIUS are matched one to one (a maximum
  // matching, nearest props tried first), so no hazard goes without a board while one could carry it;
  // then the other board props near a hazard name the nearest.
  const hazards = collectMapHazards(map);
  const causeById = new Map<string, string>();
  const boardEntries = entries.filter((e) => HAZARD_BOARD_PROPS.has(e.prop.type) && !taken.has(e.key));
  const candidates: number[][] = hazards.map((hz) =>
    boardEntries
      .map((e, i) => [i, Math.hypot(hz.tx - e.tx, hz.tz - e.tz)] as const)
      .filter(([, d]) => d <= HAZARD_BOARD_RADIUS)
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
      .map(([i]) => i)
  );
  const hazardOfBoard = new Array<number>(boardEntries.length).fill(-1);
  const tryAssign = (h: number, seen: Uint8Array): boolean => {
    for (const bi of candidates[h]) {
      if (seen[bi]) continue;
      seen[bi] = 1;
      if (hazardOfBoard[bi] < 0 || tryAssign(hazardOfBoard[bi], seen)) {
        hazardOfBoard[bi] = h;
        return true;
      }
    }
    return false;
  };
  for (let h = 0; h < hazards.length; h++) tryAssign(h, new Uint8Array(boardEntries.length));
  const hazardForEntry = new Map<string, HazardAnchorSpec>();
  for (let bi = 0; bi < boardEntries.length; bi++) {
    if (hazardOfBoard[bi] >= 0) hazardForEntry.set(boardEntries[bi].key, hazards[hazardOfBoard[bi]]);
  }
  for (const e of boardEntries) {
    let best: HazardAnchorSpec | null = hazardForEntry.get(e.key) ?? null;
    if (!best) {
      let bestD = HAZARD_BOARD_RADIUS;
      for (const hz of hazards) {
        const d = Math.hypot(hz.tx - e.tx, hz.tz - e.tz);
        if (d <= bestD) {
          bestD = d;
          best = hz;
        }
      }
    }
    if (!best) continue;
    let cause = causeById.get(best.id);
    if (!cause) {
      cause = hazardCause(map, best);
      causeById.set(best.id, cause);
    }
    take(e);
    signs.push({
      id: `sign_hazard_${best.kind}_${best.id}_${e.key}`,
      kind: 'hazard',
      tx: e.tx,
      tz: e.tz,
      propType: e.prop.type,
      propKey: e.key,
      hazardKind: best.kind,
      hazardId: best.id,
      causeName: cause,
    });
  }

  // 5. Gateway signs: one per road approach into each district, and one per scene kit entrance.
  const districtPlaces = graph.places.filter((p) => p.kind === 'district');
  for (let i = 0; i < (map.urbanDistricts || []).length; i++) {
    const d = map.urbanDistricts![i];
    let place: Place | null = null;
    let bestD = 8;
    for (const dp of districtPlaces) {
      const dist = Math.hypot(dp.tx - d.cx, dp.tz - d.cz);
      if (dist < bestD) {
        bestD = dist;
        place = dp;
      }
    }
    if (!place) continue;
    const radius = d.radius ?? 14;
    for (const l of graph.links) {
      if (!isIntactRoad(l) || (l.from !== place.id && l.to !== place.id)) continue;
      // Walk in from the far end; the approach is the first path point inside the district.
      const inward = l.to === place.id ? l.path : [...l.path].reverse();
      const entry = inward.find((pt) => Math.hypot(pt[0] - d.cx, pt[1] - d.cz) <= radius) || inward[inward.length - 1];
      const e = nearestProp(gateways, entry[0], entry[1], GATEWAY_APPROACH_RADIUS, taken);
      if (!e) continue;
      take(e);
      signs.push({
        id: `sign_gateway_${d.id || `district_${i}`}_${e.key}`,
        kind: 'gateway',
        tx: e.tx,
        tz: e.tz,
        propType: e.prop.type,
        propKey: e.key,
        placeName: place.name,
        placeId: place.id,
        districtKind: d.kind || 'urban',
      });
    }
  }
  const gatewaySites = [...(map.sceneSites || [])]
    .filter((s) => s && !siteHazardKind(s) && !s.rule && s.kitId !== 'rule_severed_overpass')
    .sort((a, b) => {
      const tierRank = (t: string) => (t === 'hero' ? 0 : t === 'major' ? 1 : 2);
      return (
        tierRank(a.tier) - tierRank(b.tier) || (a.placeId ?? 9999) - (b.placeId ?? 9999) || a.id.localeCompare(b.id)
      );
    });
  for (const s of gatewaySites) {
    const e = nearestProp(gateways, s.tx, s.tz, SITE_GATEWAY_RADIUS, taken);
    if (!e) continue;
    const linked = s.placeId != null ? getPlaceById(graph, s.placeId) : undefined;
    take(e);
    signs.push({
      id: `sign_site_${s.id}`,
      kind: 'gateway',
      tx: e.tx,
      tz: e.tz,
      propType: e.prop.type,
      propKey: e.key,
      placeName: linked?.name || s.name,
      placeId: linked?.id,
      siteId: s.id,
      districtKind: String(s.zone || 'sector'),
    });
  }

  // 6. Destination signs: each face of a gantry, mast or toll booth that reads along a road.
  const ctx = createRoadGraphQueryCtx(graph);
  for (const e of entries) {
    const faces = DESTINATION_SIGN_FACES[e.prop.type];
    if (!faces || taken.has(e.key)) continue;
    const yaw = e.prop.yaw ?? 0;
    for (let f = 0; f < faces.length; f++) {
      const walked = walkDestinationsForFace(ctx, e.tx, e.tz, yaw + faces[f]);
      if (!walked) continue;
      signs.push({
        id: `sign_dest_${e.key}#${f}`,
        kind: 'destination',
        tx: e.tx,
        tz: e.tz,
        propType: e.prop.type,
        propKey: e.key,
        face: f,
        destinations: walked.destinations,
        linkId: walked.link.id,
        linkCls: walked.link.cls,
      });
    }
  }

  return signs;
}

/** Sign face index of a mount on a destination prop, from the mount's yaw offset. */
export function destinationFaceForMountYaw(propType: string, mountYaw: number): number {
  const faces = DESTINATION_SIGN_FACES[propType];
  if (!faces || faces.length < 2) return 0;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < faces.length; i++) {
    const diff = Math.abs(Math.atan2(Math.sin(mountYaw - faces[i]), Math.cos(mountYaw - faces[i])));
    if (diff < bestD) {
      bestD = diff;
      best = i;
    }
  }
  return best;
}
