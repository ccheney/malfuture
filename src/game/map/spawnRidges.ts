import { BIOME, OCTO_DIRS, distToSegment, markMaskDisk, type GameMapLike, type TilePoint } from './constants.js';
import { computeMapFields, FIELD_DIST_UNREACHABLE, type MapFields } from './fields.js';
import { maglevBlocksTile } from './maglevClearance.js';
import { refreshCornerHeightsAround } from './terrainMesh.js';

// Half-length of the spur and preferred displacement towards map centre
// from either flank. A positive offset leaves a more sheltered approach.
const profiles = new Map<string, readonly [halfLength: number, forward: number]>([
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
  forward: number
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
      const score = (lateral - FLANK_DISTANCE) ** 2 + (inward - forward) ** 2;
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

// Mirror the north-east base's three gaps onto the south-west base.
// Keep the elbow above the right edge and the two short ramp shoulders.
function rustbasinOpening(x: number, z: number): boolean {
  return (z <= -7 && x <= 0) || (x >= 8 && z >= -7) || (x < 0 && z > 0);
}

// Relative to the southern base, keep both corners of the outer edge
// and the long right-hand face. The left-hand opening meets the road.
function vitrixOpening(across: number, out: number): boolean {
  return (out > 10 && across >= -7 && across <= 8) || (across < -10 && out <= 9 && out >= -10);
}

type RimTerrain = Pick<GameMapLike, 'biomes' | 'walkGrid' | 'heights'>;

function hasPlateauRim(id: string): boolean {
  return id === 'rustbasin' || id === 'vitrix_basin';
}

function cutRims(id: string, spawns: readonly TilePoint[], terrain: RimTerrain, opened?: (i: number) => void): void {
  const size = Math.sqrt(terrain.biomes.length);
  const mid = size / 2;
  for (const sp of spawns) {
    const east = sp.tx > mid;
    const vertical = Math.abs(sp.tz - mid) > Math.abs(sp.tx - mid);
    const outward = (vertical ? sp.tz : sp.tx) > mid ? 1 : -1;
    for (let dz = -14; dz <= 14; dz++)
      for (let dx = -14; dx <= 14; dx++) {
        const i = (sp.tz + dz) * size + sp.tx + dx;
        if (terrain.biomes[i] !== BIOME.CLIFF) continue;
        const open =
          id === 'rustbasin'
            ? rustbasinOpening(east ? dx : -dx, east ? dz : -dz)
            : vitrixOpening(vertical ? dx : dz, outward * (vertical ? dz : dx));
        if (!open) continue;
        // Retain the rim's intermediate height as the step from pad to valley.
        terrain.biomes[i] = BIOME.DIRT;
        terrain.walkGrid[i] = 1;
        opened?.(i);
      }
  }
}

// Relays use the final walking distances. Keep the authored terrain intact
// for roads and the original starter resource picks.
export function relayWalkTerrain(id: string, spawns: readonly TilePoint[], terrain: RimTerrain): RimTerrain {
  if (!hasPlateauRim(id)) return terrain;
  const projected = { biomes: terrain.biomes.slice(), walkGrid: terrain.walkGrid.slice(), heights: terrain.heights };
  cutRims(id, spawns, projected);
  return projected;
}

export function openPlateauRims(map: GameMapLike, used: Set<number>): void {
  if (!hasPlateauRim(map.id)) return;
  cutRims(map.id, map.spawns, map, (i) => {
    map.buildGrid[i] = 1;
    map.moisture[i] = 0.16;
    // District props can extend one tile beyond their anchor.
    used.add(i);
    for (const [x, z] of OCTO_DIRS) used.add(i + z * map.size + x);
  });
}

/** Plan all starts together on the final road, freight and resource layout. */
export function stampSpawnRidges(map: GameMapLike, starters: readonly TilePoint[], used: Set<number>): void {
  const profile = profiles.get(map.id);
  if (!profile) return;
  const [halfLength, forward] = profile;
  // Keep pre-ridge shortest paths to other spawns, resources and contested
  // objectives. The scene stage derives fresh fields after painting.
  const fields = computeMapFields(map);
  const reserved = reservations(map, starters, used);
  const masks = map.spawns.map((_, i) => clearFlank(map, fields, reserved, i, starters[i], halfLength));
  // A custom seed may put an objective on a preferred flank. Shorten every
  // player's pair together, or leave the layout open for everyone.
  for (let half = halfLength; half >= 2; half--) {
    const plan = map.spawns.flatMap((spawn, i) =>
      [-1, 1].map((side) => pickFlank(map, spawn, masks[i], side, half, forward))
    );
    if (plan.some((p) => !p)) continue;
    const changed: number[] = [];
    for (const spur of plan) if (spur) paintSpur(map, spur, used, changed);
    refreshCornerHeightsAround(map, changed);
    return;
  }
}
