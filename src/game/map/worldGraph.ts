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
