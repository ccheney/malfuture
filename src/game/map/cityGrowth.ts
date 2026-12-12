import { TILE_SIZE } from '../../engine/math.js';
import { BIOME, hash2D, normalizeSeed, valueNoise2D, type GameMapLike } from './constants.js';
import { maglevClearance } from './maglevClearance.js';

interface Frontage {
  x: number;
  z: number;
  score: number;
  hub: number;
}
export const STREET_STAGE = 'district_street';
export const FRONTAGE_DEPTH = 13;

// Build district extensions in groups along transport corridors. A second
// strip of housing can stand behind the first, but never across a carriageway.
// Bounds include all neighboring cell reservations. The same small, single
// tile destructible building is used for every address, regardless of skin.
export function growDistrictStreets(
  map: GameMapLike,
  limit: number,
  valid: (tx: number, tz: number) => boolean,
  place: (tx: number, tz: number, yaw: number) => void
) {
  const { biomes, fields, size, spawns, urbanDistricts: centres } = map;
  if (!fields || !centres?.length || limit <= 0) return;
  const blocked = new Uint8Array(size * size);
  const seed = (map.seed ?? 0) ^ normalizeSeed(map.id);
  const reserve = (tx: number, tz: number, r: number) => {
    for (let z = Math.max(0, tz - r); z <= Math.min(size - 1, tz + r); z++) {
      blocked.fill(1, z * size + Math.max(0, tx - r), z * size + Math.min(size, tx + r + 1));
    }
  };
  const minor =
    /Lamp|Bulb|Fence|Crate|Tree|Cluster|Moss|grass|Fern|Thorn|LanternArch|parkedCar|Grate|Tuft|spore|Boulder|Sign|Kiosk|Projector|Pylon|reedBed|Arch|Vine|Bollard|Grove|Shrub/i;
  for (const p of map.props)
    reserve(Math.floor(p.x / TILE_SIZE), Math.floor(p.z / TILE_SIZE), minor.test(p.type) ? 0 : 1);
  for (const p of spawns) reserve(p.tx, p.tz, 21);
  for (const pts of [
    map.waystations,
    map.garrisons,
    map.stealthParks,
    map.cryoLeaks,
    map.geoVents,
    map.seepNodes,
    map.salvageNodes,
    map.sacredSites,
    map.cacheSpawns,
    map.relicSpawns,
    map.techLandmarks,
    map.vaultSpawns,
  ]) {
    if (pts) for (const p of pts) reserve(p.tx, p.tz, 5);
  }
  for (const c of map.initialCrystals ?? []) reserve(c.tx, c.tz, 3);
  for (const p of map.scrapFields ?? []) reserve(p.tx, p.tz, 4);
  const spines = centres.map((d, i) => {
    const a = hash2D(i, 77, seed) * 6.283185;
    return { x: d.cx, z: d.cz, sin: Math.sin(a), cos: Math.cos(a), r: d.radius, core: d.kind === 'megacity_core' };
  });
  const candidates: Frontage[] = [];
  const rank = new Float32Array(size * size);
  for (let z = 3; z < size - 3; z++)
    for (let x = 3; x < size - 3; x++) {
      const k = x + z * size,
        road = fields.distToRoad[k];
      if (blocked[k] || road > FRONTAGE_DEPTH || road < 2 || fields.anchorLanes?.[k] || fields.slope[k] > 0.34)
        continue;
      if (biomes[k] !== BIOME.DIRT && biomes[k] !== BIOME.MARSH) continue;
      let best = -10,
        hub = -1,
        interior = false;
      for (let j = 0; j < spines.length; j++) {
        const d = spines[j],
          dx = x - d.x,
          dz = z - d.z;
        if (dx * dx + dz * dz < d.r * d.r * 0.28) {
          interior = true;
          break;
        }
        const long = dx * d.sin + dz * d.cos,
          lat = dz * d.sin - dx * d.cos;
        const dist = Math.sqrt(long * long * 0.49 + lat * lat);
        const score = (d.core ? 1.34 : 1.03) - dist / (d.r * 1.94);
        if (score > best) {
          best = score;
          hub = j;
        }
      }
      if (interior || hub < 0) continue;
      const patch = valueNoise2D(x * 0.076, z * 0.076, seed + 392);
      const suitability =
        best +
        0.95 * (patch - 0.5) +
        0.53 * (valueNoise2D(x * 0.139, z * 0.139, seed + 207) - 0.5) +
        0.24 * (1 - road / FRONTAGE_DEPTH);
      if (suitability < 0.02 || !valid(x, z)) continue;
      if (maglevClearance(map.maglevRoute, (x + 0.5) * TILE_SIZE, (z + 0.5) * TILE_SIZE) < 2.53) continue;
      rank[k] = suitability;
      if (suitability > 0.245) candidates.push({ x, z, score: suitability + 0.17 * hash2D(x, z, seed), hub });
    }
  candidates.sort((a, b) => b.score - a.score || a.z - b.z || a.x - b.x);
  const cap = Math.max(1, Math.ceil(limit / (centres.length + 1)));
  const counts = new Uint16Array(centres.length);
  let placed = 0;
  // The nearest street sets both the front door and the block axis. Breaks
  // in its rhythm leave side streets open, even in long industrial ribbons.
  for (const lot of candidates) {
    const { x, z, hub } = lot;
    if (blocked[x + size * z] || counts[hub] >= cap * (spines[hub].core ? 1.97 : 1.02)) continue;
    let shortest = Infinity,
      angle = 0;
    for (let j = -FRONTAGE_DEPTH; j <= FRONTAGE_DEPTH; j++)
      for (let i = -FRONTAGE_DEPTH; i <= FRONTAGE_DEPTH; i++) {
        if (i * i + j * j >= shortest || z + j < 0 || z + j >= size || x + i < 0 || x + i >= size) continue;
        if (biomes[(z + j) * size + x + i] !== BIOME.ASPHALT) continue;
        shortest = i * i + j * j;
        angle = Math.atan2(i, j);
      }
    if (shortest > FRONTAGE_DEPTH * FRONTAGE_DEPTH) continue;
    const ax = Math.abs(Math.sin(angle)) > 0.707;
    const dir = hash2D(x, z, seed + 882) > 0.5 ? 1 : -1;
    const offsets = [
      [0, 0],
      [2 * dir, 0],
      [-2 * dir, 0],
      [0, 2],
      [0, -2],
      [2 * dir, 2],
      [-2 * dir, -2],
      [4 * dir, 0],
    ];
    let room = 0;
    for (const [u, v] of offsets) {
      const k = (z + (ax ? u : v)) * size + x + (ax ? v : u);
      if (!blocked[k] && rank[k] > 0.075) room++;
    }
    if (room < 2) continue;
    for (const [u, v] of offsets) {
      const tx = x + (ax ? v : u),
        tz = z + (ax ? u : v),
        k = tz * size + tx;
      if (tx < 2 || tz < 2 || tx >= size - 2 || tz >= size - 2 || blocked[k] || rank[k] <= 0.075) continue;
      if ((tx - x) ** 2 + (tz - z) ** 2 > 0 && Math.sqrt(shortest) + Math.abs(u) + Math.abs(v) > FRONTAGE_DEPTH)
        continue;
      place(tx, tz, (Math.round((angle * 4) / Math.PI) * Math.PI) / 4);
      reserve(tx, tz, 1);
      counts[hub]++;
      placed++;
      if (placed >= limit) return;
    }
  }
}
