/**
 * Fine-grid routing for `'track'` links: the dirt tracks from the road network to resource places
 * (salvage relays, seep clusters, scrap yards) (#38, #39).
 *
 * A track never paints terrain. It runs over walkable land from the nearest road tile to the
 * resource and may cross water only where the terrain already has FORD tiles; each ford run is
 * recorded as a `'ford'` crossing (the #40 link table allows a track no other crossing). Water,
 * seep and cliff tiles are impassable outside the small pad around the resource itself.
 *
 * Deterministic: integer costs, a binary heap keyed on (cost, cell index) so ties break on the
 * cell index, and a fixed expansion cap. No randomness, no clock.
 */

import { BIOME } from './constants.js';
import { addLink, attachRoadEnd, getPlaceById, type Crossing, type Link, type WorldGraph } from './worldGraph.js';

const STRAIGHT_COST = 10;
const DIAGONAL_COST = 14;
const MARSH_EXTRA = 8;
const FORD_EXTRA = 30;
/** Tiles within this Chebyshev distance of the resource are passable whatever their biome (except cliff). */
const PAD_RADIUS = 2;
/** Fixed cap on cells expanded per track. */
export const TRACK_MAX_EXPANSIONS = 30000;

const NEIGHBOURS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, STRAIGHT_COST],
  [-1, 0, STRAIGHT_COST],
  [0, 1, STRAIGHT_COST],
  [0, -1, STRAIGHT_COST],
  [1, 1, DIAGONAL_COST],
  [1, -1, DIAGONAL_COST],
  [-1, 1, DIAGONAL_COST],
  [-1, -1, DIAGONAL_COST],
];

export interface TrackTerrain {
  biomes: Uint8Array;
  walkGrid: Uint8Array;
  gridSize: number;
}

export interface TrackRoute {
  /** Path from the road tile to the resource, turns only. */
  path: Array<[number, number]>;
  crossings: Crossing[];
}

/** Min-heap of numeric keys `cost * stride + cell`, so equal costs pop in cell-index order. */
export class KeyHeap {
  private data: number[] = [];
  get size(): number {
    return this.data.length;
  }
  push(key: number): void {
    const d = this.data;
    d.push(key);
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (d[p] <= key) break;
      d[i] = d[p];
      i = p;
    }
    d[i] = key;
  }
  pop(): number {
    const d = this.data;
    const top = d[0];
    const last = d.pop() as number;
    if (d.length > 0) {
      let i = 0;
      const n = d.length;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && d[r] < d[l] ? r : l;
        if (d[c] >= last) break;
        d[i] = d[c];
        i = c;
      }
      d[i] = last;
    }
    return top;
  }
}

/**
 * Cheapest walkable route from the resource at `(sx, sz)` to the nearest asphalt road tile.
 * Returns null when no road tile is reachable over land and existing fords. `counter.expansions`
 * accumulates the cells expanded.
 */
export function routeTrackToRoad(
  terrain: TrackTerrain,
  sx: number,
  sz: number,
  counter: { expansions: number }
): TrackRoute | null {
  const { biomes, walkGrid, gridSize } = terrain;
  const N = gridSize * gridSize;
  const stride = N;
  const startX = Math.max(1, Math.min(gridSize - 2, Math.round(sx)));
  const startZ = Math.max(1, Math.min(gridSize - 2, Math.round(sz)));
  const start = startZ * gridSize + startX;

  const passable = (x: number, z: number): boolean => {
    const idx = z * gridSize + x;
    const b = biomes[idx];
    if (b === BIOME.CLIFF) return false;
    if (Math.abs(x - startX) <= PAD_RADIUS && Math.abs(z - startZ) <= PAD_RADIUS) return true;
    if (b === BIOME.WATER || b === BIOME.SEEP) return false;
    return walkGrid[idx] === 1;
  };

  const cost = new Int32Array(N).fill(-1);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const heap = new KeyHeap();
  cost[start] = 0;
  heap.push(start);
  let goal = -1;
  let expanded = 0;
  while (heap.size > 0 && expanded < TRACK_MAX_EXPANSIONS) {
    const key = heap.pop();
    const cur = key % stride;
    const curCost = (key - cur) / stride;
    if (done[cur] || curCost !== cost[cur]) continue;
    done[cur] = 1;
    expanded++;
    const cx = cur % gridSize;
    const cz = (cur - cx) / gridSize;
    if (cur !== start && biomes[cur] === BIOME.ASPHALT && walkGrid[cur] === 1) {
      goal = cur;
      break;
    }
    for (let d = 0; d < NEIGHBOURS.length; d++) {
      const [ox, oz, step] = NEIGHBOURS[d];
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) continue;
      if (!passable(nx, nz)) continue;
      // No corner cutting past an impassable tile.
      if (ox !== 0 && oz !== 0 && (!passable(cx + ox, cz) || !passable(cx, cz + oz))) continue;
      const nIdx = nz * gridSize + nx;
      if (done[nIdx]) continue;
      const b = biomes[nIdx];
      const nCost = curCost + step + (b === BIOME.MARSH ? MARSH_EXTRA : 0) + (b === BIOME.FORD ? FORD_EXTRA : 0);
      if (cost[nIdx] >= 0 && cost[nIdx] <= nCost) continue;
      cost[nIdx] = nCost;
      prev[nIdx] = cur;
      heap.push(nCost * stride + nIdx);
    }
  }
  counter.expansions += expanded;
  if (goal < 0) return null;

  // Road tile -> resource.
  const raw: Array<[number, number]> = [];
  for (let cur = goal; cur >= 0; cur = cur === start ? -1 : prev[cur]) {
    raw.push([cur % gridSize, Math.floor(cur / gridSize)]);
  }
  const crossings: Crossing[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (biomes[raw[i][1] * gridSize + raw[i][0]] !== BIOME.FORD) continue;
    let j = i;
    while (j + 1 < raw.length && biomes[raw[j + 1][1] * gridSize + raw[j + 1][0]] === BIOME.FORD) j++;
    const a = raw[Math.max(0, i - 1)];
    const b = raw[Math.min(raw.length - 1, j + 1)];
    crossings.push({ kind: 'ford', a: [a[0], a[1]], b: [b[0], b[1]] });
    i = j;
  }
  const path: Array<[number, number]> = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const dx0 = raw[i][0] - raw[i - 1][0];
    const dz0 = raw[i][1] - raw[i - 1][1];
    const dx1 = raw[i + 1][0] - raw[i][0];
    const dz1 = raw[i + 1][1] - raw[i][1];
    if (dx0 !== dx1 || dz0 !== dz1) path.push(raw[i]);
  }
  if (raw.length > 1) path.push(raw[raw.length - 1]);
  return { path, crossings };
}

/**
 * Route a track from the road network to the resource place `resourcePlaceId` and add it as a
 * `'track'` link from the place where it leaves the road (a place in reach, a split of the road
 * link, or a junction). Returns the link, or null when the resource cannot be reached over land.
 */
export function addTrackLink(
  graph: WorldGraph,
  terrain: TrackTerrain,
  resourcePlaceId: number,
  districtRadiusById: ReadonlyMap<number, number>,
  counter: { expansions: number }
): Link | null {
  const res = getPlaceById(graph, resourcePlaceId);
  if (!res) return null;
  const route = routeTrackToRoad(terrain, res.tx, res.tz, counter);
  if (!route || route.path.length < 2) return null;
  const [rx, rz] = route.path[0];
  const roadPlace = attachRoadEnd(graph, rx, rz, districtRadiusById, `Track Junction ${graph.places.length + 1}`);
  if (roadPlace.id === res.id) return null;
  return addLink(graph, 'track', roadPlace.id, res.id, route.path, route.crossings, 'intact');
}
