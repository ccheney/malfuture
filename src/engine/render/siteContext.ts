import { maglevClearance } from '../../game/map/maglevClearance.js';
// A renderer-owned street survey. The same entrances drive the ground
// materials, loading tracks and orientation of the actual game objects.
import { BIOME, hash2D } from '../../game/map/constants.js';
import { TILE_SIZE } from '../math.js';
import type { RenderMapLike } from './programsAndBuffers.js';

interface Anchor {
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  yaw?: number;
  type?: string;
  kitId?: string;
}
const families = {
  seepNodes: 'seep',
  salvageNodes: 'relay',
  scrapFields: 'yard',
  geoVents: 'vent',
  cryoLeaks: 'leak',
  streetTransformers: 'grid',
  stealthParks: 'garden',
  sacredSites: 'shrine',
  relicSpawns: 'core',
  garrisons: 'fort',
  vaultSpawns: 'vault',
  cacheSpawns: 'cache',
  techLandmarks: 'station',
  coverFields: 'cover',
  edgePortals: 'gateway',
} as const;
type Family = (typeof families)[keyof typeof families];
export interface Site {
  kind: Family;
  x: number;
  z: number;
  yaw: number;
  approach: number[];
}
export interface SiteContext {
  size: number;
  sites: Map<number, Site>;
  pavement: Uint8Array;
  green: Uint8Array;
  clearance: Uint8Array;
  lanes: Uint8Array;
  underRail: Set<number>;
}
const plans = new WeakMap<RenderMapLike, SiteContext>();
const reach = 12;
const dx = [1, 0, -1, 0, 1, -1, -1, 1],
  dz = [0, 1, 0, -1, 1, 1, -1, -1];

// Grow a field from the road network, stopping at waterways, steep cuts,
// and occupied lots. A diagonal may never jump across two walls.
function accessField(map: RenderMapLike, n: number, b: ArrayLike<number>) {
  const size = n * n,
    road = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  const h = map.heights;
  let count = 0;
  for (let i = 0; i < size; i++) {
    const type = b[i];
    if (type === BIOME.ASPHALT) {
      road[i] = 0;
      queue[count++] = i;
    } else if (
      (map.walkGrid && !map.walkGrid[i]) ||
      type === BIOME.WATER ||
      type === BIOME.SEEP ||
      type === BIOME.CLIFF ||
      type === BIOME.FORD
    )
      road[i] = 254;
  }
  for (const p of map.props ?? []) {
    if (p.passable || p.x == null || p.z == null) continue;
    const k = Math.floor(p.z / TILE_SIZE) * n + Math.floor(p.x / TILE_SIZE);
    if (road[k] === 255) road[k] = 254;
  }
  for (let head = 0; head < count; head++) {
    const k = queue[head],
      x = k % n,
      z = (k - x) / n;
    if (road[k] >= reach) continue;
    for (let j = 0; j < 8; j++) {
      const u = x + dx[j],
        v = z + dz[j],
        l = u + v * n;
      if (u < 0 || v < 0 || u >= n || v >= n || road[l] !== 255) continue;
      if (j >= 4 && (road[x + v * n] === 254 || road[u + z * n] === 254)) continue;
      if (h && Math.abs(h[k] - h[l]) > 1.1) continue;
      road[l] = road[k] + 1;
      queue[count++] = l;
    }
  }
  return road;
}

function connect(context: SiteContext, map: RenderMapLike, k: number, s: Site, road: Uint8Array) {
  const { size: n, pavement, green, clearance, lanes } = context;
  const seed = map.seed ?? 0;
  const tx = k % n,
    tz = (k - tx) / n;
  const greenbelt = s.kind === 'garden',
    spring = s.kind === 'vent' || s.kind === 'leak' || s.kind === 'seep';
  const industrial = s.kind === 'relay' || s.kind === 'yard' || s.kind === 'grid';
  const built = industrial || s.kind === 'station' || s.kind === 'fort' || s.kind === 'vault' || s.kind === 'gateway';
  const breadth = greenbelt ? 5 : built ? 3 : 2;
  const h = map.heights;
  // Approach along the straightest descending path. Solid objectives may
  // sit on blocked cells, so their first step can leave a blocked root.
  let current = k,
    dir = -1;
  if (!spring && s.kind !== 'gateway' && road[k] !== 0) {
    for (let step = 0; step < reach; step++) {
      const x = current % n,
        z = (current - x) / n;
      let best = -1,
        score = Infinity;
      for (let i = 0; i < 8; i++) {
        const u = x + dx[i],
          v = z + dz[i],
          a = u + v * n;
        if (u < 0 || v < 0 || u >= n || v >= n || road[a] >= road[current] || road[a] >= reach) continue;
        if (i >= 4 && (road[x + v * n] === 254 || road[u + z * n] === 254)) continue;
        if (h && Math.abs(h[current] - h[a]) > 1.1) continue;
        const cost =
          road[a] +
          (i >= 4 ? 0.18 : 0) +
          (dir === i ? -0.35 : 0) +
          (lanes[a] ? -0.29 : 0) +
          hash2D(u, v, seed + 151) * 0.12;
        if (cost < score) {
          score = cost;
          best = i;
        }
      }
      if (best < 0) break;
      dir = best;
      current += dx[dir] + n * dz[dir];
      s.approach.push(current);
      if (road[current] === 0) break;
    }
  }
  if (s.approach.length) {
    const target = s.approach[0];
    s.yaw = Math.atan2((target % n) - tx, Math.floor(target / n) - tz);
    for (const a of s.approach) {
      if (road[a] === 0) continue;
      lanes[a] = 1;
      const wear = built ? 184 : greenbelt ? 76 : 114;
      pavement[a] = Math.max(pavement[a], wear);
    }
  }
  // The forecourt widens towards its entrance. Break up shoulders with
  // aggregate, and let the planted edge of a park run into the local flora.
  const sn = Math.sin(s.yaw),
    cs = Math.cos(s.yaw);
  for (let v = -breadth; v <= breadth; v++)
    for (let u = -breadth; u <= breadth; u++) {
      const x = tx + u,
        z = tz + v,
        i = z * n + x;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const f = sn * u + cs * v,
        r = cs * u - sn * v;
      const noise = hash2D(x, z, seed + 341);
      const dist = Math.hypot(u, v);
      if (dist < 3.6) clearance[i] = Math.max(clearance[i], Math.max(0, 1 - dist / 3.6) * 255);
      if (greenbelt) {
        green[i] = Math.max(green[i], Math.max(0, 1 - dist * (0.186 + 0.079 * noise) + 0.18 * noise) * 210);
      } else if (!spring) {
        const depth = built ? 2.75 : 1.79;
        const weight =
          1 -
          Math.max(Math.abs(f - 0.5) / (depth + 0.6), Math.abs(r + 0.24 * noise) / (depth - 0.26)) +
          0.38 * (noise - 0.5);
        pavement[i] = Math.max(pavement[i], Math.max(0, weight) * (industrial ? 211 : built ? 184 : 128));
      }
    }
}

export function siteContext(map: RenderMapLike | null | undefined): SiteContext | undefined {
  const n = map?.size ?? map?.width ?? 0,
    b = map?.biomes;
  if (!map || !b || n < 4 || b.length !== n * n) return;
  const old = plans.get(map);
  if (old) return old;
  const source = map as Partial<Record<keyof typeof families, Anchor[]>>;
  const sites = new Map<number, Site>();
  for (const key of Object.keys(families) as (keyof typeof families)[]) {
    for (const a of source[key] ?? []) {
      const tx = a.tx ?? Math.floor((a.x ?? -1) / TILE_SIZE),
        tz = a.tz ?? Math.floor((a.z ?? -1) / TILE_SIZE),
        k = tx + tz * n;
      if (tx < 0 || tz < 0 || tx >= n || tz >= n || sites.has(k)) continue;
      const kind = families[key];
      const yaw = a.yaw ?? Math.floor(hash2D(tx, tz, (map.seed ?? 0) + 717) * 8) * Math.PI * 0.25;
      sites.set(k, { kind, x: a.x ?? (tx + 0.5) * TILE_SIZE, z: a.z ?? (tz + 0.5) * TILE_SIZE, yaw, approach: [] });
    }
  }
  const context = {
    size: n,
    sites,
    pavement: new Uint8Array(n * n),
    green: new Uint8Array(n * n),
    clearance: new Uint8Array(n * n),
    lanes: new Uint8Array(n * n),
    underRail: new Set<number>(),
  };
  if (sites.size) {
    const field = accessField(map, n, b);
    for (const [k, s] of sites) {
      connect(context, map, k, s, field);
      if (s.kind === 'seep' && maglevClearance(map.maglevRoute, s.x, s.z) < 1.48) context.underRail.add(k);
    }
  }
  plans.set(map, context);
  return context;
}

export function entranceYaw(map: RenderMapLike | null | undefined, x: number, z: number, fallback = 0) {
  const n = map?.size ?? map?.width ?? 0;
  const site = map && plans.get(map)?.sites.get(Math.floor(x / TILE_SIZE) + Math.floor(z / TILE_SIZE) * n);
  return site?.yaw ?? fallback;
}
