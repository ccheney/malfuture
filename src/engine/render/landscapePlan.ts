import { siteContext } from './siteContext.js';
import { clamp, TILE_SIZE } from '../math.js';
import { BIOME, hash2D, normalizeSeed, valueNoise2D } from '../../game/map/constants.js';
import type { RenderMapLike } from './programsAndBuffers.js';
import { VERTEX_STRIDE_FLOATS } from '../gl.js';

export interface LandscapePlan {
  size: number;
  seed: number;
  cover: Float32Array;
  toxicity: Float32Array;
  wet: Uint8Array;
  occupied: Uint8Array;
  wild: Float32Array;
}
const plans = new WeakMap<RenderMapLike, LandscapePlan>();
function spread(a: Uint8Array, n: number) {
  for (let k = 0; k < a.length; k++) a[k] = Math.min(a[k], k % n ? a[k - 1] + 1 : 255, k >= n ? a[k - n] + 1 : 255);
  for (let k = a.length - 1; k >= 0; k--)
    a[k] = Math.min(a[k], (k + 1) % n ? a[k + 1] + 1 : 255, k + n < a.length ? a[k + n] + 1 : 255);
}
function reserve(mask: Uint8Array, n: number, x: number, z: number, r: number) {
  for (let j = Math.max(0, z - r); j <= Math.min(n - 1, z + r); j++)
    mask.fill(1, j * n + Math.max(0, x - r), j * n + Math.min(n, x + r + 1));
}

// One deterministic patch layout for the material, wind-combed blades and
// instanced trees. Each camera sees the same swales, urban edge and clearings.
export function getLandscapePlan(map: RenderMapLike): LandscapePlan | undefined {
  const terrain = map as RenderMapLike &
    Partial<
      Record<
        | 'spawns'
        | 'initialCrystals'
        | 'scrapFields'
        | 'salvageNodes'
        | 'cryoLeaks'
        | 'sacredSites'
        | 'stealthParks'
        | 'cacheSpawns'
        | 'relicSpawns'
        | 'techLandmarks'
        | 'garrisons'
        | 'vaultSpawns'
        | 'sceneSites',
        Array<{ tx: number; tz: number; x?: number; z?: number }>
      >
    >;
  const old = plans.get(map);
  if (old) return old;
  const n = map.size ?? map.width ?? 0,
    b = map.biomes;
  if (!b || n < 16 || b.length !== n * n || !map.urbanDistricts?.length || !map.props?.length) return;
  const seed = (map.seed ?? 0) ^ normalizeSeed(map.id),
    family = map.mapTheme?.naturalSet;
  const wet = new Uint8Array(n * n).fill(255),
    poison = new Uint8Array(n * n).fill(255),
    town = new Uint8Array(n * n).fill(255);
  const occupied = new Uint8Array(n * n),
    cover = new Float32Array(n * n),
    toxicity = new Float32Array(n * n),
    wild = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    if (b[i] === BIOME.SEEP) poison[i] = 0;
    if (b[i] === BIOME.WATER || b[i] === BIOME.FORD) wet[i] = 0;
    if (b[i] === BIOME.CONCRETE || b[i] === BIOME.ASPHALT) town[i] = 2;
    if ((b[i] !== BIOME.DIRT && b[i] !== BIOME.MARSH) || map.walkGrid?.[i] === 0) occupied[i] = 1;
  }
  for (const p of map.props) {
    const x = Math.floor((p.x ?? 0) / TILE_SIZE),
      z = Math.floor((p.z ?? 0) / TILE_SIZE);
    const building = p.stage?.startsWith('district_') && !p.passable;
    if (building) town[x + z * n] = 0;
    reserve(occupied, n, x, z, building ? 1 : 0);
  }
  for (const p of terrain.spawns ?? []) reserve(occupied, n, p.tx, p.tz, 11);
  for (const p of terrain.initialCrystals ?? []) reserve(occupied, n, p.tx, p.tz, 1);
  const sites = siteContext(map);
  for (const anchor of [
    terrain.salvageNodes,
    map.seepNodes,
    terrain.scrapFields,
    map.waystations,
    map.geoVents,
    terrain.cryoLeaks,
    terrain.sacredSites,

    terrain.cacheSpawns,
    terrain.relicSpawns,
    terrain.techLandmarks,
    terrain.garrisons,
    terrain.vaultSpawns,
  ]) {
    if (anchor)
      for (const p of anchor) {
        const x = p.tx ?? Math.floor((p.x ?? 0) / TILE_SIZE),
          z = p.tz ?? Math.floor((p.z ?? 0) / TILE_SIZE);
        reserve(occupied, n, x, z, 3);
      }
  }
  for (const s of terrain.sceneSites ?? []) {
    const park = sites?.sites.get(s.tx + s.tz * n)?.kind === 'garden';
    reserve(occupied, n, s.tx, s.tz, park ? 1 : 3);
  }
  spread(town, n);
  spread(wet, n);
  spread(poison, n);
  const lush = family === 'solarpunk_garden' || family === 'highland' || family === 'marsh';
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const k = x + z * n;
      const wiggle = valueNoise2D(x * 0.067, z * 0.082, seed + 80);
      const u = x + 0.38 * z + wiggle * 5,
        v = z - x * 0.27 - wiggle * 3;
      const broad = valueNoise2D(u / 18, v / 12, seed + 21);
      const narrow = valueNoise2D(u / 6, v / 5, seed + 71);
      const wetness = clamp(1 - wet[k] * 0.13, 0, 1);
      const toxic = clamp(1.12 - poison[k] * (0.056 + wiggle * 0.053), 0, 1);
      toxicity[k] = toxic;
      const district = clamp(1 - town[k] * 0.254 + (0.5 - narrow) * 0.26, 0, 1);
      const canopy = 0.62 * broad + 0.25 * narrow + 0.13 * hash2D(x, z, seed + 3035);
      const growth = clamp((canopy - 0.369) * 2.6 + wetness * 0.28 + toxic * 0.26 + (lush ? 0.084 : 0), 0, 1);
      wild[k] = growth;
      cover[k] = clamp(growth * (1 - district) - district, -1, 1);
    }

  if (sites) {
    for (let k = 0; k < n * n; k++) {
      if (sites.lanes[k] || sites.clearance[k] > (sites.green[k] ? 136 : 71)) occupied[k] = 1;
      if (sites.green[k]) cover[k] = Math.max(cover[k], sites.green[k] / 211);
      if (sites.lanes[k]) cover[k] = Math.min(cover[k], -0.63);
    }
  }
  const result = { size: n, seed, cover, toxicity, wet, occupied, wild };
  plans.set(map, result);
  return result;
}

// Two existing material attributes, no additional sampler. Restore and
// deformation only write position, normals, albedo and the crater flag.
export function paintLandscape(map: RenderMapLike | null, vertices: Float32Array) {
  const plan = map && getLandscapePlan(map);
  if (!plan) return;
  const { size: n, cover, toxicity } = plan;
  if (vertices.length !== n * n * 4 * VERTEX_STRIDE_FLOATS) return;
  const stride = VERTEX_STRIDE_FLOATS;
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const l = Math.max(0, i - 1),
        r = Math.min(n - 1, i),
        a = Math.max(0, j - 1) * n,
        b = Math.min(n - 1, j) * n;
      const c = 3 + 0.25 * (cover[a + l] + cover[a + r] + cover[b + l] + cover[b + r]);
      const t = 0.25 * (toxicity[a + l] + toxicity[a + r] + toxicity[b + l] + toxicity[b + r]);
      for (let q = 0; q < 4; q++) {
        const x = q === 0 || q === 3 ? i : i - 1,
          z = q < 2 ? j : j - 1;
        if (x < 0 || x >= n || z < 0 || z >= n) continue;
        const o = ((z * n + x) * 4 + q) * stride;
        vertices[o + 6] = c;
        vertices[o + 11] = t;
      }
    }
}

// Driveway ribbons follow the same heading as the frontage. They feather
// into a shared plaza between connected lots and stop on natural barriers.
// These are material weights only. They never masquerade as highway links.
export function paintStreetAprons(map: RenderMapLike, biomePixels: Uint8Array) {
  const n = map.size ?? map.width ?? 0,
    b = map.biomes;
  if (!b || !map.props || !n) return;
  const stamps = siteContext(map)?.pavement.slice() ?? new Uint8Array(n * n);
  for (const p of map.props) {
    if (!p.stage?.startsWith('district_') || p.passable || p.x === undefined || p.z === undefined) continue;
    const fringe = p.stage === 'district_street';
    const dx = Math.sin(p.yaw ?? 0),
      dz = Math.cos(p.yaw ?? 0);
    const x = Math.floor(p.x / TILE_SIZE),
      z = Math.floor(p.z / TILE_SIZE);
    for (let t = 0; t <= (fringe ? 6 : 2); t++) {
      const a = x + Math.round(dx * t),
        j = z + Math.round(dz * t),
        i = a + j * n;
      if (a < 1 || a >= n - 1 || j < 1 || j >= n - 1 || (b[i] !== BIOME.DIRT && b[i] !== BIOME.MARSH)) break;
      const value = t === 0 ? 232 : fringe ? 158 - t * 8 : 174;
      if (value > stamps[i]) stamps[i] = value;
    }
  }
  for (let z = 1; z < n - 1; z++)
    for (let x = 1; x < n - 1; x++) {
      const i = z * n + x;
      if (b[i] !== BIOME.DIRT && b[i] !== BIOME.MARSH) continue;
      const pooled = (stamps[i] * 6 + stamps[i - 1] + stamps[i + 1] + stamps[i - n] + stamps[i + n]) * 0.1;
      const k = i * 4 + 2;
      biomePixels[k] = Math.max(biomePixels[k], pooled);
    }
}
