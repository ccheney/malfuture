import { BIOME, distToSegment, markMaskDisk, type GameMapLike, type TilePoint } from './constants.js';
import { computeMapFields, FIELD_DIST_UNREACHABLE, type MapFields } from './fields.js';
import { maglevBlocksTile } from './maglevClearance.js';
import { refreshCornerHeightsAround } from './terrainMesh.js';

// Most spurs are offset toward map centre from each flank. The two
// raised presets instead have a long wall attachment on each of two sides.
const profiles = new Map<string, readonly [halfLength: number, position: number | 'plateau']>([
  ['rustbasin', [5, 'plateau']],
  ['vitrix_basin', [5, 'plateau']],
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
  plateau?: boolean;
}

// A straight inside face lets a wall join the rock at either end. The
// broader plateau crest tapers from two full rows to narrower outer rows.
function inSpur(along: number, across: number, half: number, plateau = false) {
  const inset = plateau ? Math.max(0, across) : across + 1;
  return across >= -1 && across <= (plateau ? 2 : 1) && Math.abs(along) + inset <= half;
}

function clearFlank(
  map: GameMapLike,
  fields: MapFields,
  reserved: Uint8Array,
  team: number,
  starter: TilePoint,
  halfLength: number,
  plateau: boolean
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
        fields.distToRoad[i] < (plateau ? 1 : 2) ||
        (!plateau && (fields.lanes[i] || fields.anchorLanes?.[i]))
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
  position: number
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
      if (lateral < 10 || inward < -7) continue;
      const score = (lateral - FLANK_DISTANCE) ** 2 + (inward - position) ** 2;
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

interface PlateauRidge extends Spur {
  dx: number;
  dz: number;
  flank: number;
  score: number;
}

// The graded slopes can support a four-tile-deep ridge. Keep a clear apron
// around it and always exclude actual roads, rail, deposits and their direct
// approaches. Prefer to miss the wider route buffers too. The scene stage
// computes the final walking lanes around the new terrain.
function plateauCost(spur: Spur, clear: Uint8Array, fields: MapFields): number {
  const { center, along, across, half } = spur;
  let cost = 0;
  for (let j = -half - 1; j <= half + 1; j++) {
    for (let k = -2; k <= 3; k++) {
      const i = center + j * along + k * across;
      const rock = inSpur(j, k, half, true);
      if (clear[i] < (rock ? ROCK : SHOULDER)) return Infinity;
      if (!rock) continue;
      if (fields.lanes[i]) cost++;
      if (fields.anchorLanes?.[i]) cost += 2;
      if (fields.distToRoad[i] < 2) cost += 2;
    }
  }
  return cost;
}

function pickPlateauRidges(
  size: number,
  fields: MapFields,
  spawn: TilePoint,
  clear: Uint8Array,
  half: number
): Spur[] | undefined {
  const candidates: PlateauRidge[] = [];
  const origin = spawn.tz * size + spawn.tx;
  let best: Spur[] | undefined;
  let bestScore = Infinity;
  for (const across of [-size, size, -1, 1]) {
    const along = Math.abs(across) === 1 ? size : 1;
    // Aim for half of the 21-tile edge, shifting along it to clear an exit.
    for (let face = 12; face <= 15; face++) {
      for (let shift = -11; shift <= 11; shift++) {
        const center = origin + across * (face + 1) + shift * along;
        const spur = { center, along, across, half, plateau: true };
        const score = (face - 12) * 18 + (Math.abs(shift) - 5) ** 2 * 4 + plateauCost(spur, clear, fields);
        if (score >= bestScore) continue;
        const dx = (center % size) - spawn.tx;
        const dz = Math.floor(center / size) - spawn.tz;
        const flank = Math.sign(dx * (size / 2 - spawn.tz) - dz * (size / 2 - spawn.tx));
        for (const other of candidates) {
          if (other.across === across || flank === other.flank) continue;
          // Keep a walkable gap where two perpendicular ridges approach a corner.
          if (Math.abs(dx - other.dx) <= half + 3 && Math.abs(dz - other.dz) <= half + 3) continue;
          if (score + other.score >= bestScore) continue;
          best = [other, spur];
          bestScore = score + other.score;
        }
        candidates.push({ ...spur, score, dx, dz, flank });
      }
    }
  }
  return best;
}

function paintSpur(map: GameMapLike, spur: Spur, used: Set<number>, changed: number[]) {
  const { center, along, across, half } = spur;
  const base = map.heights[center];
  for (let j = -half; j <= half; j++)
    for (let k = -1; k <= (spur.plateau ? 2 : 1); k++) {
      if (!inSpur(j, k, half, spur.plateau)) continue;
      const i = center + j * along + k * across;
      map.walkGrid[i] = map.buildGrid[i] = 0;
      map.biomes[i] = BIOME.CLIFF;
      map.heights[i] = spur.plateau
        ? Math.max(base, map.heights[i]) +
          1.4 +
          Math.min(3, half - Math.abs(j)) * 0.38 +
          (k === 0 ? 0.58 : k === 1 ? 0.3 : 0)
        : base + 1.34 + Math.min(3, half - Math.abs(j)) * 0.31 + (k === 0 ? 0.29 : 0);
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
  const fields = computeMapFields(map);
  const reserved = reservations(map, starters, used);
  const plateau = position === 'plateau';
  const masks = map.spawns.map((_, i) => clearFlank(map, fields, reserved, i, starters[i], halfLength, plateau));
  // Reserve both sides for every player before stamping any rock. Even on
  // crowded custom seeds the plateau profile never drops below nine tiles long.
  const minHalf = plateau ? 4 : 2;
  for (let half = halfLength; half >= minHalf; half--) {
    const plan = map.spawns.flatMap((spawn, i) =>
      position === 'plateau'
        ? (pickPlateauRidges(map.size, fields, spawn, masks[i], half) ?? [])
        : [-1, 1].map((side) => pickFlank(map, spawn, masks[i], side, half, position))
    );
    if (plan.length !== map.spawns.length * 2 || plan.some((p) => !p)) continue;
    const changed: number[] = [];
    for (const spur of plan) if (spur) paintSpur(map, spur, used, changed);
    refreshCornerHeightsAround(map, changed);
    return;
  }
}
