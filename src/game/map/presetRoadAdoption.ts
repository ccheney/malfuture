/**
 * Adopt hand-painted preset roads into the world graph (#38, #41).
 *
 * Each preset polyline is cut at every place it reaches, at every point where it meets another
 * preset road, and at its two ends. Each link carries only its own stretch of the polyline, so a
 * link's first and last path points lie within reach of the places it names, no two links share a
 * path, and no link joins a place to itself. A cut point with no place in reach becomes a
 * `'junction'` place, shared by every road that meets there.
 *
 * Pure and deterministic: no randomness, no clock, plain arrays only.
 */

import type { Crossing, Link, Place, WorldGraph } from './worldGraph.js';
import {
  addLink,
  addPlace,
  distanceToPath,
  isWithinPlaceReach,
  linkPathKey,
  polylineCumulative,
  projectOntoPolyline,
  subPolyline,
} from './worldGraph.js';

/** Cut points closer than this along one polyline merge into one. */
const CUT_MERGE_DIST = 3;
/** A junction within this many tiles of a new cut point is reused instead of adding another. */
const JUNCTION_REUSE_DIST = 3;
/** A polyline end within this many tiles of another polyline joins it there (a T-junction). */
const T_JUNCTION_DIST = 2.5;
/** A required bridge belongs to the adopted link whose path passes within this distance of its midpoint. */
const BRIDGE_MATCH_DIST = 5;

export interface PresetRoadAdoptionInput {
  graph: WorldGraph;
  /** Preset polylines in tile coordinates, already rounded and clamped to the map. */
  polylines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Places a preset road may serve (bases, districts, scenes), in priority order. */
  places: readonly Place[];
  /** District radius by district place id. */
  districtRadiusById: ReadonlyMap<number, number>;
  /** Required crossings from preset bridge/viaduct/tunnel lists. */
  requiredCrossings: readonly Crossing[];
  /** Optional crossing detector for adopted preset links without an explicit crossing entry. */
  inspectLinkCrossings?: (path: ReadonlyArray<readonly [number, number]>) => Crossing[];
}

export interface PresetRoadAdoptionResult {
  /** Indices into `requiredCrossings` that were attached to an adopted link. */
  matchedCrossings: Set<number>;
  /** Ids of the links this pass added. */
  linkIds: number[];
}

interface CutPoint {
  s: number;
  x: number;
  z: number;
  place: Place | null;
  /** Perpendicular distance from the place to the road, for choosing between places at one cut. */
  placeDist: number;
}

function segmentIntersection(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): { t: number; u: number } | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = cx - ax;
  const qz = cz - az;
  const t = (qx * sz - qz * sx) / denom;
  const u = (qx * rz - qz * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

export function adoptPresetRoads(input: PresetRoadAdoptionInput): PresetRoadAdoptionResult {
  const { graph, polylines, places, districtRadiusById, requiredCrossings, inspectLinkCrossings } = input;
  const cums = polylines.map((pts) => polylineCumulative(pts));
  const cuts: CutPoint[][] = polylines.map(() => []);

  const reachOf = (pl: Place, x: number, z: number): boolean =>
    isWithinPlaceReach(pl, x, z, districtRadiusById.get(pl.id));

  for (let i = 0; i < polylines.length; i++) {
    const pts = polylines[i];
    const cum = cums[i];
    const total = cum[cum.length - 1];
    // 1. Places the road reaches: the cut sits at the road point closest to the place.
    for (let pi = 0; pi < places.length; pi++) {
      const pl = places[pi];
      const proj = projectOntoPolyline(pts, cum, pl.tx, pl.tz);
      const rx = Math.round(proj.x);
      const rz = Math.round(proj.z);
      if (!reachOf(pl, rx, rz)) continue;
      cuts[i].push({ s: proj.s, x: rx, z: rz, place: pl, placeDist: proj.d });
    }
    // 2. Both ends.
    cuts[i].push({ s: 0, x: pts[0][0], z: pts[0][1], place: null, placeDist: Infinity });
    const last = pts[pts.length - 1];
    cuts[i].push({ s: total, x: last[0], z: last[1], place: null, placeDist: Infinity });
  }

  // 3. Where two preset roads meet: proper crossings, and an end of one road on the other.
  for (let i = 0; i < polylines.length; i++) {
    const a = polylines[i];
    for (let j = i + 1; j < polylines.length; j++) {
      const b = polylines[j];
      for (let sa = 0; sa < a.length - 1; sa++) {
        for (let sb = 0; sb < b.length - 1; sb++) {
          const hit = segmentIntersection(
            a[sa][0],
            a[sa][1],
            a[sa + 1][0],
            a[sa + 1][1],
            b[sb][0],
            b[sb][1],
            b[sb + 1][0],
            b[sb + 1][1]
          );
          if (!hit) continue;
          const x = a[sa][0] + (a[sa + 1][0] - a[sa][0]) * hit.t;
          const z = a[sa][1] + (a[sa + 1][1] - a[sa][1]) * hit.t;
          const sA = cums[i][sa] + (cums[i][sa + 1] - cums[i][sa]) * hit.t;
          const sB = cums[j][sb] + (cums[j][sb + 1] - cums[j][sb]) * hit.u;
          const rx = Math.round(x);
          const rz = Math.round(z);
          cuts[i].push({ s: sA, x: rx, z: rz, place: null, placeDist: Infinity });
          cuts[j].push({ s: sB, x: rx, z: rz, place: null, placeDist: Infinity });
        }
      }
    }
  }
  for (let i = 0; i < polylines.length; i++) {
    const a = polylines[i];
    const ends: Array<readonly [number, number]> = [a[0], a[a.length - 1]];
    for (let j = 0; j < polylines.length; j++) {
      if (i === j) continue;
      for (let e = 0; e < ends.length; e++) {
        const proj = projectOntoPolyline(polylines[j], cums[j], ends[e][0], ends[e][1]);
        if (proj.d > T_JUNCTION_DIST) continue;
        cuts[j].push({ s: proj.s, x: ends[e][0], z: ends[e][1], place: null, placeDist: Infinity });
      }
    }
  }

  // 4. Resolve every cut to a place. Cuts on one polyline closer than CUT_MERGE_DIST merge; a place
  // cut wins over a bare cut, and the nearer place wins over a farther one.
  const junctions: Place[] = [];
  const resolveBare = (x: number, z: number): Place => {
    for (let pi = 0; pi < places.length; pi++) {
      if (reachOf(places[pi], x, z)) return places[pi];
    }
    let best: Place | null = null;
    let bestD2 = JUNCTION_REUSE_DIST * JUNCTION_REUSE_DIST;
    for (let k = 0; k < junctions.length; k++) {
      const jn = junctions[k];
      const d2 = (jn.tx - x) * (jn.tx - x) + (jn.tz - z) * (jn.tz - z);
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = jn;
      }
    }
    if (best) return best;
    const jn = addPlace(graph, 'junction', x, z, `Road Junction ${graph.places.length + 1}`);
    junctions.push(jn);
    return jn;
  };

  const linkIds: number[] = [];
  const seenPaths = new Set<string>();
  const linkPaths: Array<{ id: number; link: Link; path: Array<[number, number]> }> = [];
  for (let i = 0; i < polylines.length; i++) {
    const pts = polylines[i];
    const cum = cums[i];
    const list = cuts[i].slice().sort((p, q) => p.s - q.s || p.placeDist - q.placeDist);
    const merged: CutPoint[] = [];
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      const prev = merged[merged.length - 1];
      if (prev && c.s - prev.s < CUT_MERGE_DIST) {
        if (c.place && (!prev.place || c.placeDist < prev.placeDist)) {
          // Keep the cut on the road, at the point closest to the winning place.
          merged[merged.length - 1] = c;
        }
        continue;
      }
      merged.push(c);
    }
    const resolved: Array<{ s: number; place: Place }> = merged.map((c) => ({
      s: c.s,
      place: c.place ?? resolveBare(c.x, c.z),
    }));
    for (let k = 0; k < resolved.length - 1; k++) {
      const from = resolved[k];
      const to = resolved[k + 1];
      if (from.place.id === to.place.id) continue;
      const path = subPolyline(pts, cum, from.s, to.s);
      if (path.length < 2) continue;
      const key = linkPathKey(path);
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      const link = addLink(graph, 'highway', from.place.id, to.place.id, path, [], 'intact');
      linkIds.push(link.id);
      linkPaths.push({ id: link.id, link, path });
    }
  }

  // 5. Each required crossing (bridge/causeway/viaduct/tunnel) goes on exactly one adopted link: the one passing nearest its midpoint.
  const matchedCrossings = new Set<number>();
  for (let ci = 0; ci < requiredCrossings.length; ci++) {
    const cr = requiredCrossings[ci];
    const mx = (cr.a[0] + cr.b[0]) * 0.5;
    const mz = (cr.a[1] + cr.b[1]) * 0.5;
    let bestLink: Link | null = null;
    let bestD = BRIDGE_MATCH_DIST;
    for (let k = 0; k < linkPaths.length; k++) {
      const d = distanceToPath(mx, mz, linkPaths[k].path);
      if (d <= bestD) {
        bestD = d;
        bestLink = linkPaths[k].link;
      }
    }
    if (!bestLink) continue;
    bestLink.crossings.push({ kind: cr.kind, a: [cr.a[0], cr.a[1]], b: [cr.b[0], cr.b[1]] });
    matchedCrossings.add(ci);
  }

  // 6. Inspect adopted preset links for additional viaduct/tunnel crossings not covered by explicit bridge hints.
  if (inspectLinkCrossings) {
    for (let k = 0; k < linkPaths.length; k++) {
      const { link, path } = linkPaths[k];
      const detected = inspectLinkCrossings(path);
      for (let di = 0; di < detected.length; di++) {
        const cr = detected[di];
        if (cr.kind !== 'viaduct' && cr.kind !== 'tunnel') continue;
        const mx = (cr.a[0] + cr.b[0]) * 0.5;
        const mz = (cr.a[1] + cr.b[1]) * 0.5;
        const already = link.crossings.some((existing) => {
          const ex = (existing.a[0] + existing.b[0]) * 0.5;
          const ez = (existing.a[1] + existing.b[1]) * 0.5;
          return Math.hypot(ex - mx, ez - mz) < 6.0;
        });
        if (!already) {
          link.crossings.push(cr);
        }
      }
    }
  }

  return { matchedCrossings, linkIds };
}
