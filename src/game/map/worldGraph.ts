/**
 * Pure plain-data world graph (places, links, crossings) and query helpers.
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import type { Crossing, CrossingKind, Link, LinkClass, Place, PlaceKind, WorldGraph } from '../types.js';

export type { Crossing, CrossingKind, Link, LinkClass, Place, PlaceKind, WorldGraph };

export const ROAD_LINK_CLASSES: ReadonlySet<LinkClass> = new Set(['highway', 'arterial', 'track']);

export interface RoadLinkHit {
  link: Link;
  distance: number;
}

export interface RoadRouteInfo {
  linkId: number;
  cls: LinkClass;
  from: Place;
  to: Place;
  crossings: Crossing[];
  state: 'intact' | 'severed';
  distance: number;
  exact: boolean;
}

export interface BridgeSummary {
  id: string;
  tx: number;
  tz: number;
  ax?: number;
  az?: number;
  bx?: number;
  bz?: number;
}

/** Create an empty plain-data WorldGraph. */
export function createWorldGraph(): WorldGraph {
  return { places: [], links: [] };
}

/** Add a place to the world graph and return it. */
export function addPlace(graph: WorldGraph, kind: PlaceKind, tx: number, tz: number, name: string): Place {
  const place: Place = {
    id: graph.places.length,
    kind,
    tx: Math.round(tx),
    tz: Math.round(tz),
    name,
  };
  graph.places.push(place);
  return place;
}

/** Lookup a place by numeric ID. */
export function getPlaceById(graph: WorldGraph, id: number): Place | undefined {
  const candidate = graph.places[id];
  if (candidate && candidate.id === id) return candidate;
  for (let i = 0; i < graph.places.length; i++) {
    if (graph.places[i].id === id) return graph.places[i];
  }
  return undefined;
}

/** Find an existing place near `(tx, tz)` matching `kind` (or any kind if null). */
export function findPlaceNear(
  graph: WorldGraph,
  kind: PlaceKind | null,
  tx: number,
  tz: number,
  maxDist = 2.5
): Place | null {
  let best: Place | null = null;
  let bestDist = maxDist;
  for (let i = 0; i < graph.places.length; i++) {
    const p = graph.places[i];
    if (kind !== null && p.kind !== kind) continue;
    const d = Math.hypot(p.tx - tx, p.tz - tz);
    if (d <= bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/** Clone and append a link between two place IDs to the world graph. */
export function addLink(
  graph: WorldGraph,
  cls: LinkClass,
  from: number,
  to: number,
  path: ReadonlyArray<readonly [number, number]>,
  crossings: readonly Crossing[] = [],
  state: 'intact' | 'severed' = 'intact'
): Link {
  const cleanPath: Array<[number, number]> = new Array(path.length);
  for (let i = 0; i < path.length; i++) {
    cleanPath[i] = [Math.round(path[i][0]), Math.round(path[i][1])];
  }
  const cleanCrossings: Crossing[] = new Array(crossings.length);
  for (let i = 0; i < crossings.length; i++) {
    const c = crossings[i];
    const item: Crossing = {
      kind: c.kind,
      a: [Math.round(c.a[0]), Math.round(c.a[1])],
      b: [Math.round(c.b[0]), Math.round(c.b[1])],
    };
    if (c.bridgeId !== undefined) item.bridgeId = c.bridgeId;
    cleanCrossings[i] = item;
  }
  const link: Link = {
    id: graph.links.length,
    cls,
    from,
    to,
    path: cleanPath,
    crossings: cleanCrossings,
    state,
  };
  graph.links.push(link);
  return link;
}

/** Register every player spawn as a `'base'` place and every urban district as a `'district'` place. */
export function registerBaseAndDistrictPlaces(
  graph: WorldGraph,
  spawns: ReadonlyArray<{ tx: number; tz: number }>,
  districts: ReadonlyArray<{ id?: string; cx: number; cz: number; label?: string }>
): { basePlaces: Place[]; districtPlaces: Place[] } {
  const basePlaces: Place[] = [];
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const existing = findPlaceNear(graph, 'base', s.tx, s.tz, 1.5);
    basePlaces.push(existing || addPlace(graph, 'base', s.tx, s.tz, `Base ${i + 1}`));
  }

  const districtPlaces: Place[] = [];
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const existing = findPlaceNear(graph, 'district', d.cx, d.cz, 1.5);
    districtPlaces.push(existing || addPlace(graph, 'district', d.cx, d.cz, d.label || d.id || `District ${i + 1}`));
  }

  return { basePlaces, districtPlaces };
}

/** Register closed-loop or open `'maglev'` links along `maglevRoute` waypoints. */
export function registerMaglevLinks(
  graph: WorldGraph,
  maglevRoute: ReadonlyArray<{ tx: number; tz: number }>,
  closedLoop = true
): Link[] {
  if (!Array.isArray(maglevRoute) || maglevRoute.length < 2) return [];

  const stationIds: number[] = [];
  for (let i = 0; i < maglevRoute.length; i++) {
    const wp = maglevRoute[i];
    const near =
      findPlaceNear(graph, 'district', wp.tx, wp.tz, 8) ||
      findPlaceNear(graph, 'base', wp.tx, wp.tz, 8) ||
      findPlaceNear(graph, 'junction', wp.tx, wp.tz, 4) ||
      addPlace(graph, 'junction', wp.tx, wp.tz, `Maglev Station ${i + 1}`);
    stationIds.push(near.id);
  }

  const added: Link[] = [];
  const segCount = closedLoop && maglevRoute.length >= 3 ? maglevRoute.length : maglevRoute.length - 1;
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % maglevRoute.length;
    const fromId = stationIds[i];
    const toId = stationIds[j];
    if (fromId === toId) continue;
    const a = maglevRoute[i];
    const b = maglevRoute[j];
    added.push(
      addLink(
        graph,
        'maglev',
        fromId,
        toId,
        [
          [a.tx, a.tz],
          [b.tx, b.tz],
        ],
        [],
        'intact'
      )
    );
  }
  return added;
}

/** Attach `bridgeId` values from finalized `MapBridge` records to matching graph crossings. */
export function attachBridgeIdsToCrossings(graph: WorldGraph, bridges: ReadonlyArray<BridgeSummary>): void {
  if (!Array.isArray(bridges) || bridges.length === 0) return;

  for (let bi = 0; bi < bridges.length; bi++) {
    const br = bridges[bi];
    const ax = br.ax ?? br.tx;
    const az = br.az ?? br.tz;
    const bx = br.bx ?? br.tx;
    const bz = br.bz ?? br.tz;
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;

    let matched = false;
    for (let li = 0; li < graph.links.length; li++) {
      const link = graph.links[li];
      for (let ci = 0; ci < link.crossings.length; ci++) {
        const cr = link.crossings[ci];
        if (cr.kind !== 'bridge' && cr.kind !== 'causeway' && cr.kind !== 'viaduct') continue;
        const cMidX = (cr.a[0] + cr.b[0]) * 0.5;
        const cMidZ = (cr.a[1] + cr.b[1]) * 0.5;
        if (Math.hypot(cMidX - midX, cMidZ - midZ) <= 10) {
          cr.bridgeId = br.id;
          matched = true;
        }
      }
    }

    if (!matched) {
      // Explicit preset bridge not yet matched: attach to closest road link passing through midpoint
      let bestLink: Link | null = null;
      let bestDist = 6.0;
      for (let li = 0; li < graph.links.length; li++) {
        const link = graph.links[li];
        if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
        const d = distanceToPath(midX, midZ, link.path);
        if (d < bestDist) {
          bestDist = d;
          bestLink = link;
        }
      }
      if (bestLink) {
        bestLink.crossings.push({
          kind: 'bridge',
          a: [Math.round(ax), Math.round(az)],
          b: [Math.round(bx), Math.round(bz)],
          bridgeId: br.id,
        });
      }
    }
  }
}

/** Pure 2D Euclidean distance from point `(px, pz)` to line segment `(ax, az)-(bx, bz)`. */
export function pointToSegmentDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const rawT = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** Shortest Euclidean distance in tile space from `(tx, tz)` to a link polyline. */
export function distanceToPath(tx: number, tz: number, path: ReadonlyArray<readonly [number, number]>): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return Math.hypot(tx - path[0][0], tz - path[0][1]);
  let minD = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = pointToSegmentDist(tx, tz, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

/** Find all road links whose polyline passes within `maxDist` tiles of `(tx, tz)`. */
export function findRoadLinksAtTile(
  graph: WorldGraph,
  tx: number,
  tz: number,
  maxDist = 2.5,
  classes: ReadonlySet<LinkClass> = ROAD_LINK_CLASSES
): RoadLinkHit[] {
  const hits: RoadLinkHit[] = [];
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if (!classes.has(link.cls)) continue;
    const d = distanceToPath(tx, tz, link.path);
    if (d <= maxDist) {
      hits.push({ link, distance: d });
    }
  }
  hits.sort((a, b) => a.distance - b.distance || a.link.id - b.link.id);
  return hits;
}

function toRoadRouteInfo(graph: WorldGraph, link: Link, distance: number, exact: boolean): RoadRouteInfo | null {
  const from = getPlaceById(graph, link.from);
  const to = getPlaceById(graph, link.to);
  if (!from || !to) return null;
  return {
    linkId: link.id,
    cls: link.cls,
    from,
    to,
    crossings: link.crossings,
    state: link.state,
    distance,
    exact,
  };
}

/**
 * Answer "where does this road go" (`from` -> `to` places, link class, crossings) for any road tile.
 * Checks direct polyline hits first (`exact: true`), then falls back to incident links on the nearest
 * settlement/place within district reach, and finally to the nearest road link in the graph (`exact: false`).
 */
export function queryWhereRoadGoes(graph: WorldGraph, tx: number, tz: number, maxDist = 2.5): RoadRouteInfo[] {
  const directHits = findRoadLinksAtTile(graph, tx, tz, maxDist);
  if (directHits.length > 0) {
    const out: RoadRouteInfo[] = [];
    for (let i = 0; i < directHits.length; i++) {
      const info = toRoadRouteInfo(graph, directHits[i].link, directHits[i].distance, true);
      if (info) out.push(info);
    }
    if (out.length > 0) return out;
  }

  // Fallback 1: tile sits on a district street grid or base apron -> use links incident to that place
  const roadLinksByPlace = new Map<number, Link[]>();
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
    let aList = roadLinksByPlace.get(link.from);
    if (!aList) {
      aList = [];
      roadLinksByPlace.set(link.from, aList);
    }
    aList.push(link);
    if (link.to !== link.from) {
      let bList = roadLinksByPlace.get(link.to);
      if (!bList) {
        bList = [];
        roadLinksByPlace.set(link.to, bList);
      }
      bList.push(link);
    }
  }

  let bestPlace: Place | null = null;
  let bestPlaceDist = 24;
  for (let i = 0; i < graph.places.length; i++) {
    const p = graph.places[i];
    if (!roadLinksByPlace.has(p.id)) continue;
    const d = Math.hypot(p.tx - tx, p.tz - tz);
    if (d <= bestPlaceDist) {
      bestPlaceDist = d;
      bestPlace = p;
    }
  }

  if (bestPlace) {
    const incident = roadLinksByPlace.get(bestPlace.id) || [];
    const out: RoadRouteInfo[] = [];
    for (let i = 0; i < incident.length; i++) {
      const info = toRoadRouteInfo(graph, incident[i], bestPlaceDist, false);
      if (info) out.push(info);
    }
    if (out.length > 0) return out;
  }

  // Fallback 2: pre-painted outer ring/spoke road -> nearest road link anywhere in graph
  let nearestLink: Link | null = null;
  let nearestDist = Infinity;
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if (!ROAD_LINK_CLASSES.has(link.cls)) continue;
    const d = distanceToPath(tx, tz, link.path);
    if (d < nearestDist) {
      nearestDist = d;
      nearestLink = link;
    }
  }
  if (nearestLink) {
    const info = toRoadRouteInfo(graph, nearestLink, nearestDist, false);
    if (info) return [info];
  }

  return [];
}

const WG_BIOME_ASPHALT = 2;
const WG_BIOME_SEEP = 4;
const WG_BIOME_WATER = 6;

export interface HighwayJunction {
  tx: number;
  tz: number;
  yaw: number;
  linkIds: [number, number];
}

export interface PipelineCrossing {
  tx: number;
  tz: number;
  yaw: number;
  linkId: number;
  kind: 'road' | 'water';
}

function segmentIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
  minSinTheta = 0.45
): [number, number] | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const lenA = Math.hypot(rx, rz);
  const lenB = Math.hypot(sx, sz);
  if (lenA < 1e-4 || lenB < 1e-4) return null;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) / (lenA * lenB) < minSinTheta) return null;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t >= 0.05 && t <= 0.95 && u >= 0.05 && u <= 0.95) {
    return [ax + t * rx, az + t * rz];
  }
  return null;
}

function tangentNearPoint(path: ReadonlyArray<readonly [number, number]>, px: number, pz: number): [number, number] {
  if (path.length < 2) return [0, 1];
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = pointToSegmentDist(px, pz, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  const dx = path[bestIdx + 1][0] - path[bestIdx][0];
  const dz = path[bestIdx + 1][1] - path[bestIdx][1];
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}

/**
 * Find deterministic highway-highway junctions in `graph`:
 * - `'junction'` places where >=2 distinct intact `'highway'` links meet with distinct directions
 * - Interior polyline crossings between two distinct intact `'highway'` links away from hubs.
 */
export function findHighwayJunctions(
  graph: WorldGraph,
  options: { minHubDist?: number; minSpacing?: number } = {}
): HighwayJunction[] {
  const minHubDist = options.minHubDist ?? 12;
  const minSpacing = options.minSpacing ?? 16;
  const hwLinks = graph.links.filter((l) => l.cls === 'highway' && l.state === 'intact' && l.path.length >= 2);
  if (hwLinks.length < 2) return [];

  const isNearHub = (tx: number, tz: number): boolean => {
    const minHubDistSq = minHubDist * minHubDist;
    for (let i = 0; i < graph.places.length; i++) {
      const pl = graph.places[i];
      if (pl.kind !== 'base' && pl.kind !== 'district' && pl.kind !== 'portal') continue;
      const dx = pl.tx - tx;
      const dz = pl.tz - tz;
      if (dx * dx + dz * dz < minHubDistSq) return true;
    }
    return false;
  };

  const raw: Array<HighwayJunction & { sortKey: number }> = [];

  // 1. Explicit 'junction' places shared by >= 2 distinct highway links with non-collinear directions
  for (let pi = 0; pi < graph.places.length; pi++) {
    const pl = graph.places[pi];
    if (pl.kind !== 'junction') continue;
    const incident = hwLinks.filter((l) => l.from === pl.id || l.to === pl.id);
    if (incident.length < 2) continue;
    let foundPair: [Link, Link] | null = null;
    for (let i = 0; i < incident.length && !foundPair; i++) {
      const tA = tangentNearPoint(incident[i].path, pl.tx, pl.tz);
      for (let j = i + 1; j < incident.length; j++) {
        const tB = tangentNearPoint(incident[j].path, pl.tx, pl.tz);
        if (Math.abs(tA[0] * tB[1] - tA[1] * tB[0]) >= 0.35) {
          foundPair = [incident[i], incident[j]];
          break;
        }
      }
    }
    if (foundPair) {
      const [dx, dz] = tangentNearPoint(foundPair[0].path, pl.tx, pl.tz);
      raw.push({
        tx: pl.tx,
        tz: pl.tz,
        yaw: Math.atan2(dx, dz),
        linkIds: [foundPair[0].id, foundPair[1].id],
        sortKey: pl.tz * 1024 + pl.tx,
      });
    }
  }

  // Precompute link bounding boxes for fast pairwise pruning
  const linkBoxes = hwLinks.map((l) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < l.path.length; k++) {
      const [x, z] = l.path[k];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { minX, maxX, minZ, maxZ };
  });

  // 2. Geometric interior crossings between distinct highway links
  for (let i = 0; i < hwLinks.length; i++) {
    const a = hwLinks[i];
    const boxA = linkBoxes[i];
    for (let j = i + 1; j < hwLinks.length; j++) {
      const boxB = linkBoxes[j];
      if (boxA.maxX < boxB.minX || boxB.maxX < boxA.minX || boxA.maxZ < boxB.minZ || boxB.maxZ < boxA.minZ) {
        continue;
      }
      const b = hwLinks[j];
      for (let sa = 0; sa < a.path.length - 1; sa++) {
        const [ax, az] = a.path[sa];
        const [bx, bz] = a.path[sa + 1];
        const aMinX = ax < bx ? ax : bx;
        const aMaxX = ax > bx ? ax : bx;
        const aMinZ = az < bz ? az : bz;
        const aMaxZ = az > bz ? az : bz;
        if (aMaxX < boxB.minX || boxB.maxX < aMinX || aMaxZ < boxB.minZ || boxB.maxZ < aMinZ) {
          continue;
        }
        for (let sb = 0; sb < b.path.length - 1; sb++) {
          const [cx, cz] = b.path[sb];
          const [dx, dz] = b.path[sb + 1];
          const bMinX = cx < dx ? cx : dx;
          const bMaxX = cx > dx ? cx : dx;
          const bMinZ = cz < dz ? cz : dz;
          const bMaxZ = cz > dz ? cz : dz;
          if (aMaxX < bMinX || bMaxX < aMinX || aMaxZ < bMinZ || bMaxZ < aMinZ) {
            continue;
          }
          const hit = segmentIntersect2D(ax, az, bx, bz, cx, cz, dx, dz, 0.45);
          if (!hit) continue;
          const jx = Math.round(hit[0]);
          const jz = Math.round(hit[1]);
          if (isNearHub(jx, jz)) continue;
          raw.push({
            tx: jx,
            tz: jz,
            yaw: Math.atan2(bx - ax, bz - az),
            linkIds: [a.id, b.id],
            sortKey: jz * 1024 + jx,
          });
        }
      }
    }
  }

  raw.sort((a, b) => a.sortKey - b.sortKey || a.linkIds[0] - b.linkIds[0] || a.linkIds[1] - b.linkIds[1]);
  const out: HighwayJunction[] = [];
  const minSpacingSq = minSpacing * minSpacing;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    let tooClose = false;
    for (let oi = 0; oi < out.length; oi++) {
      const dx = out[oi].tx - c.tx;
      const dz = out[oi].tz - c.tz;
      if (dx * dx + dz * dz < minSpacingSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    out.push({ tx: c.tx, tz: c.tz, yaw: c.yaw, linkIds: c.linkIds });
  }
  return out;
}

/**
 * Check whether an intact alternate road route (`highway` or `arterial`) still connects
 * `fromId` and `toId` when `excludedLinkId` is removed or severed.
 */
export function hasAlternateRoadRoute(
  graph: WorldGraph,
  excludedLinkId: number,
  fromId: number,
  toId: number
): boolean {
  if (fromId === toId) return true;
  const seen = new Set<number>([fromId]);
  const queue: number[] = [fromId];
  let qh = 0;
  while (qh < queue.length) {
    const u = queue[qh++];
    if (u === toId) return true;
    for (let i = 0; i < graph.links.length; i++) {
      const l = graph.links[i];
      if (l.id === excludedLinkId || l.state !== 'intact') continue;
      if (l.cls !== 'highway' && l.cls !== 'arterial') continue;
      const v = l.from === u ? l.to : l.to === u ? l.from : -1;
      if (v >= 0 && !seen.has(v)) {
        seen.add(v);
        queue.push(v);
      }
    }
  }
  return false;
}

/**
 * Find intact road links (`arterial` first, then `highway`) that have no crossings and
 * still preserve an alternate road route between their endpoints if severed.
 */
export function findSeverableRoadLinks(graph: WorldGraph): Link[] {
  const candidates: Link[] = [];
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (l.state !== 'intact') continue;
    if (l.cls !== 'arterial' && l.cls !== 'highway') continue;
    if (l.crossings.length > 0 || l.path.length < 2 || l.from === l.to) continue;
    const pFrom = getPlaceById(graph, l.from);
    const pTo = getPlaceById(graph, l.to);
    if (!pFrom || !pTo) continue;
    if (pFrom.kind === 'portal' || pTo.kind === 'portal') continue;
    if (hasAlternateRoadRoute(graph, l.id, l.from, l.to)) {
      candidates.push(l);
    }
  }
  candidates.sort((a, b) => {
    const ca = a.cls === 'arterial' ? 0 : 1;
    const cb = b.cls === 'arterial' ? 0 : 1;
    return ca - cb || a.id - b.id;
  });
  return candidates;
}

/**
 * Scan all `pipeline` links in `graph` and return deduplicated locations where a pipeline
 * crosses a road (`highway`/`arterial` link or `BIOME.ASPHALT`) or water (`WATER`/`SEEP`).
 */
export function findPipelineCrossings(
  graph: WorldGraph,
  biomes: Uint8Array,
  gridSize: number,
  minSpacing = 10
): PipelineCrossing[] {
  const pipeLinks = graph.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
  if (pipeLinks.length === 0) return [];
  const roadLinks = graph.links.filter((l) => (l.cls === 'highway' || l.cls === 'arterial') && l.path.length >= 2);
  const roadBoxes = roadLinks.map((rl) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < rl.path.length; k++) {
      const [x, z] = rl.path[k];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { minX: minX - 1.5, maxX: maxX + 1.5, minZ: minZ - 1.5, maxZ: maxZ + 1.5 };
  });

  const raw: PipelineCrossing[] = [];
  for (let li = 0; li < pipeLinks.length; li++) {
    const link = pipeLinks[li];
    const pts = link.path;
    let inRun: 'road' | 'water' | null = null;
    let runSumX = 0;
    let runSumZ = 0;
    let runCount = 0;
    let runYaw = 0;

    const flush = (): void => {
      if (inRun !== null && runCount > 0) {
        raw.push({
          tx: Math.round(runSumX / runCount),
          tz: Math.round(runSumZ / runCount),
          yaw: runYaw,
          linkId: link.id,
          kind: inRun,
        });
      }
      inRun = null;
      runSumX = 0;
      runSumZ = 0;
      runCount = 0;
    };

    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s];
      const [bx, bz] = pts[s + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.25) continue;
      const segYaw = Math.atan2(bx - ax, bz - az);
      const steps = Math.max(2, Math.ceil(segLen * 1.5));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        const tx = Math.max(0, Math.min(gridSize - 1, Math.round(px)));
        const tz = Math.max(0, Math.min(gridSize - 1, Math.round(pz)));
        const b = biomes[tz * gridSize + tx];

        let crossKind: 'road' | 'water' | null = null;
        if (b === WG_BIOME_WATER || b === WG_BIOME_SEEP) {
          crossKind = 'water';
        } else if (b === WG_BIOME_ASPHALT) {
          crossKind = 'road';
        } else {
          for (let ri = 0; ri < roadLinks.length; ri++) {
            const box = roadBoxes[ri];
            if (px < box.minX || px > box.maxX || pz < box.minZ || pz > box.maxZ) continue;
            if (distanceToPath(px, pz, roadLinks[ri].path) <= 1.25) {
              crossKind = 'road';
              break;
            }
          }
        }

        if (crossKind !== inRun) {
          flush();
          if (crossKind !== null) {
            inRun = crossKind;
            runSumX = tx;
            runSumZ = tz;
            runCount = 1;
            runYaw = segYaw;
          }
        } else if (crossKind !== null) {
          runSumX += tx;
          runSumZ += tz;
          runCount++;
        }
      }
    }
    flush();
  }

  raw.sort((a, b) => a.tz * 1024 + a.tx - (b.tz * 1024 + b.tx) || a.linkId - b.linkId);
  const out: PipelineCrossing[] = [];
  const minSpacingSq = minSpacing * minSpacing;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    let tooClose = false;
    for (let oi = 0; oi < out.length; oi++) {
      const dx = out[oi].tx - c.tx;
      const dz = out[oi].tz - c.tz;
      if (dx * dx + dz * dz < minSpacingSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    out.push(c);
  }
  return out;
}

/**
 * Count how many `'base'` places in `graph` are mutually reachable from the first base
 * via intact paved links (`'highway'` or `'arterial'`).
 */
export function countPavedConnectedBases(graph: WorldGraph | undefined): {
  totalBases: number;
  connectedBases: number;
} {
  if (!graph || !Array.isArray(graph.places) || !Array.isArray(graph.links)) {
    return { totalBases: 0, connectedBases: 0 };
  }
  const baseIds: number[] = [];
  for (let i = 0; i < graph.places.length; i++) {
    if (graph.places[i].kind === 'base') baseIds.push(graph.places[i].id);
  }
  if (baseIds.length <= 1) {
    return { totalBases: baseIds.length, connectedBases: baseIds.length };
  }

  const adj = new Map<number, number[]>();
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (l.state !== 'intact') continue;
    if (l.cls !== 'highway' && l.cls !== 'arterial') continue;
    let fromList = adj.get(l.from);
    if (!fromList) {
      fromList = [];
      adj.set(l.from, fromList);
    }
    fromList.push(l.to);
    if (l.to !== l.from) {
      let toList = adj.get(l.to);
      if (!toList) {
        toList = [];
        adj.set(l.to, toList);
      }
      toList.push(l.from);
    }
  }

  const seen = new Set<number>([baseIds[0]]);
  const queue: number[] = [baseIds[0]];
  let qh = 0;
  while (qh < queue.length) {
    const u = queue[qh++];
    const neighbors = adj.get(u);
    if (!neighbors) continue;
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      if (!seen.has(v)) {
        seen.add(v);
        queue.push(v);
      }
    }
  }

  let connectedBases = 0;
  for (let i = 0; i < baseIds.length; i++) {
    if (seen.has(baseIds[i])) connectedBases++;
  }
  return { totalBases: baseIds.length, connectedBases };
}

/**
 * Return true if every `'base'` place in `graph` is connected by intact paved links (`highway`/`arterial`).
 */
export function areBasesConnectedByPavedLinks(graph: WorldGraph | undefined): boolean {
  const { totalBases, connectedBases } = countPavedConnectedBases(graph);
  return totalBases === 0 || connectedBases === totalBases;
}

/**
 * Verify whether a bridge-shaped prop (`highwayCloverleaf`, `ruinedOverpass`, `pipeBridge`)
 * sits on its valid worldGraph site.
 */
export function isBridgePropOnValidGraphSite(
  graph: WorldGraph | undefined,
  biomes: Uint8Array,
  gridSize: number,
  propType: 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge',
  tx: number,
  tz: number,
  cached?: { junctions?: readonly HighwayJunction[]; pipeCrossings?: readonly PipelineCrossing[] }
): boolean {
  if (!graph || !Array.isArray(graph.links) || !Array.isArray(graph.places)) return false;

  if (propType === 'highwayCloverleaf') {
    const junctions = cached?.junctions ?? findHighwayJunctions(graph);
    const maxDistSq = 6.5 * 6.5;
    for (let i = 0; i < junctions.length; i++) {
      const dx = tx - junctions[i].tx;
      const dz = tz - junctions[i].tz;
      if (dx * dx + dz * dz <= maxDistSq) return true;
    }
    return false;
  }

  if (propType === 'ruinedOverpass') {
    for (let i = 0; i < graph.links.length; i++) {
      const l = graph.links[i];
      if (l.state !== 'severed') continue;
      if (!hasAlternateRoadRoute(graph, l.id, l.from, l.to)) continue;
      if (distanceToPath(tx, tz, l.path) <= 5.5) return true;
    }
    return false;
  }

  // pipeBridge
  const crossings = cached?.pipeCrossings ?? findPipelineCrossings(graph, biomes, gridSize);
  const maxDistSq = 5.5 * 5.5;
  for (let i = 0; i < crossings.length; i++) {
    const dx = tx - crossings[i].tx;
    const dz = tz - crossings[i].tz;
    if (dx * dx + dz * dz <= maxDistSq) return true;
  }
  return false;
}

export interface DistrictHighwayEntry {
  districtIndex: number;
  linkId: number;
  tx: number;
  tz: number;
  yaw: number;
}

/**
 * Find every highway link entry crossing a district's outward perimeter (`radius + 1.5`).
 */
export function findDistrictHighwayEntries(
  graph: WorldGraph | undefined,
  districts: ReadonlyArray<{ cx: number; cz: number; radius: number }>
): DistrictHighwayEntry[] {
  if (!graph || !Array.isArray(graph.links) || districts.length === 0) return [];
  const hwLinks = graph.links.filter((l) => l.cls === 'highway' && l.state === 'intact' && l.path.length >= 2);
  if (hwLinks.length === 0) return [];

  const out: DistrictHighwayEntry[] = [];
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const distPlace = findPlaceNear(graph, 'district', d.cx, d.cz, 3.0);
    const entryR = d.radius + 1.5;
    const rawEntries: DistrictHighwayEntry[] = [];

    for (let li = 0; li < hwLinks.length; li++) {
      const link = hwLinks[li];
      const pts = link.path;
      const touchesPlace = distPlace !== null && (link.from === distPlace.id || link.to === distPlace.id);
      let foundCrossing = false;

      let prevX = pts[0][0];
      let prevZ = pts[0][1];
      let prevInside = Math.hypot(prevX - d.cx, prevZ - d.cz) <= entryR;

      for (let s = 0; s < pts.length - 1; s++) {
        const [ax, az] = pts[s];
        const [bx, bz] = pts[s + 1];
        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 0.25) continue;
        const segYaw = Math.atan2(bx - ax, bz - az);
        const steps = Math.max(1, Math.ceil(segLen));
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const px = ax + (bx - ax) * t;
          const pz = az + (bz - az) * t;
          const inside = Math.hypot(px - d.cx, pz - d.cz) <= entryR;
          if (inside !== prevInside) {
            const mx = Math.round((prevX + px) * 0.5);
            const mz = Math.round((prevZ + pz) * 0.5);
            rawEntries.push({ districtIndex: di, linkId: link.id, tx: mx, tz: mz, yaw: segYaw });
            foundCrossing = true;
          }
          prevX = px;
          prevZ = pz;
          prevInside = inside;
        }
      }

      if (!foundCrossing && touchesPlace) {
        let bestTx = Math.round(pts[0][0]);
        let bestTz = Math.round(pts[0][1]);
        let bestYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
        let bestErr = Infinity;
        for (let s = 0; s < pts.length - 1; s++) {
          const [ax, az] = pts[s];
          const [bx, bz] = pts[s + 1];
          const segYaw = Math.atan2(bx - ax, bz - az);
          const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
          for (let k = 0; k <= steps; k++) {
            const t = k / steps;
            const px = ax + (bx - ax) * t;
            const pz = az + (bz - az) * t;
            const err = Math.abs(Math.hypot(px - d.cx, pz - d.cz) - entryR);
            if (err < bestErr) {
              bestErr = err;
              bestTx = Math.round(px);
              bestTz = Math.round(pz);
              bestYaw = segYaw;
            }
          }
        }
        rawEntries.push({ districtIndex: di, linkId: link.id, tx: bestTx, tz: bestTz, yaw: bestYaw });
      }
    }

    rawEntries.sort((a, b) => a.tz * 1024 + a.tx - (b.tz * 1024 + b.tx) || a.linkId - b.linkId);
    const dedupDistSq = 3.5 * 3.5;
    const distOut: DistrictHighwayEntry[] = [];
    for (let i = 0; i < rawEntries.length; i++) {
      const e = rawEntries[i];
      if (distOut.some((o) => (o.tx - e.tx) ** 2 + (o.tz - e.tz) ** 2 < dedupDistSq)) continue;
      distOut.push(e);
    }
    out.push(...distOut);
  }
  return out;
}

export interface ArterialJunction {
  tx: number;
  tz: number;
  yaw: number;
  linkId: number;
}

/**
 * Find junctions where `arterial` links meet hubs, scenes, highways, or other arterials.
 */
export function findArterialJunctions(
  graph: WorldGraph | undefined,
  districts: ReadonlyArray<{ cx: number; cz: number; radius: number }> = [],
  minSpacing = 10
): ArterialJunction[] {
  if (!graph || !Array.isArray(graph.links)) return [];
  const artLinks = graph.links.filter((l) => l.cls === 'arterial' && l.state === 'intact' && l.path.length >= 2);
  if (artLinks.length === 0) return [];
  const roadLinks = graph.links.filter(
    (l) => (l.cls === 'highway' || l.cls === 'arterial') && l.state === 'intact' && l.path.length >= 2
  );

  const inDistrictInterior = (tx: number, tz: number): boolean => {
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      const r = Math.max(1, d.radius - 1);
      if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 <= r * r) return true;
    }
    return false;
  };

  const raw: Array<ArterialJunction & { sortKey: number }> = [];
  for (let i = 0; i < artLinks.length; i++) {
    const link = artLinks[i];
    const pts = link.path;
    const p0 = pts[0];
    const p1 = pts[1];
    const pn = pts[pts.length - 1];
    const pn1 = pts[pts.length - 2];

    const addCand = (tx: number, tz: number, yaw: number): void => {
      const rx = Math.round(tx);
      const rz = Math.round(tz);
      if (inDistrictInterior(rx, rz)) return;
      raw.push({ tx: rx, tz: rz, yaw, linkId: link.id, sortKey: rz * 1024 + rx });
    };

    // Endpoints (where the arterial joins a hub/road/scene)
    addCand(p0[0], p0[1], Math.atan2(p1[0] - p0[0], p1[1] - p0[1]));
    addCand(pn[0], pn[1], Math.atan2(pn[0] - pn1[0], pn[1] - pn1[1]));

    // Interior intersections with other highway/arterial links
    for (let j = 0; j < roadLinks.length; j++) {
      const other = roadLinks[j];
      if (other.id <= link.id && other.cls === 'arterial') continue;
      for (let sa = 0; sa < pts.length - 1; sa++) {
        const [ax, az] = pts[sa];
        const [bx, bz] = pts[sa + 1];
        for (let sb = 0; sb < other.path.length - 1; sb++) {
          const [cx, cz] = other.path[sb];
          const [dx, dz] = other.path[sb + 1];
          const hit = segmentIntersect2D(ax, az, bx, bz, cx, cz, dx, dz, 0.35);
          if (hit) {
            addCand(hit[0], hit[1], Math.atan2(bx - ax, bz - az));
          }
        }
      }
    }
  }

  raw.sort((a, b) => a.sortKey - b.sortKey || a.linkId - b.linkId);
  const out: ArterialJunction[] = [];
  const minSpacingSq = minSpacing * minSpacing;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (out.some((o) => (o.tx - c.tx) ** 2 + (o.tz - c.tz) ** 2 < minSpacingSq)) continue;
    out.push({ tx: c.tx, tz: c.tz, yaw: c.yaw, linkId: c.linkId });
  }
  return out;
}

export interface PowerCrossing {
  tx: number;
  tz: number;
  yaw: number;
  linkId: number;
  kind: 'road' | 'water' | 'maglev';
}

/**
 * Scan all `power` links in `graph` and return deduplicated locations where a power line
 * crosses a road (`highway`/`arterial` or `BIOME.ASPHALT`), `maglev` corridor, or water (`WATER`/`SEEP`).
 */
export function findPowerCrossings(
  graph: WorldGraph | undefined,
  biomes: Uint8Array,
  gridSize: number,
  minSpacing = 10
): PowerCrossing[] {
  if (!graph || !Array.isArray(graph.links)) return [];
  const powerLinks = graph.links.filter((l) => l.cls === 'power' && l.path.length >= 2);
  if (powerLinks.length === 0) return [];
  const roadLinks = graph.links.filter((l) => (l.cls === 'highway' || l.cls === 'arterial') && l.path.length >= 2);
  const maglevLinks = graph.links.filter((l) => l.cls === 'maglev' && l.path.length >= 2);

  const raw: PowerCrossing[] = [];
  for (let li = 0; li < powerLinks.length; li++) {
    const link = powerLinks[li];
    const pts = link.path;
    let inRun: PowerCrossing['kind'] | null = null;
    let runSumX = 0;
    let runSumZ = 0;
    let runCount = 0;
    let runYaw = 0;

    const flush = (): void => {
      if (inRun !== null && runCount > 0) {
        raw.push({
          tx: Math.round(runSumX / runCount),
          tz: Math.round(runSumZ / runCount),
          yaw: runYaw,
          linkId: link.id,
          kind: inRun,
        });
      }
      inRun = null;
      runSumX = 0;
      runSumZ = 0;
      runCount = 0;
    };

    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s];
      const [bx, bz] = pts[s + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.25) continue;
      const segYaw = Math.atan2(bx - ax, bz - az);
      const steps = Math.max(2, Math.ceil(segLen * 1.2));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        const tx = Math.max(0, Math.min(gridSize - 1, Math.round(px)));
        const tz = Math.max(0, Math.min(gridSize - 1, Math.round(pz)));
        const b = biomes[tz * gridSize + tx];

        let crossKind: PowerCrossing['kind'] | null = null;
        if (b === WG_BIOME_WATER || b === WG_BIOME_SEEP) {
          crossKind = 'water';
        } else if (b === WG_BIOME_ASPHALT) {
          crossKind = 'road';
        } else {
          for (let ri = 0; ri < roadLinks.length; ri++) {
            if (distanceToPath(px, pz, roadLinks[ri].path) <= 1.25) {
              crossKind = 'road';
              break;
            }
          }
          if (!crossKind) {
            for (let mi = 0; mi < maglevLinks.length; mi++) {
              if (distanceToPath(px, pz, maglevLinks[mi].path) <= 1.25) {
                crossKind = 'maglev';
                break;
              }
            }
          }
        }

        if (crossKind !== inRun) {
          flush();
          if (crossKind !== null) {
            inRun = crossKind;
            runSumX = tx;
            runSumZ = tz;
            runCount = 1;
            runYaw = segYaw;
          }
        } else if (crossKind !== null) {
          runSumX += tx;
          runSumZ += tz;
          runCount++;
        }
      }
    }
    flush();
  }

  raw.sort((a, b) => a.tz * 1024 + a.tx - (b.tz * 1024 + b.tx) || a.linkId - b.linkId);
  const out: PowerCrossing[] = [];
  const minSpacingSq = minSpacing * minSpacing;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (out.some((o) => (o.tx - c.tx) ** 2 + (o.tz - c.tz) ** 2 < minSpacingSq)) continue;
    out.push(c);
  }
  return out;
}
