/**
 * Deterministic scene kit composer (#48, #55).
 *
 * Composition runs in three steps so that every terrain and graph decision is made before the utility
 * plan and before any prop exists, for preview maps too:
 *
 * 1. `planSceneSites` (graph stage): choose the map's kits (`selectSceneKits`), then sites inside the
 *    scenic budget. A site is checked completely before it touches the map: footprint, pad, routed spur,
 *    every part tile, lane clearance and the base keep-out. Only then is it committed: pad and spur
 *    painted, the spur joined to the road at a place in reach (`attachRoadEnd`), the scene place added,
 *    and any utility tap split off the nearest power or pipeline link. Nothing is ever rolled back.
 * 2. `planUtilityDressing` (in `runSceneStage`) dresses the taps with the network links and drops the
 *    ones it cannot dress. `finalizeSceneSites` then resolves each site's link ids and picks its state:
 *    a site whose need lost its tap is `abandoned`, otherwise the zone and a seeded roll decide.
 * 3. `buildSceneProps` (match maps only) places every planned part at its planned tile, spends the
 *    emitter budget by tier, and adds a minimap vignette for hero scenic sites.
 *
 * Blocking parts and pads never touch `fields.lanes`, which holds a shortest walk between every pair
 * of spawns (and from each spawn to its resources) widened by two tiles, so scenes cannot lengthen a
 * spawn-to-spawn path; the audit measures that change on every preset and sweep map.
 *
 * Strictly independent of src/engine, src/ui and src/ai. No clock, no unseeded randomness, and no
 * transcendental maths in a placement decision (`sqrtApprox`, `vectorToYaw`).
 */

import { PI, sqrtApprox, vectorToYaw } from './direction.js';
import {
  WAVE6_CITY_PROP_STATS,
  WAVE6_COLORED_PROP_TYPES,
  WAVE6_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave6.js';
import {
  WAVE7_CITY_PROP_STATS,
  WAVE7_COLORED_PROP_TYPES,
  WAVE7_CRASHED_HULK_PARTS,
  WAVE7_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave7.js';
import type { CoverField, LinkClass, MapFields, SceneSite, SceneState, ZoneId } from '../types.js';
import {
  groupCoverFieldsBySpawn,
  measureCoverFieldWalkDistances,
  sampleSpawnWalkDistance,
  selectFairCoverFields,
} from './coverFields.js';
import {
  BIOME,
  CARDINAL_RING_3_4_OFFSETS,
  COLORED_URBAN_TYPES,
  DEAD_COLOR_STYLE,
  SKYLINE_SIGN_PROP_TYPES,
  buildSortedRingOffsets,
  createStageRng,
  deriveStablePropId,
  hash2D,
  isTileInStartViewport,
  markStandardAnchorKeepouts,
  minDistToSpawns,
  simplifyCollinearTurns,
  stampSegmentMask,
  type AmbientEmitterAnchor,
  type GameMapLike,
  type MapProp,
} from './constants.js';
import {
  computeMapFields,
  computeSpawnWalkableDistanceFields,
  FIELD_DIST_UNREACHABLE,
  refreshRoadDistanceField,
} from './fields.js';
import { resolveRegionDistrictStyle } from './mapThemes.js';
import { assignLandUseZones, buildWalkableOutskirtsMask, getZoneAt, ZONE_INDEX_BY_ID } from './landUse.js';
import { isNearMajorRoadStructure } from './networkPlanning.js';
import { blockingFootprintSize, blockingFootprintTiles, buildLinkCoreMask, pushCatenaryLink } from './propPlacement.js';
import { DEFAULT_SCENE_KITS, HAZARD_GROUNDING_KITS, SOLARPUNK_HAZARD_GROUNDING_KITS } from './sceneKits/index.js';
import {
  ALL_SOLARPUNK_PROP_TYPES,
  SOLARPUNK_COLORED_PROP_TYPES,
  SOLARPUNK_COLORS,
  SOLARPUNK_PASSABLE_PROP_TYPES,
  isSolarpunkMap,
} from './solarpunkPools.js';
import {
  SCENIC_KITS_PER_MAP_MAX,
  SCENIC_SITES_PER_MAP_MAX,
  SCENIC_SITES_PER_MAP_MIN,
  selectSceneKits,
} from './sceneKits/selection.js';
import type { FieldId, PartSpec, PartSurface, SceneKit } from './sceneKits/types.js';
import { refreshCornerHeightsAround } from './terrainMesh.js';
import { applyTerrainElevation } from './elevation.js';
import { planUtilityDressing } from './utilityPlanning.js';
import {
  addLink,
  addPlace,
  attachRoadEnd,
  BASE_ROAD_REACH,
  CROSSING_END_REACH,
  DISTRICT_ROAD_MARGIN,
  districtRadiusByPlaceId,
  distanceToPath,
  findDistrictHighwayEntries,
  findHighwayJunctions,
  findPipelineCrossings,
  findPlaceNear,
  getPlaceById,
  PIPE_APPROACH_OFFSET,
  PIPE_BRIDGE_SITE_REACH,
  pointAtArcLength,
  polylineCumulative,
  projectOntoPolyline,
  PYLON_PATH_REACH,
  ROAD_JOIN_DIST,
  splitLinkAt,
  subPolyline,
  type Link,
} from './worldGraph.js';

/** No part of a scenic kit stands within this many tiles of a spawn. Objective kits sit where their objective is. */
export const SCENE_BASE_KEEPOUT_RADIUS = 18;
/** Ambient emitters the scene stage may add per map, of the map's 160. */
export const SCENE_EMITTER_BUDGET = 96;
/** Emitters one site may light, by tier (objective kits use `rule`). Spent rule first, then hero, major, minor. */
export const SCENE_EMITTERS_PER_SITE: Readonly<Record<'rule' | 'hero' | 'major' | 'minor', number>> = {
  rule: 1,
  hero: 3,
  major: 2,
  minor: 1,
};
/** Longest spur, in tiles, from a site to the road network. */
export const SCENE_SPUR_MAX_STEPS = 28;
/** How far the last fill pass on a small map may take a kit past its `maxCount` (see `SceneKit.maxCount`). */
export const SCENE_RELAXED_MAX_COUNT_FACTOR = 2;
/** Farthest a utility tap reaches from a site to the power or pipeline link it splits. */
export const SCENE_TAP_MAX_DISTANCE = 20;
/** A tap splits its host link at least this far (along the path) from either end of the host. */
const TAP_HOST_END_GAP = 12;
/**
 * Spur tiles keep this far from a pipeline outside its crossing slots (see `buildPipeSpurClear`).
 * Under 2 tiles: a spur that keeps it adds no crossing, since `findPipelineCrossings` reads asphalt
 * under the pipeline and roads within 1.25 tiles of it.
 */
const PIPE_SPUR_CLEAR = 1.9;
/**
 * A road is not split for a spur join within this many tiles of a planned pipe bridge or a pipeline
 * end: the split re-rounds the host path and can move the crossing (`findPipelineCrossings`).
 */
const PIPE_BRIDGE_GUARD = 14;
/** Crossing slots: this far along the pipeline from either end, apart from each other, and from any crossing. */
const PIPE_SLOT_END_GAP = 16;
const PIPE_SLOT_STEP = 4;
const PIPE_SLOT_SPACING = 16;
/** A slot needs a network pipe piece on each side, this many tiles along the pipeline from it (min, max). */
const PIPE_SLOT_PIECE_NEAR = 4;
const PIPE_SLOT_PIECE_FAR = 8;
/** Spur tiles may enter the pipeline clearance within this many tiles of a slot. */
const PIPE_SLOT_RADIUS = 2;
/** Lane radius `buildLinkCoreMask` stamps around an arterial spur. */
const SPUR_LANE_RADIUS = 1.15;
/** A site this close to a utility line is fed by the line itself and needs no tap. */
export const SCENE_FEED_ADJACENT_DIST = 8;
/** A tap ends at the first of these distances from the site centre whose tile is open: the footprint edge, inside the scene place's reach. */
const TAP_END_OFFSETS: readonly number[] = [4, 3.5, 3, 2.5];
const TAP_END_OFFSET = 3;
/** Tile spacing on the first pass over undeveloped terrain. */
const CANDIDATE_STRIDE = 2;
/**
 * Most sites a theme kit's ground must hold for the kit to be drawn (#55). A kit with room for three
 * sites is drawn even when its quota asks for more, so a large map does not drop a kit for its last few
 * sites; one with room for fewer than its share is not drawn.
 */
const SCENE_GROUND_SHARE_MAX = 3;
/**
 * Band beside the maglev route a station kit stands in (`nearMaglev`, `offMaglev`), in tiles. The
 * route's own tiles and the lanes along it leave nothing within 4; at 9 a 5x5 station stands beside
 * the track on every preset that has one (#78).
 */
const MAGLEV_SITE_BAND = 9;
const MAX_ATTEMPTS_PER_SLOT = 16;

const WAVE6_COLORED_SET = new Set<string>(WAVE6_COLORED_PROP_TYPES);
const WAVE7_COLORED_SET = new Set<string>(WAVE7_COLORED_PROP_TYPES);
/** Scene part types a unit walks through (Wave 6, Wave 7, and Solarpunk overhead and ground pieces). */
const PASSABLE_SCENE_PROP_TYPES = new Set<string>([
  ...WAVE6_PASSABLE_PROP_TYPES,
  ...WAVE7_PASSABLE_PROP_TYPES,
  ...SOLARPUNK_PASSABLE_PROP_TYPES,
]);
const CONCRETE_PAD_LAND_PROPS = new Set<string>([
  ...Object.keys(WAVE6_CITY_PROP_STATS),
  ...Object.keys(WAVE7_CITY_PROP_STATS),
  ...WAVE7_CRASHED_HULK_PARTS,
  ...ALL_SOLARPUNK_PROP_TYPES,
  'holoBillboard',
  'streetLamp',
  'cyberCrateCluster',
  'neonSign',
  'monorailStation',
  'monorailGantry',
]);

/** One part of a planned site, at its final tile. */
export interface PlannedPart {
  propType: string;
  tx: number;
  tz: number;
  yaw: number;
  scale: number;
  blocking: boolean;
  /** Signs are left off an `abandoned` or `overgrown` site. */
  sign: boolean;
}

interface PlannedEmitter {
  tx: number;
  tz: number;
  dx: number;
  dz: number;
  kind: AmbientEmitterAnchor['kind'];
  intensity: number;
  color?: string;
  /** Ambience bed the emitter names; the kit's own `sound` is used when unset (#90). */
  sound?: string;
}

/**
 * The ground and sound fields a site record carries for the renderer and the ambience module: the pad
 * radius and whether the pad is a wet apron (#89), and the kit's ambience bed (#90).
 */
export function sceneSiteGroundAndSound(kit: SceneKit): Pick<SceneSite, 'padRadius' | 'wetApron' | 'sound'> {
  const g = kit.ground;
  const out: Pick<SceneSite, 'padRadius' | 'wetApron' | 'sound'> = {};
  if (g && g.padRadius > 0 && g.padBiome && g.padBiome !== 'none') {
    out.padRadius = g.padRadius;
    out.wetApron =
      g.wetReflect !== false &&
      (g.padBiome === 'concrete' ||
        g.padBiome === 'asphalt' ||
        g.markings === 'depot' ||
        g.markings === 'lanes' ||
        g.markings === 'helipad');
  }
  const sound = kit.sound ?? kit.soundId;
  if (sound) out.sound = sound;
  return out;
}

/** A committed site and everything the build step needs to realise it. */
export interface PlannedSite {
  site: SceneSite;
  kit: SceneKit;
  parts: PlannedPart[];
  emitters: PlannedEmitter[];
  /** Whether a need could not be tapped at plan time. */
  unmetAtPlan: boolean;
  /** Placed by the start-view quota (#81): kept lit, so its skyline sign stands in the opening frame. */
  startView?: boolean;
}

export interface ScenePlan {
  sites: PlannedSite[];
  /** Tiles the scene stage reserved (footprints, pads and part tiles): no utility site may use them. */
  reservedTiles: number[];
  /** Utility taps added for scenes; the utility planner drops one it cannot dress instead of rerouting it. */
  tapLinks: Set<Link>;
  /** Network utility links a tap split at its junction: replanned with the taps, never dropped. */
  tapHosts: Set<Link>;
  /** Cells expanded routing spurs. */
  expansions: number;
  /** Kits the map selected, in composition order (objective kits first). */
  selectedKitIds: string[];
}

export interface SceneComposerOptions {
  /** Override the scenic site target (tests). */
  siteTarget?: number;
  /** Compose every kit given, in order, instead of the per-map selection (tests). */
  useAllKits?: boolean;
  /**
   * Run the passes that push a short map up to the #55 minimum of scenic sites (more kits, then the
   * relaxed fill). Defaults to true for the full registry and false for a hand-picked kit list (tests).
   */
  fillToMinimum?: boolean;
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Unit direction of the polyline segment nearest `(tx, tz)`, by arithmetic only. */
function pathDirectionNear(path: ReadonlyArray<readonly [number, number]>, tx: number, tz: number): [number, number] {
  let best: [number, number] = [0, 1];
  let bestD = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    if (l2 <= 0) continue;
    let t = ((tx - ax) * dx + (tz - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t - tx;
    const pz = az + dz * t - tz;
    const d = px * px + pz * pz;
    if (d < bestD) {
      bestD = d;
      const len = sqrtApprox(l2);
      best = [dx / len, dz / len];
    }
  }
  return best;
}

/** Arithmetic unit vector along the local asphalt at `(tx, tz)`. */
function roadForwardVector(biomes: Uint8Array, size: number, tx: number, tz: number): [number, number] {
  let sx = 0;
  let sz = 0;
  for (let dz = -2; dz <= 2; dz++) {
    const nz = tz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      if (nx < 0 || nx >= size || biomes[nz * size + nx] !== BIOME.ASPHALT) continue;
      const dot = dx + dz * 0.001 >= 0 ? 1 : -1;
      sx += dx * dot;
      sz += dz * dot;
    }
  }
  const len = sqrtApprox(sx * sx + sz * sz);
  return len < 0.1 ? [0, 1] : [sx / len, sz / len];
}

/** Arithmetic unit vector from `(tx, tz)` toward the nearest water or seep tile within 4, or null. */
function waterFacingVector(biomes: Uint8Array, size: number, tx: number, tz: number): [number, number] | null {
  let bestD2 = Infinity;
  let bx = 0;
  let bz = 0;
  for (let dz = -4; dz <= 4; dz++) {
    const nz = tz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -4; dx <= 4; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      if (nx < 0 || nx >= size) continue;
      const b = biomes[nz * size + nx];
      if (b !== BIOME.WATER && b !== BIOME.SEEP) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bx = dx;
        bz = dz;
      }
    }
  }
  if (!Number.isFinite(bestD2)) return null;
  const len = sqrtApprox(bestD2);
  return [bx / len, bz / len];
}

function isPartPassable(part: PartSpec): boolean {
  if (part.blocksPath === false) return true;
  if (part.blocksPath === true) return false;
  return PASSABLE_SCENE_PROP_TYPES.has(part.propType);
}

function isWet(b: number): boolean {
  return b === BIOME.WATER || b === BIOME.SEEP;
}

function isPinchedWet(biomes: Uint8Array, size: number, tx: number, tz: number): boolean {
  const wetAt = (x: number, z: number): boolean =>
    x >= 0 && x < size && z >= 0 && z < size && isWet(biomes[z * size + x]);
  const wetN = wetAt(tx, tz - 1) || wetAt(tx, tz - 2);
  const wetS = wetAt(tx, tz + 1) || wetAt(tx, tz + 2);
  const wetE = wetAt(tx + 1, tz) || wetAt(tx + 2, tz);
  const wetW = wetAt(tx - 1, tz) || wetAt(tx - 2, tz);
  return (wetN && wetS) || (wetE && wetW);
}

function stampDisk(mask: Uint8Array, size: number, cx: number, cz: number, r: number): void {
  const r2 = r * r;
  const x0 = clampInt(Math.floor(cx - r), 0, size - 1);
  const x1 = clampInt(Math.ceil(cx + r), 0, size - 1);
  const z0 = clampInt(Math.floor(cz - r), 0, size - 1);
  const z1 = clampInt(Math.ceil(cz + r), 0, size - 1);
  for (let tz = z0; tz <= z1; tz++) {
    const dz = tz - cz;
    for (let tx = x0; tx <= x1; tx++) {
      const dx = tx - cx;
      if (dx * dx + dz * dz <= r2) mask[tz * size + tx] = 1;
    }
  }
}

function stampSquare(mask: Uint8Array, size: number, cx: number, cz: number, r: number): void {
  for (let dz = -r; dz <= r; dz++) {
    const tz = cz + dz;
    if (tz < 0 || tz >= size) continue;
    for (let dx = -r; dx <= r; dx++) {
      const tx = cx + dx;
      if (tx >= 0 && tx < size) mask[tz * size + tx] = 1;
    }
  }
}

/** Stamp every tile within `r` of the polyline. */
function stampPath(mask: Uint8Array, size: number, path: ReadonlyArray<readonly [number, number]>, r: number): void {
  for (let s = 0; s + 1 < path.length; s++) {
    stampSegmentMask(mask, size, path[s][0], path[s][1], path[s + 1][0], path[s + 1][1], r);
  }
}

/** Keep only the turns of a tile path. */
function simplifyPolyline(pts: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  return simplifyCollinearTurns(pts);
}

/** Masks and scratch state shared by every site of one map. */
interface PlanContext {
  map: GameMapLike;
  size: number;
  fields: MapFields;
  /** Within `SCENE_BASE_KEEPOUT_RADIUS` of a spawn (this disk contains every spawn build zone). */
  keepout: Uint8Array;
  /** Inside a spawn build zone (`isInsideSpawnBuildZone`). */
  buildZone: Uint8Array;
  outskirts: Uint8Array;
  resourceKeepout: Uint8Array;
  /** Bridge, viaduct, tunnel and portal ends, and every expansion anchor square. */
  structureKeepout: Uint8Array;
  /** The anchor squares the prop stage clears of props (`populateRichProps`); no part may stand there. */
  anchorClear: Uint8Array;
  linkCore: Uint8Array;
  /** Tiles within 1.5 of a pipeline: a spur there would make a road crossing the pipeline has no bridge for. */
  pipeCorridor: Uint8Array;
  /**
   * `buildPipeSpurClear`. Spurs keep off it, so they cross a pipeline only at a slot where the tap
   * pass can bridge the crossing, and never move or merge a crossing the network has bridged.
   */
  pipeSpurClear: Uint8Array;
  /** Tiles within `SPUR_LANE_RADIUS` of a planned network utility site off the lanes: spurs keep off them. */
  utilityClear: Uint8Array;
  /**
   * Asphalt tiles where a spur may join the road: within reach of a place, or beside a road link
   * whose ends are not both settlements. Joining beside a settlement-to-settlement road would split
   * it (`attachRoadEnd`), and those links carry the network's loop chords.
   */
  spurJoin: Uint8Array;
  /** `isPinchedWet` per tile; planning paints no water, so it holds for the whole plan. */
  pinchedWet: Uint8Array;
  crystal: Uint8Array;
  /** Footprints, pads and part tiles of committed sites. */
  occupied: Uint8Array;
  /** Tiles of committed blocking parts. */
  blocked: Uint8Array;
  maglevDist: Uint16Array | null;
  /** See `spurReachField`. */
  spurReach: Uint16Array | null;
  /** BFS distance to the nearest power or pipeline link, built on first use. */
  utilityDist: Map<string, Uint16Array>;
  districtRadii: Map<number, number>;
  /** Share of each kit's own spacing enforced between its sites: 1, or lower on the last fill pass. */
  spacingScale: number;
  /** Kits may stand in any outskirts zone, not only their own (start view, tail and last fill passes). */
  relaxed: boolean;
  /**
   * Factor on each kit's `maxCount`: 1, or `SCENE_RELAXED_MAX_COUNT_FACTOR` on the last fill pass of a
   * small map only. A kit with `maxCount` 1 never places a second site.
   */
  capFactor: number;
  /** Scene sites already on the map before this plan (tests compose onto generated maps). */
  existing: readonly SceneSite[];
  /** Existing and committed sites by 8-tile cell (`siteCellKey`), for the clearance check. */
  siteCells: Map<number, SceneSite[]>;
  /** Existing and committed sites by kit id. */
  sitesByKit: Map<string, SceneSite[]>;
  /** Largest `ceil(footprint / 2)` among recorded sites. */
  maxSiteHalf: number;
  /** Objective sites recorded so far: a cover field keeps clear of them (#112). */
  coverBlockers: SceneSite[];
  /** Per-candidate cover clearance for the current set of objective sites. */
  coverChecks: Uint8Array | null;
  reserved: number[];
  tapLinks: Set<Link>;
  /** Network utility links a tap split at its junction: replanned with the taps, never dropped. */
  tapHosts: Set<Link>;
  expansions: number;
  /** Scratch for the spur search: visit stamp and parent per tile. */
  visit: Int32Array;
  parent: Int32Array;
  depth: Int32Array;
  /** Field values per base candidate, filled on first use (the fields do not change while planning). */
  fieldCache: Map<FieldId, Float32Array>;
  queue: Int32Array;
  stamp: number;
  walkFieldEpoch: number;
  terrainWalkDirty: boolean;
  cachedCoverWalkEpoch: number;
  cachedCoverWalkFields: Uint16Array[] | null;
  baseMeta: Uint16Array | null;
  baseSpurOk: Uint8Array | null;
  scoredBiBuf: Int32Array | null;
  scoredValBuf: Float64Array | null;
}

function buildPlanContext(map: GameMapLike, fields: MapFields): PlanContext {
  const size = map.size;
  const N = size * size;
  const keepout = new Uint8Array(N);
  const buildZone = new Uint8Array(N);
  const spawns = map.spawns || [];
  for (let i = 0; i < spawns.length; i++) {
    stampDisk(keepout, size, spawns[i].tx, spawns[i].tz, SCENE_BASE_KEEPOUT_RADIUS - 0.001);
    const x0 = clampInt(spawns[i].tx - 10, 2, size - 3);
    const x1 = clampInt(spawns[i].tx + 10, 2, size - 3);
    const z0 = clampInt(spawns[i].tz - 10, 2, size - 3);
    const z1 = clampInt(spawns[i].tz + 10, 2, size - 3);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) buildZone[tz * size + tx] = 1;
  }

  const resourceKeepout = new Uint8Array(N);
  for (const s of map.salvageNodes || []) stampDisk(resourceKeepout, size, s.tx, s.tz, 4);
  for (const s of map.seepNodes || []) stampDisk(resourceKeepout, size, s.tx, s.tz, 5);
  for (const c of map.initialCrystals || []) stampDisk(resourceKeepout, size, c.tx, c.tz, 3);
  for (const f of map.scrapFields || []) stampDisk(resourceKeepout, size, f.tx, f.tz, 3);

  const anchorClear = new Uint8Array(N);
  markStandardAnchorKeepouts(map, (tx, tz, r) => stampSquare(anchorClear, size, tx, tz, r));
  for (const br of map.bridges || []) {
    if (Number.isFinite(br.kioskTx) && Number.isFinite(br.kioskTz))
      stampSquare(anchorClear, size, br.kioskTx, br.kioskTz, 1);
  }

  const structureKeepout = new Uint8Array(anchorClear);
  for (const br of map.bridges || []) {
    stampDisk(structureKeepout, size, br.tx, br.tz, 6);
    if (br.ax !== undefined && br.az !== undefined) stampDisk(structureKeepout, size, br.ax, br.az, 5);
    if (br.bx !== undefined && br.bz !== undefined) stampDisk(structureKeepout, size, br.bx, br.bz, 5);
    for (const t of br.tiles || [])
      if (t.tx >= 0 && t.tx < size && t.tz >= 0 && t.tz < size) structureKeepout[t.tz * size + t.tx] = 1;
  }
  for (const v of map.viaducts || []) stampDisk(structureKeepout, size, v.tx, v.tz, 6);
  for (const t of map.tunnels || []) {
    stampDisk(structureKeepout, size, t.cx, t.cz, 6);
    stampDisk(structureKeepout, size, t.ax, t.az, 5);
    stampDisk(structureKeepout, size, t.bx, t.bz, 5);
  }
  for (const ep of map.edgePortals || []) stampDisk(structureKeepout, size, ep.tx, ep.tz, 6);
  // Each highway entry to a district keeps room for its gateway sign mount (prop stage).
  for (const e of findDistrictHighwayEntries(map.worldGraph, map.urbanDistricts || [])) {
    stampDisk(structureKeepout, size, e.tx, e.tz, 6.5);
  }

  const pipeCorridor = new Uint8Array(N);
  const links = map.worldGraph?.links || [];
  for (const l of links) if (l.cls === 'pipeline' && l.path.length >= 2) stampPath(pipeCorridor, size, l.path, 1.5);
  const pipeSpurClear = buildPipeSpurClear(map);

  const spurJoin = buildSpurJoinMask(map);
  const pinchedWet = new Uint8Array(N);
  for (let tz = 0; tz < size; tz++) {
    for (let tx = 0; tx < size; tx++) if (isPinchedWet(map.biomes, size, tx, tz)) pinchedWet[tz * size + tx] = 1;
  }

  const crystal = new Uint8Array(N);
  for (const c of map.initialCrystals || [])
    if (c.tx >= 0 && c.tx < size && c.tz >= 0 && c.tz < size) crystal[c.tz * size + c.tx] = 1;

  const occupied = new Uint8Array(N);
  // The network's planned utility sites (pylons, pipe pieces, pipe bridges) are taken. A spur keeps
  // its lane (1.15 tiles) off each one that is not already on a lane, so no scene puts one there.
  const linkCore = buildLinkCoreMask(map, { excludeSevered: true, trimSceneTerminusRadius: 2.25 });
  const utilityClear = new Uint8Array(N);
  for (const st of map.utilityPlan?.sites || []) {
    stampSquare(occupied, size, st.tx, st.tz, 0);
    if (!linkCore[st.tz * size + st.tx]) stampDisk(utilityClear, size, st.tx, st.tz, SPUR_LANE_RADIUS);
  }
  for (const site of map.sceneSites || []) {
    const hw = Math.max(1, Math.floor((site.footprint[0] || 2) * 0.5));
    const hh = Math.max(1, Math.floor((site.footprint[1] || 2) * 0.5));
    for (let dz = -hh; dz <= hh; dz++) {
      for (let dx = -hw; dx <= hw; dx++) {
        const x = site.tx + dx;
        const z = site.tz + dz;
        if (x >= 0 && x < size && z >= 0 && z < size) occupied[z * size + x] = 1;
      }
    }
  }

  const ctx: PlanContext = {
    map,
    size,
    fields,
    keepout,
    buildZone,
    outskirts: buildWalkableOutskirtsMask(map),
    resourceKeepout,
    structureKeepout,
    anchorClear,
    linkCore,
    pipeCorridor,
    pipeSpurClear,
    utilityClear,
    spurJoin,
    pinchedWet,
    crystal,
    occupied,
    blocked: new Uint8Array(N),
    maglevDist: null,
    spurReach: null,
    utilityDist: new Map(),
    districtRadii: districtRadiusByPlaceId(map.worldGraph, map.urbanDistricts || []),
    spacingScale: 1,
    relaxed: false,
    capFactor: 1,
    existing: map.sceneSites || [],
    siteCells: new Map(),
    sitesByKit: new Map(),
    maxSiteHalf: 1,
    coverBlockers: [],
    coverChecks: null,
    reserved: [],
    tapLinks: new Set<Link>(),
    tapHosts: new Set<Link>(),
    expansions: 0,
    visit: new Int32Array(N),
    parent: new Int32Array(N),
    depth: new Int32Array(N),
    fieldCache: new Map(),
    queue: new Int32Array(N),
    stamp: 0,
    walkFieldEpoch: 0,
    terrainWalkDirty: false,
    cachedCoverWalkEpoch: -1,
    cachedCoverWalkFields: null,
    baseMeta: null,
    baseSpurOk: null,
    scoredBiBuf: null,
    scoredValBuf: null,
  };
  for (const site of ctx.existing) recordSite(ctx, site);
  return ctx;
}

function siteCellKey(cx: number, cz: number): number {
  return cz * 1024 + cx;
}

/** Index a site for `isClearOfSites`. */
function recordSite(ctx: PlanContext, site: SceneSite): void {
  const key = siteCellKey(site.tx >> 3, site.tz >> 3);
  const cell = ctx.siteCells.get(key);
  if (cell) cell.push(site);
  else ctx.siteCells.set(key, [site]);
  const same = ctx.sitesByKit.get(site.kitId);
  if (same) same.push(site);
  else ctx.sitesByKit.set(site.kitId, [site]);
  const half = Math.ceil((site.footprint[0] || 2) * 0.5);
  if (half > ctx.maxSiteHalf) ctx.maxSiteHalf = half;
  if (isCoverBlocker(site)) {
    ctx.coverBlockers.push(site);
    ctx.coverChecks = null;
  }
}

/** Cover field rules (#112): at least 18 tiles from every spawn, 8 from objective sites and hazards, 7 from salvage. */
const COVER_FIELD_MIN_SPAWN_DIST = 18;
const COVER_FIELD_BLOCKER_CLEARANCE = 8;
const COVER_FIELD_SALVAGE_CLEARANCE = 7;
/** A placed partner field's walk may differ from the first field's by this share (the rule's band is 0.15). */
const COVER_FIELD_PLACEMENT_BAND = 0.05;
/** Walk distances tried when placing a set of cover hosts. */
const COVER_FIELD_PLACEMENT_TRIES = 4;
/**
 * Fairness band `composeSceneKits` keeps fields to on its own walk measure, a margin under the rule's
 * 0.15 (the generators measure on the audit's walk costs instead and use 0.15 itself).
 */
const COVER_FIELD_COMPOSER_TOLERANCE = 0.1;

/** A kit whose sites carry a cover field: a cover spec and neither an objective nor an anchor. */
function isCoverHostKit(kit: SceneKit): boolean {
  return Boolean(kit.coverField && !kit.rule && !kit.anchorBind);
}

function isCoverBlocker(site: SceneSite): boolean {
  return Boolean(site.rule || site.kitId.startsWith('rule_'));
}

/** A hazard's own scene site never hosts a field (the hazard itself is kept clear by its point). */
function isHazardSite(site: SceneSite): boolean {
  return Boolean(site.hazardKind || site.kitId.startsWith('hazard_'));
}

const hazardPointCache = new WeakMap<object, Array<[number, number]>>();

/** Where the map's hazards are (vents, leaks, transformers, stealth parks, chokes, seeps). */
function hazardPoints(map: GameMapLike): Array<[number, number]> {
  const cached = hazardPointCache.get(map);
  if (cached) return cached;
  const out: Array<[number, number]> = [];
  const lists = [
    map.geoVents,
    map.cryoLeaks,
    map.streetTransformers,
    map.stealthParks,
    map.collapsibleChokes,
    map.seepNodes,
  ] as ReadonlyArray<ReadonlyArray<Record<string, any>> | undefined>;
  for (const list of lists) {
    for (const h of list || []) {
      const tx = Number(h?.pumpTx ?? h?.tx);
      const tz = Number(h?.pumpTz ?? h?.tz);
      if (Number.isFinite(tx) && Number.isFinite(tz)) out.push([tx, tz]);
    }
  }
  hazardPointCache.set(map, out);
  return out;
}

/** Whether a cover field may stand at (tx, tz) given the spawns, hazards, salvage and `blockers`. */
function isCoverFieldSpotClear(map: GameMapLike, tx: number, tz: number, blockers: readonly SceneSite[]): boolean {
  if (minDistToSpawns(tx, tz, map.spawns || []) < COVER_FIELD_MIN_SPAWN_DIST) return false;
  const b2 = COVER_FIELD_BLOCKER_CLEARANCE * COVER_FIELD_BLOCKER_CLEARANCE;
  for (const o of blockers) {
    if ((o.tx - tx) * (o.tx - tx) + (o.tz - tz) * (o.tz - tz) < b2) return false;
  }
  for (const [hx, hz] of hazardPoints(map)) {
    if ((hx - tx) * (hx - tx) + (hz - tz) * (hz - tz) < b2) return false;
  }
  const s2 = COVER_FIELD_SALVAGE_CLEARANCE * COVER_FIELD_SALVAGE_CLEARANCE;
  for (const n of map.salvageNodes || []) {
    if ((n.tx - tx) * (n.tx - tx) + (n.tz - tz) * (n.tz - tz) < s2) return false;
  }
  return true;
}

/** Walk distance from each spawn to (tx, tz) on `walkFields`. */
function spawnWalks(ctx: PlanContext, walkFields: readonly Uint16Array[], tx: number, tz: number): number[] {
  const out = new Array<number>(walkFields.length);
  for (let si = 0; si < walkFields.length; si++) out[si] = sampleSpawnWalkDistance(walkFields[si], ctx.size, tx, tz);
  return out;
}

interface CoverCandidate {
  kit: SceneKit;
  c: Candidate;
  owner: number;
  d: number;
  /** `(max - min) / mean` of every spawn's walk here. */
  spread: number;
}

/**
 * Step 5b of `planSceneSites` (#112): place cover host sites so that each spawn has one at about the
 * same walk distance. `report` is told how many sites each kit placed and the order it used.
 */
function placeCoverHostSet(
  ctx: PlanContext,
  hostKits: readonly SceneKit[],
  base: readonly Candidate[],
  sites: PlannedSite[],
  report: (kit: SceneKit, n: number, order: Candidate[]) => void
): void {
  const spawnCount = (ctx.map.spawns || []).length;
  if (hostKits.length === 0 || spawnCount < 2) return;
  // Smallest footprint first: a set of fields should leave the most room for the map's other scenes.
  const footArea = (k: SceneKit): number => k.site.footprint[0] * k.site.footprint[1];
  const coverKits = [...hostKits].sort((a, b) => footArea(a) - footArea(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // The walk the fairness rule measures, on the ground as the plan has left it so far (planned blocking
  // parts count as blocked). Reuse `ctx.fields.spawnPathDistances` (or the previous pass's fields)
  // whenever walkGrid/heights/blocked have not changed.
  const { map } = ctx;
  let walkFields: Uint16Array[];
  if (ctx.walkFieldEpoch === 0 && ctx.fields.spawnPathDistances.length === spawnCount) {
    walkFields = ctx.fields.spawnPathDistances;
  } else if (ctx.cachedCoverWalkEpoch === ctx.walkFieldEpoch && ctx.cachedCoverWalkFields) {
    walkFields = ctx.cachedCoverWalkFields;
  } else {
    const walkGrid = new Uint8Array(map.walkGrid.length);
    for (let i = 0; i < walkGrid.length; i++) walkGrid[i] = map.walkGrid[i] && !ctx.blocked[i] ? 1 : 0;
    walkFields = computeSpawnWalkableDistanceFields(map.spawns, ctx.size, map.biomes, map.heights, walkGrid);
    ctx.cachedCoverWalkEpoch = ctx.walkFieldEpoch;
    ctx.cachedCoverWalkFields = walkFields;
  }
  const ownerOf = (walk: readonly number[]): { owner: number; d: number; spread: number } => {
    let owner = -1;
    let d = Infinity;
    let max = 0;
    let sum = 0;
    for (let si = 0; si < walk.length; si++) {
      if (walk[si] < d) {
        d = walk[si];
        owner = si;
      }
      if (walk[si] > max) max = walk[si];
      sum += walk[si];
    }
    const spread = Number.isFinite(max) ? (max - d) / Math.max(1, sum / walk.length) : Infinity;
    return { owner, d, spread };
  };
  const existing: Array<{ owner: number; d: number }> = [];
  for (const ps of sites) {
    if (!isCoverHostKit(ps.kit) || !isCoverFieldSpotClear(ctx.map, ps.site.tx, ps.site.tz, ctx.coverBlockers)) continue;
    const w = ownerOf(spawnWalks(ctx, walkFields, ps.site.tx, ps.site.tz));
    if (w.owner >= 0 && Number.isFinite(w.d)) existing.push(w);
  }
  // Cover hosts may stand in any outskirts zone here, as the start-view pass allows.
  const wasRelaxed = ctx.relaxed;
  ctx.relaxed = true;
  const cands: CoverCandidate[] = [];
  const orders = new Map<string, Candidate[]>();
  coverKits.forEach((kit, ki) => {
    const order = rankCandidates(ctx, kit, base, ((ki + 1) * 2246822519) >>> 0);
    orders.set(kit.id, order);
    for (const c of order) {
      if (!isClearOfSites(ctx, kit, c.tx, c.tz) || !footprintAt(ctx, kit, c)) continue;
      const w = ownerOf(spawnWalks(ctx, walkFields, c.tx, c.tz));
      if (w.owner >= 0 && Number.isFinite(w.d)) cands.push({ kit, c, owner: w.owner, d: w.d, spread: w.spread });
    }
  });
  const bandOf = (d: number): number => Math.max(2, d * COVER_FIELD_PLACEMENT_BAND);
  // Sorted walk distances per sector, existing sites and candidates, for the coverage count.
  const bySector: number[][] = Array.from({ length: spawnCount }, () => []);
  for (const e of existing) bySector[e.owner].push(e.d);
  for (const k of cands) bySector[k.owner].push(k.d);
  for (const list of bySector) list.sort((x, y) => x - y);
  const lowerBound = (list: readonly number[], v: number): number => {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const countNear = (list: readonly number[], d: number, band: number): number =>
    lowerBound(list, d + band + 1e-9) - lowerBound(list, d - band);
  // Distances D in order of the thinnest sector's choice (most first, then first seen).
  const scoredD: Array<{ d: number; covered: number; min: number; at: number }> = [];
  const seen = new Set<number>();
  for (const d of [...existing.map((e) => e.d), ...cands.map((k) => k.d)]) {
    if (seen.has(d)) continue;
    seen.add(d);
    const band = bandOf(d);
    let min = Infinity;
    for (let si = 0; si < spawnCount; si++) min = Math.min(min, countNear(bySector[si], d, band));
    if (min <= 0) continue;
    let covered = 0;
    for (let si = 0; si < spawnCount; si++) {
      if (existing.some((e) => e.owner === si && Math.abs(e.d - d) <= band)) covered++;
    }
    if (covered === spawnCount) {
      ctx.relaxed = wasRelaxed;
      return;
    }
    scoredD.push({ d, covered, min, at: scoredD.length });
  }
  // Distances the sites already placed meet first (fewest new sites), then the most choice.
  scoredD.sort((x, y) => y.covered - x.covered || y.min - x.min || x.at - y.at);
  const commitFrom = (pool: CoverCandidate[]): boolean => {
    const byKit = new Map<SceneKit, Candidate[]>();
    for (const k of pool) {
      const list = byKit.get(k.kit);
      if (list) list.push(k.c);
      else byKit.set(k.kit, [k.c]);
    }
    for (const kit of coverKits) {
      const order = byKit.get(kit);
      if (!order || order.length === 0) continue;
      let have = 0;
      for (const s of ctx.existing) if (s.kitId === kit.id) have++;
      for (const ps of sites) if (ps.kit.id === kit.id) have++;
      // A cover host stands at most once per spawn, or up to its own cap where that is higher.
      if (have >= Math.max(kit.maxCount ?? Infinity, spawnCount)) continue;
      // A slot tries a few candidates only; walk the whole pool a slice at a time.
      for (let at = 0; at < order.length; at += MAX_ATTEMPTS_PER_SLOT) {
        const slice = order.slice(at, at + MAX_ATTEMPTS_PER_SLOT);
        const n = composeGeneralKit(ctx, kit, slice, 1, sites, new Int32Array(spawnCount), undefined, have + 1);
        if (n > 0) {
          report(kit, n, orders.get(kit.id) || order);
          const ps = sites[sites.length - 1];
          const w = ownerOf(spawnWalks(ctx, walkFields, ps.site.tx, ps.site.tz));
          existing.push(w);
          return true;
        }
      }
    }
    return false;
  };
  // Try the best few distances until one gives every sector a site; a site placed for a distance
  // that falls short stays as a scene (the fairness rule leaves it without cover).
  let complete = false;
  for (let ti = 0; ti < scoredD.length && ti < COVER_FIELD_PLACEMENT_TRIES && !complete; ti++) {
    const target = scoredD[ti].d;
    const band = bandOf(target);
    complete = true;
    for (let si = 0; si < spawnCount; si++) {
      if (existing.some((e) => e.owner === si && Math.abs(e.d - target) <= band)) continue;
      const pool = cands
        .filter((k) => k.owner === si && Math.abs(k.d - target) <= band)
        .sort((x, y) => Math.abs(x.d - target) - Math.abs(y.d - target) || x.c.idx - y.c.idx);
      if (!commitFrom(pool)) {
        complete = false;
        break;
      }
    }
  }
  if (!complete) {
    // No distance gave every sector a site: one site every spawn walks about as far to.
    const pool = cands
      .filter((k) => k.spread <= COVER_FIELD_PLACEMENT_BAND)
      .sort((x, y) => x.spread - y.spread || x.c.idx - y.c.idx);
    commitFrom(pool);
  }
  ctx.relaxed = wasRelaxed;
}

/**
 * Points where a spur may cross a pipeline: away from its ends and from every crossing, with a
 * network pipe piece on both sides within reach. The tap pass bridges a crossing there, and those
 * pieces are its approaches (`placeApproach` keeps a piece already between the bridge and its reach).
 */
function findPipeCrossingSlots(map: GameMapLike): Array<[number, number]> {
  const graph = map.worldGraph;
  const plan = map.utilityPlan;
  if (!graph || !plan) return [];
  const pieces = plan.sites.filter((st) => st.type === 'pipelineSegmentRun' || st.type === 'pipelineJunctionValve');
  const taken: Array<[number, number]> = [];
  for (const c of findPipelineCrossings(graph, map.biomes, map.size)) taken.push([c.tx, c.tz]);
  for (const st of plan.sites) if (st.type === 'pipeBridge') taken.push([st.tx, st.tz]);
  const clearOf = (x: number, z: number): boolean =>
    taken.every(([tx, tz]) => (tx - x) * (tx - x) + (tz - z) * (tz - z) >= PIPE_SLOT_SPACING * PIPE_SLOT_SPACING);
  const slots: Array<[number, number]> = [];
  const pipes = graph.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
  // A spur through a slot crosses only that pipeline, and the bridge there stays nearest to it (the
  // audit reads a bridge's approaches along the nearest pipeline).
  const awayFromOtherPipes = (own: (typeof pipes)[number], x: number, z: number): boolean =>
    pipes.every((o) => o === own || distanceToPath(x, z, o.path) > PIPE_BRIDGE_SITE_REACH + PIPE_SLOT_RADIUS);
  for (const l of graph.links) {
    if (l.cls !== 'pipeline' || l.state !== 'intact' || l.path.length < 2) continue;
    const cum = polylineCumulative(l.path);
    const total = cum[cum.length - 1];
    const along = pieces
      .map((st) => projectOntoPolyline(l.path, cum, st.tx, st.tz))
      .filter((pr) => pr.d <= PIPE_APPROACH_OFFSET - 0.5)
      .map((pr) => pr.s);
    for (let s = PIPE_SLOT_END_GAP; s <= total - PIPE_SLOT_END_GAP; s += PIPE_SLOT_STEP) {
      const before = along.some((a) => a >= s - PIPE_SLOT_PIECE_FAR && a <= s - PIPE_SLOT_PIECE_NEAR);
      const after = along.some((a) => a >= s + PIPE_SLOT_PIECE_NEAR && a <= s + PIPE_SLOT_PIECE_FAR);
      if (!before || !after) continue;
      const p = pointAtArcLength(l.path, cum, s);
      const x = Math.round(p[0]);
      const z = Math.round(p[1]);
      if (!clearOf(x, z) || !awayFromOtherPipes(l, x, z)) continue;
      slots.push([x, z]);
      taken.push([x, z]);
    }
  }
  return slots;
}

/** Tiles within `PIPE_SPUR_CLEAR` of a pipeline, except within `PIPE_SLOT_RADIUS` of a crossing slot. */
function buildPipeSpurClear(map: GameMapLike): Uint8Array {
  const size = map.size;
  const out = new Uint8Array(size * size);
  for (const l of map.worldGraph?.links || []) {
    if (l.cls === 'pipeline' && l.path.length >= 2) stampPath(out, size, l.path, PIPE_SPUR_CLEAR);
  }
  const open = new Uint8Array(size * size);
  for (const [x, z] of findPipeCrossingSlots(map)) stampDisk(open, size, x, z, PIPE_SLOT_RADIUS);
  for (let i = 0; i < out.length; i++) if (open[i]) out[i] = 0;
  return out;
}

/**
 * Tiles within `PIPE_SPUR_CLEAR` of a pipeline and within `PIPE_BRIDGE_GUARD` of a planned network
 * pipe bridge or a pipeline end: no road there is split for a spur join.
 */
function buildPipeJoinGuard(map: GameMapLike): Uint8Array {
  const size = map.size;
  const out = new Uint8Array(size * size);
  const guard = new Uint8Array(size * size);
  for (const st of map.utilityPlan?.sites || []) {
    if (st.type === 'pipeBridge') stampDisk(guard, size, st.tx, st.tz, PIPE_BRIDGE_GUARD);
  }
  for (const l of map.worldGraph?.links || []) {
    if (l.cls !== 'pipeline' || l.path.length < 2) continue;
    stampPath(out, size, l.path, PIPE_SPUR_CLEAR);
    const a = l.path[0];
    const b = l.path[l.path.length - 1];
    stampDisk(guard, size, a[0], a[1], PIPE_BRIDGE_GUARD);
    stampDisk(guard, size, b[0], b[1], PIPE_BRIDGE_GUARD);
  }
  for (let i = 0; i < out.length; i++) if (!guard[i]) out[i] = 0;
  return out;
}

/** Whether any point along `path` (half-tile steps) falls on a set tile of `mask`. */
function pathTouches(mask: Uint8Array, size: number, path: ReadonlyArray<readonly [number, number]>): boolean {
  for (let s = 0; s + 1 < path.length; s++) {
    const [ax, az] = path[s];
    const [bx, bz] = path[s + 1];
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(bz - az)) * 2));
    for (let k = 0; k <= steps; k++) {
      const tx = Math.round(ax + ((bx - ax) * k) / steps);
      const tz = Math.round(az + ((bz - az) * k) / steps);
      if (tx >= 0 && tx < size && tz >= 0 && tz < size && mask[tz * size + tx]) return true;
    }
  }
  return false;
}

/** See `PlanContext.spurJoin`. */
function buildSpurJoinMask(map: GameMapLike): Uint8Array {
  const size = map.size;
  const N = size * size;
  const graph = map.worldGraph;
  const radii = districtRadiusByPlaceId(graph, map.urbanDistricts || []);
  const reach = new Uint8Array(N);
  for (const pl of graph?.places || []) {
    if (pl.kind === 'resource') continue;
    const r =
      pl.kind === 'base'
        ? BASE_ROAD_REACH
        : pl.kind === 'district'
          ? (radii.get(pl.id) ?? 0) + DISTRICT_ROAD_MARGIN
          : CROSSING_END_REACH;
    if (pl.kind === 'base') stampSquare(reach, size, Math.round(pl.tx), Math.round(pl.tz), Math.floor(r));
    else stampDisk(reach, size, pl.tx, pl.tz, r);
  }
  const settlement = new Set<number>();
  for (const pl of graph?.places || []) if (pl.kind === 'base' || pl.kind === 'district') settlement.add(pl.id);
  // Roads that pass a pipeline are not split for a spur: the split re-rounds the host path
  // (`subPolyline`), which can move a crossing run and lose the network's pipe bridge.
  const pipeNear = buildPipeJoinGuard(map);
  const protectedNear = new Uint8Array(N);
  const otherNear = new Uint8Array(N);
  for (const l of graph?.links || []) {
    if ((l.cls !== 'highway' && l.cls !== 'arterial') || l.state !== 'intact' || l.path.length < 2) continue;
    const keep = (settlement.has(l.from) && settlement.has(l.to)) || pathTouches(pipeNear, size, l.path);
    stampPath(keep ? protectedNear : otherNear, size, l.path, ROAD_JOIN_DIST);
  }
  const out = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (map.biomes[i] !== BIOME.ASPHALT || pipeNear[i]) continue;
    if (reach[i] || (otherNear[i] && !protectedNear[i])) out[i] = 1;
  }
  return out;
}

/** 4-connected BFS distance from the seed tiles over the whole map. */
function bfsFromSeeds(size: number, seeds: readonly number[]): Uint16Array {
  const N = size * size;
  const dist = new Uint16Array(N).fill(FIELD_DIST_UNREACHABLE);
  const q = new Int32Array(N);
  let tail = 0;
  for (const idx of seeds) {
    if (dist[idx] !== 0) {
      dist[idx] = 0;
      q[tail++] = idx;
    }
  }
  for (let head = 0; head < tail; head++) {
    const cur = q[head];
    const cx = cur % size;
    const nd = dist[cur] + 1;
    if (cx + 1 < size && dist[cur + 1] === FIELD_DIST_UNREACHABLE) {
      dist[cur + 1] = nd;
      q[tail++] = cur + 1;
    }
    if (cx > 0 && dist[cur - 1] === FIELD_DIST_UNREACHABLE) {
      dist[cur - 1] = nd;
      q[tail++] = cur - 1;
    }
    if (cur + size < N && dist[cur + size] === FIELD_DIST_UNREACHABLE) {
      dist[cur + size] = nd;
      q[tail++] = cur + size;
    }
    if (cur >= size && dist[cur - size] === FIELD_DIST_UNREACHABLE) {
      dist[cur - size] = nd;
      q[tail++] = cur - size;
    }
  }
  return dist;
}

/** Distance (BFS tiles) to the maglev route, built on first use. */
function maglevDistance(ctx: PlanContext): Uint16Array {
  if (ctx.maglevDist) return ctx.maglevDist;
  const { size } = ctx;
  const seeds: number[] = [];
  for (const p of ctx.map.maglevRoute || []) {
    seeds.push(clampInt(Math.round(p.tz), 0, size - 1) * size + clampInt(Math.round(p.tx), 0, size - 1));
  }
  ctx.maglevDist = bfsFromSeeds(size, seeds);
  return ctx.maglevDist;
}

/** Distance (BFS tiles) to the nearest intact link of a utility class, built on first use per class. */
function utilityDistance(ctx: PlanContext, cls: string): Uint16Array {
  const cached = ctx.utilityDist.get(cls);
  if (cached) return cached;
  const { size } = ctx;
  const mask = new Uint8Array(size * size);
  for (const l of ctx.map.worldGraph?.links || []) {
    if (l.cls === cls && l.state === 'intact' && l.path.length >= 2) stampPath(mask, size, l.path, 0.75);
  }
  const seeds: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) seeds.push(i);
  const dist = bfsFromSeeds(size, seeds);
  ctx.utilityDist.set(cls, dist);
  return dist;
}

function evaluateField(ctx: PlanContext, fieldId: FieldId, tx: number, tz: number, idx: number): number {
  const { map, fields, size } = ctx;
  const b = map.biomes[idx];
  switch (fieldId) {
    case 'flat':
      return fields.slope[idx] <= 0.15 ? 1 : 0;
    case 'gentleSlope':
      return fields.slope[idx] > 0.15 && fields.slope[idx] <= 0.45 ? 1 : 0;
    case 'steepSlope':
      return fields.slope[idx] > 0.45 ? 1 : 0;
    case 'nearWater': {
      const d = fields.distToWater[idx];
      return d === FIELD_DIST_UNREACHABLE || d > 12 ? 0 : (13 - d) / 12;
    }
    case 'onWater':
      return isWet(b) ? 1 : 0;
    case 'shore': {
      const d = fields.distToWater[idx];
      return d >= 1 && d <= 3 ? 1 : 0;
    }
    case 'nearCliff': {
      const d = fields.distToCliff[idx];
      return d === FIELD_DIST_UNREACHABLE || d > 8 ? 0 : (9 - d) / 8;
    }
    case 'nearRoad': {
      const d = fields.distToRoad[idx];
      return d === 0 || d === FIELD_DIST_UNREACHABLE || d > 12 ? 0 : (13 - d) / 12;
    }
    case 'onRoad':
      return b === BIOME.ASPHALT || fields.distToRoad[idx] === 0 ? 1 : 0;
    case 'nearDistrict': {
      const d = fields.distToDistrict[idx];
      return d === FIELD_DIST_UNREACHABLE || d > 14 ? 0 : (15 - d) / 14;
    }
    case 'offDistrict':
      return fields.distToDistrict[idx] > 12 ? 1 : 0;
    case 'nearSpawn': {
      for (const s of map.spawns || []) if ((s.tx - tx) * (s.tx - tx) + (s.tz - tz) * (s.tz - tz) < 26 * 26) return 1;
      return 0;
    }
    case 'spawnZone':
      return ctx.keepout[idx] ? 1 : 0;
    case 'resourceKeepout':
      return ctx.resourceKeepout[idx] ? 1 : 0;
    case 'lane':
      return fields.lanes[idx] ? 1 : 0;
    case 'highGround':
      return map.heights[idx] >= 0.6 ? 1 : 0;
    case 'lowGround':
      return map.heights[idx] <= 0.1 ? 1 : 0;
    case 'contested': {
      if (fields.spawnPathDistances.length < 2) return 0;
      let d1 = FIELD_DIST_UNREACHABLE;
      let d2 = FIELD_DIST_UNREACHABLE;
      for (let s = 0; s < fields.spawnPathDistances.length; s++) {
        const d = fields.spawnPathDistances[s][idx];
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
      if (d1 >= FIELD_DIST_UNREACHABLE || d2 >= FIELD_DIST_UNREACHABLE || d2 === 0) return 0;
      const ratio = (d2 - d1) / Math.max(1, d1 + d2);
      return ratio <= 0.15 ? 1 - ratio * 4 : 0;
    }
    case 'midMap': {
      const half = size * 0.5;
      const d2 = (tx - half) * (tx - half) + (tz - half) * (tz - half);
      const maxR2 = size * 0.28 * (size * 0.28);
      return d2 <= maxR2 ? 1 - d2 / (maxR2 * 2) : 0;
    }
    case 'mapEdge': {
      const edge = Math.min(tx, size - 1 - tx, tz, size - 1 - tz);
      return edge <= 18 ? (19 - edge) / 19 : 0;
    }
    case 'nearMaglev': {
      if (!Array.isArray(map.maglevRoute) || map.maglevRoute.length === 0) return 0;
      const d = maglevDistance(ctx)[idx];
      return d <= MAGLEV_SITE_BAND ? (MAGLEV_SITE_BAND + 1 - d) / (MAGLEV_SITE_BAND + 1) : 0;
    }
    case 'offMaglev': {
      if (!Array.isArray(map.maglevRoute) || map.maglevRoute.length < 2) return 0;
      return maglevDistance(ctx)[idx] > MAGLEV_SITE_BAND ? 1 : 0;
    }
  }
}

function nearestSpawnSector(fields: MapFields, idx: number): number {
  let best = 0;
  let bestD = FIELD_DIST_UNREACHABLE;
  for (let s = 0; s < fields.spawnPathDistances.length; s++) {
    const d = fields.spawnPathDistances[s][idx];
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/**
 * Shortest 8-connected walk from the site to the nearest asphalt tile, over tiles a spur may pave:
 * dirt or marsh that is walkable, free of committed sites, outside spawn build zones, resource keep-outs and
 * pipeline corridors, not pinched between water, and within a 0.55 climb per step. Returns the path
 * `[road ... site]` or null.
 */
function findSpurPath(ctx: PlanContext, siteTx: number, siteTz: number): Array<[number, number]> | null {
  const { map, size, occupied, blocked } = ctx;
  const { biomes, heights, walkGrid } = map;
  const start = siteTz * size + siteTx;
  if (biomes[start] === BIOME.ASPHALT) return null;
  // The spur's last leg runs to the site centre: a centre within 1.5 tiles of a pipeline puts the
  // spur within the 1.25 tiles `findPipelineCrossings` reads as a crossing, allowed only at a slot.
  if (ctx.pipeCorridor[start] && ctx.pipeSpurClear[start]) return null;
  const minX = Math.max(2, siteTx - SCENE_SPUR_MAX_STEPS);
  const maxX = Math.min(size - 3, siteTx + SCENE_SPUR_MAX_STEPS);
  const minZ = Math.max(2, siteTz - SCENE_SPUR_MAX_STEPS);
  const maxZ = Math.min(size - 3, siteTz + SCENE_SPUR_MAX_STEPS);
  const stamp = ++ctx.stamp;
  const { visit, parent, queue } = ctx;
  const dist = ctx.depth;
  visit[start] = stamp;
  parent[start] = -1;
  dist[start] = 0;
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  const nearBlocked = (x: number, z: number): boolean => {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bx = x + dx;
        const bz = z + dz;
        if (bx >= 0 && bx < size && bz >= 0 && bz < size && blocked[bz * size + bx]) return true;
      }
    }
    return false;
  };
  let goal = -1;
  while (head < tail) {
    const cur = queue[head++];
    ctx.expansions++;
    const dCur = dist[cur];
    if (dCur > 0 && biomes[cur] === BIOME.ASPHALT) {
      goal = cur;
      break;
    }
    if (dCur >= SCENE_SPUR_MAX_STEPS) continue;
    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < 8; d++) {
      const ox = d < 4 ? (d === 0 ? 1 : d === 1 ? -1 : 0) : d === 4 || d === 6 ? 1 : -1;
      const oz = d < 4 ? (d === 2 ? 1 : d === 3 ? -1 : 0) : d === 4 || d === 5 ? 1 : -1;
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
      const nIdx = nz * size + nx;
      if (visit[nIdx] === stamp) continue;
      const b = biomes[nIdx];
      if (b === BIOME.ASPHALT) {
        if (!ctx.spurJoin[nIdx] || nearBlocked(nx, nz) || ctx.utilityClear[nIdx]) continue;
      } else {
        if ((b !== BIOME.DIRT && b !== BIOME.MARSH) || walkGrid[nIdx] !== 1) continue;
        if (occupied[nIdx] || ctx.buildZone[nIdx] || ctx.resourceKeepout[nIdx] || ctx.pipeSpurClear[nIdx]) continue;
        if (ctx.utilityClear[nIdx]) continue;
        if (ctx.crystal[nIdx] || ctx.structureKeepout[nIdx]) continue;
        const farFromSite = (nx - siteTx) * (nx - siteTx) + (nz - siteTz) * (nz - siteTz) > 5;
        if (farFromSite && nearBlocked(nx, nz)) continue;
        if (ctx.pinchedWet[nIdx]) continue;
        if (Math.abs(heights[nIdx] - heights[cur]) > 0.55) continue;
      }
      if (ox !== 0 && oz !== 0) {
        const ab = biomes[cz * size + nx];
        const zb = biomes[nz * size + cx];
        const paveable = (v: number): boolean => v === BIOME.DIRT || v === BIOME.MARSH || v === BIOME.ASPHALT;
        if (!paveable(ab) || !paveable(zb)) continue;
      }
      visit[nIdx] = stamp;
      parent[nIdx] = cur;
      dist[nIdx] = dCur + 1;
      queue[tail++] = nIdx;
    }
  }
  if (goal < 0) return null;
  const path: Array<[number, number]> = [];
  for (let cur = goal; cur >= 0; cur = cur === start ? -1 : parent[cur]) {
    path.push([cur % size, Math.floor(cur / size)]);
  }
  return path;
}

/**
 * Lower bound on the spur length from each tile: an 8-connected BFS from the join tiles over the tiles
 * a spur may pave, before any site is committed (committed sites only make spurs longer). Built once.
 */
function spurReachField(ctx: PlanContext): Uint16Array {
  if (ctx.spurReach) return ctx.spurReach;
  const { map, size } = ctx;
  const { biomes, heights, walkGrid } = map;
  const N = size * size;
  const dist = new Uint16Array(N).fill(FIELD_DIST_UNREACHABLE);
  const q = new Int32Array(N);
  let tail = 0;
  for (let i = 0; i < N; i++) {
    if (ctx.spurJoin[i] && !ctx.utilityClear[i]) {
      dist[i] = 0;
      q[tail++] = i;
    }
  }
  const paveable = (idx: number): boolean => {
    const b = biomes[idx];
    if ((b !== BIOME.DIRT && b !== BIOME.MARSH) || walkGrid[idx] !== 1) return false;
    if (ctx.buildZone[idx] || ctx.resourceKeepout[idx] || ctx.pipeSpurClear[idx] || ctx.utilityClear[idx]) return false;
    if (ctx.crystal[idx] || ctx.structureKeepout[idx]) return false;
    return !ctx.pinchedWet[idx];
  };
  const ok = new Int8Array(N).fill(-1);
  for (let head = 0; head < tail; head++) {
    const cur = q[head];
    const cx = cur % size;
    const cz = (cur - cx) / size;
    const nd = dist[cur] + 1;
    if (nd > SCENE_SPUR_MAX_STEPS) continue;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 2 || nx > size - 3 || nz < 2 || nz > size - 3) continue;
        const n = nz * size + nx;
        if (dist[n] !== FIELD_DIST_UNREACHABLE) continue;
        if (ok[n] < 0) ok[n] = paveable(n) ? 1 : 0;
        if (!ok[n] || Math.abs(heights[n] - heights[cur]) > 0.55) continue;
        dist[n] = nd;
        q[tail++] = n;
      }
    }
  }
  ctx.spurReach = dist;
  return dist;
}

/** Whether a spur from `(tx, tz)` could reach a join tile within `SCENE_SPUR_MAX_STEPS`. */
function spurMayReach(ctx: PlanContext, tx: number, tz: number): boolean {
  const field = spurReachField(ctx);
  const { size } = ctx;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx;
      const z = tz + dz;
      if (x < 0 || x >= size || z < 0 || z >= size) continue;
      if (field[z * size + x] + (dx || dz ? 1 : 0) <= SCENE_SPUR_MAX_STEPS) return true;
    }
  }
  return false;
}

/** Biome a tile will have once this site's pad and spur are painted. */
type VirtualBiome = (idx: number) => number;

interface PartCheck {
  /** Tiles already taken by this site's own parts. */
  taken: Set<number>;
  scenic: boolean;
  vb: VirtualBiome;
  /** This site's spur, for the clearance of blocking parts. */
  spur: Array<[number, number]> | null;
  siteTx: number;
  siteTz: number;
  /** Relax lane clearance (passable parts only). */
  offLane: boolean;
  /** Extra mask a part must avoid (e.g. a severed link's own core excluded). */
  linkCore: Uint8Array;
}

/** Whether `propType` may stand on `(tx, tz)` for this site. */
function canPlacePart(
  ctx: PlanContext,
  check: PartCheck,
  propType: string,
  blocking: boolean,
  tx: number,
  tz: number,
  surface: PartSurface
): boolean {
  const { map, size } = ctx;
  if (tx < 3 || tx >= size - 3 || tz < 3 || tz >= size - 3) return false;
  const idx = tz * size + tx;
  if (check.taken.has(idx) || ctx.occupied[idx] || ctx.anchorClear[idx] || ctx.crystal[idx]) return false;
  if (ctx.resourceKeepout[idx]) return false;
  if (check.scenic ? ctx.keepout[idx] : ctx.buildZone[idx]) return false;
  if (blocking) {
    if (ctx.fields.lanes[idx] || check.linkCore[idx]) return false;
    if (check.spur && check.spur.length >= 2) {
      const ddx = tx - check.siteTx;
      const ddz = tz - check.siteTz;
      if (ddx * ddx + ddz * ddz > 2.25 * 2.25 && distanceToPath(tx, tz, check.spur) <= 1.15) return false;
    }
  }
  const b = check.vb(idx);
  const walkable = map.walkGrid[idx] === 1;
  switch (surface) {
    case 'asphalt_overhead':
      return !blocking && (b === BIOME.ASPHALT || b === BIOME.DIRT) && walkable;
    case 'concrete_floor':
      return !blocking && (b === BIOME.CONCRETE || b === BIOME.DIRT) && walkable;
    case 'water':
      return b === BIOME.WATER;
    case 'water_or_seep':
      return isWet(b);
    case 'bank':
      return (b === BIOME.DIRT || b === BIOME.MARSH) && walkable;
    default:
      break;
  }
  if (b !== BIOME.DIRT && b !== BIOME.MARSH && !(CONCRETE_PAD_LAND_PROPS.has(propType) && b === BIOME.CONCRETE)) {
    return false;
  }
  if (!walkable) return false;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nb = map.biomes[(tz + dz) * size + (tx + dx)];
      if (nb === BIOME.RAMP || nb === BIOME.FORD) return false;
    }
  }
  // A blocking prop wider than a tile blocks its whole footprint in the simulation: every tile of it
  // must be as free as the centre.
  if (blocking && blockingFootprintSize(propType) > 1) {
    for (const fIdx of blockingFootprintTiles(propType, tx, tz, size)) {
      if (fIdx === idx) continue;
      const fx = fIdx % size;
      const fz = (fIdx - fx) / size;
      if (fx < 3 || fx >= size - 3 || fz < 3 || fz >= size - 3) return false;
      if (check.taken.has(fIdx) || ctx.occupied[fIdx] || ctx.anchorClear[fIdx] || ctx.crystal[fIdx]) return false;
      if (ctx.resourceKeepout[fIdx] || ctx.fields.lanes[fIdx] || check.linkCore[fIdx]) return false;
      if (check.scenic ? ctx.keepout[fIdx] : ctx.buildZone[fIdx]) return false;
      if (map.walkGrid[fIdx] !== 1) return false;
      const fb = check.vb(fIdx);
      if (fb !== BIOME.DIRT && fb !== BIOME.MARSH && fb !== BIOME.CONCRETE) return false;
    }
  }
  return true;
}

function partScale(part: PartSpec): number {
  return Array.isArray(part.scale) ? (part.scale[0] + part.scale[1]) * 0.5 : (part.scale ?? 1.0);
}

/** A site that has passed every check, ready to commit. */
interface SiteDraft {
  kit: SceneKit;
  tx: number;
  tz: number;
  yaw: number;
  zone: ZoneId;
  parts: PlannedPart[];
  emitters: PlannedEmitter[];
  padTiles: number[];
  padBiome: number;
  padHeight: number;
  /** Spur `[road ... site]` and the tiles it paints (outside the pad core). */
  spur: Array<[number, number]> | null;
  spurPaint: number[];
  footprint: number[];
  /** On-road kits and anchor kits stand on a road link instead of a spur. */
  onRoad: boolean;
  placeId: number | null;
  name: string;
  anchorId?: string | number;
  /** Feeds for the kit's needs, planned before commit. */
  taps: TapPlan[];
}

/** Plan the parts of a kit around `(cx, cz)` facing `(fx, fz)`. Returns null when a mandatory part fails. */
function planKitParts(
  ctx: PlanContext,
  kit: SceneKit,
  cx: number,
  cz: number,
  fx: number,
  fz: number,
  check: PartCheck
): { parts: PlannedPart[]; emitters: PlannedEmitter[] } | null {
  const rx = -fz;
  const rz = fx;
  const siteYaw = vectorToYaw(fx, fz);
  const parts: PlannedPart[] = [];
  const place = (part: PartSpec, mandatory: boolean, sign: boolean): boolean => {
    const blocking = !isPartPassable(part);
    if (kit.blocking === 'none' && blocking) return !mandatory;
    const tx = clampInt(Math.round(cx + rx * part.dx + fx * part.dz), 3, ctx.size - 4);
    const tz = clampInt(Math.round(cz + rz * part.dx + fz * part.dz), 3, ctx.size - 4);
    if (!kit.rule && ctx.structureKeepout[tz * ctx.size + tx]) return !mandatory;
    if (!canPlacePart(ctx, check, part.propType, blocking, tx, tz, part.surface ?? 'land')) return !mandatory;
    check.taken.add(tz * ctx.size + tx);
    parts.push({
      propType: part.propType,
      tx,
      tz,
      yaw: siteYaw + (part.dyaw ?? 0),
      scale: partScale(part),
      blocking,
      sign,
    });
    return true;
  };
  if (!place(kit.nucleus, true, false)) return null;
  for (const sat of kit.satellites) if (!place(sat, !sat.optional, false)) return null;
  for (const sign of kit.signs) {
    place(
      {
        propType: sign.propType ?? (isSolarpunkMap(ctx.map) ? 'spBotanicalSignpost' : 'cantileverSignMast'),
        dx: sign.dx,
        dz: sign.dz,
        dyaw: sign.dyaw,
        surface: 'land',
        optional: true,
      },
      false,
      true
    );
  }
  const emitters: PlannedEmitter[] = kit.emitters.map((em) => ({
    tx: clampInt(Math.round(cx + rx * em.dx + fx * em.dz), 2, ctx.size - 3),
    tz: clampInt(Math.round(cz + rz * em.dx + fz * em.dz), 2, ctx.size - 3),
    dx: 0,
    dz: 0,
    kind: em.kind,
    intensity: em.intensity ?? 0.85,
    ...(em.color ? { color: em.color } : {}),
    ...(em.sound ? { sound: em.sound } : {}),
  }));
  return { parts, emitters };
}

/** Sites placed per kit by the general scan, by tier: the share of the scenic budget each kit asks for. */
/**
 * Kinds of scene a themed map reaches before it stops drawing the shared small-kit tail (#55, #78): two
 * above the #55 kit minimum, so a map short of room in its theme still shows a dozen kinds.
 */
const SCENE_TAIL_KITS_FLOOR = 12;

const TIER_WEIGHT: Readonly<Record<'hero' | 'major' | 'minor', number>> = { hero: 2, major: 4, minor: 5 };

interface Candidate {
  /** Index in the base candidate list. */
  bi: number;
  tx: number;
  tz: number;
  idx: number;
  zone: ZoneId;
  owner: number;
}

/** Base candidates shared by every kit on walkable outskirts outside the keep-outs. */
function collectBaseCandidates(ctx: PlanContext): Candidate[] {
  const { size, map } = ctx;
  const out: Candidate[] = [];
  // On a second pass, existing pads, spurs and sloping terrain can leave a
  // single flat centre within reach of both feeds. Include even rows and
  // columns too, subject to the same footprint, clearance and tap checks.
  const stride = map.worldGraph?.places.some((place) => place.kind === 'scene') ? 1 : CANDIDATE_STRIDE;
  for (let tz = 5; tz < size - 5; tz += stride) {
    for (let tx = 5; tx < size - 5; tx += stride) {
      const idx = tz * size + tx;
      if (!ctx.outskirts[idx] || ctx.structureKeepout[idx] || ctx.keepout[idx]) continue;
      const zone = getZoneAt(map.zones, tx, tz);
      if (!zone) continue;
      out.push({ bi: out.length, tx, tz, idx, zone, owner: nearestSpawnSector(ctx.fields, idx) });
    }
  }
  return out;
}

/**
 * The kit's footprint tiles at a candidate, or null when one is taken, in a keep-out, wet (except a
 * shore kit's water side), cliff, ramp, ford or road (except for on-road kits), or when the ground is
 * too uneven for the kit's pad. A footprint may cross a lane: only blocking parts and pads must stay
 * off lanes, and each is checked on its own tile. Cheap: checked before the spur search.
 */
function footprintAt(ctx: PlanContext, kit: SceneKit, cand: Candidate): number[] | null {
  const { map, size } = ctx;
  const [fpW, fpH] = kit.site.footprint;
  const halfW = Math.max(1, Math.floor(fpW * 0.5));
  const halfH = Math.max(1, Math.floor(fpH * 0.5));
  const onRoad = kit.nucleus.surface === 'asphalt_overhead';
  const footprint: number[] = [];
  let minH = Infinity;
  let maxH = -Infinity;
  for (let dz = -halfH; dz <= halfH; dz++) {
    for (let dx = -halfW; dx <= halfW; dx++) {
      const ptx = cand.tx + dx;
      const ptz = cand.tz + dz;
      if (ptx < 3 || ptx >= size - 3 || ptz < 3 || ptz >= size - 3) return null;
      const pIdx = ptz * size + ptx;
      if (ctx.occupied[pIdx] || ctx.resourceKeepout[pIdx] || ctx.structureKeepout[pIdx] || ctx.keepout[pIdx])
        return null;
      const pb = map.biomes[pIdx];
      const centre = dx === 0 && dz === 0;
      const shoreWater = kit.nucleus.surface === 'bank' && !centre && isWet(pb);
      if ((!shoreWater && isWet(pb)) || pb === BIOME.CLIFF || pb === BIOME.RAMP || pb === BIOME.FORD) return null;
      if (!onRoad && pb === BIOME.ASPHALT) return null;
      const h = map.heights[pIdx];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      footprint.push(pIdx);
    }
  }
  const hasPad = kit.ground.padRadius > 0 && kit.ground.padBiome !== undefined && kit.ground.padBiome !== 'none';
  if (hasPad && maxH - minH > 0.65) return null;
  if (onRoad && !hasRoadLinkNear(map, cand.tx, cand.tz)) return null;
  return footprint;
}

/** Check a general (non-anchor) site at a candidate whose footprint passed; returns a draft or null. */
function draftGeneralSite(ctx: PlanContext, kit: SceneKit, cand: Candidate, footprint: number[]): SiteDraft | null {
  const { map, size } = ctx;
  const onRoad = kit.nucleus.surface === 'asphalt_overhead';
  const hasPad = kit.ground.padRadius > 0 && kit.ground.padBiome !== undefined && kit.ground.padBiome !== 'none';

  const needsFeed = Array.isArray(kit.needs) && kit.needs.length > 0;
  // Spur: routed over paveable tiles to the nearest asphalt; on-road kits stand on their road instead.
  let spur: Array<[number, number]> | null = null;
  const spurPaint: number[] = [];
  const roadServed = kit.access === 'highway' || kit.access === 'arterial' || kit.access === 'track';
  if (roadServed && !onRoad) {
    spur = findSpurPath(ctx, cand.tx, cand.tz);
    if (!spur || spur.length < 2) return null;
  }

  // Pad tiles and their flattened height; a pad never touches a lane.
  const padTiles: number[] = [];
  let padBiome = BIOME.DIRT;
  let padHeight = map.heights[cand.idx];
  if (hasPad) {
    padBiome =
      kit.ground.padBiome === 'concrete'
        ? BIOME.CONCRETE
        : kit.ground.padBiome === 'asphalt'
          ? BIOME.ASPHALT
          : BIOME.DIRT;
    const pr = kit.ground.padRadius;
    let hSum = 0;
    for (let dz = -pr; dz <= pr; dz++) {
      for (let dx = -pr; dx <= pr; dx++) {
        const ptx = cand.tx + dx;
        const ptz = cand.tz + dz;
        if (ptx < 3 || ptx >= size - 3 || ptz < 3 || ptz >= size - 3) continue;
        const pIdx = ptz * size + ptx;
        const b = map.biomes[pIdx];
        if (b !== BIOME.DIRT && b !== BIOME.MARSH) continue;
        if (ctx.fields.lanes[pIdx]) return null;
        // Asphalt beside a pipeline would widen its road crossing and move the planned pipe bridge off it.
        if (padBiome === BIOME.ASPHALT && ctx.pipeCorridor[pIdx]) continue;
        hSum += map.heights[pIdx];
        padTiles.push(pIdx);
      }
    }
    if (padTiles.length > 0) padHeight = hSum / padTiles.length;
  }
  const padSet = new Set(padTiles);

  // Paint list: every spur tile outside the pad core must be paintable, or the site is rejected (no holes).
  if (spur && kit.access !== 'track') {
    const coreR = Math.max(1, kit.ground.padRadius);
    for (let i = 0; i < spur.length; i++) {
      const [stx, stz] = spur[i];
      const sIdx = stz * size + stx;
      if ((stx - cand.tx) * (stx - cand.tx) + (stz - cand.tz) * (stz - cand.tz) <= coreR * coreR) continue;
      const b = map.biomes[sIdx];
      if (b === BIOME.ASPHALT) continue;
      if ((b !== BIOME.DIRT && b !== BIOME.MARSH) || padSet.has(sIdx)) return null;
      spurPaint.push(sIdx);
    }
  }
  const paintSet = new Set(spurPaint);
  const vb: VirtualBiome = (idx) => (padSet.has(idx) ? padBiome : paintSet.has(idx) ? BIOME.ASPHALT : map.biomes[idx]);

  // Facing: toward water for shore kits, along the road for on-road kits, else up the spur, else the map centre.
  let fx = 0;
  let fz = 1;
  const water = kit.site.want.some(([f]) => f === 'shore')
    ? waterFacingVector(map.biomes, size, cand.tx, cand.tz)
    : null;
  if (water) {
    [fx, fz] = water;
  } else if (onRoad) {
    [fx, fz] = roadForwardVector(map.biomes, size, cand.tx, cand.tz);
  } else {
    const [jx, jz] = spur && spur.length >= 2 ? spur[Math.max(0, spur.length - 3)] : [size * 0.5, size * 0.5];
    const vx = jx - cand.tx;
    const vz = jz - cand.tz;
    const len = sqrtApprox(vx * vx + vz * vz);
    if (len > 0.2) {
      fx = vx / len;
      fz = vz / len;
    }
  }
  const check: PartCheck = {
    taken: new Set<number>(),
    scenic: true,
    vb,
    spur: spur ? simplifyPolyline(spur) : null,
    siteTx: cand.tx,
    siteTz: cand.tz,
    offLane: kit.blocking === 'offLane',
    linkCore: ctx.linkCore,
  };
  const planned = planKitParts(ctx, kit, cand.tx, cand.tz, fx, fz, check);
  if (!planned) return null;
  let taps: TapPlan[] = [];
  if (needsFeed) {
    const siteTiles = new Set<number>([...footprint, ...padTiles, ...check.taken]);
    const plannedTaps = planTapGeometry(ctx, kit, cand.tx, cand.tz, siteTiles);
    if (!plannedTaps) return null;
    taps = plannedTaps;
  }
  return {
    taps,
    kit,
    tx: cand.tx,
    tz: cand.tz,
    yaw: vectorToYaw(fx, fz),
    zone: cand.zone,
    parts: planned.parts,
    emitters: planned.emitters,
    padTiles,
    padBiome,
    padHeight,
    spur,
    spurPaint,
    footprint,
    onRoad,
    placeId: null,
    name: kit.name || kit.id,
  };
}

function hasRoadLinkNear(map: GameMapLike, tx: number, tz: number): boolean {
  for (const l of map.worldGraph?.links || []) {
    if ((l.cls === 'highway' || l.cls === 'arterial') && l.state === 'intact' && l.path.length >= 2) {
      if (distanceToPath(tx, tz, l.path) <= 2.5) return true;
    }
  }
  return false;
}

/** Commit a draft: paint terrain, add graph places and links, reserve tiles. */
function commitDraft(ctx: PlanContext, draft: SiteDraft, sites: PlannedSite[]): PlannedSite {
  const { map, size } = ctx;
  const graph = map.worldGraph;
  const changed: number[] = [];
  const paved = map.scenePavedTiles ?? (map.scenePavedTiles = []);
  if (draft.padBiome === BIOME.ASPHALT) {
    for (const idx of draft.padTiles) if (map.biomes[idx] !== BIOME.ASPHALT) paved.push(idx);
  }
  for (const idx of draft.spurPaint) if (map.biomes[idx] !== BIOME.ASPHALT) paved.push(idx);
  let terrainChanged = false;
  for (const idx of draft.padTiles) {
    if (map.biomes[idx] !== draft.padBiome || map.heights[idx] !== draft.padHeight || map.walkGrid[idx] !== 1) {
      terrainChanged = true;
    }
    map.biomes[idx] = draft.padBiome;
    map.heights[idx] = draft.padHeight;
    map.walkGrid[idx] = 1;
    if (draft.padBiome === BIOME.CONCRETE) map.buildGrid[idx] = 0;
    changed.push(idx);
  }
  for (const idx of draft.spurPaint) {
    if (map.biomes[idx] !== BIOME.ASPHALT || map.walkGrid[idx] !== 1) {
      terrainChanged = true;
    }
    map.biomes[idx] = BIOME.ASPHALT;
    map.walkGrid[idx] = 1;
    map.buildGrid[idx] = 1;
  }
  if (terrainChanged) {
    ctx.terrainWalkDirty = true;
    ctx.walkFieldEpoch++;
  }
  if (changed.length > 0) refreshCornerHeightsAround(map, changed);

  let placeId = draft.placeId;
  if (draft.spur) {
    // Join first, so the scene place can never be returned as its own road end.
    const [jx, jz] = draft.spur[0];
    const roadPlace = attachRoadEnd(graph, jx, jz, ctx.districtRadii, `Scene Junction ${graph.places.length + 1}`);
    const scenePlace = addPlace(graph, 'scene', draft.tx, draft.tz, draft.name);
    placeId = scenePlace.id;
    const path = simplifyPolyline(draft.spur);
    path[path.length - 1] = [draft.tx, draft.tz];
    addLink(
      graph,
      draft.kit.access === 'track' ? 'track' : 'arterial',
      roadPlace.id,
      scenePlace.id,
      path,
      [],
      'intact'
    );
    stampPath(ctx.linkCore, size, path.slice(0, Math.max(2, path.length)), 1.15);
    // Keep the pad core (2.25 tiles) open for the kit's own parts.
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz > 2.25 * 2.25) continue;
        const tx = draft.tx + dx;
        const tz = draft.tz + dz;
        if (tx >= 0 && tx < size && tz >= 0 && tz < size && map.biomes[tz * size + tx] !== BIOME.ASPHALT) {
          ctx.linkCore[tz * size + tx] = 0;
        }
      }
    }
  }

  const reserve = (idx: number): void => {
    if (!ctx.occupied[idx]) {
      ctx.occupied[idx] = 1;
      ctx.reserved.push(idx);
    }
  };
  for (const idx of draft.footprint) reserve(idx);
  for (const idx of draft.padTiles) reserve(idx);
  let blockedChanged = false;
  for (const p of draft.parts) {
    const idx = p.tz * size + p.tx;
    reserve(idx);
    if (p.blocking) {
      if (!ctx.blocked[idx] && map.walkGrid[idx]) blockedChanged = true;
      ctx.blocked[idx] = 1;
      for (const fIdx of blockingFootprintTiles(p.propType, p.tx, p.tz, size)) {
        reserve(fIdx);
        if (!ctx.blocked[fIdx] && map.walkGrid[fIdx]) blockedChanged = true;
        ctx.blocked[fIdx] = 1;
      }
    }
  }
  if (blockedChanged && !terrainChanged) ctx.walkFieldEpoch++;

  const w = map.tileToWorld(draft.tx, draft.tz);
  const kit = draft.kit;
  const site: SceneSite = {
    id: `scene_${kit.id}_${sites.length}`,
    kitId: kit.id,
    name: draft.name,
    zone: draft.zone,
    state: 'intact',
    tier: kit.tier,
    blocking: kit.blocking,
    access: kit.access,
    tx: draft.tx,
    tz: draft.tz,
    x: w.x,
    z: w.z,
    yaw: draft.yaw,
    footprint: [kit.site.footprint[0], kit.site.footprint[1]],
    placeId,
    spurLinkId: null,
    hostLinkId: null,
    utilityLinkIds: [],
    propIds: [],
    ...(kit.rule ? { rule: kit.rule } : {}),
    ...(isCoverHostKit(kit) && kit.coverField
      ? { coverRadius: kit.coverField.radius, coverDamageMult: kit.coverField.damageMult }
      : {}),
    ...(draft.anchorId !== undefined ? { anchorId: draft.anchorId } : {}),
    ...sceneSiteGroundAndSound(kit),
  };
  const planned: PlannedSite = { site, kit, parts: draft.parts, emitters: draft.emitters, unmetAtPlan: false };
  if (draft.taps.length > 0) planned.unmetAtPlan = !commitTaps(ctx, site, draft.taps);
  sites.push(planned);
  recordSite(ctx, site);
  return planned;
}

/** How one need of a site is fed. */
interface TapPlan {
  need: LinkClass;
  /** `line`: the site is beside the line and needs no tap. `split`: tap from a new junction on the host. `end`: tap from the host's end place. */
  mode: 'line' | 'split' | 'end';
  host: Link;
  jx: number;
  jz: number;
  endPlaceId: number | null;
  ex: number;
  ez: number;
}

/**
 * Plan a feed for each of the kit's needs at `(tx, tz)`, or null when one cannot be fed. A site within
 * `SCENE_FEED_ADJACENT_DIST` of a line of that class is fed by the line. Otherwise the tap leaves the
 * nearest line within `SCENE_TAP_MAX_DISTANCE`: from a new junction at the point nearest the site, or
 * from the line's end place when that point is within `TAP_HOST_END_GAP` of an end. The tap ends at
 * the footprint edge on a tile the site leaves free (for the utility planner's last pylon or valve),
 * never enters the base keep-out, and a pipeline tap never crosses a road or water. Pure: nothing is
 * changed until `commitTaps`.
 */
function planTapGeometry(
  ctx: PlanContext,
  kit: SceneKit,
  tx: number,
  tz: number,
  siteTiles: ReadonlySet<number>
): TapPlan[] | null {
  const { map, size } = ctx;
  const graph = map.worldGraph;
  const out: TapPlan[] = [];
  for (const need of kit.needs || []) {
    let host: Link | null = null;
    let hostD = SCENE_TAP_MAX_DISTANCE;
    for (const l of graph.links) {
      if (l.cls !== need || l.state !== 'intact' || l.path.length < 2) continue;
      const d = distanceToPath(tx, tz, l.path);
      if (d < hostD) {
        hostD = d;
        host = l;
      }
    }
    if (!host) return null;
    if (hostD <= SCENE_FEED_ADJACENT_DIST) {
      out.push({ need: need as LinkClass, mode: 'line', host, jx: tx, jz: tz, endPlaceId: null, ex: tx, ez: tz });
      continue;
    }
    const cum = polylineCumulative(host.path);
    const total = cum[cum.length - 1];
    const proj = projectOntoPolyline(host.path, cum, tx, tz);
    let mode: 'split' | 'end' = 'split';
    let jx = Math.round(proj.x);
    let jz = Math.round(proj.z);
    let endPlaceId: number | null = null;
    // A power line is split only where both halves keep two of its planned pylons (#45 row), and a
    // pipeline is not split next to a planned pipe bridge whose approaches would be cut in half.
    const splitKeepsPylons =
      need !== 'power' ||
      (pylonsNear(ctx, subPolyline(host.path, cum, 0, proj.s)) >= 2 &&
        pylonsNear(ctx, subPolyline(host.path, cum, proj.s, total)) >= 2);
    const splitClearsPipeBridges =
      need !== 'pipeline' ||
      !(ctx.map.utilityPlan?.sites || []).some(
        (st) =>
          st.type === 'pipeBridge' &&
          distanceToPath(st.tx, st.tz, host.path) <= PIPE_BRIDGE_SITE_REACH &&
          Math.abs(projectOntoPolyline(host.path, cum, st.tx, st.tz).s - proj.s) < PIPE_BRIDGE_SITE_REACH + 1
      );
    if (
      proj.s < TAP_HOST_END_GAP ||
      total - proj.s < TAP_HOST_END_GAP ||
      !splitKeepsPylons ||
      !splitClearsPipeBridges
    ) {
      const end = getPlaceById(graph, proj.s < total * 0.5 ? host.from : host.to);
      if (!end) return null;
      mode = 'end';
      endPlaceId = end.id;
      jx = Math.round(end.tx);
      jz = Math.round(end.tz);
    }
    const vx = tx - jx;
    const vz = tz - jz;
    const len = sqrtApprox(vx * vx + vz * vz);
    if (len > SCENE_TAP_MAX_DISTANCE + 4) return null;
    if (len < TAP_END_OFFSET + 2) {
      out.push({ need: need as LinkClass, mode: 'line', host, jx: tx, jz: tz, endPlaceId: null, ex: tx, ez: tz });
      continue;
    }
    let ex = -1;
    let ez = -1;
    // The last pylon or valve stands at or near the tap end: open, walkable land outside any district.
    const free = (idx: number): boolean => !siteTiles.has(idx) && !ctx.occupied[idx] && map.walkGrid[idx] === 1;
    const endOk = (cx: number, cz: number): boolean => {
      if (cx < 4 || cx >= size - 4 || cz < 4 || cz >= size - 4) return false;
      const cIdx = cz * size + cx;
      const b = map.biomes[cIdx];
      if (!free(cIdx) || (b !== BIOME.DIRT && b !== BIOME.MARSH)) return false;
      if (ctx.fields.distToDistrict[cIdx] === 0 || ctx.resourceKeepout[cIdx] || ctx.anchorClear[cIdx]) return false;
      let open = 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && free((cz + dz) * size + cx + dx)) open++;
      return open >= 4;
    };
    for (const off of TAP_END_OFFSETS) {
      const cx = clampInt(Math.round(tx - (vx / len) * off), 0, size - 1);
      const cz = clampInt(Math.round(tz - (vz / len) * off), 0, size - 1);
      // The end stays within the scene place's reach (`CROSSING_END_REACH`).
      if ((cx - tx) * (cx - tx) + (cz - tz) * (cz - tz) > CROSSING_END_REACH * CROSSING_END_REACH) continue;
      if (endOk(cx, cz)) {
        ex = cx;
        ez = cz;
        break;
      }
    }
    if (ex < 0) return null;
    const steps = Math.max(1, Math.ceil(len));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const px = clampInt(Math.round(jx + (ex - jx) * t), 0, size - 1);
      const pz = clampInt(Math.round(jz + (ez - jz) * t), 0, size - 1);
      const idx = pz * size + px;
      if (ctx.keepout[idx]) return null;
      if (need === 'pipeline' && k > 0 && (map.biomes[idx] === BIOME.ASPHALT || isWet(map.biomes[idx]))) return null;
    }
    out.push({ need: need as LinkClass, mode, host, jx, jz, endPlaceId, ex, ez });
  }
  return out;
}

/** Planned network pylons (`map.utilityPlan`) within `PYLON_PATH_REACH` of `path`. */
function pylonsNear(ctx: PlanContext, path: ReadonlyArray<readonly [number, number]>): number {
  if (path.length < 2) return 0;
  let n = 0;
  for (const st of ctx.map.utilityPlan?.sites || []) {
    if (st.type === 'utilityPowerPylon' && distanceToPath(st.tx, st.tz, path) <= PYLON_PATH_REACH) n++;
  }
  return n;
}

/** Add the planned taps to the graph. Returns false when a host can no longer be split there. */
function commitTaps(ctx: PlanContext, site: SceneSite, taps: readonly TapPlan[]): boolean {
  const graph = ctx.map.worldGraph;
  let allMet = true;
  for (const tap of taps) {
    if (tap.mode === 'line') continue;
    let fromId = tap.endPlaceId;
    if (tap.mode === 'split') {
      const junction = splitLinkAt(
        graph,
        tap.host,
        tap.jx,
        tap.jz,
        `Tap Junction ${graph.places.length + 1}`,
        TAP_HOST_END_GAP
      );
      if (!junction) {
        allMet = false;
        continue;
      }
      fromId = junction.id;
      for (const l of graph.links) {
        if (l.cls === tap.need && (l.from === junction.id || l.to === junction.id)) ctx.tapHosts.add(l);
      }
    }
    const from = fromId === null ? undefined : getPlaceById(graph, fromId);
    if (!from) {
      allMet = false;
      continue;
    }
    if (site.placeId === null) site.placeId = addPlace(graph, 'scene', site.tx, site.tz, site.name).id;
    const link = addLink(
      graph,
      tap.need,
      from.id,
      site.placeId,
      [
        [from.tx, from.tz],
        [tap.ex, tap.ez],
      ],
      [],
      'intact'
    );
    ctx.tapLinks.add(link);
  }
  return allMet;
}

/** Spacing check against same-kit sites and footprint separation against every committed site. */
function isClearOfSites(ctx: PlanContext, kit: SceneKit, tx: number, tz: number): boolean {
  const halfW = Math.max(1, Math.floor(kit.site.footprint[0] * 0.5));
  const spacing = kit.site.spacing * ctx.spacingScale;
  for (const s of ctx.sitesByKit.get(kit.id) || []) {
    if ((tx - s.tx) * (tx - s.tx) + (tz - s.tz) * (tz - s.tz) < spacing * spacing) return false;
  }
  const minSepFloor = ctx.spacingScale < 1 ? 5 : 6;
  const reach = Math.max(minSepFloor, halfW + ctx.maxSiteHalf + 2);
  const c0x = (tx - reach) >> 3;
  const c1x = (tx + reach) >> 3;
  const c0z = (tz - reach) >> 3;
  const c1z = (tz + reach) >> 3;
  for (let cz = c0z; cz <= c1z; cz++) {
    for (let cx = c0x; cx <= c1x; cx++) {
      for (const s of ctx.siteCells.get(siteCellKey(cx, cz)) || []) {
        const minSep = Math.max(minSepFloor, halfW + Math.ceil((s.footprint[0] || 2) * 0.5) + 2);
        if ((tx - s.tx) * (tx - s.tx) + (tz - s.tz) * (tz - s.tz) < minSep * minSep) return false;
      }
    }
  }
  return true;
}

function fieldSamples(ctx: PlanContext, count: number, fieldId: FieldId): Float32Array {
  let cache = ctx.fieldCache.get(fieldId);
  if (!cache) {
    cache = new Float32Array(count).fill(Number.NaN);
    ctx.fieldCache.set(fieldId, cache);
  }
  return cache;
}

// The first read uses the original double, subsequent reads the cached
// float. Keep the same lazy evaluation order for seed-stable ranking.
function candidateField(ctx: PlanContext, cache: Float32Array, fieldId: FieldId, c: Candidate): number {
  let v = cache[c.bi];
  if (Number.isNaN(v)) {
    v = evaluateField(ctx, fieldId, c.tx, c.tz, c.idx);
    cache[c.bi] = v;
  }
  return v;
}

// On skirmish presets, prefer a sign within the existing opening reveal.
// The base stand-off, exact projected sign check and resource lanes still
// take precedence. Scripted modes keep their bespoke approach views.
function openingSignScore(map: GameMapLike, dx: number, dz: number): number {
  return !map.isProcedural && !map.survival && !map.siege && !map.gauntlet && dx * dx + dz * dz <= 20 * 20 ? 10 : 0;
}

/** Score and order the candidates for one kit (best first, ties on tile index). */
function rankCandidates(
  ctx: PlanContext,
  kit: SceneKit,
  base: readonly Candidate[],
  salt: number,
  startView?: { tx: number; tz: number }
): Candidate[] {
  let kitZoneMask = 0;
  for (let i = 0; i < kit.zones.length; i++) {
    const zi = ZONE_INDEX_BY_ID[kit.zones[i]];
    if (zi !== undefined) kitZoneMask |= 1 << zi;
  }
  const nucleusPassable = isPartPassable(kit.nucleus);
  const spurServed =
    (kit.access === 'highway' || kit.access === 'arterial' || kit.access === 'track') &&
    kit.nucleus.surface !== 'asphalt_overhead';
  const coverChecks = isCoverHostKit(kit) ? (ctx.coverChecks ??= new Uint8Array(base.length)) : null;
  const veto = kit.site.veto;
  const want = kit.site.want;
  const vetoFields = veto.map((id) => fieldSamples(ctx, base.length, id));
  const wantedFields = want.map(([id]) => fieldSamples(ctx, base.length, id));
  const needs = kit.needs ?? [];
  const distances: Uint16Array[] = [];
  const offLaneKit = kit.blocking === 'offLane';
  const baseMeta = ctx.baseMeta;
  let baseSpurOk = ctx.baseSpurOk;
  if (spurServed && !baseSpurOk && baseMeta) {
    baseSpurOk = new Uint8Array(base.length);
    for (let i = 0; i < base.length; i++) {
      const c = base[i];
      if (spurMayReach(ctx, c.tx, c.tz)) baseSpurOk[i] = 1;
    }
    ctx.baseSpurOk = baseSpurOk;
  }
  const scoredBi = ctx.scoredBiBuf;
  const scoredVal = ctx.scoredValBuf;
  let count = 0;
  const useScratch = Boolean(scoredBi && scoredVal && scoredBi.length >= base.length);
  const fallbackScored: Array<{ c: Candidate; score: number }> | null = useScratch ? null : [];

  for (let bi = 0; bi < base.length; bi++) {
    const c = base[bi];
    if (baseMeta) {
      const meta = baseMeta[bi];
      if (!ctx.relaxed && kitZoneMask !== 0 && (meta & kitZoneMask) === 0) continue;
      if (offLaneKit && (meta & 0x100) !== 0) continue;
    } else {
      if (!ctx.relaxed && kitZoneMask !== 0 && ((1 << ZONE_INDEX_BY_ID[c.zone]) & kitZoneMask) === 0) continue;
      if (offLaneKit && (ctx.fields.lanes[c.idx] || ctx.resourceKeepout[c.idx])) continue;
    }
    if (ctx.occupied[c.idx]) continue;
    if (coverChecks) {
      // Spawn, salvage and hazard locations are fixed throughout a plan.
      // A newly committed objective invalidates both hits and misses.
      if (!coverChecks[bi]) coverChecks[bi] = isCoverFieldSpotClear(ctx.map, c.tx, c.tz, ctx.coverBlockers) ? 1 : 2;
      if (coverChecks[bi] === 2) continue;
    }
    if (!nucleusPassable && ctx.linkCore[c.idx]) continue;
    let vetoed = false;
    for (let i = 0; i < veto.length; i++) {
      if (candidateField(ctx, vetoFields[i], veto[i], c) > 0) {
        vetoed = true;
        break;
      }
    }
    if (vetoed) continue;
    // A kit that needs power or a pipeline stands within tap reach of one, or it would open abandoned.
    let unfed = false;
    for (let i = 0; i < needs.length; i++) {
      const distance = (distances[i] ??= utilityDistance(ctx, needs[i]));
      if (distance[c.idx] > SCENE_TAP_MAX_DISTANCE - 2) {
        unfed = true;
        break;
      }
    }
    if (unfed) continue;
    if (spurServed && !(baseSpurOk ? baseSpurOk[bi] : spurMayReach(ctx, c.tx, c.tz))) continue;
    let score = 1;
    for (let i = 0; i < want.length; i++) score += want[i][1] * candidateField(ctx, wantedFields[i], want[i][0], c);
    // Populate field caches in the original order, but sort only the tiles
    // actually in this spawn's frame when selecting its opening scene.
    if (startView && !isTileInStartViewport(startView.tx, startView.tz, c.tx, c.tz)) continue;
    if (startView) score += openingSignScore(ctx.map, c.tx - startView.tx, c.tz - startView.tz);
    score += hash2D(c.tx, c.tz, (ctx.map.seed ^ salt) >>> 0) * 0.01;
    if (useScratch) {
      scoredBi![count] = bi;
      scoredVal![bi] = score;
      count++;
    } else {
      fallbackScored!.push({ c, score });
    }
  }
  if (!useScratch) {
    fallbackScored!.sort((a, b) => b.score - a.score || a.c.idx - b.c.idx);
    return fallbackScored!.map((s) => s.c);
  }
  const indices: number[] = new Array(count);
  for (let i = 0; i < count; i++) indices[i] = scoredBi![i];
  indices.sort((a, b) => scoredVal![b] - scoredVal![a] || base[a].idx - base[b].idx);
  const out: Candidate[] = new Array(count);
  for (let i = 0; i < count; i++) out[i] = base[indices[i]];
  return out;
}

/**
 * Every tile of spawn (stx, stz)'s 16:9 start frame beyond the stand-off where `kit` may stand, best
 * first (#81). It always takes every tile, so a small kit
 * finds the narrow gaps a frame leaves. Fields are read directly, not from the plan's cache.
 */
function startViewCandidates(ctx: PlanContext, kit: SceneKit, stx: number, stz: number, salt: number): Candidate[] {
  const { size, map } = ctx;
  const nucleusPassable = isPartPassable(kit.nucleus);
  const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
  const reach = 48;
  const scored: Array<{ c: Candidate; score: number }> = [];
  // A footprint keeps three tiles off the map edge (`footprintAt`); the centre may stand one further in.
  const lo = 3 + Math.max(1, Math.floor(kit.site.footprint[0] * 0.5));
  for (let tz = Math.max(lo, stz - reach); tz <= Math.min(size - 1 - lo, stz + reach); tz++) {
    for (let tx = Math.max(lo, stx - reach); tx <= Math.min(size - 1 - lo, stx + reach); tx++) {
      if ((tx - stx) * (tx - stx) + (tz - stz) * (tz - stz) < keep2) continue;
      if (!isTileInStartViewport(stx, stz, tx, tz)) continue;
      const idx = tz * size + tx;
      if (!ctx.outskirts[idx] || ctx.structureKeepout[idx] || ctx.keepout[idx] || ctx.occupied[idx]) continue;
      if (kit.blocking === 'offLane' && (ctx.fields.lanes[idx] || ctx.resourceKeepout[idx])) continue;
      if (!nucleusPassable && ctx.linkCore[idx]) continue;
      const zone = getZoneAt(map.zones, tx, tz);
      if (!zone) continue;
      if (kit.site.veto.some((v) => evaluateField(ctx, v, tx, tz, idx) > 0)) continue;
      let score = 1;
      for (const [f, w] of kit.site.want) score += w * evaluateField(ctx, f, tx, tz, idx);
      score += openingSignScore(map, tx - stx, tz - stz);
      score += hash2D(tx, tz, (map.seed ^ salt) >>> 0) * 0.01;
      scored.push({ c: { bi: -1, tx, tz, idx, zone, owner: nearestSpawnSector(ctx.fields, idx) }, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.c.idx - b.c.idx);
  return scored.map((s) => s.c);
}

/**
 * Place up to `quota` sites of a general kit; returns how many it placed. `accept`, when given, sees each
 * finished draft before it is committed; a draft it refuses is not placed.
 */
function composeGeneralKit(
  ctx: PlanContext,
  kit: SceneKit,
  ranked: Candidate[],
  quota: number,
  sites: PlannedSite[],
  sectorCounts: Int32Array,
  accept?: (draft: SiteDraft) => boolean,
  maxCountOverride?: number
): number {
  let placed = 0;
  let have = 0;
  for (const s of ctx.existing) if (s.kitId === kit.id) have++;
  for (const ps of sites) if (ps.kit.id === kit.id) have++;
  const maxCount =
    maxCountOverride !== undefined
      ? maxCountOverride
      : kit.maxCount === undefined
        ? Infinity
        : kit.maxCount <= 1
          ? kit.maxCount
          : kit.maxCount * ctx.capFactor;
  const limit = Math.min(quota, maxCount - have);
  for (let slot = 0; slot < limit; slot++) {
    let minSector = Infinity;
    for (let s = 0; s < sectorCounts.length; s++) if (sectorCounts[s] < minSector) minSector = sectorCounts[s];
    let attempts = 0;
    let done = false;
    for (let pass = 0; pass < 2 && !done; pass++) {
      for (let ci = 0; ci < ranked.length && attempts < MAX_ATTEMPTS_PER_SLOT * (ctx.spacingScale < 1 ? 4 : 1); ci++) {
        const c = ranked[ci];
        const under = sectorCounts[c.owner] === minSector;
        if ((pass === 0) !== under) continue;
        if (ctx.occupied[c.idx] || !isClearOfSites(ctx, kit, c.tx, c.tz)) continue;
        const footprint = footprintAt(ctx, kit, c);
        if (!footprint) continue;
        // Feeds are cheap to check and rule out most unfit sites before the spur search.
        if (kit.needs && kit.needs.length > 0 && !planTapGeometry(ctx, kit, c.tx, c.tz, new Set(footprint))) continue;
        attempts++;
        const draft = draftGeneralSite(ctx, kit, c, footprint);
        if (!draft || (accept && !accept(draft))) continue;
        commitDraft(ctx, draft, sites);
        sectorCounts[c.owner]++;
        placed++;
        done = true;
        break;
      }
    }
    if (!done) break;
  }
  return placed;
}

/**
 * How many sites of `kit` its ranked candidates could hold, counted up to `share`: candidates whose
 * footprint fits, clear of the sites already placed and at the kit's spacing from each other. Used to
 * leave a kit undrawn on a map with no ground for it (#55). Places nothing.
 */
function kitGround(ctx: PlanContext, kit: SceneKit, ranked: readonly Candidate[], share: number): number {
  const spacing2 = kit.site.spacing * ctx.spacingScale * (kit.site.spacing * ctx.spacingScale);
  const held: Candidate[] = [];
  for (let ci = 0; ci < ranked.length && held.length < share; ci++) {
    const c = ranked[ci];
    if (ctx.occupied[c.idx] || !isClearOfSites(ctx, kit, c.tx, c.tz)) continue;
    if (held.some((h) => (h.tx - c.tx) * (h.tx - c.tx) + (h.tz - c.tz) * (h.tz - c.tz) < spacing2)) continue;
    if (!footprintAt(ctx, kit, c)) continue;
    held.push(c);
  }
  return held.length;
}

/** Landmark offsets for objective kits: outside the 5 u capture ring (3 to 5 tiles), nearest first. */
const LANDMARK_RING: ReadonlyArray<readonly [number, number]> = buildSortedRingOffsets(9, 5, 25);
const PUMP_OUTER_RING = buildSortedRingOffsets(26, 7);

function buildPointEmitters(kit: SceneKit, tx: number, tz: number): PlannedEmitter[] {
  return kit.emitters.map((em) => ({
    tx,
    tz,
    dx: 0,
    dz: 0,
    kind: em.kind,
    intensity: em.intensity ?? 0.8,
    ...(em.color ? { color: em.color } : {}),
    ...(em.sound ? { sound: em.sound } : {}),
  }));
}

/** Objective kits: one site per objective anchor, at the anchor. */
function composeRuleKit(ctx: PlanContext, kit: SceneKit, sites: PlannedSite[]): void {
  const { map, size } = ctx;
  const rule = kit.rule;
  if (!rule) return;
  interface Anchor {
    id: string | number;
    tx: number;
    tz: number;
    axisZ: boolean;
    excludeTx?: number;
    excludeTz?: number;
  }
  const anchors: Anchor[] = [];
  const push = (id: string | number, tx: number, tz: number, axisZ = false, ex?: number, ez?: number): void => {
    anchors.push({
      id,
      tx,
      tz,
      axisZ,
      ...(ex !== undefined && ez !== undefined ? { excludeTx: ex, excludeTz: ez } : {}),
    });
  };
  if (rule.host === 'techLandmark') {
    const defaults = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];
    (map.techLandmarks || []).forEach((it, i) => {
      if ((it.type || defaults[i % defaults.length]) === rule.type) push(it.id ?? i + 1, it.tx, it.tz);
    });
  } else if (rule.host === 'garrison') {
    (map.garrisons || []).forEach((it, i) => {
      if ((it.type || 'garrison_strongpoint') === rule.type) push(it.id ?? i + 1, it.tx, it.tz);
    });
  } else if (rule.host === 'relay') {
    (map.salvageNodes || []).forEach((it, i) => push(i + 1, it.tx, it.tz));
  } else if (rule.host === 'choke') {
    (map.collapsibleChokes || []).forEach((it, i) => {
      if ((it.type || 'collapsible_gantry') === rule.type) push(it.id ?? i + 1, it.tx, it.tz, it.axis === 'z');
    });
  } else if (rule.host === 'cache') {
    (map.cacheSpawns || []).forEach((it, i) => push(it.id ?? `cache_${i}`, it.tx, it.tz));
  } else if (rule.host === 'vault') {
    (map.vaultSpawns || []).forEach((it, i) => push(it.id ?? `vault_${i}`, it.tx, it.tz));
  } else if (rule.host === 'relic') {
    (map.relicSpawns || []).forEach((it, i) => push(it.id ?? `relic_${i}`, it.tx, it.tz));
  } else if (rule.host === 'stealthPark') {
    (map.stealthParks || []).forEach((it, i) => push(it.id ?? `stealth_park_${i}`, it.tx, it.tz));
  } else if (rule.host === 'waystation') {
    (map.waystations || []).forEach((it, i) => push(it.id ?? `waystation_${i}`, it.tx, it.tz));
  } else if (rule.host === 'bridge') {
    (map.bridges || []).forEach((it, i) =>
      push(it.id ?? i + 1, it.kioskTx ?? it.tx, it.kioskTz ?? it.tz, it.axis !== 'x', it.tx, it.tz)
    );
  } else if (rule.host === 'hazardSource' && rule.hazard === 'cryo_leak') {
    // The pump house stands at the leak's pump tile, framed clear of the leak itself (#58). It has no
    // `feeds`, so it plans no power or pipeline tap and adds no link.
    (map.cryoLeaks || []).forEach((it, i) =>
      push(it.id ?? `cryo_leak_${i}`, it.pumpTx ?? it.tx, it.pumpTz ?? it.tz, false, it.tx, it.tz)
    );
  }
  const ring = CARDINAL_RING_3_4_OFFSETS;
  const limit = kit.maxCount ?? 16;
  for (let ai = 0; ai < anchors.length && ai < limit; ai++) {
    const a = anchors[ai];
    const [fx, fz] = a.axisZ ? [1, 0] : [0, 1];
    const rx = fz;
    const rz = -fx;
    const taken = new Set<number>();
    const parts: PlannedPart[] = [];
    // Passable framing outside the 5u capture radius (>= sqrt(7) tiles) of the anchor and of a bridge's span centre.
    const ok = (tx: number, tz: number, propType: string): boolean => {
      if (tx < 3 || tx >= size - 3 || tz < 3 || tz >= size - 3) return false;
      if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) return false;
      if ((tx - a.tx) * (tx - a.tx) + (tz - a.tz) * (tz - a.tz) < 7) return false;
      if (a.excludeTx !== undefined && a.excludeTz !== undefined) {
        if ((tx - a.excludeTx) * (tx - a.excludeTx) + (tz - a.excludeTz) * (tz - a.excludeTz) < 7) return false;
      }
      const idx = tz * size + tx;
      if (taken.has(idx) || ctx.occupied[idx] || ctx.crystal[idx] || ctx.anchorClear[idx] || ctx.buildZone[idx])
        return false;
      for (const br of map.bridges || []) for (const t of br.tiles || []) if (t.tx === tx && t.tz === tz) return false;
      if (map.walkGrid[idx] !== 1) return false;
      const b = map.biomes[idx];
      return !(isWet(b) || b === BIOME.CLIFF || b === BIOME.RAMP || b === BIOME.FORD);
    };
    const yaw = a.axisZ ? PI * 0.5 : 0;
    const placeRulePart = (part: PartSpec, fallback: boolean): boolean => {
      let tx = clampInt(Math.round(a.tx + rx * part.dx + fx * part.dz), 3, size - 4);
      let tz = clampInt(Math.round(a.tz + rz * part.dx + fz * part.dz), 3, size - 4);
      if (!ok(tx, tz, part.propType)) {
        if (!fallback) return false;
        let found = false;
        for (const [ox, oz] of ring) {
          const cx = clampInt(a.tx + ox, 3, size - 4);
          const cz = clampInt(a.tz + oz, 3, size - 4);
          if (ok(cx, cz, part.propType)) {
            tx = cx;
            tz = cz;
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      taken.add(tz * size + tx);
      parts.push({
        propType: part.propType,
        tx,
        tz,
        yaw: yaw + (part.dyaw ?? 0),
        scale: partScale(part),
        blocking: false,
        sign: false,
      });
      return true;
    };
    if (placeRulePart(kit.nucleus, true)) for (const sat of kit.satellites) placeRulePart(sat, false);
    // The rule's blocking building stands outside the capture ring, off lanes, link cores, kept-clear
    // paths and the anchor's own clearance, nearest first (#67, #68).
    if (kit.landmark) {
      const check = anchorCheck(ctx, a.tx, a.tz, ctx.linkCore);
      for (const t of taken) check.taken.add(t);
      // At a busy crossing the widened travel lanes can cover the entire
      // pump yard. Look up to two tiles beyond it for the pump house while
      // leaving the capture point, its framing and every lane in place.
      const pumpOnLanes =
        rule.host === 'hazardSource' &&
        LANDMARK_RING.every(([dx, dz]) => ctx.fields.lanes[(a.tz + dz) * size + a.tx + dx]);
      for (const [ox, oz] of pumpOnLanes ? PUMP_OUTER_RING : LANDMARK_RING) {
        const tx = a.tx + ox;
        const tz = a.tz + oz;
        if (tx < 4 || tx >= size - 4 || tz < 4 || tz >= size - 4) continue;
        const idx = tz * size + tx;
        if (ctx.structureKeepout[idx] || ctx.buildZone[idx] || ctx.fields.anchorLanes?.[idx]) continue;
        if (a.excludeTx !== undefined && a.excludeTz !== undefined) {
          if ((tx - a.excludeTx) * (tx - a.excludeTx) + (tz - a.excludeTz) * (tz - a.excludeTz) < 7) continue;
        }
        if (!canPlacePart(ctx, check, kit.landmark.propType, true, tx, tz, 'land')) continue;
        taken.add(idx);
        parts.push({
          propType: kit.landmark.propType,
          tx,
          tz,
          yaw: vectorToYaw(a.tx - tx, a.tz - tz),
          scale: partScale(kit.landmark),
          blocking: true,
          sign: false,
        });
        break;
      }
    }
    const emitters = buildPointEmitters(kit, a.tx, a.tz);
    commitDraft(
      ctx,
      {
        kit,
        tx: a.tx,
        tz: a.tz,
        yaw,
        zone: getZoneAt(map.zones, a.tx, a.tz) ?? 'open_flats',
        parts,
        emitters,
        padTiles: [],
        padBiome: BIOME.DIRT,
        padHeight: 0,
        spur: null,
        spurPaint: [],
        footprint: [],
        onRoad: false,
        placeId: null,
        name: kit.name || kit.id,
        anchorId: a.id,
        taps: [],
      },
      sites
    );
    const last = sites[sites.length - 1];
    last.site.id = `scene_${kit.id}_${a.id}`;
  }
}

/** Hazard family -> its grounding kit (#80). */
const HAZARD_KIT_BY_FAMILY: Readonly<Record<NonNullable<SceneSite['hazardKind']>, string>> = {
  heat: 'hazard_geo_wellhead',
  cryo: 'hazard_cryo_rupture',
  emp: 'hazard_transformer_node',
  stealth: 'hazard_stealth_edge',
  choke: 'hazard_choke_perimeter',
  acid: 'hazard_acid_outfall',
};

/** Hazard family -> its Solarpunk grounding kit (#80). */
const SOLARPUNK_HAZARD_KIT_BY_FAMILY: Readonly<Record<NonNullable<SceneSite['hazardKind']>, string>> = {
  heat: 'sp_hazard_geo_wellhead',
  cryo: 'sp_hazard_cryo_rupture',
  emp: 'sp_hazard_transformer_node',
  stealth: 'sp_hazard_stealth_edge',
  choke: 'sp_hazard_choke_perimeter',
  acid: 'sp_hazard_crystal_weir',
};

/** A hazard counts as grounded when a scene site stands within this many tiles of it (#80). */
export const HAZARD_SITE_REACH = 8;

/** Ring offsets 2 to `HAZARD_SITE_REACH` tiles out, nearest first, in a fixed order. */
const HAZARD_RING: ReadonlyArray<readonly [number, number]> = buildSortedRingOffsets(4, HAZARD_SITE_REACH);

/** Passable warning sign a hazard site stands alone where its cause prop fits nowhere within reach (#80). */
const HAZARD_WARNING_SIGN = 'chevronPostRow';

const FENCE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [3, 0],
  [-3, 0],
  [0, 3],
  [0, -3],
  [2, 2],
  [-2, 2],
  [2, -2],
  [-2, -2],
];

/**
 * Hazard grounding (#80): each geothermal vent, cryo leak, street transformer, stealth park, choke and
 * acid seep that no scene site already stands beside gets its family's grounding kit, the cause prop
 * 2 to 8 tiles from the hazard and a warning fence beside it. A heat, cryo or EMP site is fed by a tap
 * through the same planner as every scene tap (routed and dressed by the utility planner, dropped when
 * it cannot be dressed), never from a base place; with no tap the site stands unfed. Hazard sites are
 * not scenic sites: they run after the scenic fill and do not count toward the #55 targets.
 */
function composeHazardKits(ctx: PlanContext, sites: PlannedSite[]): void {
  const { map, size } = ctx;
  const graph = map.worldGraph;
  const kitById = new Map(HAZARD_GROUNDING_KITS.map((k) => [k.id, k]));
  const families: Array<
    [NonNullable<SceneSite['hazardKind']>, ReadonlyArray<Record<string, any>> | undefined, string]
  > = [
    ['heat', map.geoVents, 'geo_vent'],
    ['cryo', map.cryoLeaks, 'cryo_leak'],
    ['emp', map.streetTransformers, 'transformer'],
    ['stealth', map.stealthParks, 'stealth_park'],
    ['choke', map.collapsibleChokes, 'choke'],
    ['acid', map.seepNodes, 'seep'],
  ];
  const reach2 = HAZARD_SITE_REACH * HAZARD_SITE_REACH;
  const grounded = (tx: number, tz: number): boolean => {
    for (const s of ctx.existing) if ((s.tx - tx) * (s.tx - tx) + (s.tz - tz) * (s.tz - tz) <= reach2) return true;
    for (const ps of sites) {
      const s = ps.site;
      if ((s.tx - tx) * (s.tx - tx) + (s.tz - tz) * (s.tz - tz) <= reach2) return true;
    }
    return false;
  };
  // A tap from a line's end place starts at that place; a base place never feeds a hazard.
  const fromBase = (taps: readonly TapPlan[]): boolean =>
    taps.some((t) => t.mode === 'end' && t.endPlaceId !== null && getPlaceById(graph, t.endPlaceId)?.kind === 'base');
  const solarpunk = isSolarpunkMap(map);
  const spKitById = solarpunk ? new Map(SOLARPUNK_HAZARD_GROUNDING_KITS.map((k) => [k.id, k])) : null;
  const warningSignProp = solarpunk ? 'spSolarBollardRow' : HAZARD_WARNING_SIGN;
  for (const [family, list, prefix] of families) {
    const kit = solarpunk
      ? spKitById?.get(SOLARPUNK_HAZARD_KIT_BY_FAMILY[family])
      : kitById.get(HAZARD_KIT_BY_FAMILY[family]);
    if (!kit || !Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      const htx = Number(h?.pumpTx ?? h?.tx);
      const htz = Number(h?.pumpTz ?? h?.tz);
      if (!Number.isFinite(htx) || !Number.isFinite(htz)) continue;
      if (grounded(htx, htz)) continue;
      // District concrete counts as open ground here: a hazard inside a district is grounded on its plaza.
      const check: PartCheck = {
        ...anchorCheck(ctx, htx, htz, ctx.linkCore),
        vb: (idx) => (map.biomes[idx] === BIOME.CONCRETE ? BIOME.DIRT : map.biomes[idx]),
      };
      // The full kit first: the cause prop, which blocks, and its fence. Where the cause prop fits on no
      // tile within reach (lanes and road cores cover the blocking ground), the site falls back to the
      // passable warning sign alone, so the hazard is still marked.
      for (let ri = 0; ri < HAZARD_RING.length * 2; ri++) {
        const warningOnly = ri >= HAZARD_RING.length;
        const [ox, oz] = HAZARD_RING[ri % HAZARD_RING.length];
        const nx = htx + ox;
        const nz = htz + oz;
        if (nx < 4 || nx >= size - 4 || nz < 4 || nz >= size - 4) continue;
        if (ctx.structureKeepout[nz * size + nx]) continue;
        const nucleusType = warningOnly ? warningSignProp : kit.nucleus.propType;
        if (!canPlacePart(ctx, check, nucleusType, !warningOnly, nx, nz, kit.nucleus.surface ?? 'land')) continue;
        const parts: PlannedPart[] = [];
        const yaw = vectorToYaw(htx - nx, htz - nz);
        parts.push({
          propType: nucleusType,
          tx: nx,
          tz: nz,
          yaw,
          scale: warningOnly ? 1 : partScale(kit.nucleus),
          blocking: !warningOnly,
          sign: false,
        });
        check.taken.add(nz * size + nx);
        for (const sat of warningOnly ? [] : kit.satellites) {
          for (const [fx, fz] of FENCE_OFFSETS) {
            const sx = nx + fx;
            const sz = nz + fz;
            const blocking = !PASSABLE_SCENE_PROP_TYPES.has(sat.propType);
            if (ctx.structureKeepout[sz * size + sx]) continue;
            if (!canPlacePart(ctx, check, sat.propType, blocking, sx, sz, sat.surface ?? 'land')) continue;
            check.taken.add(sz * size + sx);
            parts.push({ propType: sat.propType, tx: sx, tz: sz, yaw, scale: partScale(sat), blocking, sign: false });
            break;
          }
        }
        let taps: TapPlan[] = [];
        if (!warningOnly && kit.needs && kit.needs.length > 0) {
          const plan = planTapGeometry(ctx, kit, nx, nz, new Set(parts.map((p) => p.tz * size + p.tx)));
          if (plan && !fromBase(plan)) taps = plan;
        }
        const emitters = buildPointEmitters(kit, nx, nz);
        const anchorId = h?.id ?? `${prefix}_${i}`;
        const draft = anchorDraft(ctx, kit, nx, nz, yaw, parts, emitters, kit.name || kit.id, null);
        draft.onRoad = false;
        draft.anchorId = anchorId;
        draft.taps = taps;
        const ps = commitDraft(ctx, draft, sites);
        ps.site.id = `scene_${kit.id}_${anchorId}`;
        ps.site.hazardKind = family;
        break;
      }
    }
  }
}

/** Plan one part of an anchor-bound kit at `(ptx, ptz)`; returns whether it fits. */
function anchorPart(
  ctx: PlanContext,
  check: PartCheck,
  parts: PlannedPart[],
  propType: string,
  ptx: number,
  ptz: number,
  surface: PartSurface,
  yaw: number,
  scale: number,
  centre = false
): boolean {
  const tx = clampInt(Math.round(ptx), 3, ctx.size - 4);
  const tz = clampInt(Math.round(ptz), 3, ctx.size - 4);
  const idx = tz * ctx.size + tx;
  const blocking = !PASSABLE_SCENE_PROP_TYPES.has(propType);
  if (centre) {
    if (check.taken.has(idx) || ctx.occupied[idx] || ctx.anchorClear[idx] || ctx.crystal[idx]) return false;
  } else if (!canPlacePart(ctx, check, propType, blocking, tx, tz, surface)) {
    return false;
  }
  check.taken.add(idx);
  parts.push({ propType, tx, tz, yaw, scale, blocking, sign: false });
  return true;
}

function anchorCheck(ctx: PlanContext, tx: number, tz: number, linkCore: Uint8Array): PartCheck {
  return {
    taken: new Set<number>(),
    scenic: true,
    vb: (idx) => ctx.map.biomes[idx],
    spur: null,
    siteTx: tx,
    siteTz: tz,
    offLane: true,
    linkCore,
  };
}

function anchorDraft(
  ctx: PlanContext,
  kit: SceneKit,
  tx: number,
  tz: number,
  yaw: number,
  parts: PlannedPart[],
  emitters: PlannedEmitter[],
  name: string,
  placeId: number | null
): SiteDraft {
  return {
    kit,
    tx,
    tz,
    yaw,
    zone: getZoneAt(ctx.map.zones, tx, tz) ?? 'border',
    parts,
    emitters,
    padTiles: [],
    padBiome: BIOME.DIRT,
    padHeight: 0,
    spur: null,
    spurPaint: [],
    footprint: [],
    onRoad: true,
    placeId,
    name,
    taps: [],
  };
}

function emitterAt(
  tx: number,
  tz: number,
  kind: AmbientEmitterAnchor['kind'],
  intensity: number,
  color: string,
  dx = 0,
  dz = 0
): PlannedEmitter {
  return { tx, tz, dx, dz, kind, intensity, color };
}

/** Edge portal kit: the blast portal (or Solarpunk valley gateway) over the portal road, shoulders dressed cleanly. */
function composePortalKit(ctx: PlanContext, kit: SceneKit, budget: number, sites: PlannedSite[]): number {
  const { map, size } = ctx;
  const solarpunk = isSolarpunkMap(map);
  const portalProp = solarpunk ? 'spGardenGatewayPortal' : 'sectorEdgeBlastPortal';
  const shoulderProp = solarpunk ? 'spSolarBollardRow' : 'jerseyBarrierRun';
  const lightProp = solarpunk ? 'spArtNouveauLamp' : 'highwayLightPylon';
  let placed = 0;
  const limit = Math.min(kit.maxCount ?? 4, budget);
  for (const ep of map.edgePortals || []) {
    if (placed >= limit) break;
    const cx = clampInt(Math.round(ep.tx), 0, size - 1);
    const cz = clampInt(Math.round(ep.tz), 0, size - 1);
    if (ctx.occupied[cz * size + cx]) continue;
    const check = anchorCheck(ctx, cx, cz, ctx.linkCore);
    check.scenic = false; // a portal sits at the map edge, where it is; its parts keep the base keep-out below
    const parts: PlannedPart[] = [];
    const keepClear = (x: number, z: number): boolean =>
      !ctx.keepout[clampInt(Math.round(z), 0, size - 1) * size + clampInt(Math.round(x), 0, size - 1)];
    // `anchorPart` clamps a part 3 tiles in from the edge; check the keep-out where the portal will stand.
    if (
      !keepClear(clampInt(cx, 3, size - 4), clampInt(cz, 3, size - 4)) ||
      !anchorPart(ctx, check, parts, portalProp, cx, cz, 'asphalt_overhead', ep.yaw, 1.05)
    ) {
      continue;
    }
    const [rfx, rfz] = roadForwardVector(map.biomes, size, cx, cz);
    const rpx = -rfz;
    const rpz = rfx;
    check.scenic = true;
    if (!ctx.fields.lanes[cz * size + cx]) {
      for (const side of [1, -1]) {
        anchorPart(
          ctx,
          check,
          parts,
          shoulderProp,
          ep.tx + rpx * side * 2.2,
          ep.tz + rpz * side * 2.2,
          'land',
          ep.yaw,
          1.05
        );
      }
      anchorPart(
        ctx,
        check,
        parts,
        lightProp,
        ep.tx + rpx * 2.6 + rfx * 2.0,
        ep.tz + rpz * 2.6 + rfz * 2.0,
        'land',
        ep.yaw,
        1.05
      );
    }
    const emitters = solarpunk
      ? [
          emitterAt(cx, cz, 'mist', 0.65, SOLARPUNK_COLORS.aquamarine),
          emitterAt(cx, cz, 'mist', 0.5, SOLARPUNK_COLORS.warmAmber, rpx * 1.4, rpz * 1.4),
        ]
      : [
          emitterAt(cx, cz, 'hologram', 1.0, '#44f0ff'),
          emitterAt(cx, cz, 'vent', 0.85, '#ffaa44', rpx * 1.4, rpz * 1.4),
        ];
    const portalPlace = findPlaceNear(map.worldGraph, 'portal', ep.tx, ep.tz, 8);
    commitDraft(
      ctx,
      anchorDraft(
        ctx,
        kit,
        cx,
        cz,
        ep.yaw,
        parts,
        emitters,
        ep.label || kit.name || kit.id,
        portalPlace ? portalPlace.id : null
      ),
      sites
    );
    placed++;
  }
  return placed;
}

/** Tunnel kit: portal arches at both mouths, vent decks along the roof, retaining walls on the banks. */
function composeTunnelKit(ctx: PlanContext, kit: SceneKit, budget: number, sites: PlannedSite[]): number {
  const { map, size } = ctx;
  let placed = 0;
  const limit = Math.min(kit.maxCount ?? 4, budget);
  const tunnels = map.tunnels || [];
  for (let ti = 0; ti < tunnels.length && placed < limit; ti++) {
    const tun = tunnels[ti];
    const cIdx = clampInt(Math.round(tun.cz), 0, size - 1) * size + clampInt(Math.round(tun.cx), 0, size - 1);
    if (ctx.occupied[cIdx] || ctx.keepout[cIdx]) continue;
    const dxSpan = tun.bx - tun.ax;
    const dzSpan = tun.bz - tun.az;
    const spanLen = Math.max(4, sqrtApprox(dxSpan * dxSpan + dzSpan * dzSpan));
    const tfx = dxSpan / spanLen;
    const tfz = dzSpan / spanLen;
    const tpx = -tfz;
    const tpz = tfx;
    const check = anchorCheck(ctx, tun.cx, tun.cz, ctx.linkCore);
    const parts: PlannedPart[] = [];
    for (const step of [0, 1, -1, 2, -2]) {
      if (
        anchorPart(
          ctx,
          check,
          parts,
          'roofedTunnelPortal',
          tun.ax + tfx * step,
          tun.az + tfz * step,
          'asphalt_overhead',
          tun.yaw,
          1.04
        )
      )
        break;
    }
    for (const step of [0, -1, 1, -2, 2]) {
      if (
        anchorPart(
          ctx,
          check,
          parts,
          'roofedTunnelPortal',
          tun.bx + tfx * step,
          tun.bz + tfz * step,
          'asphalt_overhead',
          tun.yaw + PI,
          1.04
        )
      )
        break;
    }
    anchorPart(ctx, check, parts, 'tunnelRoofVentDeck', tun.cx, tun.cz, 'asphalt_overhead', tun.yaw, 1.04);
    const roofSteps = Math.max(2, Math.round(spanLen / 2.6));
    for (let s = 1; s < roofSteps; s++) {
      const t = s / roofSteps;
      const px = tun.ax + dxSpan * t;
      const pz = tun.az + dzSpan * t;
      // Keep roof decks at least 2 tiles apart.
      if (
        parts.some(
          (p) => p.propType === 'tunnelRoofVentDeck' && (p.tx - px) * (p.tx - px) + (p.tz - pz) * (p.tz - pz) < 4
        )
      )
        continue;
      anchorPart(ctx, check, parts, 'tunnelRoofVentDeck', px, pz, 'asphalt_overhead', tun.yaw, 1.04);
    }
    const emitters: PlannedEmitter[] = [];
    for (const [ex, ez] of [
      [tun.ax, tun.az],
      [tun.bx, tun.bz],
    ]) {
      for (const side of [1, -1]) {
        const wx = ex + tpx * side * 2.2;
        const wz = ez + tpz * side * 2.2;
        if (!ctx.fields.lanes[clampInt(Math.round(wz), 0, size - 1) * size + clampInt(Math.round(wx), 0, size - 1)]) {
          anchorPart(ctx, check, parts, 'concreteRetainingWall', wx, wz, 'bank', tun.yaw, 1.04);
        }
      }
      emitters.push(
        emitterAt(clampInt(Math.round(ex), 2, size - 3), clampInt(Math.round(ez), 2, size - 3), 'vent', 0.95, '#ff8e3c')
      );
    }
    if (parts.length === 0) continue;
    emitters.unshift(
      emitterAt(
        clampInt(Math.round(tun.cx), 2, size - 3),
        clampInt(Math.round(tun.cz), 2, size - 3),
        'vent',
        1.0,
        '#ff8e3c'
      )
    );
    commitDraft(
      ctx,
      anchorDraft(ctx, kit, tun.cx, tun.cz, tun.yaw, parts, emitters, `Subterranean Tunnel ${ti + 1}`, null),
      sites
    );
    placed++;
  }
  return placed;
}

/** Severed overpass kit: dresses the span the road stage cut (`cutSeveredOverpass`); it never cuts a road. */
function composeSeveredKit(ctx: PlanContext, kit: SceneKit, sites: PlannedSite[]): number {
  const { map, size } = ctx;
  const sev = map.severedOverpass;
  const sevLink = sev ? map.worldGraph.links[sev.linkId] : undefined;
  if (!sev || !sevLink || sevLink.state !== 'severed') return 0;
  const core = buildLinkCoreMask(map, {
    excludeSevered: true,
    excludeLinkIds: new Set([sevLink.id]),
    trimSceneTerminusRadius: 2.25,
  });
  // Committed spurs are in the shared core; carry them over.
  for (let i = 0; i < core.length; i++) if (ctx.linkCore[i] && map.biomes[i] !== BIOME.ASPHALT) core[i] = 1;
  const check = anchorCheck(ctx, sev.tx, sev.tz, core);
  const parts: PlannedPart[] = [];
  // The ruined span stands on the cut, or on the nearest tile beside the cut road (within 4 tiles of the
  // cut) that keeps every intact road's lane clear: another road may share or pass under the corridor.
  const spanTiles: Array<[number, number]> = [];
  for (let dz = -4; dz <= 4; dz++)
    for (let dx = -4; dx <= 4; dx++) if (dx * dx + dz * dz <= 16) spanTiles.push([sev.tx + dx, sev.tz + dz]);
  spanTiles.sort(
    (a, b) =>
      (a[0] - sev.tx) ** 2 + (a[1] - sev.tz) ** 2 - ((b[0] - sev.tx) ** 2 + (b[1] - sev.tz) ** 2) ||
      a[1] - b[1] ||
      a[0] - b[0]
  );
  let spanOk = false;
  for (const [x, z] of spanTiles) {
    if (x < 3 || x >= size - 3 || z < 3 || z >= size - 3) continue;
    const idx = z * size + x;
    if (core[idx] || map.biomes[idx] === BIOME.ASPHALT || ctx.keepout[idx]) continue;
    if (distanceToPath(x, z, sevLink.path) > 3.5 || map.walkGrid[idx] !== 1) continue;
    if (anchorPart(ctx, check, parts, 'ruinedOverpass', x, z, 'land', sev.yaw, 1.07, true)) {
      spanOk = true;
      break;
    }
  }
  if (!spanOk) return 0;
  const [mfx, mfz] = pathDirectionNear(sevLink.path, sev.tx, sev.tz);
  const rpx = -mfz;
  const rpz = mfx;
  const shoulder = (type: string, x: number, z: number, yaw: number): void => {
    const tx = clampInt(Math.round(x), 3, size - 4);
    const tz = clampInt(Math.round(z), 3, size - 4);
    if (ctx.fields.lanes[tz * size + tx]) return;
    anchorPart(ctx, check, parts, type, tx, tz, 'land', yaw, 1.04);
  };
  const { tx: mx, tz: mz, yaw } = sev;
  shoulder('checkpointBarricade', mx + rpx * 2.1 + mfx * 1.9, mz + rpz * 2.1 + mfz * 1.9, yaw);
  shoulder('checkpointBarricade', mx - rpx * 2.1 - mfx * 1.9, mz - rpz * 2.1 - mfz * 1.9, yaw + PI);
  shoulder('jerseyBarrierRun', mx - rpx * 2.0 + mfx * 1.6, mz - rpz * 2.0 + mfz * 1.6, yaw);
  shoulder('jerseyBarrierRun', mx + rpx * 2.0 - mfx * 1.6, mz + rpz * 2.0 - mfz * 1.6, yaw);
  shoulder('cantileverSignMast', mx + rpx * 2.6 + mfx * 3.4, mz + rpz * 2.6 + mfz * 3.4, yaw);
  const place = findPlaceNear(map.worldGraph, 'scene', mx, mz, 1.5);
  const draft = anchorDraft(
    ctx,
    kit,
    mx,
    mz,
    yaw,
    parts,
    [emitterAt(mx, mz, 'flare', 0.85, '#ff5c28')],
    kit.name || 'Severed Overpass',
    place ? place.id : null
  );
  commitDraft(ctx, draft, sites).site.state = 'ruined';
  return 1;
}

/** Highway interchange kit: a cloverleaf beside a junction of two highway links. */
function composeInterchangeKit(ctx: PlanContext, kit: SceneKit, budget: number, sites: PlannedSite[]): number {
  const { map, size } = ctx;
  const limit = Math.min(kit.maxCount ?? 3, budget);
  const junctions = findHighwayJunctions(map.worldGraph, { minHubDist: 12, minSpacing: 22 });
  const spiral: Array<[number, number]> = [];
  for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) if (dx * dx + dz * dz <= 25) spiral.push([dx, dz]);
  spiral.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
  const sev = map.severedOverpass;
  let placed = 0;
  for (const j of junctions) {
    if (placed >= limit) break;
    if (j.tx < 6 || j.tx >= size - 6 || j.tz < 6 || j.tz >= size - 6) continue;
    if (ctx.keepout[j.tz * size + j.tx] || !ctx.outskirts[j.tz * size + j.tx]) continue;
    if (isNearMajorRoadStructure(map, j.tx, j.tz, 8)) continue;
    if (sev && (j.tx - sev.tx) * (j.tx - sev.tx) + (j.tz - sev.tz) * (j.tz - sev.tz) < 256) continue;
    if (sites.some((s) => s.kit.id === kit.id && (s.site.tx - j.tx) ** 2 + (s.site.tz - j.tz) ** 2 < 24 * 24)) continue;
    for (const [ox, oz] of spiral) {
      const cx = j.tx + ox;
      const cz = j.tz + oz;
      if (cx < 4 || cx >= size - 4 || cz < 4 || cz >= size - 4) continue;
      const cIdx = cz * size + cx;
      if (!ctx.outskirts[cIdx] || !getZoneAt(map.zones, cx, cz)) continue;
      if (ctx.fields.lanes[cIdx] || ctx.structureKeepout[cIdx]) continue;
      const check = anchorCheck(ctx, cx, cz, ctx.linkCore);
      const parts: PlannedPart[] = [];
      if (!anchorPart(ctx, check, parts, 'highwayCloverleaf', cx, cz, 'land', j.yaw, 1.06)) continue;
      for (const [type, dx, dz] of [
        ['highwayLightPylon', 2, 2],
        ['roadsideGuardrail', -2, 2],
        ['cantileverSignMast', 2, -2],
      ] as const) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (!ctx.fields.lanes[tz * size + tx]) anchorPart(ctx, check, parts, type, tx, tz, 'land', j.yaw, 1.04);
      }
      commitDraft(ctx, anchorDraft(ctx, kit, cx, cz, j.yaw, parts, [], kit.name || kit.id, null), sites);
      placed++;
      break;
    }
  }
  return placed;
}

function hasAnchorFor(map: GameMapLike, kit: SceneKit): boolean {
  switch (kit.anchorBind) {
    case 'severedLink':
      return Boolean(map.severedOverpass);
    case 'edgePortal':
      return (map.edgePortals || []).length > 0;
    case 'tunnel':
      return (map.tunnels || []).length > 0;
    case 'highwayJunction':
      return findHighwayJunctions(map.worldGraph, { minHubDist: 12, minSpacing: 22 }).length > 0;
    default:
      return false;
  }
}

/** Whether a kit carries a live skyline sign mount on its nucleus, a satellite or a sign slot (#81). */
export function kitHasSkylineSign(kit: SceneKit): boolean {
  if (SKYLINE_SIGN_PROP_TYPES.has(kit.nucleus.propType)) return true;
  if (kit.satellites.some((p) => SKYLINE_SIGN_PROP_TYPES.has(p.propType))) return true;
  return kit.signs.some((sg) => SKYLINE_SIGN_PROP_TYPES.has(sg.propType ?? 'cantileverSignMast'));
}

/** A kit that can fill a start view: lit, able to stand intact, with a skyline sign. */
function isStartViewKit(kit: SceneKit): boolean {
  return !kit.rule && kit.lights.length > 0 && kit.states.includes('intact') && kitHasSkylineSign(kit);
}

/**
 * Whether a planned site fills the start view of spawn (stx, stz): a lit kit whose skyline sign part
 * projects inside the default 16:9 start frame, at or beyond the base stand-off.
 */
function siteFillsStartView(ps: PlannedSite, stx: number, stz: number): boolean {
  return isStartViewKit(ps.kit) && partsFillStartView(ps.parts, stx, stz);
}

/** Whether one of these parts is a skyline sign inside spawn (stx, stz)'s 16:9 start frame, beyond the stand-off. */
function partsFillStartView(parts: readonly PlannedPart[], stx: number, stz: number): boolean {
  const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
  return parts.some((part) => {
    if (!SKYLINE_SIGN_PROP_TYPES.has(part.propType)) return false;
    const dx = part.tx - stx;
    const dz = part.tz - stz;
    return dx * dx + dz * dz >= keep2 && isTileInStartViewport(stx, stz, part.tx, part.tz);
  });
}

/**
 * Graph stage: choose kits and sites, paint pads and spurs, add scene places, spurs and taps. Runs for
 * preview maps too, so the preview's terrain and worldGraph match the match map's. Adds the sites to
 * `map.sceneSites` with empty `propIds`.
 */
export function planSceneSites(
  map: GameMapLike,
  kits: readonly SceneKit[] = DEFAULT_SCENE_KITS,
  options: SceneComposerOptions = {}
): ScenePlan {
  if (!map.fields) map.fields = computeMapFields(map);
  if (!map.zones) map.zones = assignLandUseZones(map, map.fields);
  const ctx = buildPlanContext(map, map.fields);
  const sites: PlannedSite[] = [];
  const rng = createStageRng(map.seed, 'scene_select');
  // The theme filters the registry; a kit list the caller passes in is used as given.
  const theme = kits === DEFAULT_SCENE_KITS ? map.mapTheme : null;
  const selection = selectSceneKits(kits, theme, rng, (k) => hasAnchorFor(map, k));
  const siteTarget = options.siteTarget ?? selection.siteTarget;
  const selected: string[] = [];

  const anchored = options.useAllKits
    ? kits.filter((k) => !k.rule && k.anchorBind && hasAnchorFor(map, k))
    : selection.anchored;
  // 0. The severed overpass first: the road stage cut it, and its dressing stands where the cut is.
  const severedKits = anchored.filter((k) => k.anchorBind === 'severedLink');
  let severedPlaced = 0;
  for (const kit of severedKits) severedPlaced += composeSeveredKit(ctx, kit, sites);

  // 1. Objective kits: every objective gets its framing (not counted in the scenic budget).
  for (const kit of selection.objective) {
    composeRuleKit(ctx, kit, sites);
    selected.push(kit.id);
  }

  const scenicCount = (): number => {
    let count = 0;
    for (const s of sites) if (!s.kit.rule) count++;
    return count;
  };
  const usedKits = new Set<string>();
  const noteUsed = (kit: SceneKit, n: number): void => {
    if (n > 0) usedKits.add(kit.id);
  };

  const base = collectBaseCandidates(ctx);
  const baseMeta = new Uint16Array(base.length);
  for (let i = 0; i < base.length; i++) {
    const c = base[i];
    const zBit = 1 << (ZONE_INDEX_BY_ID[c.zone] ?? 0);
    const offLane = ctx.fields.lanes[c.idx] || ctx.resourceKeepout[c.idx] ? 0x100 : 0;
    baseMeta[i] = zBit | offLane;
  }
  ctx.baseMeta = baseMeta;
  ctx.scoredBiBuf = new Int32Array(base.length);
  ctx.scoredValBuf = new Float64Array(base.length);
  const sectorCounts = new Int32Array(Math.max(1, (map.spawns || []).length));
  const ranked = new Map<string, Candidate[]>();
  const active: SceneKit[] = [];

  // 2. Anchor-bound kits whose anchor exists here.
  const generalKits = options.useAllKits ? kits.filter((k) => !k.rule && !k.anchorBind) : [];
  for (const kit of anchored) {
    const room = Math.max(0, SCENIC_SITES_PER_MAP_MAX - scenicCount());
    let n = 0;
    if (kit.anchorBind === 'severedLink') n = severedPlaced;
    else if (kit.anchorBind === 'edgePortal') n = composePortalKit(ctx, kit, room, sites);
    else if (kit.anchorBind === 'tunnel') n = composeTunnelKit(ctx, kit, room, sites);
    else if (kit.anchorBind === 'highwayJunction') n = composeInterchangeKit(ctx, kit, room, sites);
    noteUsed(kit, n);
    selected.push(kit.id);
  }

  const queue = options.useAllKits ? generalKits : [...selection.drawn, ...selection.reserves];
  const kitTarget = options.useAllKits ? Infinity : selection.kitTarget;
  let qi = 0;
  /** Quota for the next queued kit: its share of the sites still wanted, leaving one for each kit still needed. */
  const quotaFor = (kit: SceneKit): number => {
    const remainingKits = Math.max(1, Math.min(kitTarget - usedKits.size, queue.length - qi + 1));
    const remainingSites = Math.max(1, siteTarget - scenicCount());
    const kitsStillNeeded = Math.max(1, kitTarget === Infinity ? 1 : kitTarget - usedKits.size);
    return Math.max(
      1,
      Math.min(
        Math.round((remainingSites / remainingKits) * (TIER_WEIGHT[kit.tier] / 4)),
        remainingSites - (kitsStillNeeded - 1)
      )
    );
  };
  const placeQueued = (kit: SceneKit, quota: number, order: Candidate[]): number => {
    ranked.set(kit.id, order);
    const n = composeGeneralKit(ctx, kit, order, quota, sites, sectorCounts);
    noteUsed(kit, n);
    if (n > 0) {
      active.push(kit);
      selected.push(kit.id);
    }
    return n;
  };

  /**
   * Whether a queued kit's ground on this map can hold its share of sites (#55): its quota, within its
   * cap and at most `SCENE_GROUND_SHARE_MAX`. The hero is
   * placed before this check; a kit list the caller passes in is used as given.
   */
  const hasGround = (kit: SceneKit, order: readonly Candidate[], quota: number): boolean => {
    if (kits !== DEFAULT_SCENE_KITS || options.useAllKits) return true;
    const share = Math.max(1, Math.min(quota, kit.maxCount ?? Infinity, SCENE_GROUND_SHARE_MAX));
    return kitGround(ctx, kit, order, share) >= share;
  };

  // 3. The theme's hero first, before the start view and the other general kits (#78), so its sites are
  // not lost to their spacing.
  const heroId = options.useAllKits ? undefined : map.mapTheme?.hero;
  if (theme && heroId && queue.length > 0 && queue[0].id === heroId && scenicCount() < siteTarget) {
    const kit = queue[qi++];
    placeQueued(kit, quotaFor(kit), rankCandidates(ctx, kit, base, (qi * 2654435761) >>> 0));
  }

  // 4. Start view (#81): each spawn whose opening frame holds no lit scene with a skyline sign gets one,
  // inside the 16:9 start frame and at or beyond the base stand-off: the map's own start-view kits
  // first, then the small start-view kit. A site whose sign would land outside the frame is not placed.
  // Ordinary caps; the frame is small, so a kit may stand in any outskirts zone.
  const spawns = map.spawns || [];
  const solarpunk = isSolarpunkMap(map);
  const startViewKits = [
    ...(options.useAllKits ? generalKits : selection.drawn).filter(isStartViewKit),
    ...kits.filter(
      (k) => k.startViewOnly && isStartViewKit(k) && (solarpunk ? k.id.startsWith('sp_') : !k.id.startsWith('sp_'))
    ),
  ];
  ctx.relaxed = true;
  for (let si = 0; si < spawns.length && startViewKits.length > 0; si++) {
    const sp = spawns[si];
    if (sites.some((ps) => siteFillsStartView(ps, sp.tx, sp.tz))) continue;
    for (let ki = 0; ki < startViewKits.length; ki++) {
      const kit = startViewKits[ki];
      const salt = ((si + 1) * 40503 + ki) >>> 0;
      const order = kit.startViewOnly
        ? startViewCandidates(ctx, kit, sp.tx, sp.tz, salt)
        : rankCandidates(ctx, kit, base, salt, sp);
      if (order.length === 0) continue;
      const before = sites.length;
      const fills = (d: SiteDraft): boolean => partsFillStartView(d.parts, sp.tx, sp.tz);
      if (composeGeneralKit(ctx, kit, order, 1, sites, sectorCounts, fills) === 0) continue;
      sites[before].startView = true;
      if (!kit.startViewOnly) {
        noteUsed(kit, 1);
        if (!active.includes(kit)) {
          active.push(kit);
          selected.push(kit.id);
        }
      } else {
        // The small kit is a kind of scene like any other: it counts toward the map's kit maximum (14).
        noteUsed(kit, 1);
        if (!selected.includes(kit.id)) selected.push(kit.id);
      }
      break;
    }
  }
  ctx.relaxed = false;

  // 4b. Cover field hosts (#112): the fairness rule keeps a field only where every spawn walks about as
  // far to its nearest field, so cover hosts are placed as a set: a walk distance D that every spawn
  // sector can meet, then a cover host site in each sector at about D from its own spawn (past the
  // kit's own cap). Where no D suits every sector, one site that every spawn walks about as far to.
  if (kits === DEFAULT_SCENE_KITS && !options.useAllKits && spawns.length >= 2) {
    placeCoverHostSet(ctx, queue.filter(isCoverHostKit), base, sites, (kit, n, order) => {
      noteUsed(kit, n);
      if (n > 0 && !active.includes(kit)) {
        ranked.set(kit.id, order);
        active.push(kit);
        selected.push(kit.id);
      }
    });
  }

  // 5. General kits: the theme draw, then reserves, until the kit target is used and the site target met.
  // A kit whose ground on this map cannot hold its share is not drawn; the next kit takes the slot (#55).
  while (usedKits.size < kitTarget && qi < queue.length && scenicCount() < siteTarget) {
    const kit = queue[qi++];
    const quota = quotaFor(kit);
    const order = rankCandidates(ctx, kit, base, (qi * 2654435761) >>> 0);
    if (!hasGround(kit, order, quota)) continue;
    placeQueued(kit, quota, order);
  }
  // 6. Fill the site target with more sites of the kits already used (more sites of fewer kinds).
  let progress = true;
  while (scenicCount() < siteTarget && progress) {
    progress = false;
    for (const kit of active) {
      if (scenicCount() >= siteTarget) break;
      if (composeGeneralKit(ctx, kit, ranked.get(kit.id) || [], 1, sites, sectorCounts) > 0) progress = true;
    }
  }
  // 7. Still short of the #55 minimum: bring in further kits from the queue, up to the kit maximum,
  // then let the kits in use stand closer to their own kind (half their spacing).

  const kitMax = options.useAllKits ? Infinity : SCENIC_KITS_PER_MAP_MAX;
  const fillToMinimum = options.fillToMinimum ?? kits === DEFAULT_SCENE_KITS;
  // Islands and fortified siege layouts have few utility taps. When the district kits
  // stall there, or only one kind of kit can still be added, prefer
  // self-contained street scenes to more lots requiring utility feeds.
  if (
    fillToMinimum &&
    (map.proceduralConfig?.waterLevel === 'islands' || map.siege || usedKits.size === kitMax - 1) &&
    scenicCount() < SCENIC_SITES_PER_MAP_MIN &&
    usedKits.size < kitMax
  ) {
    const independent = selection.tail.filter((k) => !k.needs?.length && !k.anchorBind && !usedKits.has(k.id));
    queue.splice(qi, 0, ...independent);
  }
  while (
    fillToMinimum &&
    (scenicCount() < SCENIC_SITES_PER_MAP_MIN || (solarpunk && usedKits.size < SCENE_TAIL_KITS_FLOOR)) &&
    usedKits.size < kitMax &&
    qi < queue.length
  ) {
    const kit = queue[qi++];
    const order = rankCandidates(ctx, kit, base, (qi * 2654435761) >>> 0);
    if (!solarpunk && !hasGround(kit, order, quotaFor(kit))) continue;
    placeQueued(kit, Math.max(1, SCENIC_SITES_PER_MAP_MIN - scenicCount()), order);
  }
  if (fillToMinimum && solarpunk && usedKits.size < SCENE_TAIL_KITS_FLOOR) {
    ctx.relaxed = true;
    for (let i = 0; i < queue.length && usedKits.size < SCENE_TAIL_KITS_FLOOR && usedKits.size < kitMax; i++) {
      const kit = queue[i];
      if (usedKits.has(kit.id)) continue;
      const order = rankCandidates(ctx, kit, base, ((i + 1) * 2246822519) >>> 0);
      placeQueued(kit, 1, order);
    }
    ctx.relaxed = false;
  }
  // 7b. The theme's own kits are placed inside their caps and spacing and the map is still under the
  // #55 minimum, or under 12 kinds of scene: the shared tail of small kits, one kit at a time, until
  // both are met. Caps and spacing are the registry's own.
  const tail = options.useAllKits ? [] : selection.tail;
  const underMinimum = (): boolean => scenicCount() < SCENIC_SITES_PER_MAP_MIN || usedKits.size < SCENE_TAIL_KITS_FLOOR;
  // A tail kit that finds no site in its own zones gets a second pass in any outskirts zone, as the
  // last fill pass allows the kits in use.
  for (const relaxed of [false, true]) {
    ctx.relaxed = relaxed;
    for (let ti = 0; fillToMinimum && ti < tail.length && underMinimum() && usedKits.size < kitMax; ti++) {
      const kit = tail[ti];
      if (usedKits.has(kit.id)) continue;
      const order = rankCandidates(ctx, kit, base, ((ti + 1) * 2246822519) >>> 0);
      ranked.set(kit.id, order);
      const need = Math.max(1, SCENIC_SITES_PER_MAP_MIN - scenicCount());
      const n = composeGeneralKit(ctx, kit, order, need, sites, sectorCounts);
      noteUsed(kit, n);
      if (n > 0) {
        active.push(kit);
        selected.push(kit.id);
      }
    }
  }
  ctx.relaxed = false;
  if (fillToMinimum && scenicCount() < SCENIC_SITES_PER_MAP_MIN) {
    ctx.spacingScale = 0.5;
    // At half spacing the shared tail goes first while the map is under 12 kinds, so the sites the
    // minimum still needs add kinds before they add copies.
    const tryAddUnusedKit = (kit: SceneKit, salt: number): void => {
      if (usedKits.has(kit.id)) return;
      const order = rankCandidates(ctx, kit, base, salt);
      const n = composeGeneralKit(ctx, kit, order, 1, sites, sectorCounts);
      noteUsed(kit, n);
      if (n > 0) {
        ranked.set(kit.id, order);
        active.push(kit);
        selected.push(kit.id);
      }
    };
    ctx.relaxed = true;
    for (let ti = 0; ti < tail.length && underMinimum() && usedKits.size < kitMax; ti++) {
      tryAddUnusedKit(tail[ti], ((ti + 1) * 2246822519) >>> 0);
    }
    ctx.relaxed = false;
    const fill = (): void => {
      progress = true;
      while (scenicCount() < SCENIC_SITES_PER_MAP_MIN && progress) {
        progress = false;
        for (const kit of active) {
          if (scenicCount() >= SCENIC_SITES_PER_MAP_MIN) break;
          if (composeGeneralKit(ctx, kit, ranked.get(kit.id) || [], 1, sites, sectorCounts) > 0) progress = true;
        }
      }
    };
    fill();
    if (scenicCount() < SCENIC_SITES_PER_MAP_MIN) {
      // Small maps (island maps above all): the kits in use may take any outskirts zone and stand a
      // little denser, so the map still reaches the #55 minimum with the kinds it already has.
      ctx.relaxed = true;
      ctx.capFactor = SCENE_RELAXED_MAX_COUNT_FACTOR;
      for (const kit of active) ranked.set(kit.id, rankCandidates(ctx, kit, base, (kit.id.length * 2654435761) >>> 0));
      // Kinds that found no site in their own zones get one more try first, up to the kit maximum: the
      // theme's kits, then the shared small-kit tail while the map is under 12 kinds.
      const retry = [...queue, ...tail];
      for (let k = 0; k < retry.length && usedKits.size < kitMax && scenicCount() < SCENIC_SITES_PER_MAP_MIN; k++) {
        const kit = retry[k];
        if (k >= queue.length && usedKits.size >= SCENE_TAIL_KITS_FLOOR) break;
        tryAddUnusedKit(kit, ((k + 1) * 2654435761) >>> 0);
      }
      fill();
      ctx.relaxed = false;
      ctx.capFactor = 1;
    }
    ctx.spacingScale = 1;
  }

  // 8. Hazard grounding (#80), after the scenic fill: hazard sites are not scenic sites. A kit list the
  // caller passes in is used as given, so hazard kits join only the registry's own run.
  if (kits === DEFAULT_SCENE_KITS) composeHazardKits(ctx, sites);

  // 9. Cover field hosts again (#112): later scenes may have moved a spawn's walk to its cover host
  // out of step with the others; fill the sectors the set now misses.
  if (kits === DEFAULT_SCENE_KITS && !options.useAllKits && spawns.length >= 2) {
    placeCoverHostSet(ctx, queue.filter(isCoverHostKit), base, sites, (kit, n) => noteUsed(kit, n));
  }

  // Terrain changed under pads and spurs: refresh the road-distance field (zones keep their assignment).
  refreshRoadDistanceField(map, map.fields);
  (map as GameMapLike & { _fieldsWalkDirty?: boolean })._fieldsWalkDirty = ctx.terrainWalkDirty;
  map.sceneSites = [...ctx.existing, ...sites.map((s) => s.site)];
  return {
    sites,
    reservedTiles: ctx.reserved,
    tapLinks: ctx.tapLinks,
    tapHosts: ctx.tapHosts,
    expansions: ctx.expansions,
    selectedKitIds: selected,
  };
}

/** Rule, hero, major, minor. */
function tierRank(ps: PlannedSite): number {
  return ps.kit.rule ? 0 : ps.kit.tier === 'hero' ? 1 : ps.kit.tier === 'major' ? 2 : 3;
}

/**
 * After the utility plan: resolve each site's link ids from the final graph (links are renumbered when
 * the planner drops one) and choose its state. A site whose need has no feed left is `abandoned`; a
 * kit that lists `crystal` is `crystal` in the crystal blight; otherwise a seeded roll among the kit's
 * states leaves a small share `overgrown` (waterfront, blight and open flats) or `abandoned`.
 */
export function finalizeSceneSites(map: GameMapLike, plan: ScenePlan): void {
  const graph = map.worldGraph;
  const rng = createStageRng(map.seed, 'scene_states');
  for (const ps of plan.sites) {
    const site = ps.site;
    const kit = ps.kit;
    site.spurLinkId = null;
    site.utilityLinkIds = [];
    site.hostLinkId = null;
    if (site.placeId !== null) {
      // A spur runs road -> site; another site's spur may start at this place, so match the `to` end.
      for (const l of graph.links) {
        if (l.to !== site.placeId) continue;
        if (l.cls === 'arterial' || l.cls === 'track') site.spurLinkId ??= l.id;
      }
    }
    let unmet = ps.unmetAtPlan;
    for (const need of kit.needs || []) {
      let fed = false;
      for (const l of graph.links) {
        if (l.cls !== need || l.state !== 'intact' || l.path.length < 2) continue;
        const touches = site.placeId !== null && (l.to === site.placeId || l.from === site.placeId);
        if (touches || distanceToPath(site.tx, site.tz, l.path) <= SCENE_FEED_ADJACENT_DIST) {
          if (!site.utilityLinkIds.includes(l.id)) site.utilityLinkIds.push(l.id);
          fed = true;
        }
      }
      if (!fed) unmet = true;
    }
    if (kit.rule) continue;
    if (kit.anchorBind === 'severedLink') {
      site.hostLinkId = map.severedOverpass ? map.severedOverpass.linkId : null;
    } else if (kit.anchorBind || kit.nucleus.surface === 'asphalt_overhead') {
      let best = 2.5;
      for (const l of graph.links) {
        if ((l.cls !== 'highway' && l.cls !== 'arterial') || l.path.length < 2) continue;
        const d = distanceToPath(site.tx, site.tz, l.path);
        if (d <= best) {
          best = d;
          site.hostLinkId = l.id;
        }
      }
      if (site.hostLinkId === null && kit.anchorBind === 'highwayJunction') {
        let bestJ = 8;
        for (const l of graph.links) {
          if (l.cls !== 'highway' || l.path.length < 2) continue;
          const d = distanceToPath(site.tx, site.tz, l.path);
          if (d <= bestJ) {
            bestJ = d;
            site.hostLinkId = l.id;
          }
        }
      }
    }
    const roll = rng.next();
    let state: SceneState =
      site.state === 'ruined' ? 'ruined' : kit.states.includes('intact') ? 'intact' : (kit.states[0] ?? 'intact');
    if (unmet && kit.states.includes('abandoned')) state = 'abandoned';
    else if (unmet) state = kit.states.includes('ruined') ? 'ruined' : state;
    else if (site.zone === 'crystal_blight' && kit.states.includes('crystal')) state = 'crystal';
    else if (
      kit.states.includes('overgrown') &&
      (site.zone === 'waterfront' || site.zone === 'crystal_blight' || site.zone === 'open_flats') &&
      roll < 0.3
    ) {
      state = 'overgrown';
    } else if (kit.states.includes('abandoned') && roll >= 0.9) state = 'abandoned';
    // A start-view site stays lit while its needs are fed (#81): its sign is the opening frame's.
    if (ps.startView && !unmet && kit.states.includes('intact')) state = 'intact';
    site.state = state;
  }
}

/**
 * Match maps only: place every planned part at its planned tile (the plan reserved them, so none can
 * fail), hang the tank-to-valve pipe of a pipeline feeder, spend the emitter budget by tier, and add a
 * vignette (minimap reticle and inspector card) for each hero scenic site.
 */
export function buildSceneProps(map: GameMapLike, plan: ScenePlan): void {
  if (!Array.isArray(map.ambientEmitters)) map.ambientEmitters = [];
  if (!Array.isArray(map.catenaryLinks)) map.catenaryLinks = [];
  if (!Array.isArray(map.vignettes)) map.vignettes = [];
  const size = map.size;
  const slots = new Map<string, number>();
  for (const ps of plan.sites) {
    const stage = `scene_${ps.kit.id}`;
    const quiet = ps.site.state === 'abandoned' || ps.site.state === 'overgrown';
    const dead = ps.site.state === 'abandoned';
    let tank: MapProp | null = null;
    let valve: MapProp | null = null;
    for (const part of ps.parts) {
      if (part.sign && quiet) continue;
      const tileIdx = part.tz * size + part.tx;
      const key = `${stage}:${tileIdx}`;
      const slot = slots.get(key) ?? 0;
      slots.set(key, slot + 1);
      const { x, z } = map.tileToWorld(part.tx, part.tz);
      const colored =
        COLORED_URBAN_TYPES.has(part.propType) ||
        WAVE6_COLORED_SET.has(part.propType) ||
        WAVE7_COLORED_SET.has(part.propType) ||
        SOLARPUNK_COLORED_PROP_TYPES.has(part.propType);
      const prop: MapProp = {
        id: deriveStablePropId(stage, tileIdx, slot),
        stage,
        type: part.propType,
        x,
        y: map.getHeightAtWorld(x, z),
        z,
        yaw: part.yaw,
        scale: part.scale,
        // An abandoned site is dead (#77): every part draws unlit, with no emissive and no light.
        colorStyle: dead
          ? DEAD_COLOR_STYLE
          : colored
            ? resolveRegionDistrictStyle(map, -1, part.tx, part.tz, size)
            : -1,
      };
      map.props.push(prop);
      ps.site.propIds.push(prop.id as number);
      if (part.propType === 'storageTankCluster' && !tank) tank = prop;
      if (part.propType === 'pipelineJunctionValve' && !valve) valve = prop;
    }
    if (tank && valve && ps.site.state !== 'abandoned' && ps.kit.feeds?.includes('pipeline')) {
      pushCatenaryLink(
        map,
        { x: tank.x, y: tank.y + 2.1, z: tank.z },
        { x: valve.x, y: valve.y + 1.6, z: valve.z },
        0.55,
        'pipe'
      );
    }
  }

  // Emitters: objective framing first, then hero, major and minor sites, each up to its tier limit.
  const order = plan.sites.map((ps, i) => ({ ps, i })).sort((a, b) => tierRank(a.ps) - tierRank(b.ps) || a.i - b.i);
  let spent = 0;
  for (const { ps } of order) {
    if (ps.site.state === 'abandoned') continue;
    const tierKey = ps.kit.rule ? 'rule' : ps.kit.tier;
    const limit = SCENE_EMITTERS_PER_SITE[tierKey];
    for (let e = 0; e < ps.emitters.length && e < limit && spent < SCENE_EMITTER_BUDGET; e++) {
      const em = ps.emitters[e];
      const w = map.tileToWorld(em.tx, em.tz);
      const entry: AmbientEmitterAnchor = em.color
        ? { x: w.x + em.dx, z: w.z + em.dz, kind: em.kind, intensity: em.intensity, color: em.color }
        : { x: w.x + em.dx, z: w.z + em.dz, kind: em.kind, intensity: em.intensity };
      // Emitters only: a kit's lights are read from the kit by the renderer, never stored here (#84).
      const sound = em.sound ?? ps.kit.sound ?? ps.kit.soundId;
      if (sound) entry.sound = sound;
      map.ambientEmitters.push(entry);
      spent++;
    }
  }

  for (const ps of plan.sites) {
    if (ps.kit.rule || ps.kit.tier !== 'hero') continue;
    map.vignettes.push({ kind: ps.site.kitId, name: ps.site.name, cx: ps.site.x, cz: ps.site.z, yaw: ps.site.yaw });
  }
}

/**
 * The scene and utility stages of one generator, shared by preset and procedural maps: fields and
 * zones, scene sites (graph and terrain), the utility plan with the scene reservations and taps, site
 * states, then scene props on match maps. Returns the cells the scene spurs and the pipeline reroutes
 * expanded.
 */
export function runSceneStage(
  map: GameMapLike,
  usedTiles: Set<number>,
  previewOnly: boolean
): { sceneExpansions: number; utilityExpansions: number } {
  // The network's own power and pipeline links are dressed first, exactly as without scenes (#45);
  // scenes are then sited around those sites, and the scene taps are planned last, on their own.
  const network = planUtilityDressing(map, usedTiles);
  map.fields = computeMapFields(map);
  map.zones = assignLandUseZones(map, map.fields);
  map.sceneSites = [];
  map.scenePavedTiles = [];
  const plan = planSceneSites(map, DEFAULT_SCENE_KITS);
  for (const idx of plan.reservedTiles) usedTiles.add(idx);
  // Taps alone, against the network plan; the network links a tap split are refitted but never dropped,
  // and a pipe bridge whose crossing a scene moved is planned again at it.
  const taps = planUtilityDressing(map, usedTiles, {
    only: plan.tapLinks,
    refit: plan.tapHosts,
    noReroute: plan.tapLinks,
  });
  finalizeSceneSites(map, plan);
  applyTerrainElevation(map);
  if (!previewOnly) buildSceneProps(map, plan);
  // Cover fields (#112) are chosen once every prop stands (the generator calls `emitCoverFields`);
  // previews carry none.
  map.coverFields = [];
  return { sceneExpansions: plan.expansions, utilityExpansions: network.expansions + taps.expansions };
}

/**
 * Plan, finalize and build scenes in one call, without a utility plan (tests and tools). Uses the
 * per-map selection unless `options.useAllKits` is set.
 */
export function composeSceneKits(
  map: GameMapLike,
  kits: readonly SceneKit[],
  options: SceneComposerOptions = {}
): { sites: SceneSite[]; plan: ScenePlan } {
  const plan = planSceneSites(map, kits, options);
  finalizeSceneSites(map, plan);
  buildSceneProps(map, plan);
  emitCoverFields(map);
  return { sites: plan.sites.map((ps) => ps.site), plan };
}

/**
 * Turn the scene sites that carry a cover spec into `map.coverFields` (#112). A site placed too close
 * to a spawn, an objective, a hazard or salvage loses its cover. On a map with two or more spawns the
 * fields are grouped one per player and only the groups that keep every spawn's walk to its nearest
 * field within the fairness band stay (`selectFairCoverFields`); a dropped site keeps its scene without
 * cover. Ids follow the site ids, so a field is the same on every run of a seed.
 */
export function emitCoverFields(
  map: GameMapLike,
  measure: (hosts: readonly SceneSite[]) => number[][] = (hosts) => measureCoverFieldWalkDistances(map, hosts),
  tolerance = COVER_FIELD_COMPOSER_TOLERANCE
): CoverField[] {
  const sites = map.sceneSites || [];
  const blockers = sites.filter(isCoverBlocker);
  const hosts: SceneSite[] = [];
  for (const s of sites) {
    if (!s || !s.coverRadius || s.coverRadius <= 0) continue;
    if (!isCoverBlocker(s) && !isHazardSite(s) && isCoverFieldSpotClear(map, s.tx, s.tz, blockers)) {
      hosts.push(s);
    } else {
      delete s.coverRadius;
      delete s.coverDamageMult;
    }
  }
  let kept = hosts;
  const spawnCount = (map.spawns || []).length;
  if (hosts.length > 0 && spawnCount >= 2) {
    const walkDist = measure(hosts);
    const groups = groupCoverFieldsBySpawn(walkDist, spawnCount);
    const keep = new Set(selectFairCoverFields(walkDist, groups, spawnCount, tolerance));
    kept = hosts.filter((s, i) => {
      if (keep.has(i)) return true;
      delete s.coverRadius;
      delete s.coverDamageMult;
      return false;
    });
  }
  const fields: CoverField[] = kept.map((s) => ({
    id: `cover_${s.id}`,
    siteId: s.id,
    kitId: s.kitId,
    tx: s.tx,
    tz: s.tz,
    x: s.x,
    z: s.z,
    radius: s.coverRadius ?? 0,
    damageMult: s.coverDamageMult ?? 0.78,
  }));
  map.coverFields = fields;
  return fields;
}
