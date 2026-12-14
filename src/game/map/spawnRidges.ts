import { BIOME, distToSegment, markMaskDisk, type GameMapLike, type TilePoint } from './constants.js';
import { computeMapFields, FIELD_DIST_UNREACHABLE, type MapFields } from './fields.js';
import { maglevBlocksTile } from './maglevClearance.js';
import { refreshCornerHeightsAround } from './terrainMesh.js';

// Most flanks shift toward the centre. On raised bases, favour the two
// nearest free corners instead, leaving the middle of every side open.
type RidgePosition = number | 'corner';
const profiles = new Map<string, readonly [halfLength: number, position: RidgePosition]>([
  ['rustbasin', [2, 'corner']],
  ['vitrix_basin', [2, 'corner']],
  ['caldera', [3, 7]],
  ['terrace_mesa', [4, 6]],
  ['triad_foundry', [3, 0]],
  ['hex_crossing', [3, 4]],
  ['fourway_overpass', [3, 7]],
  ['pentad_concourse', [2, 2]],
  ['spire_citadel_hex', [2, 2]],
]);

// In tile offsets from the centre of the formation. The furthest tip stays
// within the yard's 28-tile wall range. The 21x21 pad keeps a flat shoulder.
const SEARCH_RADIUS = 21;
const FLANK_DISTANCE = 14;
const SHOULDER = 1;
const ROCK = 2;

function reservations(map: GameMapLike, starters: readonly TilePoint[], used: ReadonlySet<number>) {
  const mask = new Uint8Array(map.size * map.size);
  for (const i of used) mask[i] = 1;
  for (const points of [
    map.seepNodes,
    map.salvageNodes,
    map.techLandmarks,
    map.cacheSpawns,
    map.relicSpawns,
    map.vaultSpawns,
    map.garrisons,
    map.waystations,
    map.geoVents,
    map.cryoLeaks,
    map.streetTransformers,
    map.sacredSites,
    map.collapsibleChokes,
    map.stealthParks,
    map.scrapFields,
    starters,
  ]) {
    for (const point of points ?? []) markMaskDisk(mask, point.tx, point.tz, 4, map.size);
  }
  for (const group of [map.bridges, map.viaducts, map.tunnels]) {
    for (const span of group ?? []) for (const t of span.tiles) mask[t.tz * map.size + t.tx] = 1;
  }
  return mask;
}

interface Spur {
  center: number;
  along: number;
  across: number;
  half: number;
}

// Broken back edge, a three-tile-wide crest and thin, low tips. The front
// face is straight so a one-tile wall can meet either tip without a gap.
function inSpur(along: number, across: number, half: number) {
  return Math.abs(across) <= 1 && Math.abs(along) + across + 1 <= half;
}

function clearFlank(
  map: GameMapLike,
  fields: MapFields,
  reserved: Uint8Array,
  team: number,
  starter: TilePoint,
  halfLength: number
) {
  const { size, walkGrid, buildGrid, biomes } = map;
  const spawn = map.spawns[team];
  const scrap = map.scrapFields?.find((p) => p.isStarter && Math.hypot(p.tx - spawn.tx, p.tz - spawn.tz) < 28);
  const clear = new Uint8Array(size * size);
  const reach = SEARCH_RADIUS + halfLength + 1;
  for (let dz = -reach; dz <= reach; dz++)
    for (let dx = -reach; dx <= reach; dx++) {
      const tx = spawn.tx + dx,
        tz = spawn.tz + dz,
        i = tz * size + tx;
      if (
        tx < 2 ||
        tz < 2 ||
        tx >= size - 2 ||
        tz >= size - 2 ||
        !walkGrid[i] ||
        !buildGrid[i] ||
        reserved[i] ||
        fields.spawnPathDistances[team][i] === FIELD_DIST_UNREACHABLE ||
        maglevBlocksTile(map.maglevRoute, i)
      )
        continue;
      clear[i] = SHOULDER;
      if (
        Math.max(Math.abs(dx), Math.abs(dz)) < 12 ||
        biomes[i] !== BIOME.DIRT ||
        fields.lanes[i] ||
        fields.anchorLanes?.[i] ||
        fields.distToRoad[i] < 2
      )
        continue;
      if (starter && distToSegment(tx, tz, spawn.tx, spawn.tz, starter.tx, starter.tz) < 4) continue;
      if (scrap && distToSegment(tx, tz, spawn.tx, spawn.tz, scrap.tx, scrap.tz) < 4) continue;
      clear[i] = ROCK;
    }
  return clear;
}

// An unbroken, nearly level apron all the way around the proposed rock
// preserves a walk around each end and room to extend a wall on level ground.
function fits(spur: Spur, clear: Uint8Array, heights: Float32Array) {
  const { center, along, across, half } = spur;
  for (let j = -half - 1; j <= half + 1; j++)
    for (let k = -2; k <= 2; k++) {
      const i = center + j * along + k * across;
      if (clear[i] < (inSpur(j, k, half) ? ROCK : SHOULDER) || Math.abs(heights[i] - heights[center]) > 0.54)
        return false;
    }
  return true;
}

function pickFlank(
  map: GameMapLike,
  spawn: TilePoint,
  clear: Uint8Array,
  side: number,
  half: number,
  position: RidgePosition
): Spur | undefined {
  const { size } = map;
  const fx = size / 2 - spawn.tx,
    fz = size / 2 - spawn.tz;
  const norm = Math.hypot(fx, fz);
  let best: Spur | undefined,
    bestScore = Infinity;
  for (let dz = -SEARCH_RADIUS; dz <= SEARCH_RADIUS; dz++)
    for (let dx = -SEARCH_RADIUS; dx <= SEARCH_RADIUS; dx++) {
      if (dx * dx + dz * dz > SEARCH_RADIUS * SEARCH_RADIUS) continue;
      const center = (spawn.tz + dz) * size + spawn.tx + dx;
      if (clear[center] !== ROCK) continue;
      const lateral = (side * (fx * dz - fz * dx)) / norm,
        inward = (fx * dx + fz * dz) / norm;
      if (lateral < 10 || (position !== 'corner' && inward < -7)) continue;
      const score =
        position === 'corner'
          ? (Math.abs(dx) - 13) ** 2 + (Math.abs(dz) - 13) ** 2
          : (lateral - FLANK_DISTANCE) ** 2 + (inward - position) ** 2;
      if (score >= bestScore) continue;
      const eastWest = Math.abs(dz) > Math.abs(dx);
      const along = eastWest ? 1 : size,
        across = eastWest ? Math.sign(dz) * size : Math.sign(dx);
      const spur = { center, along, across, half };
      if (fits(spur, clear, map.heights)) {
        best = spur;
        bestScore = score;
      }
    }
  return best;
}

function paintSpur(map: GameMapLike, spur: Spur, used: Set<number>, changed: number[]) {
  const { center, along, across, half } = spur;
  const base = map.heights[center];
  for (let j = -half; j <= half; j++)
    for (let k = -1; k <= 1; k++) {
      if (!inSpur(j, k, half)) continue;
      const i = center + j * along + k * across;
      map.walkGrid[i] = map.buildGrid[i] = 0;
      map.biomes[i] = BIOME.CLIFF;
      map.heights[i] = base + 1.34 + Math.min(3, half - Math.abs(j)) * 0.31 + (k === 0 ? 0.29 : 0);
      map.moisture[i] = 0.08;
      used.add(i);
      changed.push(i);
    }
}

/** Plan all starts together on the final road, freight and resource layout. */
export function stampSpawnRidges(map: GameMapLike, starters: readonly TilePoint[], used: Set<number>): void {
  const profile = profiles.get(map.id);
  if (!profile) return;
  const [halfLength, position] = profile;
  // Keep pre-ridge shortest paths to other spawns, resources and contested
  // objectives. The scene stage derives fresh fields after painting.
  const fields = computeMapFields(map);
  const reserved = reservations(map, starters, used);
  const masks = map.spawns.map((_, i) => clearFlank(map, fields, reserved, i, starters[i], halfLength));
  // A custom seed may put an objective on a preferred flank. Shorten every
  // player's pair together, or leave the layout open for everyone.
  for (let half = halfLength; half >= 2; half--) {
    const plan = map.spawns.flatMap((spawn, i) =>
      [-1, 1].map((side) => pickFlank(map, spawn, masks[i], side, half, position))
    );
    if (plan.some((p) => !p)) continue;
    const changed: number[] = [];
    for (const spur of plan) if (spur) paintSpur(map, spur, used, changed);
    refreshCornerHeightsAround(map, changed);
    return;
  }
}
