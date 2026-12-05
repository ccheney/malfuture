/**
 * Deterministic Scene Kit Composer (#48).
 * Implements the 8-step site selection, worldGraph spur connection, directional kit
 * assembly, utility dependency routing, and fixed-order validation rollback pipeline.
 *
 * Strictly independent of src/engine, src/ui, and src/ai.
 * Uses zero transcendental maths and never retries sites at random.
 */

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

const WAVE6_COLORED_SET = new Set<string>(WAVE6_COLORED_PROP_TYPES);
const WAVE7_COLORED_SET = new Set<string>(WAVE7_COLORED_PROP_TYPES);
const PASSABLE_SCENE_PROP_TYPES = new Set<string>([...WAVE6_PASSABLE_PROP_TYPES, ...WAVE7_PASSABLE_PROP_TYPES]);
const CONCRETE_PAD_LAND_PROPS = new Set<string>([
  ...Object.keys(WAVE6_CITY_PROP_STATS),
  ...Object.keys(WAVE7_CITY_PROP_STATS),
  ...WAVE7_CRASHED_HULK_PARTS,
  'holoBillboard',
  'streetLamp',
  'cyberCrateCluster',
  'neonSign',
  'monorailStation',
  'monorailGantry',
]);
import type { CoverField, KitRule, LinkClass, MapFields, Place, SceneSite, SceneState, ZoneId } from '../types.js';
import {
  COVER_FIELD_FAIRNESS_TOLERANCE,
  measureCoverFieldWalkDistances,
  sampleSpawnWalkDistance,
  selectFairCoverFields,
} from './coverFields.js';
import {
  BIOME,
  COLORED_URBAN_TYPES,
  DEAD_COLOR_STYLE,
  HAZARD_FAMILY_HUES,
  HAZARD_RESERVED_HUE_SET,
  SKYLINE_SIGN_PROP_TYPES,
  deriveStablePropId,
  hash2D,
  isInsideSpawnBuildZone,
  isTileInStartViewport,
  minDistToSpawns,
  type AmbientEmitterAnchor,
  type GameMapLike,
  type MapProp,
} from './constants.js';
import { computeMapFields, FIELD_DIST_UNREACHABLE } from './fields.js';
import { assignLandUseZones, buildWalkableOutskirtsMask, getZoneAt } from './landUse.js';
import { resolveRegionDistrictStyle, selectThemeSceneKits } from './mapThemes.js';
import { buildLinkCoreMask, isNearMajorRoadStructure, verifyRoadNetworkAndLoopIntact } from './networkDressing.js';
import type { FieldId, PartSpec, PartSurface, SceneKit } from './sceneKits/types.js';
import {
  addLink,
  addPlace,
  areBasesConnectedByPavedLinks,
  distanceToPath,
  findHighwayJunctions,
  findPlaceNear,
  findSeverableRoadLinks,
  hasAlternateRoadRoute,
  type Link,
} from './worldGraph.js';

export const SCENE_BASE_KEEPOUT_RADIUS = 18;
const MAX_SITE_RETRIES_PER_SLOT = 16;
const MAX_SPUR_DISTANCE = 28;
const MAX_UTILITY_DISTANCE = 68;
const MAX_PATH_DELTA_RATIO = 1.02;
const PI = 3.141592653589793;
const PI_4 = 0.7853981633974483;

const OCTO_WEIGHTED: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 5],
  [-1, 0, 5],
  [0, 1, 5],
  [0, -1, 5],
  [1, 1, 7],
  [-1, 1, 7],
  [1, -1, 7],
  [-1, -1, 7],
];

export interface SceneComposerOptions {
  /** Override candidate grid scan stride (default 2). */
  candidateStride?: number;
  /** Override per-kit max count multiplier or cap. */
  maxSitesTotal?: number;
  /** Override base keepout radius (default 18). */
  baseKeepoutRadius?: number;
  /** Override tileSize if map.tileSize is omitted. */
  tileSize?: number;
  /** Skip MapTheme kit filtering when running isolated synthetic kit unit tests. */
  ignoreTheme?: boolean;
  /** Skip automatic hazard cause & perimeter anchoring (default false for full compositions). */
  skipHazardAnchors?: boolean;
  /** Skip deterministic start-viewport road/lit-scene/skyline-sign guarantee (default false). */
  skipStartViewportGuarantee?: boolean;
}

export interface SceneComposerResult {
  sites: SceneSite[];
  droppedForValidation: number;
  spursAdded: number;
  utilityLinksAdded: number;
}

interface TerrainUndoEntry {
  idx: number;
  biome: number;
  height: number;
  walk: number;
  build: number;
}

interface SiteUndoRecord {
  site: SceneSite;
  terrain: TerrainUndoEntry[];
  addedPropsStart: number;
  addedPlaceStart: number;
  addedLinkStart: number;
  addedEmitterStart: number;
  addedCatenaryStart: number;
  addedOccupied: number[];
  addedBlockedTiles: number[];
  hadBlockingProp: boolean;
  protectedStartVista?: boolean;
  coverGroupId?: number;
  onRollback?: () => void;
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sqrtApprox(x: number): number {
  if (x <= 0) return 0;
  let g = x > 1 ? x * 0.5 : 1;
  for (let i = 0; i < 6; i++) {
    g = 0.5 * (g + x / g);
  }
  return g;
}

/** Deterministic approximation of atan2(x, z) with zero Math trig calls. */
function vectorToYaw(fx: number, fz: number): number {
  if (fx === 0 && fz === 0) return 0;
  const ax = fx < 0 ? -fx : fx;
  const az = fz < 0 ? -fz : fz;
  let angle = 0;
  if (az >= ax) {
    const u = ax / az;
    const base = u * (PI_4 + 0.273 * (1 - u));
    angle = fz >= 0 ? (fx >= 0 ? base : -base) : fx >= 0 ? PI - base : -PI + base;
  } else {
    const u = az / ax;
    const base = PI * 0.5 - u * (PI_4 + 0.273 * (1 - u));
    angle = fz >= 0 ? (fx >= 0 ? base : -base) : fx >= 0 ? PI - base : -PI + base;
  }
  return angle;
}

/** Pure arithmetic forward unit vector along local asphalt road tangent at `(tx, tz)`. */
function computeRoadForwardVector(biomes: Uint8Array, size: number, tx: number, tz: number): [number, number] {
  let sx = 0;
  let sz = 0;
  for (let dz = -2; dz <= 2; dz++) {
    const nz = tz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      if (nx < 0 || nx >= size) continue;
      if (biomes[nz * size + nx] !== BIOME.ASPHALT) continue;
      const dot = dx + dz * 0.001 >= 0 ? 1 : -1;
      sx += dx * dot;
      sz += dz * dot;
    }
  }
  const len = sqrtApprox(sx * sx + sz * sz);
  if (len < 0.1) return [0, 1];
  return [sx / len, sz / len];
}

/** Pure arithmetic unit vector pointing from `(tx, tz)` toward nearest water/seep tile within radius 4. */
function computeWaterFacingVector(biomes: Uint8Array, size: number, tx: number, tz: number): [number, number] | null {
  let bestD2 = Infinity;
  let bestDx = 0;
  let bestDz = 0;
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
        bestDx = dx;
        bestDz = dz;
      }
    }
  }
  if (!Number.isFinite(bestD2)) return null;
  const len = sqrtApprox(bestD2);
  return len > 0.1 ? [bestDx / len, bestDz / len] : [0, 1];
}

function minDistToMaglevRoute(map: GameMapLike, tx: number, tz: number): number {
  const route = map.maglevRoute;
  if (!Array.isArray(route) || route.length === 0) return Infinity;
  let bestD2 = Infinity;
  for (let i = 0; i < route.length; i++) {
    const dx = tx - route[i].tx;
    const dz = tz - route[i].tz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) bestD2 = d2;
  }
  return sqrtApprox(bestD2);
}

function isPartPassable(part: PartSpec): boolean {
  if (part.blocksPath === false) return true;
  if (part.blocksPath === true) return false;
  return PASSABLE_SCENE_PROP_TYPES.has(part.propType);
}

function isColoredSceneProp(propType: string): boolean {
  return COLORED_URBAN_TYPES.has(propType) || WAVE6_COLORED_SET.has(propType) || WAVE7_COLORED_SET.has(propType);
}

function isWetBiome(b: number): boolean {
  return b === BIOME.WATER || b === BIOME.SEEP;
}

function isPinchedWet(biomes: Uint8Array, size: number, tx: number, tz: number): boolean {
  const wetAt = (x: number, z: number): boolean => {
    if (x < 0 || x >= size || z < 0 || z >= size) return false;
    return isWetBiome(biomes[z * size + x]);
  };
  const wetN = wetAt(tx, tz - 1) || wetAt(tx, tz - 2);
  const wetS = wetAt(tx, tz + 1) || wetAt(tx, tz + 2);
  const wetE = wetAt(tx + 1, tz) || wetAt(tx + 2, tz);
  const wetW = wetAt(tx - 1, tz) || wetAt(tx - 2, tz);
  return (wetN && wetS) || (wetE && wetW);
}

function isWalkableTerrainTile(biomes: Uint8Array, walkGrid: Uint8Array, idx: number): boolean {
  if (walkGrid[idx] !== 1) return false;
  const b = biomes[idx];
  return b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP;
}

function canStepTerrain(biomes: Uint8Array, heights: Float32Array, aIdx: number, bIdx: number): boolean {
  if (biomes[aIdx] === BIOME.RAMP || biomes[bIdx] === BIOME.RAMP) return true;
  return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
}

function findNearestWalkable(
  tx: number,
  tz: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  blockedProps: Uint8Array
): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const cIdx = cz * size + cx;
  if (isWalkableTerrainTile(biomes, walkGrid, cIdx) && !blockedProps[cIdx]) return cIdx;
  let best = -1;
  let bestR2 = Infinity;
  for (let dz = -6; dz <= 6; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -6; dx <= 6; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      const r2 = dx * dx + dz * dz;
      const idx = nz * size + nx;
      if (!isWalkableTerrainTile(biomes, walkGrid, idx) || blockedProps[idx]) continue;
      if (r2 < bestR2 || (r2 === bestR2 && idx < best)) {
        bestR2 = r2;
        best = idx;
      }
    }
  }
  return best;
}

/**
 * Compute shortest octile walkable distance between all spawn pairs accounting for `blockedProps`.
 * Returns `Infinity` for any disconnected pair.
 */
function computeSpawnPairDistances(map: GameMapLike, blockedProps: Uint8Array): Map<string, number> {
  const result = new Map<string, number>();
  const spawns = map.spawns || [];
  if (spawns.length < 2) return result;

  const size = map.size;
  const N = size * size;
  const { biomes, heights, walkGrid } = map;

  const starts = spawns.map((s) => findNearestWalkable(s.tx, s.tz, size, biomes, walkGrid, blockedProps));
  const rawCost = new Int32Array(N);
  const INF = 0x3fffffff;

  for (let i = 0; i < spawns.length - 1; i++) {
    const sIdx = starts[i];
    if (sIdx < 0) {
      for (let j = i + 1; j < spawns.length; j++) result.set(`${i}:${j}`, Infinity);
      continue;
    }

    rawCost.fill(INF);
    rawCost[sIdx] = 0;
    const buckets: number[][] = [[], [], [], [], [], [], [], []];
    buckets[0].push(sIdx);
    let active = 1;
    let curCost = 0;
    let head = 0;

    let remainingTargets = 0;
    const targetSet = new Set<number>();
    for (let j = i + 1; j < spawns.length; j++) {
      if (starts[j] >= 0 && starts[j] !== sIdx) targetSet.add(starts[j]);
    }
    remainingTargets = targetSet.size;

    while (active > 0 && remainingTargets > 0) {
      let slot = curCost & 7;
      while (head >= buckets[slot].length) {
        buckets[slot].length = 0;
        head = 0;
        curCost++;
        slot = curCost & 7;
      }
      const cur = buckets[slot][head++];
      active--;
      if (rawCost[cur] !== curCost) continue;
      if (targetSet.has(cur)) {
        targetSet.delete(cur);
        remainingTargets--;
        if (remainingTargets === 0) break;
      }

      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_WEIGHTED.length; d++) {
        const [ox, oz, w] = OCTO_WEIGHTED[d];
        const nx = cx + ox;
        const nz = cz + oz;
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (!isWalkableTerrainTile(biomes, walkGrid, nIdx) || blockedProps[nIdx]) continue;
        if (!canStepTerrain(biomes, heights, cur, nIdx)) continue;
        if (d >= 4) {
          const axIdx = cz * size + nx;
          const azIdx = nz * size + cx;
          if (
            !isWalkableTerrainTile(biomes, walkGrid, axIdx) ||
            blockedProps[axIdx] ||
            !canStepTerrain(biomes, heights, cur, axIdx) ||
            !isWalkableTerrainTile(biomes, walkGrid, azIdx) ||
            blockedProps[azIdx] ||
            !canStepTerrain(biomes, heights, cur, azIdx)
          ) {
            continue;
          }
        }
        const nextCost = curCost + w;
        if (nextCost < rawCost[nIdx]) {
          rawCost[nIdx] = nextCost;
          buckets[nextCost & 7].push(nIdx);
          active++;
        }
      }
    }

    for (let j = i + 1; j < spawns.length; j++) {
      const dst = starts[j];
      if (dst < 0 || rawCost[dst] >= INF) {
        result.set(`${i}:${j}`, Infinity);
      } else {
        result.set(`${i}:${j}`, rawCost[dst]);
      }
    }
  }

  return result;
}

function buildResourceKeepoutMask(map: GameMapLike): Uint8Array {
  const size = map.size;
  const mask = new Uint8Array(size * size);
  const mark = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    const x0 = clampInt(Math.floor(cx - r), 0, size - 1);
    const x1 = clampInt(Math.ceil(cx + r), 0, size - 1);
    const z0 = clampInt(Math.floor(cz - r), 0, size - 1);
    const z1 = clampInt(Math.ceil(cz + r), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      const dz = tz - cz;
      const row = tz * size;
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - cx;
        if (dx * dx + dz * dz <= r2) {
          mask[row + tx] = 1;
        }
      }
    }
  };
  for (const s of map.salvageNodes || []) mark(s.tx, s.tz, 4);
  for (const s of map.seepNodes || []) mark(s.tx, s.tz, 5);
  for (const c of map.initialCrystals || []) mark(c.tx, c.tz, 3);
  for (const f of map.scrapFields || []) mark(f.tx, f.tz, 3);
  return mask;
}

function buildStructureKeepoutMask(map: GameMapLike): Uint8Array {
  const size = map.size;
  const mask = new Uint8Array(size * size);
  const mark = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    const x0 = clampInt(Math.floor(cx - r), 0, size - 1);
    const x1 = clampInt(Math.ceil(cx + r), 0, size - 1);
    const z0 = clampInt(Math.floor(cz - r), 0, size - 1);
    const z1 = clampInt(Math.ceil(cz + r), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      const dz = tz - cz;
      const row = tz * size;
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - cx;
        if (dx * dx + dz * dz <= r2) mask[row + tx] = 1;
      }
    }
  };
  for (const br of map.bridges || []) {
    mark(br.tx, br.tz, 6);
    if (br.ax !== undefined && br.az !== undefined) mark(br.ax, br.az, 5);
    if (br.bx !== undefined && br.bz !== undefined) mark(br.bx, br.bz, 5);
  }
  for (const v of map.viaducts || []) mark(v.tx, v.tz, 6);
  for (const t of map.tunnels || []) {
    mark(t.cx, t.cz, 6);
    mark(t.ax, t.az, 5);
    mark(t.bx, t.bz, 5);
  }
  for (const ep of map.edgePortals || []) mark(ep.tx, ep.tz, 6);
  const markSquare = (list: ReadonlyArray<{ tx: number; tz: number }> | undefined, r: number): void => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || !Number.isFinite(a.tx) || !Number.isFinite(a.tz)) continue;
      for (let dz = -r; dz <= r; dz++) {
        const tz = a.tz + dz;
        if (tz < 0 || tz >= size) continue;
        for (let dx = -r; dx <= r; dx++) {
          const tx = a.tx + dx;
          if (tx >= 0 && tx < size) mask[tz * size + tx] = 1;
        }
      }
    }
  };
  markSquare(map.relicSpawns, 1);
  markSquare(map.cacheSpawns, 1);
  markSquare(map.vaultSpawns, 2);
  markSquare(map.techLandmarks, 2);
  markSquare(map.waystations, 2);
  markSquare(map.garrisons, 2);
  markSquare(map.sacredSites, 2);
  markSquare(map.collapsibleChokes, 1);
  markSquare(map.stealthParks, 2);
  markSquare(map.geoVents, 1);
  markSquare(map.cryoLeaks, 1);
  markSquare(map.streetTransformers, 1);
  for (const br of map.bridges || []) {
    if (
      br.kioskTx !== undefined &&
      br.kioskTz !== undefined &&
      Number.isFinite(br.kioskTx) &&
      Number.isFinite(br.kioskTz)
    ) {
      markSquare([{ tx: br.kioskTx, tz: br.kioskTz }], 1);
    }
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) {
        const t = br.tiles[j];
        if (t && t.tx >= 0 && t.tx < size && t.tz >= 0 && t.tz < size) {
          mask[t.tz * size + t.tx] = 1;
        }
      }
    }
  }
  return mask;
}

function evaluateFieldCondition(
  fieldId: FieldId,
  tx: number,
  tz: number,
  idx: number,
  map: GameMapLike,
  fields: MapFields,
  resourceKeepout: Uint8Array,
  baseKeepoutRadius: number
): number {
  const size = map.size;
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
      if (d === FIELD_DIST_UNREACHABLE || d > 12) return 0;
      return (13 - d) / 12;
    }
    case 'onWater':
      return b === BIOME.WATER || b === BIOME.SEEP ? 1 : 0;
    case 'shore': {
      const d = fields.distToWater[idx];
      return d >= 1 && d <= 3 ? 1 : 0;
    }
    case 'nearCliff': {
      const d = fields.distToCliff[idx];
      if (d === FIELD_DIST_UNREACHABLE || d > 8) return 0;
      return (9 - d) / 8;
    }
    case 'nearRoad': {
      const d = fields.distToRoad[idx];
      if (d === 0 || d === FIELD_DIST_UNREACHABLE || d > 12) return 0;
      return (13 - d) / 12;
    }
    case 'onRoad':
      return b === BIOME.ASPHALT || fields.distToRoad[idx] === 0 ? 1 : 0;
    case 'nearDistrict': {
      const d = fields.distToDistrict[idx];
      if (d === FIELD_DIST_UNREACHABLE || d > 14) return 0;
      return (15 - d) / 14;
    }
    case 'offDistrict':
      return fields.distToDistrict[idx] > 12 ? 1 : 0;
    case 'nearSpawn':
      return minDistToSpawns(tx, tz, map.spawns) < 26 ? 1 : 0;
    case 'spawnZone':
      return isInsideSpawnBuildZone(tx, tz, map.spawns) || minDistToSpawns(tx, tz, map.spawns) < baseKeepoutRadius
        ? 1
        : 0;
    case 'resourceKeepout':
      return resourceKeepout[idx] ? 1 : 0;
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
      const diff = d2 - d1;
      const ratio = diff / Math.max(1, d1 + d2);
      return ratio <= 0.15 ? 1 - ratio * 4 : 0;
    }
    case 'midMap': {
      const half = size * 0.5;
      const dx = tx - half;
      const dz = tz - half;
      const d2 = dx * dx + dz * dz;
      const maxR2 = size * 0.28 * (size * 0.28);
      return d2 <= maxR2 ? 1 - d2 / (maxR2 * 2) : 0;
    }
    case 'mapEdge': {
      const edgeDist = Math.min(tx, size - 1 - tx, tz, size - 1 - tz);
      return edgeDist <= 18 ? (19 - edgeDist) / 19 : 0;
    }
    case 'nearMaglev': {
      const route = map.maglevRoute;
      if (!Array.isArray(route) || route.length === 0) return 0;
      const d = minDistToMaglevRoute(map, tx, tz);
      return d <= 5.0 ? (6.0 - d) / 6.0 : 0;
    }
    case 'offMaglev': {
      const route = map.maglevRoute;
      if (!Array.isArray(route) || route.length < 2) return 0;
      return minDistToMaglevRoute(map, tx, tz) > 4.5 ? 1 : 0;
    }
  }
}

function getNearestSpawnSector(fields: MapFields, idx: number): { spawnIdx: number; dist: number } {
  let bestSpawn = 0;
  let bestDist = FIELD_DIST_UNREACHABLE;
  for (let s = 0; s < fields.spawnPathDistances.length; s++) {
    const d = fields.spawnPathDistances[s][idx];
    if (d < bestDist) {
      bestDist = d;
      bestSpawn = s;
    }
  }
  return { spawnIdx: bestSpawn, dist: bestDist };
}

function findSpurPathToRoad(
  siteTx: number,
  siteTz: number,
  map: GameMapLike,
  resourceKeepout: Uint8Array,
  occupied: Set<number>,
  blockedPropsGrid: Uint8Array,
  maxSteps: number
): { path: Array<[number, number]>; joinTx: number; joinTz: number } | null {
  const size = map.size;
  const N = size * size;
  const { biomes, heights, walkGrid, spawns } = map;

  const startIdx = siteTz * size + siteTx;
  if (biomes[startIdx] === BIOME.ASPHALT) {
    return { path: [[siteTx, siteTz]], joinTx: siteTx, joinTz: siteTz };
  }

  const minX = Math.max(2, siteTx - maxSteps);
  const maxX = Math.min(size - 3, siteTx + maxSteps);
  const minZ = Math.max(2, siteTz - maxSteps);
  const maxZ = Math.min(size - 3, siteTz + maxSteps);

  const dist = new Int16Array(N).fill(-1);
  const parent = new Int32Array(N).fill(-1);
  const queue: number[] = [startIdx];
  dist[startIdx] = 0;

  let goalIdx = -1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const dCur = dist[cur];
    const cx = cur % size;
    const cz = (cur - cx) / size;

    if (dCur > 0 && biomes[cur] === BIOME.ASPHALT) {
      goalIdx = cur;
      break;
    }
    if (dCur >= maxSteps) continue;

    for (let d = 0; d < 8; d++) {
      const [ox, oz] = OCTO_WEIGHTED[d];
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
      const nIdx = nz * size + nx;
      if (dist[nIdx] >= 0) continue;

      const b = biomes[nIdx];
      const farFromSite = (nx - siteTx) * (nx - siteTx) + (nz - siteTz) * (nz - siteTz) > 5;
      if (b === BIOME.ASPHALT) {
        // Avoid joining an asphalt tile right beside an existing blocking prop so spur link clearance stays intact
        let adjBlocked = false;
        for (let bdz = -1; bdz <= 1 && !adjBlocked; bdz++) {
          const bz = nz + bdz;
          if (bz < 0 || bz >= size) continue;
          for (let bdx = -1; bdx <= 1; bdx++) {
            const bx = nx + bdx;
            if (bx < 0 || bx >= size) continue;
            if (blockedPropsGrid[bz * size + bx]) {
              adjBlocked = true;
              break;
            }
          }
        }
        if (adjBlocked) continue;
      } else {
        if (b !== BIOME.DIRT || walkGrid[nIdx] !== 1) continue;
        if (occupied.has(nIdx)) continue;
        // Keep spur clearance (up to r = 1.5) off already-placed blocking props outside this site's own pad
        if (farFromSite) {
          let nearBlocked = false;
          for (let bdz = -1; bdz <= 1 && !nearBlocked; bdz++) {
            const bz = nz + bdz;
            if (bz < 0 || bz >= size) continue;
            for (let bdx = -1; bdx <= 1; bdx++) {
              const bx = nx + bdx;
              if (bx < 0 || bx >= size) continue;
              if (blockedPropsGrid[bz * size + bx]) {
                nearBlocked = true;
                break;
              }
            }
          }
          if (nearBlocked) continue;
        }
        if (isInsideSpawnBuildZone(nx, nz, spawns)) continue;
        if (resourceKeepout[nIdx]) continue;
        if (isPinchedWet(biomes, size, nx, nz)) continue;
        if (Math.abs(heights[nIdx] - heights[cur]) > 0.55) continue;
      }

      if (d >= 4) {
        const axIdx = cz * size + nx;
        const azIdx = nz * size + cx;
        const ab = biomes[axIdx];
        const zb = biomes[azIdx];
        if ((ab !== BIOME.DIRT && ab !== BIOME.ASPHALT) || (zb !== BIOME.DIRT && zb !== BIOME.ASPHALT)) continue;
      }

      dist[nIdx] = dCur + 1;
      parent[nIdx] = cur;
      queue.push(nIdx);
    }
  }

  if (goalIdx < 0) return null;

  // Trace from goalIdx (road) back to startIdx (site) -> reverse to [road ... site]
  const rev: Array<[number, number]> = [];
  let cur = goalIdx;
  let guard = maxSteps + 4;
  while (cur >= 0 && guard-- > 0) {
    const tx = cur % size;
    const tz = (cur - tx) / size;
    rev.push([tx, tz]);
    if (cur === startIdx) break;
    cur = parent[cur];
  }
  const joinTx = goalIdx % size;
  const joinTz = (goalIdx - joinTx) / size;
  return { path: rev, joinTx, joinTz };
}

function simplifyPolyline(pts: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  if (pts.length <= 2) return pts.map(([x, z]) => [x, z]);
  const out: Array<[number, number]> = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, pz] = out[out.length - 1];
    const [cx, cz] = pts[i];
    const [nx, nz] = pts[i + 1];
    const dx1 = cx - px;
    const dz1 = cz - pz;
    const dx2 = nx - cx;
    const dz2 = nz - cz;
    if (dx1 * dz2 - dz1 * dx2 !== 0) {
      out.push([cx, cz]);
    }
  }
  const last = pts[pts.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

function isStraightCorridorClearOfProps(
  blockedPropsGrid: Uint8Array,
  size: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  corridorR: number,
  trimCenterTx: number,
  trimCenterTz: number,
  skipTrimForNonSceneStart = false
): boolean {
  const r2 = corridorR * corridorR;
  const trimR2 = 2.25 * 2.25;
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const x0 = clampInt(Math.floor(Math.min(ax, bx) - corridorR), 0, size - 1);
  const x1 = clampInt(Math.ceil(Math.max(ax, bx) + corridorR), 0, size - 1);
  const z0 = clampInt(Math.floor(Math.min(az, bz) - corridorR), 0, size - 1);
  const z1 = clampInt(Math.ceil(Math.max(az, bz) + corridorR), 0, size - 1);
  for (let tz = z0; tz <= z1; tz++) {
    const row = tz * size;
    for (let tx = x0; tx <= x1; tx++) {
      if (!blockedPropsGrid[row + tx]) continue;
      if ((tx - trimCenterTx) ** 2 + (tz - trimCenterTz) ** 2 <= trimR2) continue;
      if (!skipTrimForNonSceneStart && (tx - ax) ** 2 + (tz - az) ** 2 <= trimR2) continue;
      let d2: number;
      if (lenSq < 1e-6) {
        d2 = (tx - ax) ** 2 + (tz - az) ** 2;
      } else {
        const rawT = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
        const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
        const px = ax + dx * t;
        const pz = az + dz * t;
        d2 = (tx - px) ** 2 + (tz - pz) ** 2;
      }
      if (d2 <= r2) return false;
    }
  }
  return true;
}

function findNearestPlace(
  places: readonly Place[],
  tx: number,
  tz: number,
  filter?: (p: Place) => boolean
): Place | null {
  let best: Place | null = null;
  let bestD2 = Infinity;
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (filter && !filter(p)) continue;
    const dx = p.tx - tx;
    const dz = p.tz - tz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2 || (d2 === bestD2 && best && p.id < best.id)) {
      bestD2 = d2;
      best = p;
    }
  }
  return best;
}

function findUtilitySourcePlace(
  map: GameMapLike,
  needCls: LinkClass,
  tx: number,
  tz: number,
  excludePlaceId: number | null,
  feedsByPlaceId: Map<number, Set<LinkClass>>
): Place | null {
  const graph = map.worldGraph;
  if (!graph) return null;

  const connectedIds = new Set<number>();
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (l.cls === needCls && l.state === 'intact') {
      connectedIds.add(l.from);
      connectedIds.add(l.to);
    }
  }
  for (const [pid, feeds] of feedsByPlaceId.entries()) {
    if (feeds.has(needCls)) connectedIds.add(pid);
  }

  let best: Place | null = null;
  let bestD2 = MAX_UTILITY_DISTANCE * MAX_UTILITY_DISTANCE;
  for (let i = 0; i < graph.places.length; i++) {
    const p = graph.places[i];
    if (excludePlaceId !== null && p.id === excludePlaceId) continue;
    if (!connectedIds.has(p.id)) continue;
    const dx = p.tx - tx;
    const dz = p.tz - tz;
    const d2 = dx * dx + dz * dz;
    if (d2 <= bestD2) {
      if (d2 < bestD2 || (best && p.id < best.id)) {
        bestD2 = d2;
        best = p;
      }
    }
  }
  return best;
}

function recordTerrainTile(undo: TerrainUndoEntry[], seen: Set<number>, map: GameMapLike, idx: number): void {
  if (seen.has(idx)) return;
  seen.add(idx);
  undo.push({
    idx,
    biome: map.biomes[idx],
    height: map.heights[idx],
    walk: map.walkGrid[idx],
    build: map.buildGrid[idx],
  });
}

function isBeaconKitLight(kitId: string, color?: string): boolean {
  if (/beacon|relay|watchtower|checkpoint|border|heliostat|lighthouse/i.test(kitId)) return true;
  if (typeof color === 'string' && /^#?[0-9a-f]{6}$/i.test(color)) {
    const hex = color.startsWith('#') ? color.slice(1) : color;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (r >= 220 && g <= 96 && b <= 96) return true;
  }
  return false;
}

function emitKitLightsAndEmitters(
  map: GameMapLike,
  kit: SceneKit,
  originTx: number,
  originTz: number,
  rx: number,
  rz: number,
  fx: number,
  fz: number,
  size: number,
  emitterCap = 160
): void {
  if (!Array.isArray(map.ambientEmitters)) return;
  const lightTaggedTiles = new Map<number, { yOffset?: number; radius?: number; intensity?: number }>();
  let dynamicLightsAdded = 0;
  if (Array.isArray(kit.lights)) {
    for (let li = 0; li < kit.lights.length && dynamicLightsAdded < 2; li++) {
      if (map.ambientEmitters.length >= emitterCap) break;
      const lt = kit.lights[li];
      if (!lt || !lt.dynamic) continue;
      const ltx = clampInt(Math.round(originTx + rx * lt.dx + fx * lt.dz), 2, size - 3);
      const ltz = clampInt(Math.round(originTz + rz * lt.dx + fz * lt.dz), 2, size - 3);
      const tileKey = ltz * size + ltx;
      const hasColocatedLightEmitter =
        Array.isArray(kit.emitters) &&
        kit.emitters.some((em) => {
          if (em.kind !== 'flare' && em.kind !== 'hologram') return false;
          const etx = clampInt(Math.round(originTx + rx * em.dx + fx * em.dz), 2, size - 3);
          const etz = clampInt(Math.round(originTz + rz * em.dx + fz * em.dz), 2, size - 3);
          return etx === ltx && etz === ltz;
        });
      if (hasColocatedLightEmitter) {
        lightTaggedTiles.set(tileKey, { yOffset: lt.y, radius: lt.radius, intensity: lt.intensity });
        dynamicLightsAdded++;
        continue;
      }
      const lw = map.tileToWorld(ltx, ltz);
      const safeColor = lt.color && HAZARD_RESERVED_HUE_SET.has(lt.color.toLowerCase()) ? '#78d8ff' : lt.color;
      const kind: AmbientEmitterAnchor['kind'] = lt.kind ?? (isBeaconKitLight(kit.id, safeColor) ? 'beacon' : 'warm');
      const entry: AmbientEmitterAnchor = {
        x: lw.x,
        z: lw.z,
        ...(lt.y !== undefined ? { yOffset: lt.y } : {}),
        kind,
        intensity: lt.intensity,
        radius: lt.radius,
        ...(safeColor ? { color: safeColor } : {}),
        hero: true,
      };
      map.ambientEmitters.push(entry);
      dynamicLightsAdded++;
    }
  }
  if (Array.isArray(kit.emitters)) {
    for (let ei = 0; ei < kit.emitters.length; ei++) {
      if (map.ambientEmitters.length >= emitterCap) break;
      const em = kit.emitters[ei];
      const etx = clampInt(Math.round(originTx + rx * em.dx + fx * em.dz), 2, size - 3);
      const etz = clampInt(Math.round(originTz + rz * em.dx + fz * em.dz), 2, size - 3);
      const ew = map.tileToWorld(etx, etz);
      const safeColor = em.color && HAZARD_RESERVED_HUE_SET.has(em.color.toLowerCase()) ? '#78d8ff' : em.color;
      const promoted = lightTaggedTiles.get(etz * size + etx);
      const resolvedSound = em.sound ?? kit.sound ?? kit.soundId;
      const entry: AmbientEmitterAnchor = {
        x: ew.x,
        z: ew.z,
        kind: em.kind,
        intensity: promoted?.intensity ?? em.intensity ?? 0.85,
        ...(safeColor ? { color: safeColor } : {}),
        ...(resolvedSound ? { sound: resolvedSound } : {}),
        ...(promoted?.yOffset !== undefined ? { yOffset: promoted.yOffset } : {}),
        ...(promoted?.radius !== undefined ? { radius: promoted.radius } : {}),
        ...(promoted ? { hero: true } : {}),
      };
      map.ambientEmitters.push(entry);
    }
  }
}

function rollbackSite(
  record: SiteUndoRecord,
  map: GameMapLike,
  occupied: Set<number>,
  blockedPropsGrid: Uint8Array
): void {
  for (let i = record.terrain.length - 1; i >= 0; i--) {
    const t = record.terrain[i];
    map.biomes[t.idx] = t.biome;
    map.heights[t.idx] = t.height;
    map.walkGrid[t.idx] = t.walk;
    map.buildGrid[t.idx] = t.build;
  }
  map.props.length = record.addedPropsStart;
  if (map.worldGraph) {
    map.worldGraph.places.length = record.addedPlaceStart;
    map.worldGraph.links.length = record.addedLinkStart;
  }
  if (Array.isArray(map.ambientEmitters)) {
    map.ambientEmitters.length = record.addedEmitterStart;
  }
  if (Array.isArray(map.catenaryLinks)) {
    map.catenaryLinks.length = record.addedCatenaryStart;
  }
  for (let i = 0; i < record.addedOccupied.length; i++) {
    occupied.delete(record.addedOccupied[i]);
  }
  for (let i = 0; i < record.addedBlockedTiles.length; i++) {
    blockedPropsGrid[record.addedBlockedTiles[i]] = 0;
  }
  if (record.onRollback) record.onRollback();
}

function canPlacePartAt(
  map: GameMapLike,
  propType: string,
  tx: number,
  tz: number,
  surface: PartSurface,
  occupied: Set<number>,
  resourceKeepout: Uint8Array,
  baseKeepoutRadius: number,
  minSpawnDistOverride?: number,
  linkCoreMask?: Uint8Array
): boolean {
  const size = map.size;
  if (tx < 2 || tx >= size - 2 || tz < 2 || tz >= size - 2) return false;
  const idx = tz * size + tx;
  if (occupied.has(idx)) return false;
  if (resourceKeepout[idx]) return false;
  if (isInsideSpawnBuildZone(tx, tz, map.spawns)) return false;
  const minSpawnDist = minSpawnDistOverride ?? Math.min(15, baseKeepoutRadius - 2);
  if (minDistToSpawns(tx, tz, map.spawns) < minSpawnDist) return false;

  const b = map.biomes[idx];
  const passable = PASSABLE_SCENE_PROP_TYPES.has(propType);
  if (!passable && linkCoreMask && linkCoreMask[idx]) return false;

  if (surface === 'asphalt_overhead') {
    return passable && (b === BIOME.ASPHALT || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
  }
  if (surface === 'concrete_floor') {
    return passable && (b === BIOME.CONCRETE || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
  }
  if (surface === 'water') {
    return b === BIOME.WATER;
  }
  if (surface === 'water_or_seep') {
    return b === BIOME.WATER || b === BIOME.SEEP;
  }
  if (surface === 'bank') {
    return (b === BIOME.DIRT || b === BIOME.MARSH) && map.walkGrid[idx] === 1;
  }
  // 'land'
  if (b !== BIOME.DIRT && b !== BIOME.MARSH && !(CONCRETE_PAD_LAND_PROPS.has(propType) && b === BIOME.CONCRETE)) {
    return false;
  }
  if (map.walkGrid[idx] !== 1) return false;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nb = map.biomes[(tz + dz) * size + (tx + dx)];
      if (nb === BIOME.RAMP || nb === BIOME.FORD) return false;
    }
  }
  return true;
}

/**
 * Run the 8-step deterministic scene kit composition pipeline on `map`.
 */
export function composeSceneKits(
  map: GameMapLike,
  kits: readonly SceneKit[],
  options: SceneComposerOptions = {}
): SceneComposerResult {
  if (!Array.isArray(map.sceneSites)) map.sceneSites = [];
  if (!Array.isArray(map.coverFields)) map.coverFields = [];
  if (!Array.isArray(map.ambientEmitters)) map.ambientEmitters = [];
  if (!Array.isArray(map.catenaryLinks)) map.catenaryLinks = [];
  if (!Array.isArray(map.vignettes)) map.vignettes = [];

  if (!kits || kits.length === 0) {
    return {
      sites: map.sceneSites,
      droppedForValidation: 0,
      spursAdded: 0,
      utilityLinksAdded: 0,
    };
  }

  // Steps 1 & 2: ensure shared fields & land-use zones exist
  const fields = map.fields ?? computeMapFields(map);
  map.fields = fields;
  const zones = map.zones ?? assignLandUseZones(map, fields);
  map.zones = zones;

  const size = map.size;
  const N = size * size;
  const tileSize = options.tileSize ?? map.tileSize ?? 2;
  const baseKeepoutRadius = options.baseKeepoutRadius ?? SCENE_BASE_KEEPOUT_RADIUS;
  const stride = Math.max(1, options.candidateStride ?? 2);
  const maxSitesTotal = options.maxSitesTotal ?? 56;

  const crystalTiles = new Set<number>();
  for (const c of map.initialCrystals || []) {
    crystalTiles.add(c.tz * size + c.tx);
  }
  const bridgeDeckTiles = new Set<number>();
  for (const br of map.bridges || []) {
    if (Array.isArray(br.tiles)) {
      for (const t of br.tiles) bridgeDeckTiles.add(t.tz * size + t.tx);
    }
  }

  const outskirtsMask = buildWalkableOutskirtsMask(map);
  const resourceKeepout = buildResourceKeepoutMask(map);
  const structureKeepout = buildStructureKeepoutMask(map);
  const linkCoreMask = buildLinkCoreMask(map, { excludeSevered: true, trimSceneTerminusRadius: 2.25 });
  const stampSpurSegmentsIntoLinkCore = (
    path: ReadonlyArray<readonly [number, number]>,
    access: string,
    siteTx: number,
    siteTz: number
  ): void => {
    const spurR = access === 'highway' ? 1.5 : access === 'arterial' ? 1.15 : access === 'track' ? 0.95 : 0;
    if (spurR <= 0 || path.length < 2) return;
    const spurR2 = spurR * spurR;
    const trimPadR2 = 2.25 * 2.25;
    for (let s = 0; s < path.length - 1; s++) {
      const [ax, az] = path[s];
      const [bx, bz] = path[s + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      const x0 = clampInt(Math.floor(Math.min(ax, bx) - spurR), 0, size - 1);
      const x1 = clampInt(Math.ceil(Math.max(ax, bx) + spurR), 0, size - 1);
      const z0 = clampInt(Math.floor(Math.min(az, bz) - spurR), 0, size - 1);
      const z1 = clampInt(Math.ceil(Math.max(az, bz) + spurR), 0, size - 1);
      for (let tz = z0; tz <= z1; tz++) {
        const row = tz * size;
        for (let tx = x0; tx <= x1; tx++) {
          if ((tx - siteTx) * (tx - siteTx) + (tz - siteTz) * (tz - siteTz) <= trimPadR2) continue;
          let d2: number;
          if (lenSq < 1e-6) {
            d2 = (tx - ax) * (tx - ax) + (tz - az) * (tz - az);
          } else {
            const rawT = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
            const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
            const px = ax + dx * t;
            const pz = az + dz * t;
            d2 = (tx - px) * (tx - px) + (tz - pz) * (tz - pz);
          }
          if (d2 <= spurR2) linkCoreMask[row + tx] = 1;
        }
      }
    }
  };

  const occupied = new Set<number>();
  const blockedPropsGrid = new Uint8Array(N);
  for (let i = 0; i < map.props.length; i++) {
    const p = map.props[i];
    const t = map.worldToTile(p.x, p.z);
    const idx = t.tz * size + t.tx;
    occupied.add(idx);
    if (!PASSABLE_SCENE_PROP_TYPES.has(p.type)) {
      blockedPropsGrid[idx] = 1;
    }
  }
  for (let i = 0; i < map.sceneSites.length; i++) {
    const s = map.sceneSites[i];
    occupied.add(s.tz * size + s.tx);
  }

  // Baseline spawn-to-spawn path distances for Step 8 (<= 2% path delta guarantee)
  const baselinePairDists = computeSpawnPairDistances(map, blockedPropsGrid);

  // Step 3: Order kits — apply MapTheme filter when composing full kit registry, then sort rule/hero/feeder/tier
  const effectiveKits =
    !options.ignoreTheme && map.mapTheme && kits.length > 25 ? selectThemeSceneKits(kits, map.mapTheme) : kits;
  const tierRank = (k: SceneKit): number => (k.rule ? 0 : k.tier === 'hero' ? 1 : k.tier === 'major' ? 2 : 3);
  const feedRank = (k: SceneKit): number => (Array.isArray(k.feeds) && k.feeds.length > 0 ? 0 : 1);
  const orderedKits = effectiveKits
    .map((kit, idx) => ({ kit, idx }))
    .sort((a, b) => tierRank(a.kit) - tierRank(b.kit) || feedRank(a.kit) - feedRank(b.kit) || a.idx - b.idx)
    .map((entry) => entry.kit);

  const acceptedRecords: SiteUndoRecord[] = [];
  const acceptedSites: SceneSite[] = [...map.sceneSites];
  let scenicSitesCount = acceptedSites.filter((s) => !s.rule || s.access !== 'none').length;
  let nextCoverGroupId = 1;
  const hostedRuleAnchors = new Set<string>();
  const feedsByPlaceId = new Map<number, Set<LinkClass>>();
  const slotCounters = new Map<string, number>();
  let spursAdded = 0;
  let utilityLinksAdded = 0;
  let roadsEdited = false;
  const startVistaReserve =
    !options.skipStartViewportGuarantee && kits.length > 5 && map.spawns.length > 0 ? map.spawns.length : 0;
  const scenicLoopMax =
    startVistaReserve > 0 && maxSitesTotal > 40 ? Math.max(40, maxSitesTotal - startVistaReserve) : maxSitesTotal;
  const litKitIds = new Set<string>();
  for (let i = 0; i < kits.length; i++) {
    if (kits[i].lights.length > 0) litKitIds.add(kits[i].id);
  }

  const allocatePropId = (stage: string, tx: number, tz: number): number => {
    const tileIdx = tz * size + tx;
    const key = `${stage}:${tileIdx}`;
    const slot = slotCounters.get(key) ?? 0;
    slotCounters.set(key, slot + 1);
    return deriveStablePropId(stage, tileIdx, slot);
  };

  interface RuleAnchorRef {
    key: string;
    anchorId: string | number;
    tx: number;
    tz: number;
    yaw: number;
    excludeTx?: number;
    excludeTz?: number;
  }

  const resolveRuleAnchors = (rule: KitRule): RuleAnchorRef[] => {
    const out: RuleAnchorRef[] = [];
    if (rule.host === 'techLandmark') {
      const defaults = ['overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor'];
      const list = map.techLandmarks || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const t = item.type || defaults[i % defaults.length];
        if (t !== rule.type) continue;
        const id = item.id ?? i + 1;
        out.push({ key: `techLandmark:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'garrison') {
      const list = map.garrisons || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const t = item.type || 'garrison_strongpoint';
        if (t !== rule.type) continue;
        const id = item.id ?? i + 1;
        out.push({ key: `garrison:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'relay') {
      const list = map.salvageNodes || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = i + 1;
        out.push({ key: `relay:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'choke') {
      const list = map.collapsibleChokes || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const t = item.type || 'collapsible_gantry';
        if (t !== rule.type) continue;
        const id = item.id ?? i + 1;
        out.push({
          key: `choke:${id}`,
          anchorId: id,
          tx: item.tx,
          tz: item.tz,
          yaw: item.axis === 'z' ? PI * 0.5 : 0,
        });
      }
      return out;
    }
    if (rule.host === 'cache') {
      const list = map.cacheSpawns || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? `cache_${i}`;
        out.push({ key: `cache:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'vault') {
      const list = map.vaultSpawns || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? `vault_${i}`;
        out.push({ key: `vault:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'relic') {
      const list = map.relicSpawns || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? `relic_${i}`;
        out.push({ key: `relic:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'stealthPark') {
      const list = map.stealthParks || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? `stealth_park_${i}`;
        out.push({ key: `stealthPark:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'waystation') {
      const list = map.waystations || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? `waystation_${i}`;
        out.push({ key: `waystation:${id}`, anchorId: id, tx: item.tx, tz: item.tz, yaw: 0 });
      }
      return out;
    }
    if (rule.host === 'bridge') {
      const list = map.bridges || [];
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const id = item.id ?? i + 1;
        out.push({
          key: `bridge:${id}`,
          anchorId: id,
          tx: item.kioskTx ?? item.tx,
          tz: item.kioskTz ?? item.tz,
          yaw: Number.isFinite(item.yaw) ? (item.yaw as number) : item.axis === 'x' ? PI * 0.5 : 0,
          excludeTx: item.tx,
          excludeTz: item.tz,
        });
      }
      return out;
    }
    if (rule.host === 'hazardSource') {
      if (rule.hazard === 'cryo_leak') {
        const list = map.cryoLeaks || [];
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const id = item.id ?? `cryo_leak_${i}`;
          const ptx = item.pumpTx ?? item.tx;
          const ptz = item.pumpTz ?? item.tz;
          out.push({
            key: `hazardSource:${id}`,
            anchorId: id,
            tx: ptx,
            tz: ptz,
            yaw: 0,
            excludeTx: item.tx,
            excludeTz: item.tz,
          });
        }
      }
      return out;
    }
    return out;
  };

  const isKitFootprintValid = (
    kit: SceneKit,
    tx: number,
    tz: number,
    halfW: number,
    halfH: number,
    allowSlopeRelaxed = false,
    minKeepoutRadius = baseKeepoutRadius,
    ignoreLaneFootprint = false
  ): boolean => {
    let minH = Infinity;
    let maxH = -Infinity;
    const partMinDist = minKeepoutRadius < baseKeepoutRadius ? minKeepoutRadius : baseKeepoutRadius - 2;
    for (let fz = -halfH; fz <= halfH; fz++) {
      for (let fx = -halfW; fx <= halfW; fx++) {
        const ptx = tx + fx;
        const ptz = tz + fz;
        if (ptx < 3 || ptx >= size - 3 || ptz < 3 || ptz >= size - 3) return false;
        const pIdx = ptz * size + ptx;
        if (occupied.has(pIdx) || resourceKeepout[pIdx] || structureKeepout[pIdx]) return false;
        if (isInsideSpawnBuildZone(ptx, ptz, map.spawns) || minDistToSpawns(ptx, ptz, map.spawns) < partMinDist) {
          return false;
        }
        const pb = map.biomes[pIdx];
        const isCenterTile = fx === 0 && fz === 0;
        const allowShoreWater =
          kit.nucleus.surface === 'bank' && !isCenterTile && (pb === BIOME.WATER || pb === BIOME.SEEP);
        if (
          (!allowShoreWater && (pb === BIOME.WATER || pb === BIOME.SEEP)) ||
          pb === BIOME.CLIFF ||
          pb === BIOME.RAMP ||
          pb === BIOME.FORD ||
          (kit.nucleus.surface !== 'asphalt_overhead' && pb === BIOME.ASPHALT)
        ) {
          return false;
        }
        if (kit.blocking === 'offLane' && !ignoreLaneFootprint && fields.lanes[pIdx]) return false;
        const h = map.heights[pIdx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    if (!allowSlopeRelaxed && kit.ground.padRadius > 0 && kit.ground.padBiome !== 'none' && maxH - minH > 0.65) {
      return false;
    }
    return true;
  };

  const tryComposeScenicCandidate = (
    kit: SceneKit,
    cand: { tx: number; tz: number; idx: number; ownerSpawn: number },
    halfW: number,
    halfH: number,
    placedForKit: SceneSite[],
    sectorCounts: Int32Array,
    opts: {
      requireIntact?: boolean;
      protectedStartVista?: boolean;
      minKeepoutRadius?: number;
      coverGroupId?: number;
    } = {}
  ): SceneSite | null => {
    const canHostCover = Boolean(kit.coverField && !kit.rule && !kit.anchorBind);
    if (canHostCover && minDistToSpawns(cand.tx, cand.tz, map.spawns) < 18) {
      return null;
    }
    const [fpW, fpH] = kit.site.footprint;
    const terrainUndo: TerrainUndoEntry[] = [];
    const terrainSeen = new Set<number>();
    const addedPropsStart = map.props.length;
    const addedPlaceStart = map.worldGraph.places.length;
    const addedLinkStart = map.worldGraph.links.length;
    const addedEmitterStart = map.ambientEmitters?.length ?? 0;
    const addedCatenaryStart = map.catenaryLinks?.length ?? 0;
    const addedOccupied: number[] = [];
    const addedBlockedTiles: number[] = [];

    const zone = getZoneAt(zones, cand.tx, cand.tz) ?? 'open_flats';
    const siteName = kit.name || kit.id;
    const siteId = `scene_${kit.id}_${acceptedSites.length}`;

    let spurResult: { path: Array<[number, number]>; joinTx: number; joinTz: number } | null = null;
    let spurLinkPath: Array<[number, number]> | null = null;
    let placeId: number | null = null;
    let spurLinkId: number | null = null;
    const utilityLinkIds: number[] = [];
    let failed = false;

    if (kit.access === 'highway' || kit.access === 'arterial') {
      spurResult = findSpurPathToRoad(
        cand.tx,
        cand.tz,
        map,
        resourceKeepout,
        occupied,
        blockedPropsGrid,
        MAX_SPUR_DISTANCE
      );
      if (!spurResult || spurResult.path.length < 1) {
        failed = true;
      } else {
        const roadPlace =
          findNearestPlace(map.worldGraph.places, spurResult.joinTx, spurResult.joinTz, (p) => p.kind !== 'resource') ||
          findNearestPlace(map.worldGraph.places, spurResult.joinTx, spurResult.joinTz);
        if (!roadPlace) {
          failed = true;
        } else {
          const scenePlace = addPlace(map.worldGraph, 'scene', cand.tx, cand.tz, siteName);
          placeId = scenePlace.id;
          const linkPath = simplifyPolyline(spurResult.path);
          spurLinkPath = linkPath;
          const spurLink = addLink(map.worldGraph, kit.access, roadPlace.id, scenePlace.id, linkPath, [], 'intact');
          spurLinkId = spurLink.id;
        }
      }
    } else if (kit.access === 'track') {
      const hubPlace =
        findNearestPlace(
          map.worldGraph.places,
          cand.tx,
          cand.tz,
          (p) =>
            p.kind !== 'resource' &&
            isStraightCorridorClearOfProps(
              blockedPropsGrid,
              size,
              p.tx,
              p.tz,
              cand.tx,
              cand.tz,
              0.95,
              cand.tx,
              cand.tz,
              p.kind !== 'scene'
            )
        ) || findNearestPlace(map.worldGraph.places, cand.tx, cand.tz, (p) => p.kind !== 'resource');
      if (!hubPlace) {
        failed = true;
      } else {
        const scenePlace = addPlace(map.worldGraph, 'scene', cand.tx, cand.tz, siteName);
        placeId = scenePlace.id;
        spurLinkPath = [
          [hubPlace.tx, hubPlace.tz],
          [cand.tx, cand.tz],
        ];
        const trackLink = addLink(map.worldGraph, 'track', hubPlace.id, scenePlace.id, spurLinkPath, [], 'intact');
        spurLinkId = trackLink.id;
      }
    }

    let unmetNeeds = false;
    if (!failed && Array.isArray(kit.needs) && kit.needs.length > 0) {
      for (let ni = 0; ni < kit.needs.length; ni++) {
        const needCls = kit.needs[ni];
        const srcPlace = findUtilitySourcePlace(map, needCls, cand.tx, cand.tz, placeId, feedsByPlaceId);
        if (!srcPlace) {
          unmetNeeds = true;
          continue;
        }
        if (placeId === null) {
          const scenePlace = addPlace(map.worldGraph, 'scene', cand.tx, cand.tz, siteName);
          placeId = scenePlace.id;
        }
        const utilLink = addLink(
          map.worldGraph,
          needCls,
          srcPlace.id,
          placeId,
          [
            [srcPlace.tx, srcPlace.tz],
            [cand.tx, cand.tz],
          ],
          [],
          'intact'
        );
        utilityLinkIds.push(utilLink.id);
      }
    }

    let chosenState: SceneState = kit.states.includes('intact') ? 'intact' : (kit.states[0] ?? 'intact');
    if (unmetNeeds) {
      chosenState = 'abandoned';
    } else if (zone === 'crystal_blight' && kit.states.includes('crystal')) {
      chosenState = 'crystal';
    }
    if (opts.requireIntact && chosenState === 'abandoned') {
      failed = true;
    }

    let fx = 0;
    let fz = 1;
    const wantsShore = kit.site.want.some(([f]) => f === 'shore');
    const waterVec = wantsShore ? computeWaterFacingVector(map.biomes, size, cand.tx, cand.tz) : null;
    if (waterVec) {
      fx = waterVec[0];
      fz = waterVec[1];
    } else if (kit.nucleus.surface === 'asphalt_overhead') {
      const [rfx, rfz] = computeRoadForwardVector(map.biomes, size, cand.tx, cand.tz);
      fx = rfx;
      fz = rfz;
    } else if (spurResult && spurResult.path.length >= 2) {
      const [jx, jz] = spurResult.path[Math.max(0, spurResult.path.length - 3)];
      const vx = jx - cand.tx;
      const vz = jz - cand.tz;
      const vLen = sqrtApprox(vx * vx + vz * vz);
      if (vLen > 0.2) {
        fx = vx / vLen;
        fz = vz / vLen;
      }
    } else {
      const mapHalf = size * 0.5;
      const vx = mapHalf - cand.tx;
      const vz = mapHalf - cand.tz;
      const vLen = sqrtApprox(vx * vx + vz * vz);
      if (vLen > 0.2) {
        fx = vx / vLen;
        fz = vz / vLen;
      }
    }
    const rx = -fz;
    const rz = fx;
    const siteYaw = vectorToYaw(fx, fz);

    if (!failed && kit.ground.padRadius > 0 && kit.ground.padBiome && kit.ground.padBiome !== 'none') {
      const padBiomeVal =
        kit.ground.padBiome === 'concrete'
          ? BIOME.CONCRETE
          : kit.ground.padBiome === 'asphalt'
            ? BIOME.ASPHALT
            : BIOME.DIRT;
      const pr = kit.ground.padRadius;
      let hSum = 0;
      let hCnt = 0;
      const padTiles: number[] = [];
      for (let dz = -pr; dz <= pr; dz++) {
        for (let dx = -pr; dx <= pr; dx++) {
          const ptx = cand.tx + dx;
          const ptz = cand.tz + dz;
          if (ptx < 3 || ptx >= size - 3 || ptz < 3 || ptz >= size - 3) continue;
          const pIdx = ptz * size + ptx;
          if (map.biomes[pIdx] === BIOME.DIRT || map.biomes[pIdx] === BIOME.MARSH) {
            hSum += map.heights[pIdx];
            hCnt++;
            padTiles.push(pIdx);
          }
        }
      }
      const flatH = hCnt > 0 ? hSum / hCnt : map.heights[cand.idx];
      for (let ti = 0; ti < padTiles.length; ti++) {
        const pIdx = padTiles[ti];
        recordTerrainTile(terrainUndo, terrainSeen, map, pIdx);
        map.biomes[pIdx] = padBiomeVal;
        map.heights[pIdx] = flatH;
        map.walkGrid[pIdx] = 1;
        if (padBiomeVal === BIOME.CONCRETE) map.buildGrid[pIdx] = 0;
      }
    }

    if (!failed && spurResult && (kit.access === 'highway' || kit.access === 'arterial')) {
      const keepCoreClearR = kit.nucleus.surface === 'asphalt_overhead' ? -1 : Math.max(1, kit.ground.padRadius);
      const keepCoreClearR2 = keepCoreClearR >= 0 ? keepCoreClearR * keepCoreClearR : -1;
      const spurHalfW2 = kit.access === 'highway' ? 1 : 0;
      const pList = spurResult.path;
      for (let pi = 0; pi < pList.length; pi++) {
        const [stx, stz] = pList[pi];
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx * dx + dz * dz > spurHalfW2) continue;
            const nx = stx + dx;
            const nz = stz + dz;
            if (nx < 2 || nx >= size - 2 || nz < 2 || nz >= size - 2) continue;
            const distSiteSq = (nx - cand.tx) * (nx - cand.tx) + (nz - cand.tz) * (nz - cand.tz);
            if (keepCoreClearR2 >= 0 && distSiteSq <= keepCoreClearR2) continue;
            const nIdx = nz * size + nx;
            if (occupied.has(nIdx)) continue;
            if (isInsideSpawnBuildZone(nx, nz, map.spawns) || resourceKeepout[nIdx]) continue;
            const curB = map.biomes[nIdx];
            if (
              curB === BIOME.WATER ||
              curB === BIOME.SEEP ||
              curB === BIOME.CLIFF ||
              curB === BIOME.RAMP ||
              curB === BIOME.FORD ||
              curB === BIOME.CONCRETE
            ) {
              continue;
            }
            if (isPinchedWet(map.biomes, size, nx, nz)) continue;
            recordTerrainTile(terrainUndo, terrainSeen, map, nIdx);
            map.biomes[nIdx] = BIOME.ASPHALT;
            map.walkGrid[nIdx] = 1;
            map.buildGrid[nIdx] = 1;
          }
        }
      }
    }

    const placePart = (part: PartSpec, isMandatory: boolean): MapProp | null => {
      if (kit.blocking === 'none' && !isPartPassable(part)) {
        if (isMandatory) failed = true;
        return null;
      }
      const wtx = clampInt(Math.round(cand.tx + rx * part.dx + fx * part.dz), 3, size - 4);
      const wtz = clampInt(Math.round(cand.tz + rz * part.dx + fz * part.dz), 3, size - 4);
      const wIdx = wtz * size + wtx;
      if (!kit.rule && structureKeepout[wIdx]) {
        if (isMandatory) failed = true;
        return null;
      }
      const passable = isPartPassable(part);
      if (!passable && spurLinkPath && spurLinkPath.length >= 2) {
        const spurR = kit.access === 'highway' ? 1.5 : kit.access === 'arterial' ? 1.15 : 0.95;
        if (
          (wtx - cand.tx) * (wtx - cand.tx) + (wtz - cand.tz) * (wtz - cand.tz) > 2.25 * 2.25 &&
          distanceToPath(wtx, wtz, spurLinkPath) <= spurR
        ) {
          if (isMandatory) failed = true;
          return null;
        }
      }
      if (kit.blocking === 'offLane' && !passable) {
        if (fields.lanes[wIdx] || isInsideSpawnBuildZone(wtx, wtz, map.spawns) || resourceKeepout[wIdx]) {
          if (isMandatory) failed = true;
          return null;
        }
      }
      const surface: PartSurface = part.surface ?? 'land';
      if (
        !canPlacePartAt(
          map,
          part.propType,
          wtx,
          wtz,
          surface,
          occupied,
          resourceKeepout,
          opts.minKeepoutRadius ?? baseKeepoutRadius,
          undefined,
          linkCoreMask
        )
      ) {
        if (isMandatory) failed = true;
        return null;
      }
      const { x: wx, z: wz } = map.tileToWorld(wtx, wtz);
      const wy = map.getHeightAtWorld(wx, wz);
      const scale = Array.isArray(part.scale) ? (part.scale[0] + part.scale[1]) * 0.5 : (part.scale ?? 1.0);
      const isColored = isColoredSceneProp(part.propType);
      const colorStyle =
        chosenState === 'abandoned'
          ? DEAD_COLOR_STYLE
          : isColored
            ? resolveRegionDistrictStyle(map.mapTheme, -1, wtx, wtz, size)
            : -1;
      const stage = `scene_${kit.id}`;
      const prop: MapProp = {
        id: allocatePropId(stage, wtx, wtz),
        stage,
        type: part.propType,
        x: wx,
        y: wy,
        z: wz,
        yaw: siteYaw + (part.dyaw ?? 0),
        scale,
        colorStyle,
      };
      map.props.push(prop);
      occupied.add(wIdx);
      addedOccupied.push(wIdx);
      if (!passable) {
        blockedPropsGrid[wIdx] = 1;
        addedBlockedTiles.push(wIdx);
      }
      return prop;
    };

    const propIds: number[] = [];
    let tankProp: MapProp | null = null;
    let valveProp: MapProp | null = null;
    if (!failed) {
      const nuc = placePart(kit.nucleus, true);
      if (nuc && nuc.id !== undefined) propIds.push(nuc.id);
    }
    if (!failed) {
      for (let si = 0; si < kit.satellites.length && !failed; si++) {
        const sat = kit.satellites[si];
        const placedSat = placePart(sat, !sat.optional);
        if (placedSat) {
          if (placedSat.id !== undefined) propIds.push(placedSat.id);
          if (placedSat.type === 'storageTankCluster' && !tankProp) tankProp = placedSat;
          if (placedSat.type === 'pipelineJunctionValve' && !valveProp) valveProp = placedSat;
        }
      }
    }
    if (!failed && chosenState !== 'abandoned' && tankProp && valveProp && kit.feeds?.includes('pipeline')) {
      if (Array.isArray(map.catenaryLinks) && map.catenaryLinks.length < 512) {
        map.catenaryLinks.push({
          x0: tankProp.x,
          y0: tankProp.y + 2.1,
          z0: tankProp.z,
          x1: valveProp.x,
          y1: valveProp.y + 1.6,
          z1: valveProp.z,
          sag: 0.55,
          kind: 'pipe',
        });
      }
    }

    if (!failed && chosenState !== 'abandoned') {
      for (let si = 0; si < kit.signs.length; si++) {
        const sign = kit.signs[si];
        const signProp = placePart(
          {
            propType: sign.propType ?? 'cantileverSignMast',
            dx: sign.dx,
            dz: sign.dz,
            dyaw: sign.dyaw,
            surface: 'land',
            optional: true,
          },
          false
        );
        if (signProp && signProp.id !== undefined) propIds.push(signProp.id);
      }

      emitKitLightsAndEmitters(map, kit, cand.tx, cand.tz, rx, rz, fx, fz, size, 160);
    }

    const recordBase: SiteUndoRecord = {
      site: {
        id: siteId,
        kitId: kit.id,
        name: siteName,
        zone,
        state: chosenState,
        tier: kit.tier,
        blocking: kit.blocking,
        access: kit.access,
        tx: cand.tx,
        tz: cand.tz,
        x: (cand.tx + 0.5) * tileSize,
        z: (cand.tz + 0.5) * tileSize,
        yaw: siteYaw,
        footprint: [fpW, fpH],
        placeId,
        spurLinkId,
        utilityLinkIds,
        propIds,
        ...(kit.ground.padRadius > 0 && kit.ground.padBiome && kit.ground.padBiome !== 'none'
          ? {
              padRadius: kit.ground.padRadius,
              wetApron:
                kit.ground.wetReflect !== false &&
                (kit.ground.padBiome === 'concrete' ||
                  kit.ground.padBiome === 'asphalt' ||
                  kit.ground.markings === 'depot' ||
                  kit.ground.markings === 'lanes' ||
                  kit.ground.markings === 'helipad'),
            }
          : {}),
        ...(kit.rule ? { rule: kit.rule } : {}),
        ...(canHostCover && kit.coverField
          ? { coverRadius: kit.coverField.radius, coverDamageMult: kit.coverField.damageMult }
          : {}),
        ...(kit.sound || kit.soundId ? { sound: kit.sound ?? kit.soundId } : {}),
      },
      terrain: terrainUndo,
      addedPropsStart,
      addedPlaceStart,
      addedLinkStart,
      addedEmitterStart,
      addedCatenaryStart,
      addedOccupied,
      addedBlockedTiles,
      hadBlockingProp: addedBlockedTiles.length > 0,
      ...(opts.protectedStartVista ? { protectedStartVista: true } : {}),
      ...(opts.coverGroupId !== undefined ? { coverGroupId: opts.coverGroupId } : {}),
    };

    if (failed) {
      rollbackSite(recordBase, map, occupied, blockedPropsGrid);
      return null;
    }

    acceptedRecords.push(recordBase);
    acceptedSites.push(recordBase.site);
    scenicSitesCount++;
    placedForKit.push(recordBase.site);
    if (cand.ownerSpawn >= 0 && cand.ownerSpawn < sectorCounts.length) {
      sectorCounts[cand.ownerSpawn]++;
    }
    if (spurLinkId !== null && (kit.access === 'highway' || kit.access === 'arterial')) {
      spursAdded++;
    }
    utilityLinksAdded += utilityLinkIds.length;
    if (placeId !== null && Array.isArray(kit.feeds) && kit.feeds.length > 0) {
      let fSet = feedsByPlaceId.get(placeId);
      if (!fSet) {
        fSet = new Set<LinkClass>();
        feedsByPlaceId.set(placeId, fSet);
      }
      for (let fi = 0; fi < kit.feeds.length; fi++) fSet.add(kit.feeds[fi]);
    }
    for (let fz = -halfH; fz <= halfH; fz++) {
      for (let fx2 = -halfW; fx2 <= halfW; fx2++) {
        const pIdx = (cand.tz + fz) * size + (cand.tx + fx2);
        if (!occupied.has(pIdx)) {
          occupied.add(pIdx);
          recordBase.addedOccupied.push(pIdx);
        }
      }
    }
    if (spurLinkPath) {
      stampSpurSegmentsIntoLinkCore(spurLinkPath, kit.access, cand.tx, cand.tz);
    }
    return recordBase.site;
  };

  for (let ki = 0; ki < orderedKits.length; ki++) {
    const kit = orderedKits[ki];
    const isRuleHostKit = Boolean(kit.rule && kit.access === 'none');
    if (!isRuleHostKit && scenicSitesCount >= scenicLoopMax) continue;
    const zoneSet = new Set<ZoneId>(kit.zones);
    const targetCount = kit.maxCount ?? (kit.tier === 'hero' ? 1 : kit.tier === 'major' ? 2 : 3);
    if (targetCount <= 0) continue;
    const [fpW, fpH] = kit.site.footprint;
    const halfW = Math.max(1, Math.floor(fpW * 0.5));
    const halfH = Math.max(1, Math.floor(fpH * 0.5));

    if (isRuleHostKit && kit.rule) {
      const anchors = resolveRuleAnchors(kit.rule);
      const fallbackRingOffsets: ReadonlyArray<readonly [number, number]> = [
        [3, 0],
        [-3, 0],
        [0, 3],
        [0, -3],
        [3, 2],
        [-3, 2],
        [3, -2],
        [-3, -2],
        [4, 0],
        [-4, 0],
        [0, 4],
        [0, -4],
      ];

      const canPlaceRulePassable = (wtx: number, wtz: number, anchor: RuleAnchorRef, propType: string): boolean => {
        if (wtx < 3 || wtx >= size - 3 || wtz < 3 || wtz >= size - 3) return false;
        if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) return false;
        const dx = wtx - anchor.tx;
        const dz = wtz - anchor.tz;
        // Clear 5u capture radius (TILE_SIZE=2 -> >=2.5 tiles; dx^2+dz^2 >= 7 ensures >=5.29u)
        if (dx * dx + dz * dz < 7) return false;
        if (anchor.excludeTx !== undefined && anchor.excludeTz !== undefined) {
          const edx = wtx - anchor.excludeTx;
          const edz = wtz - anchor.excludeTz;
          if (edx * edx + edz * edz < 7) return false;
        }
        const wIdx = wtz * size + wtx;
        if (occupied.has(wIdx) || crystalTiles.has(wIdx) || bridgeDeckTiles.has(wIdx)) return false;
        if (isInsideSpawnBuildZone(wtx, wtz, map.spawns)) return false;
        if (map.walkGrid[wIdx] !== 1) return false;
        const b = map.biomes[wIdx];
        if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.RAMP || b === BIOME.FORD) {
          return false;
        }
        return true;
      };

      for (let ai = 0; ai < anchors.length && ai < targetCount; ai++) {
        const anchor = anchors[ai];
        if (hostedRuleAnchors.has(anchor.key)) continue;
        hostedRuleAnchors.add(anchor.key);

        const addedPropsStart = map.props.length;
        const addedEmitterStart = map.ambientEmitters?.length ?? 0;
        const addedOccupied: number[] = [];
        const propIds: number[] = [];
        const stage = `scene_${kit.id}`;
        const zone = getZoneAt(zones, anchor.tx, anchor.tz) ?? 'open_flats';
        const siteYaw = anchor.yaw;
        const [fx, fz] = siteYaw > 1.0 && siteYaw < 2.2 ? [1, 0] : [0, 1];
        const rx = fz;
        const rz = -fx;

        const placeRulePart = (part: PartSpec, allowFallbackScan: boolean): MapProp | null => {
          const primaryTx = clampInt(Math.round(anchor.tx + rx * part.dx + fx * part.dz), 3, size - 4);
          const primaryTz = clampInt(Math.round(anchor.tz + rz * part.dx + fz * part.dz), 3, size - 4);
          let chosenTx = primaryTx;
          let chosenTz = primaryTz;
          if (!canPlaceRulePassable(chosenTx, chosenTz, anchor, part.propType)) {
            if (!allowFallbackScan) return null;
            let found = false;
            for (let fi = 0; fi < fallbackRingOffsets.length; fi++) {
              const candTx = clampInt(anchor.tx + fallbackRingOffsets[fi][0], 3, size - 4);
              const candTz = clampInt(anchor.tz + fallbackRingOffsets[fi][1], 3, size - 4);
              if (canPlaceRulePassable(candTx, candTz, anchor, part.propType)) {
                chosenTx = candTx;
                chosenTz = candTz;
                found = true;
                break;
              }
            }
            if (!found) return null;
          }
          const wIdx = chosenTz * size + chosenTx;
          const { x: wx, z: wz } = map.tileToWorld(chosenTx, chosenTz);
          const wy = map.getHeightAtWorld(wx, wz);
          const scale = Array.isArray(part.scale) ? (part.scale[0] + part.scale[1]) * 0.5 : (part.scale ?? 1.0);
          const isColored = isColoredSceneProp(part.propType);
          const prop: MapProp = {
            id: allocatePropId(stage, chosenTx, chosenTz),
            stage,
            type: part.propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: siteYaw + (part.dyaw ?? 0),
            scale,
            colorStyle: isColored ? resolveRegionDistrictStyle(map.mapTheme, -1, chosenTx, chosenTz, size) : -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          addedOccupied.push(wIdx);
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        };

        const nucProp = placeRulePart(kit.nucleus, true);
        if (nucProp) {
          for (let si = 0; si < kit.satellites.length; si++) {
            placeRulePart(kit.satellites[si], false);
          }
        }
        emitKitLightsAndEmitters(map, kit, anchor.tx, anchor.tz, 0, 0, 0, 0, size, 160);
        const anchorW = map.tileToWorld(anchor.tx, anchor.tz);
        const siteRecord: SiteUndoRecord = {
          site: {
            id: `scene_${kit.id}_${anchor.anchorId}`,
            kitId: kit.id,
            name: kit.name || kit.id,
            zone,
            state: 'intact',
            tier: kit.tier,
            blocking: 'none',
            access: 'none',
            tx: anchor.tx,
            tz: anchor.tz,
            x: anchorW.x,
            z: anchorW.z,
            yaw: siteYaw,
            footprint: [fpW, fpH],
            placeId: null,
            spurLinkId: null,
            utilityLinkIds: [],
            propIds,
            rule: kit.rule,
            anchorId: anchor.anchorId,
            ...(kit.sound || kit.soundId ? { sound: kit.sound ?? kit.soundId } : {}),
          },
          terrain: [],
          addedPropsStart,
          addedPlaceStart: map.worldGraph.places.length,
          addedLinkStart: map.worldGraph.links.length,
          addedEmitterStart,
          addedCatenaryStart: map.catenaryLinks?.length ?? 0,
          addedOccupied,
          addedBlockedTiles: [],
          hadBlockingProp: false,
        };
        acceptedRecords.push(siteRecord);
        acceptedSites.push(siteRecord.site);
      }
      continue;
    }

    if (kit.anchorBind === 'edgePortal' && Array.isArray(map.edgePortals) && map.edgePortals.length > 0) {
      const portals = map.edgePortals;
      for (let ei = 0; ei < portals.length && scenicSitesCount < maxSitesTotal; ei++) {
        const ep = portals[ei];
        const centerIdx = clampInt(Math.round(ep.tz), 0, size - 1) * size + clampInt(Math.round(ep.tx), 0, size - 1);
        if (occupied.has(centerIdx)) continue;
        const zone = getZoneAt(zones, ep.tx, ep.tz) ?? 'border';
        const siteName = ep.label || kit.name || kit.id;
        const siteId = `scene_${kit.id}_${acceptedSites.length}`;
        const terrainUndo: TerrainUndoEntry[] = [];
        const addedPropsStart = map.props.length;
        const addedPlaceStart = map.worldGraph.places.length;
        const addedLinkStart = map.worldGraph.links.length;
        const addedEmitterStart = map.ambientEmitters?.length ?? 0;
        const addedCatenaryStart = map.catenaryLinks?.length ?? 0;
        const addedOccupied: number[] = [];
        const addedBlockedTiles: number[] = [];

        const hubPlace =
          findPlaceNear(map.worldGraph, 'portal', ep.tx, ep.tz, 8) ||
          findNearestPlace(map.worldGraph.places, ep.tx, ep.tz, (p) => p.kind !== 'resource');
        let placeId: number | null = null;
        let spurLinkId: number | null = null;
        let portalSpurPath: Array<[number, number]> | null = null;
        if (hubPlace) {
          const scenePlace = addPlace(map.worldGraph, 'scene', ep.tx, ep.tz, siteName);
          placeId = scenePlace.id;
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          portalSpurPath = [
            [hubPlace.tx, hubPlace.tz],
            [ep.tx, ep.tz],
          ];
          const link = addLink(map.worldGraph, linkCls, hubPlace.id, scenePlace.id, portalSpurPath, [], 'intact');
          spurLinkId = link.id;
          spursAdded++;
        }

        const propIds: number[] = [];
        const placePortalPart = (
          propType: string,
          ptx: number,
          ptz: number,
          surface: PartSurface,
          pyaw: number
        ): MapProp | null => {
          const rx2 = clampInt(Math.round(ptx), 2, size - 3);
          const rz2 = clampInt(Math.round(ptz), 2, size - 3);
          const wIdx = rz2 * size + rx2;
          if (
            !PASSABLE_SCENE_PROP_TYPES.has(propType) &&
            portalSpurPath &&
            (rx2 - ep.tx) ** 2 + (rz2 - ep.tz) ** 2 > 2.25 * 2.25 &&
            distanceToPath(rx2, rz2, portalSpurPath) <= (kit.access === 'highway' ? 1.5 : 1.15)
          ) {
            return null;
          }
          if (
            !canPlacePartAt(
              map,
              propType,
              rx2,
              rz2,
              surface,
              occupied,
              resourceKeepout,
              baseKeepoutRadius,
              14,
              linkCoreMask
            )
          ) {
            return null;
          }
          const { x: wx, z: wz } = map.tileToWorld(rx2, rz2);
          const wy = map.getHeightAtWorld(wx, wz);
          const stage = `scene_${kit.id}`;
          const isColored = isColoredSceneProp(propType);
          const prop: MapProp = {
            id: allocatePropId(stage, rx2, rz2),
            stage,
            type: propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: pyaw,
            scale: 1.05,
            colorStyle: isColored ? resolveRegionDistrictStyle(map.mapTheme, -1, rx2, rz2, size) : -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          addedOccupied.push(wIdx);
          if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) {
            blockedPropsGrid[wIdx] = 1;
            addedBlockedTiles.push(wIdx);
          }
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        };

        placePortalPart('sectorEdgeBlastPortal', ep.tx, ep.tz, 'asphalt_overhead', ep.yaw);
        const [rfx, rfz] = computeRoadForwardVector(map.biomes, size, ep.tx, ep.tz);
        const rpx = -rfz;
        const rpz = rfx;
        const canAddBlocking = !fields.lanes[centerIdx];
        if (canAddBlocking) {
          for (const side of [1, -1]) {
            const bx = clampInt(Math.round(ep.tx + rpx * side * 2.2), 2, size - 3);
            const bz = clampInt(Math.round(ep.tz + rpz * side * 2.2), 2, size - 3);
            if (!fields.lanes[bz * size + bx]) {
              placePortalPart('jerseyBarrierRun', bx, bz, 'land', ep.yaw);
            }
          }
          const lx = clampInt(Math.round(ep.tx + rpx * 2.6 + rfx * 2.0), 2, size - 3);
          const lz = clampInt(Math.round(ep.tz + rpz * 2.6 + rfz * 2.0), 2, size - 3);
          if (!fields.lanes[lz * size + lx]) {
            placePortalPart('highwayLightPylon', lx, lz, 'land', ep.yaw);
          }
        }
        const siteSound = kit.sound ?? kit.soundId;
        if (map.ambientEmitters.length < 160) {
          map.ambientEmitters.push({
            x: ep.x,
            z: ep.z,
            kind: 'hologram',
            intensity: 1.0,
            color: '#44f0ff',
            ...(siteSound ? { sound: siteSound } : {}),
          });
        }
        if (map.ambientEmitters.length < 160) {
          map.ambientEmitters.push({
            x: ep.x + rpx * 1.4,
            z: ep.z + rpz * 1.4,
            kind: 'vent',
            intensity: 0.85,
            color: '#ffaa44',
            ...(siteSound ? { sound: siteSound } : {}),
          });
        }

        const siteRecord: SiteUndoRecord = {
          site: {
            id: siteId,
            kitId: kit.id,
            name: siteName,
            zone,
            state: 'intact',
            tier: kit.tier,
            blocking: kit.blocking,
            access: kit.access,
            tx: ep.tx,
            tz: ep.tz,
            x: ep.x,
            z: ep.z,
            yaw: ep.yaw,
            footprint: [fpW, fpH],
            placeId,
            spurLinkId,
            utilityLinkIds: [],
            propIds,
            ...(siteSound ? { sound: siteSound } : {}),
          },
          terrain: terrainUndo,
          addedPropsStart,
          addedPlaceStart,
          addedLinkStart,
          addedEmitterStart,
          addedCatenaryStart,
          addedOccupied,
          addedBlockedTiles,
          hadBlockingProp: addedBlockedTiles.length > 0,
        };
        acceptedRecords.push(siteRecord);
        acceptedSites.push(siteRecord.site);
        if (portalSpurPath) {
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          stampSpurSegmentsIntoLinkCore(portalSpurPath, linkCls, ep.tx, ep.tz);
        }
        scenicSitesCount++;
      }
      continue;
    }

    if (kit.anchorBind === 'tunnel' && Array.isArray(map.tunnels) && map.tunnels.length > 0) {
      const tunnels = map.tunnels;
      for (let ti = 0; ti < tunnels.length && scenicSitesCount < maxSitesTotal; ti++) {
        const tun = tunnels[ti];
        const centerIdx = clampInt(Math.round(tun.cz), 0, size - 1) * size + clampInt(Math.round(tun.cx), 0, size - 1);
        const zone = getZoneAt(zones, tun.cx, tun.cz) ?? 'border';
        const siteName = `Subterranean Tunnel ${ti + 1}`;
        const siteId = `scene_${kit.id}_${acceptedSites.length}`;
        const terrainUndo: TerrainUndoEntry[] = [];
        const addedPropsStart = map.props.length;
        const addedPlaceStart = map.worldGraph.places.length;
        const addedLinkStart = map.worldGraph.links.length;
        const addedEmitterStart = map.ambientEmitters?.length ?? 0;
        const addedCatenaryStart = map.catenaryLinks?.length ?? 0;
        const addedOccupied: number[] = [];
        const addedBlockedTiles: number[] = [];

        const tunLinkR = kit.access === 'highway' ? 1.5 : kit.access === 'track' ? 0.95 : 1.15;
        const hubPlace =
          findNearestPlace(
            map.worldGraph.places,
            tun.cx,
            tun.cz,
            (p) =>
              p.kind !== 'resource' &&
              isStraightCorridorClearOfProps(
                blockedPropsGrid,
                size,
                p.tx,
                p.tz,
                tun.cx,
                tun.cz,
                tunLinkR,
                tun.cx,
                tun.cz,
                p.kind !== 'scene'
              )
          ) || findNearestPlace(map.worldGraph.places, tun.cx, tun.cz, (p) => p.kind !== 'resource');
        let placeId: number | null = null;
        let spurLinkId: number | null = null;
        let tunnelSpurPath: Array<[number, number]> | null = null;
        if (hubPlace) {
          const scenePlace = addPlace(map.worldGraph, 'scene', tun.cx, tun.cz, siteName);
          placeId = scenePlace.id;
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          tunnelSpurPath = [
            [hubPlace.tx, hubPlace.tz],
            [tun.cx, tun.cz],
          ];
          const link = addLink(map.worldGraph, linkCls, hubPlace.id, scenePlace.id, tunnelSpurPath, [], 'intact');
          spurLinkId = link.id;
          spursAdded++;
        }

        const dxSpan = tun.bx - tun.ax;
        const dzSpan = tun.bz - tun.az;
        const spanLen = Math.max(4, sqrtApprox(dxSpan * dxSpan + dzSpan * dzSpan));
        const tfx = dxSpan / spanLen;
        const tfz = dzSpan / spanLen;
        const tpx = -tfz;
        const tpz = tfx;
        const propIds: number[] = [];

        const placeTunnelPart = (
          propType: string,
          ptx: number,
          ptz: number,
          surface: PartSurface,
          pyaw: number,
          minPeerDist = 0
        ): MapProp | null => {
          const rx2 = clampInt(Math.round(ptx), 2, size - 3);
          const rz2 = clampInt(Math.round(ptz), 2, size - 3);
          const wIdx = rz2 * size + rx2;
          if (
            !canPlacePartAt(
              map,
              propType,
              rx2,
              rz2,
              surface,
              occupied,
              resourceKeepout,
              baseKeepoutRadius,
              10,
              linkCoreMask
            )
          ) {
            return null;
          }
          if (minPeerDist > 0) {
            const pw = map.tileToWorld(rx2, rz2);
            const peerD2 = minPeerDist * minPeerDist;
            for (let pi = addedPropsStart; pi < map.props.length; pi++) {
              const ex = map.props[pi];
              if (ex.type === propType && (ex.x - pw.x) * (ex.x - pw.x) + (ex.z - pw.z) * (ex.z - pw.z) < peerD2) {
                return null;
              }
            }
          }
          const { x: wx, z: wz } = map.tileToWorld(rx2, rz2);
          const wy = map.getHeightAtWorld(wx, wz);
          const stage = `scene_${kit.id}`;
          const isColored = isColoredSceneProp(propType);
          const prop: MapProp = {
            id: allocatePropId(stage, rx2, rz2),
            stage,
            type: propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: pyaw,
            scale: 1.04,
            colorStyle: isColored ? resolveRegionDistrictStyle(map.mapTheme, -1, rx2, rz2, size) : -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          addedOccupied.push(wIdx);
          if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) {
            blockedPropsGrid[wIdx] = 1;
            addedBlockedTiles.push(wIdx);
          }
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        };

        for (const step of [0, 1, -1, 2, -2]) {
          if (
            placeTunnelPart('roofedTunnelPortal', tun.ax + tfx * step, tun.az + tfz * step, 'asphalt_overhead', tun.yaw)
          ) {
            break;
          }
        }
        for (const step of [0, -1, 1, -2, 2]) {
          if (
            placeTunnelPart(
              'roofedTunnelPortal',
              tun.bx + tfx * step,
              tun.bz + tfz * step,
              'asphalt_overhead',
              tun.yaw + PI
            )
          ) {
            break;
          }
        }
        placeTunnelPart('tunnelRoofVentDeck', tun.cx, tun.cz, 'asphalt_overhead', tun.yaw);
        const roofSteps = Math.max(2, Math.round(spanLen / 2.6));
        for (let s = 1; s < roofSteps; s++) {
          const t = s / roofSteps;
          placeTunnelPart(
            'tunnelRoofVentDeck',
            tun.ax + dxSpan * t,
            tun.az + dzSpan * t,
            'asphalt_overhead',
            tun.yaw,
            2.0
          );
        }
        for (const [ex, ez] of [
          [tun.ax, tun.az],
          [tun.bx, tun.bz],
        ]) {
          for (const side of [1, -1]) {
            const wx2 = clampInt(Math.round(ex + tpx * side * 2.2), 2, size - 3);
            const wz2 = clampInt(Math.round(ez + tpz * side * 2.2), 2, size - 3);
            if (!fields.lanes[wz2 * size + wx2]) {
              placeTunnelPart('concreteRetainingWall', wx2, wz2, 'bank', tun.yaw);
            }
          }
          if (map.ambientEmitters.length < 160) {
            const ew = map.tileToWorld(ex, ez);
            const siteSound = kit.sound ?? kit.soundId;
            map.ambientEmitters.push({
              x: ew.x,
              z: ew.z,
              kind: 'vent',
              intensity: 0.95,
              color: '#ff8e3c',
              ...(siteSound ? { sound: siteSound } : {}),
            });
          }
        }
        const tunnelSound = kit.sound ?? kit.soundId;
        if (map.ambientEmitters.length < 160) {
          map.ambientEmitters.push({
            x: tun.x,
            z: tun.z,
            kind: 'vent',
            intensity: 1.0,
            color: '#ff8e3c',
            ...(tunnelSound ? { sound: tunnelSound } : {}),
          });
        }

        const siteRecord: SiteUndoRecord = {
          site: {
            id: siteId,
            kitId: kit.id,
            name: siteName,
            zone,
            state: 'intact',
            tier: kit.tier,
            blocking: kit.blocking,
            access: kit.access,
            tx: tun.cx,
            tz: tun.cz,
            x: tun.x,
            z: tun.z,
            yaw: tun.yaw,
            footprint: [fpW, fpH],
            placeId,
            spurLinkId,
            utilityLinkIds: [],
            propIds,
            ...(tunnelSound ? { sound: tunnelSound } : {}),
          },
          terrain: terrainUndo,
          addedPropsStart,
          addedPlaceStart,
          addedLinkStart,
          addedEmitterStart,
          addedCatenaryStart,
          addedOccupied,
          addedBlockedTiles,
          hadBlockingProp: addedBlockedTiles.length > 0,
        };
        acceptedRecords.push(siteRecord);
        acceptedSites.push(siteRecord.site);
        if (tunnelSpurPath) {
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          stampSpurSegmentsIntoLinkCore(tunnelSpurPath, linkCls, tun.cx, tun.cz);
        }
        scenicSitesCount++;
        if (!occupied.has(centerIdx)) occupied.add(centerIdx);
      }
      continue;
    }

    if (kit.anchorBind === 'severedLink') {
      const graph = map.worldGraph;
      const existingSevered = graph.links.filter(
        (l) => l.state === 'severed' && hasAlternateRoadRoute(graph, l.id, l.from, l.to)
      );
      const linkCandidates: Link[] =
        existingSevered.length > 0 ? existingSevered.slice(0, 1) : findSeverableRoadLinks(graph);

      const computeMidpointNoTrig = (
        path: ReadonlyArray<readonly [number, number]>
      ): { tx: number; tz: number; fx: number; fz: number; yaw: number } => {
        if (path.length === 0) return { tx: 0, tz: 0, fx: 0, fz: 1, yaw: 0 };
        if (path.length === 1) return { tx: Math.round(path[0][0]), tz: Math.round(path[0][1]), fx: 0, fz: 1, yaw: 0 };
        let totalLen = 0;
        for (let i = 0; i < path.length - 1; i++) {
          const dx = path[i + 1][0] - path[i][0];
          const dz = path[i + 1][1] - path[i][1];
          totalLen += sqrtApprox(dx * dx + dz * dz);
        }
        const target = totalLen * 0.5;
        let accum = 0;
        for (let i = 0; i < path.length - 1; i++) {
          const [ax, az] = path[i];
          const [bx, bz] = path[i + 1];
          const dx = bx - ax;
          const dz = bz - az;
          const segLen = sqrtApprox(dx * dx + dz * dz);
          if (accum + segLen >= target && segLen > 1e-4) {
            const f = (target - accum) / segLen;
            const nfx = dx / segLen;
            const nfz = dz / segLen;
            return {
              tx: Math.round(ax + dx * f),
              tz: Math.round(az + dz * f),
              fx: nfx,
              fz: nfz,
              yaw: vectorToYaw(nfx, nfz),
            };
          }
          accum += segLen;
        }
        const last = path[path.length - 1];
        const prev = path[path.length - 2];
        const dx = last[0] - prev[0];
        const dz = last[1] - prev[1];
        const len = Math.max(1e-4, sqrtApprox(dx * dx + dz * dz));
        return {
          tx: Math.round(last[0]),
          tz: Math.round(last[1]),
          fx: dx / len,
          fz: dz / len,
          yaw: vectorToYaw(dx / len, dz / len),
        };
      };

      for (let li = 0; li < linkCandidates.length && scenicSitesCount < maxSitesTotal; li++) {
        const link = linkCandidates[li];
        const { tx: mx, tz: mz, fx: mfx, fz: mfz, yaw: myaw } = computeMidpointNoTrig(link.path);
        if (mx < 8 || mx >= size - 9 || mz < 8 || mz >= size - 9) continue;
        const midIdx = mz * size + mx;
        if (isInsideSpawnBuildZone(mx, mz, map.spawns)) continue;
        if (minDistToSpawns(mx, mz, map.spawns) < 24) continue;
        if (!outskirtsMask[midIdx]) continue;
        const zone = getZoneAt(zones, mx, mz);
        if (!zone) continue;
        if (isNearMajorRoadStructure(map, mx, mz, 10)) continue;
        if (acceptedSites.some((s) => (s.tx - mx) * (s.tx - mx) + (s.tz - mz) * (s.tz - mz) < 14 * 14)) continue;
        if (occupied.has(midIdx) || resourceKeepout[midIdx] || structureKeepout[midIdx]) continue;
        if (fields.lanes[midIdx]) continue;

        let nearAsphalt = false;
        let nearBadBiome = false;
        for (let dz = -2; dz <= 2 && !nearBadBiome; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const b = map.biomes[(mz + dz) * size + (mx + dx)];
            if (b === BIOME.ASPHALT) nearAsphalt = true;
            if (
              b === BIOME.WATER ||
              b === BIOME.SEEP ||
              b === BIOME.CLIFF ||
              b === BIOME.RAMP ||
              b === BIOME.FORD ||
              b === BIOME.CONCRETE
            ) {
              nearBadBiome = true;
              break;
            }
          }
        }
        if (!nearAsphalt || nearBadBiome) continue;

        const cutTiles = new Set<number>();
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx * dx + dz * dz > 2.75) continue;
            const ntx = mx + dx;
            const ntz = mz + dz;
            if (ntx < 3 || ntx >= size - 3 || ntz < 3 || ntz >= size - 3) continue;
            const nIdx = ntz * size + ntx;
            if (map.biomes[nIdx] === BIOME.ASPHALT && map.walkGrid[nIdx] === 1) {
              cutTiles.add(nIdx);
            }
          }
        }
        if (cutTiles.size > 0 && !verifyRoadNetworkAndLoopIntact(map, cutTiles)) continue;

        // Ensure severing this link does not leave any bridge/crossing or collapsible choke as a single point of failure
        const prevCheckState = link.state;
        link.state = 'severed';
        let leavesSinglePointCut = !areBasesConnectedByPavedLinks(graph);
        if (!leavesSinglePointCut) {
          const chokes = map.collapsibleChokes || [];
          for (let oi = 0; oi < graph.links.length; oi++) {
            const other = graph.links[oi];
            if (!other || other.id === link.id || other.state !== 'intact') continue;
            if (other.cls !== 'highway' && other.cls !== 'arterial') continue;
            const otherCuttable =
              other.crossings.some(
                (cr) => cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct' || cr.kind === 'tunnel'
              ) || chokes.some((ch) => distanceToPath(ch.tx, ch.tz, other.path) <= 4.5);
            if (!otherCuttable) continue;
            other.state = 'severed';
            const ok = areBasesConnectedByPavedLinks(graph);
            other.state = 'intact';
            if (!ok) {
              leavesSinglePointCut = true;
              break;
            }
          }
        }
        link.state = prevCheckState;
        if (leavesSinglePointCut) continue;

        const terrainUndo: TerrainUndoEntry[] = [];
        const terrainSeen = new Set<number>();
        const addedPropsStart = map.props.length;
        const addedPlaceStart = map.worldGraph.places.length;
        const addedLinkStart = map.worldGraph.links.length;
        const addedEmitterStart = map.ambientEmitters?.length ?? 0;
        const addedCatenaryStart = map.catenaryLinks?.length ?? 0;
        const addedOccupied: number[] = [];
        const addedBlockedTiles: number[] = [];
        const prevLinkState = link.state;

        link.state = 'severed';
        for (const cIdx of cutTiles) {
          recordTerrainTile(terrainUndo, terrainSeen, map, cIdx);
          map.biomes[cIdx] = BIOME.DIRT;
          map.buildGrid[cIdx] = 0;
        }

        const otherLinkCoreMask = buildLinkCoreMask(map, {
          excludeSevered: true,
          excludeLinkIds: new Set([link.id]),
          trimSceneTerminusRadius: 2.25,
        });
        // Forbid blocking props on OTHER intact links (or cut asphalt)
        if (
          otherLinkCoreMask[midIdx] ||
          !canPlacePartAt(
            map,
            'ruinedOverpass',
            mx,
            mz,
            'land',
            occupied,
            resourceKeepout,
            baseKeepoutRadius,
            20,
            otherLinkCoreMask
          )
        ) {
          for (let t = terrainUndo.length - 1; t >= 0; t--) {
            const te = terrainUndo[t];
            map.biomes[te.idx] = te.biome;
            map.heights[te.idx] = te.height;
            map.walkGrid[te.idx] = te.walk;
            map.buildGrid[te.idx] = te.build;
          }
          link.state = prevLinkState;
          continue;
        }

        const stage = `scene_${kit.id}`;
        const propIds: number[] = [];
        const placeSevPart = (propType: string, ptx: number, ptz: number, pyaw: number, minSp = 18): MapProp | null => {
          const rx2 = clampInt(Math.round(ptx), 3, size - 4);
          const rz2 = clampInt(Math.round(ptz), 3, size - 4);
          const wIdx = rz2 * size + rx2;
          if (
            fields.lanes[wIdx] ||
            !canPlacePartAt(
              map,
              propType,
              rx2,
              rz2,
              'land',
              occupied,
              resourceKeepout,
              baseKeepoutRadius,
              minSp,
              otherLinkCoreMask
            )
          ) {
            return null;
          }
          const { x: wx, z: wz } = map.tileToWorld(rx2, rz2);
          const wy = map.getHeightAtWorld(wx, wz);
          const isColored = isColoredSceneProp(propType);
          const prop: MapProp = {
            id: allocatePropId(stage, rx2, rz2),
            stage,
            type: propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: pyaw,
            scale: 1.04,
            colorStyle: isColored ? resolveRegionDistrictStyle(map.mapTheme, -1, rx2, rz2, size) : -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          addedOccupied.push(wIdx);
          if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) {
            blockedPropsGrid[wIdx] = 1;
            addedBlockedTiles.push(wIdx);
          }
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        };

        const nucProp = placeSevPart('ruinedOverpass', mx, mz, myaw, 20);
        if (!nucProp) {
          for (let t = terrainUndo.length - 1; t >= 0; t--) {
            const te = terrainUndo[t];
            map.biomes[te.idx] = te.biome;
            map.heights[te.idx] = te.height;
            map.walkGrid[te.idx] = te.walk;
            map.buildGrid[te.idx] = te.build;
          }
          link.state = prevLinkState;
          continue;
        }

        const rpx = -mfz;
        const rpz = mfx;
        placeSevPart('checkpointBarricade', mx + rpx * 2.1 + mfx * 1.9, mz + rpz * 2.1 + mfz * 1.9, myaw);
        placeSevPart('checkpointBarricade', mx - rpx * 2.1 - mfx * 1.9, mz - rpz * 2.1 - mfz * 1.9, myaw + PI);
        placeSevPart('jerseyBarrierRun', mx - rpx * 2.0 + mfx * 1.6, mz - rpz * 2.0 + mfz * 1.6, myaw);
        placeSevPart('jerseyBarrierRun', mx + rpx * 2.0 - mfx * 1.6, mz + rpz * 2.0 - mfz * 1.6, myaw);
        placeSevPart('cantileverSignMast', mx + rpx * 2.6 + mfx * 3.4, mz + rpz * 2.6 + mfz * 3.4, myaw);

        const scenePlace = addPlace(map.worldGraph, 'scene', mx, mz, kit.name || 'Severed Overpass');
        const sevSound = kit.sound ?? kit.soundId;
        if (map.ambientEmitters.length < 160) {
          map.ambientEmitters.push({
            x: nucProp.x,
            z: nucProp.z,
            kind: 'flare',
            intensity: 0.85,
            color: '#ff5c28',
            ...(sevSound ? { sound: sevSound } : {}),
          });
        }
        const siteW = map.tileToWorld(mx, mz);
        const siteRecord: SiteUndoRecord = {
          site: {
            id: `scene_${kit.id}_${acceptedSites.length}`,
            kitId: kit.id,
            name: kit.name || 'Severed Overpass',
            zone,
            state: 'ruined',
            tier: kit.tier,
            blocking: kit.blocking,
            access: kit.access,
            tx: mx,
            tz: mz,
            x: siteW.x,
            z: siteW.z,
            yaw: myaw,
            footprint: [fpW, fpH],
            placeId: scenePlace.id,
            spurLinkId: null,
            utilityLinkIds: [],
            propIds,
            ...(sevSound ? { sound: sevSound } : {}),
          },
          terrain: terrainUndo,
          addedPropsStart,
          addedPlaceStart,
          addedLinkStart,
          addedEmitterStart,
          addedCatenaryStart,
          addedOccupied,
          addedBlockedTiles,
          hadBlockingProp: addedBlockedTiles.length > 0,
          onRollback: () => {
            link.state = prevLinkState;
          },
        };
        acceptedRecords.push(siteRecord);
        acceptedSites.push(siteRecord.site);
        scenicSitesCount++;
        break;
      }
      continue;
    }

    if (kit.anchorBind === 'highwayJunction') {
      const junctions = findHighwayJunctions(map.worldGraph, { minHubDist: 12, minSpacing: 22 });
      const spiralR4: Array<[number, number]> = [];
      for (let dz = -5; dz <= 5; dz++) {
        for (let dx = -5; dx <= 5; dx++) {
          if (dx * dx + dz * dz <= 25) spiralR4.push([dx, dz]);
        }
      }
      spiralR4.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);

      const placedCloverleafs: Array<{ tx: number; tz: number }> = [];
      for (
        let ji = 0;
        ji < junctions.length && placedCloverleafs.length < targetCount && scenicSitesCount < maxSitesTotal;
        ji++
      ) {
        const j = junctions[ji];
        if (j.tx < 6 || j.tx >= size - 6 || j.tz < 6 || j.tz >= size - 6) continue;
        if (minDistToSpawns(j.tx, j.tz, map.spawns) < 20) continue;
        if (!outskirtsMask[j.tz * size + j.tx]) continue;
        if (isNearMajorRoadStructure(map, j.tx, j.tz, 8)) continue;
        if (
          acceptedSites.some(
            (s) => s.kitId === 'severed_overpass' && (j.tx - s.tx) * (j.tx - s.tx) + (j.tz - s.tz) * (j.tz - s.tz) < 256
          )
        ) {
          continue;
        }
        if (placedCloverleafs.some((p) => (p.tx - j.tx) * (p.tx - j.tx) + (p.tz - j.tz) * (p.tz - j.tz) < 24 * 24)) {
          continue;
        }

        let placedCand: { tx: number; tz: number; zone: ZoneId } | null = null;
        for (let oi = 0; oi < spiralR4.length; oi++) {
          const candX = j.tx + spiralR4[oi][0];
          const candZ = j.tz + spiralR4[oi][1];
          if (candX < 4 || candX >= size - 4 || candZ < 4 || candZ >= size - 4) continue;
          const candIdx = candZ * size + candX;
          if (!outskirtsMask[candIdx]) continue;
          const zId = getZoneAt(zones, candX, candZ);
          if (!zId) continue;
          if (fields.lanes[candIdx] || structureKeepout[candIdx] || resourceKeepout[candIdx]) continue;
          if (
            !canPlacePartAt(
              map,
              'highwayCloverleaf',
              candX,
              candZ,
              'land',
              occupied,
              resourceKeepout,
              baseKeepoutRadius,
              18,
              linkCoreMask
            )
          ) {
            continue;
          }
          placedCand = { tx: candX, tz: candZ, zone: zId };
          break;
        }
        if (!placedCand) continue;

        const addedPropsStart = map.props.length;
        const addedPlaceStart = map.worldGraph.places.length;
        const addedLinkStart = map.worldGraph.links.length;
        const addedEmitterStart = map.ambientEmitters?.length ?? 0;
        const addedCatenaryStart = map.catenaryLinks?.length ?? 0;
        const addedOccupied: number[] = [];
        const addedBlockedTiles: number[] = [];
        const propIds: number[] = [];
        const stage = `scene_${kit.id}`;

        const juncSpurR = kit.access === 'highway' ? 1.5 : 1.15;
        const hubPlace =
          findNearestPlace(
            map.worldGraph.places,
            placedCand.tx,
            placedCand.tz,
            (p) =>
              p.kind !== 'resource' &&
              isStraightCorridorClearOfProps(
                blockedPropsGrid,
                size,
                p.tx,
                p.tz,
                placedCand.tx,
                placedCand.tz,
                juncSpurR,
                placedCand.tx,
                placedCand.tz,
                p.kind !== 'scene'
              )
          ) || findNearestPlace(map.worldGraph.places, placedCand.tx, placedCand.tz, (p) => p.kind !== 'resource');
        const juncSpurPath: Array<[number, number]> | null = hubPlace
          ? [
              [hubPlace.tx, hubPlace.tz],
              [placedCand.tx, placedCand.tz],
            ]
          : null;

        const placeJuncPart = (propType: string, ptx: number, ptz: number, pyaw: number): MapProp | null => {
          const rx2 = clampInt(Math.round(ptx), 3, size - 4);
          const rz2 = clampInt(Math.round(ptz), 3, size - 4);
          const wIdx = rz2 * size + rx2;
          if (
            !PASSABLE_SCENE_PROP_TYPES.has(propType) &&
            juncSpurPath &&
            (rx2 - placedCand.tx) ** 2 + (rz2 - placedCand.tz) ** 2 > 2.25 * 2.25 &&
            distanceToPath(rx2, rz2, juncSpurPath) <= juncSpurR
          ) {
            return null;
          }
          if (
            fields.lanes[wIdx] ||
            !canPlacePartAt(
              map,
              propType,
              rx2,
              rz2,
              'land',
              occupied,
              resourceKeepout,
              baseKeepoutRadius,
              18,
              linkCoreMask
            )
          ) {
            return null;
          }
          const { x: wx, z: wz } = map.tileToWorld(rx2, rz2);
          const wy = map.getHeightAtWorld(wx, wz);
          const isColored = isColoredSceneProp(propType);
          const prop: MapProp = {
            id: allocatePropId(stage, rx2, rz2),
            stage,
            type: propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: pyaw,
            scale: 1.04,
            colorStyle: isColored ? resolveRegionDistrictStyle(map.mapTheme, -1, rx2, rz2, size) : -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          addedOccupied.push(wIdx);
          if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) {
            blockedPropsGrid[wIdx] = 1;
            addedBlockedTiles.push(wIdx);
          }
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        };

        const clover = placeJuncPart('highwayCloverleaf', placedCand.tx, placedCand.tz, j.yaw);
        if (!clover) continue;

        placeJuncPart('highwayLightPylon', placedCand.tx + 2, placedCand.tz + 2, j.yaw);
        placeJuncPart('roadsideGuardrail', placedCand.tx - 2, placedCand.tz + 2, j.yaw);
        placeJuncPart('cantileverSignMast', placedCand.tx + 2, placedCand.tz - 2, j.yaw);

        let placeId: number | null = null;
        let spurLinkId: number | null = null;
        if (hubPlace && juncSpurPath) {
          const scenePlace = addPlace(map.worldGraph, 'scene', placedCand.tx, placedCand.tz, kit.name || kit.id);
          placeId = scenePlace.id;
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          const link = addLink(map.worldGraph, linkCls, hubPlace.id, scenePlace.id, juncSpurPath, [], 'intact');
          spurLinkId = link.id;
          spursAdded++;
        }

        const siteW = map.tileToWorld(placedCand.tx, placedCand.tz);
        const siteRecord: SiteUndoRecord = {
          site: {
            id: `scene_${kit.id}_${acceptedSites.length}`,
            kitId: kit.id,
            name: kit.name || kit.id,
            zone: placedCand.zone,
            state: 'intact',
            tier: kit.tier,
            blocking: kit.blocking,
            access: kit.access,
            tx: placedCand.tx,
            tz: placedCand.tz,
            x: siteW.x,
            z: siteW.z,
            yaw: j.yaw,
            footprint: [fpW, fpH],
            placeId,
            spurLinkId,
            utilityLinkIds: [],
            propIds,
            ...(kit.sound || kit.soundId ? { sound: kit.sound ?? kit.soundId } : {}),
          },
          terrain: [],
          addedPropsStart,
          addedPlaceStart,
          addedLinkStart,
          addedEmitterStart,
          addedCatenaryStart,
          addedOccupied,
          addedBlockedTiles,
          hadBlockingProp: addedBlockedTiles.length > 0,
        };
        acceptedRecords.push(siteRecord);
        acceptedSites.push(siteRecord.site);
        if (juncSpurPath && spurLinkId !== null) {
          const linkCls: LinkClass = kit.access === 'none' ? 'arterial' : kit.access;
          stampSpurSegmentsIntoLinkCore(juncSpurPath, linkCls, placedCand.tx, placedCand.tz);
        }
        scenicSitesCount++;
        placedCloverleafs.push({ tx: placedCand.tx, tz: placedCand.tz });
      }
      continue;
    }

    const isCoverKit = Boolean(kit.coverField && !kit.rule && !kit.anchorBind);
    const minKitSpawnDist = isCoverKit ? Math.max(baseKeepoutRadius, 18) : baseKeepoutRadius;
    const isClearOfAcceptedSites = (tx: number, tz: number, checkCoverSep = false): boolean => {
      for (let ai = 0; ai < acceptedSites.length; ai++) {
        const other = acceptedSites[ai];
        const minSep = Math.max(6, halfW + Math.ceil((other.footprint[0] || 2) * 0.5) + 2);
        const dx = tx - other.tx;
        const dz = tz - other.tz;
        if (dx * dx + dz * dz < minSep * minSep) return false;
        if (checkCoverSep && (other.rule || other.hazardKind) && dx * dx + dz * dz < 64) {
          return false;
        }
      }
      if (checkCoverSep && Array.isArray(map.salvageNodes)) {
        for (let ni = 0; ni < map.salvageNodes.length; ni++) {
          const sn = map.salvageNodes[ni];
          if ((sn.tx - tx) * (sn.tx - tx) + (sn.tz - tz) * (sn.tz - tz) < 49) return false;
        }
      }
      return true;
    };

    // Collect candidates in tile-index order
    const candidates: Array<{
      tx: number;
      tz: number;
      idx: number;
      score: number;
      ownerSpawn: number;
      nearestSpawnDist: number;
      contestedSpread: number;
      allSpread: number;
    }> = [];
    for (let tz = 5; tz < size - 5; tz += stride) {
      for (let tx = 5; tx < size - 5; tx += stride) {
        const idx = tz * size + tx;
        if (!outskirtsMask[idx]) continue;
        if (occupied.has(idx) || structureKeepout[idx]) continue;
        const zone = getZoneAt(zones, tx, tz);
        if (!zone) continue;
        if (zoneSet.size > 0 && !zoneSet.has(zone)) continue;
        if (minDistToSpawns(tx, tz, map.spawns) < minKitSpawnDist) continue;
        if (isCoverKit && !isClearOfAcceptedSites(tx, tz, true)) continue;

        // Blocking contract & explicit veto checks
        if (kit.blocking === 'offLane') {
          if (fields.lanes[idx] || resourceKeepout[idx]) continue;
        }
        if (!isPartPassable(kit.nucleus) && linkCoreMask[idx]) continue;
        let vetoed = false;
        for (let vi = 0; vi < kit.site.veto.length; vi++) {
          if (
            evaluateFieldCondition(kit.site.veto[vi], tx, tz, idx, map, fields, resourceKeepout, minKitSpawnDist) > 0
          ) {
            vetoed = true;
            break;
          }
        }
        if (vetoed) continue;

        if (!isKitFootprintValid(kit, tx, tz, halfW, halfH, false, minKitSpawnDist)) continue;

        let score = 1.0;
        for (let wi = 0; wi < kit.site.want.length; wi++) {
          const [fId, weight] = kit.site.want[wi];
          score += weight * evaluateFieldCondition(fId, tx, tz, idx, map, fields, resourceKeepout, minKitSpawnDist);
        }
        score += hash2D(tx, tz, (map.seed ^ (ki * 2654435761)) >>> 0) * 0.01;
        const { spawnIdx } = getNearestSpawnSector(fields, idx);
        let d0 = Infinity;
        let d1 = Infinity;
        let dMax = 0;
        let dSum = 0;
        let euclidOwner = spawnIdx;
        for (let si = 0; si < map.spawns.length; si++) {
          // Cover kits are matched on walk distance, the measure their fairness rule uses
          const d = isCoverKit
            ? sampleSpawnWalkDistance(fields.spawnPathDistances[si], size, tx, tz)
            : Math.hypot(tx - map.spawns[si].tx, tz - map.spawns[si].tz);
          dSum += d;
          if (d > dMax) dMax = d;
          if (d < d0) {
            d1 = d0;
            d0 = d;
            euclidOwner = si;
          } else if (d < d1) {
            d1 = d;
          }
        }
        const dMean = map.spawns.length > 0 ? dSum / map.spawns.length : 1;
        const contestedSpread =
          map.spawns.length >= 2 && Number.isFinite(d1) ? (d1 - d0) / Math.max(1, (d0 + d1) * 0.5) : 0;
        const allSpread = map.spawns.length >= 2 ? (dMax - d0) / Math.max(1, dMean) : 0;
        candidates.push({
          tx,
          tz,
          idx,
          score,
          ownerSpawn: isCoverKit ? euclidOwner : spawnIdx,
          nearestSpawnDist: Number.isFinite(d0) ? d0 : 0,
          contestedSpread,
          allSpread,
        });
      }
    }

    // Sort candidates strictly by tile index before scoring, then rank deterministically
    candidates.sort((a, b) => a.idx - b.idx);
    // A cover kit placed fewer times than there are players prefers spots every spawn reaches about
    // equally (straight line here; the walk-distance fairness rule decides at the end)
    if (isCoverKit && map.spawns.length >= 2 && targetCount < map.spawns.length) {
      candidates.sort(
        (a, b) =>
          (a.allSpread <= COVER_FIELD_FAIRNESS_TOLERANCE ? 0 : 1) -
            (b.allSpread <= COVER_FIELD_FAIRNESS_TOLERANCE ? 0 : 1) ||
          a.allSpread - b.allSpread ||
          a.contestedSpread - b.contestedSpread ||
          b.score - a.score ||
          a.idx - b.idx
      );
    } else {
      candidates.sort((a, b) => b.score - a.score || a.idx - b.idx);
    }

    const sectorCounts = new Int32Array(Math.max(1, map.spawns.length));
    const placedForKit: SceneSite[] = [];
    const canFitCandidate = (cand: (typeof candidates)[number]): boolean => {
      for (let pi = 0; pi < placedForKit.length; pi++) {
        const dx = cand.tx - placedForKit[pi].tx;
        const dz = cand.tz - placedForKit[pi].tz;
        if (dx * dx + dz * dz < kit.site.spacing * kit.site.spacing) return false;
      }
      return isClearOfAcceptedSites(cand.tx, cand.tz, isCoverKit);
    };

    if (isCoverKit && map.spawns.length >= 2 && targetCount >= map.spawns.length) {
      const spawnCount = map.spawns.length;
      const maxRounds = Math.floor(targetCount / spawnCount);
      const bySpawn: Array<typeof candidates> = Array.from({ length: spawnCount }, () => []);
      for (let ci = 0; ci < candidates.length; ci++) {
        const c = candidates[ci];
        if (c.ownerSpawn >= 0 && c.ownerSpawn < spawnCount) {
          bySpawn[c.ownerSpawn].push(c);
        }
      }

      let placedSymmetric = false;
      for (let round = 0; round < maxRounds && scenicSitesCount + spawnCount <= scenicLoopMax; round++) {
        const anchors = bySpawn[0].filter(canFitCandidate).slice(0, 18);
        if (anchors.length === 0) break;

        let roundCommitted = false;
        const candidateTuples: Array<{ tuple: Array<(typeof candidates)[number]>; spread: number }> = [];
        for (let ai = 0; ai < anchors.length; ai++) {
          const anchor = anchors[ai];
          const tuple: Array<(typeof candidates)[number]> = [anchor];
          let validTuple = true;
          let minD = anchor.nearestSpawnDist;
          let maxD = anchor.nearestSpawnDist;
          let sumD = anchor.nearestSpawnDist;
          let mirrorPenalty = 0;

          for (let s = 1; s < spawnCount; s++) {
            const pool = bySpawn[s];
            let bestPeer: (typeof candidates)[number] | null = null;
            let bestCost = Infinity;
            for (let pi = 0; pi < pool.length; pi++) {
              const p = pool[pi];
              if (!canFitCandidate(p)) continue;
              let peerOverlap = false;
              for (let ti = 0; ti < tuple.length; ti++) {
                const dx = p.tx - tuple[ti].tx;
                const dz = p.tz - tuple[ti].tz;
                if (dx * dx + dz * dz < kit.site.spacing * kit.site.spacing) {
                  peerOverlap = true;
                  break;
                }
              }
              if (peerOverlap) continue;
              const distDiff = Math.abs(p.nearestSpawnDist - anchor.nearestSpawnDist);
              const mErr = spawnCount === 2 ? Math.hypot(anchor.tx + p.tx - size, anchor.tz + p.tz - size) * 0.25 : 0;
              const cost = distDiff + mErr - p.score * 0.05;
              if (cost < bestCost) {
                bestCost = cost;
                bestPeer = p;
              }
            }
            if (!bestPeer) {
              validTuple = false;
              break;
            }
            tuple.push(bestPeer);
            if (bestPeer.nearestSpawnDist < minD) minD = bestPeer.nearestSpawnDist;
            if (bestPeer.nearestSpawnDist > maxD) maxD = bestPeer.nearestSpawnDist;
            sumD += bestPeer.nearestSpawnDist;
            if (spawnCount === 2) {
              mirrorPenalty = Math.hypot(anchor.tx + bestPeer.tx - size, anchor.tz + bestPeer.tz - size) * 0.01;
            }
          }
          if (!validTuple) continue;
          const spread = (maxD - minD) / Math.max(1, sumD / spawnCount) + mirrorPenalty;
          candidateTuples.push({ tuple, spread });
        }

        candidateTuples.sort((a, b) => a.spread - b.spread);
        for (let ti = 0; ti < candidateTuples.length && ti < 8; ti++) {
          const { tuple } = candidateTuples[ti];
          const prevRecLen = acceptedRecords.length;
          const prevSiteLen = acceptedSites.length;
          const prevPlacedLen = placedForKit.length;
          const prevScenic = scenicSitesCount;
          const prevSpurs = spursAdded;
          const prevUtil = utilityLinksAdded;
          const prevSectors = sectorCounts.slice();
          const groupId = nextCoverGroupId++;
          let allOk = true;
          for (let s = 0; s < tuple.length; s++) {
            const placed = tryComposeScenicCandidate(kit, tuple[s], halfW, halfH, placedForKit, sectorCounts, {
              minKeepoutRadius: minKitSpawnDist,
              coverGroupId: groupId,
            });
            if (!placed) {
              allOk = false;
              break;
            }
          }
          if (allOk) {
            roundCommitted = true;
            placedSymmetric = true;
            break;
          }
          for (let ri = acceptedRecords.length - 1; ri >= prevRecLen; ri--) {
            rollbackSite(acceptedRecords[ri], map, occupied, blockedPropsGrid);
          }
          acceptedRecords.length = prevRecLen;
          acceptedSites.length = prevSiteLen;
          placedForKit.length = prevPlacedLen;
          scenicSitesCount = prevScenic;
          spursAdded = prevSpurs;
          utilityLinksAdded = prevUtil;
          sectorCounts.set(prevSectors);
        }
        if (!roundCommitted) break;
      }

      if (!placedSymmetric && scenicSitesCount < scenicLoopMax) {
        const contestedFallback = [...candidates].sort(
          (a, b) =>
            (a.allSpread <= COVER_FIELD_FAIRNESS_TOLERANCE ? 0 : 1) -
              (b.allSpread <= COVER_FIELD_FAIRNESS_TOLERANCE ? 0 : 1) ||
            a.allSpread - b.allSpread ||
            a.contestedSpread - b.contestedSpread ||
            b.score - a.score ||
            a.idx - b.idx
        );
        for (let ci = 0; ci < contestedFallback.length && ci < MAX_SITE_RETRIES_PER_SLOT; ci++) {
          const cand = contestedFallback[ci];
          if (!canFitCandidate(cand)) continue;
          if (
            tryComposeScenicCandidate(kit, cand, halfW, halfH, placedForKit, sectorCounts, {
              minKeepoutRadius: minKitSpawnDist,
            })
          ) {
            break;
          }
        }
      }
    } else {
      for (let slot = 0; slot < targetCount && scenicSitesCount < scenicLoopMax; slot++) {
        let minSectorCount = Infinity;
        for (let s = 0; s < sectorCounts.length; s++) {
          if (sectorCounts[s] < minSectorCount) minSectorCount = sectorCounts[s];
        }

        const orderedCands: typeof candidates = [];
        if (isCoverKit && map.spawns.length >= 2) {
          orderedCands.push(...candidates);
        } else {
          for (let pass = 0; pass < 2; pass++) {
            for (let ci = 0; ci < candidates.length; ci++) {
              const c = candidates[ci];
              const isUnderserved = sectorCounts[c.ownerSpawn] === minSectorCount;
              if ((pass === 0 && isUnderserved) || (pass === 1 && !isUnderserved)) {
                orderedCands.push(c);
              }
            }
          }
        }

        let attempts = 0;
        for (let ci = 0; ci < orderedCands.length && attempts < MAX_SITE_RETRIES_PER_SLOT; ci++) {
          const cand = orderedCands[ci];
          if (!canFitCandidate(cand)) continue;

          attempts++;
          if (
            tryComposeScenicCandidate(kit, cand, halfW, halfH, placedForKit, sectorCounts, {
              minKeepoutRadius: minKitSpawnDist,
            })
          ) {
            break;
          }
        }
      }
    }
  }

  // Deterministic Start-Viewport Quota Pass (#81):
  // Guarantee 100% of spawns have (a) road leaving start viewport, (b) >=1 lit scene outside stand-off,
  // and (c) >=1 live skyline sign mount outside base stand-off.
  if (!options.skipStartViewportGuarantee && kits.length > 5 && map.spawns.length > 0) {
    const baseKeepoutSq = baseKeepoutRadius * baseKeepoutRadius;
    const countPlacedByKit = (kitId: string): number => {
      let c = 0;
      for (let i = 0; i < acceptedSites.length; i++) {
        if (acceptedSites[i].kitId === kitId) c++;
      }
      return c;
    };
    const kitHasSkylineSign = (k: SceneKit): boolean => {
      if (SKYLINE_SIGN_PROP_TYPES.has(k.nucleus.propType)) return true;
      for (let i = 0; i < k.satellites.length; i++) {
        if (SKYLINE_SIGN_PROP_TYPES.has(k.satellites[i].propType)) return true;
      }
      for (let i = 0; i < k.signs.length; i++) {
        if (SKYLINE_SIGN_PROP_TYPES.has(k.signs[i].propType ?? 'cantileverSignMast')) return true;
      }
      return false;
    };
    const isClearFromAccepted = (tx: number, tz: number, halfW: number, tight = false): boolean => {
      for (let i = 0; i < acceptedSites.length; i++) {
        const other = acceptedSites[i];
        if (other.rule || other.hazardKind) continue;
        const minSep = tight ? halfW + 2 : Math.max(5, halfW + Math.ceil((other.footprint[0] || 2) * 0.5) + 1);
        const dx = tx - other.tx;
        const dz = tz - other.tz;
        if (dx * dx + dz * dz < minSep * minSep) return false;
      }
      return true;
    };

    const scenicVistaKits = orderedKits
      .filter(
        (k) =>
          !k.rule &&
          !k.anchorBind &&
          !k.coverField &&
          (k.maxCount ?? 1) > 0 &&
          k.lights.length > 0 &&
          k.states.includes('intact')
      )
      .sort(
        (a, b) =>
          (a.blocking === 'none' ? 0 : 1) - (b.blocking === 'none' ? 0 : 1) ||
          ((a.maxCount ?? (a.tier === 'hero' ? 1 : a.tier === 'major' ? 2 : 3)) >= map.spawns.length ? 0 : 1) -
            ((b.maxCount ?? (b.tier === 'hero' ? 1 : b.tier === 'major' ? 2 : 3)) >= map.spawns.length ? 0 : 1) ||
          (kitHasSkylineSign(a) ? 0 : 1) - (kitHasSkylineSign(b) ? 0 : 1) ||
          ((a.needs?.length ?? 0) === 0 ? 0 : 1) - ((b.needs?.length ?? 0) === 0 ? 0 : 1) ||
          a.site.footprint[0] - b.site.footprint[0]
      );

    const mapMid = size * 0.5;
    for (let si = 0; si < map.spawns.length; si++) {
      const sp = map.spawns[si];
      const inVecX = mapMid - sp.tx;
      const inVecZ = mapMid - sp.tz;
      const inMag = Math.hypot(inVecX, inVecZ) || 1;
      const inDirX = inVecX / inMag;
      const inDirZ = inVecZ / inMag;
      const symCoord = (tx: number, tz: number): number => {
        const dx = tx - sp.tx;
        const dz = tz - sp.tz;
        const radial = dx * inDirX + dz * inDirZ;
        const tang = -dx * inDirZ + dz * inDirX;
        return Math.round(radial * 100) * 10000 + Math.round(tang * 100);
      };

      // (a) Road leaving start viewport frame
      const visitedAsphalt = new Set<number>();
      const queue: number[] = [];
      for (let dz = -12; dz <= 12; dz++) {
        for (let dx = -12; dx <= 12; dx++) {
          if (dx * dx + dz * dz > 144) continue;
          const rtx = sp.tx + dx;
          const rtz = sp.tz + dz;
          if (rtx < 0 || rtx >= size || rtz < 0 || rtz >= size) continue;
          const idx = rtz * size + rtx;
          if (map.biomes[idx] === BIOME.ASPHALT) {
            visitedAsphalt.add(idx);
            queue.push(idx);
          }
        }
      }
      let roadExitsViewport = false;
      const reachedTiles: Array<{ tx: number; tz: number }> = [];
      for (let qi = 0; qi < queue.length && !roadExitsViewport; qi++) {
        const curIdx = queue[qi];
        const ctx = curIdx % size;
        const ctz = (curIdx - ctx) / size;
        if (!isTileInStartViewport(sp.tx, sp.tz, ctx, ctz, 16 / 9)) continue;
        reachedTiles.push({ tx: ctx, tz: ctz });
        if (ctx <= 2 || ctx >= size - 3 || ctz <= 2 || ctz >= size - 3) {
          roadExitsViewport = true;
          break;
        }
        for (let d = 0; d < OCTO_WEIGHTED.length; d++) {
          const ntx = ctx + OCTO_WEIGHTED[d][0];
          const ntz = ctz + OCTO_WEIGHTED[d][1];
          if (ntx < 0 || ntx >= size || ntz < 0 || ntz >= size) continue;
          const nIdx = ntz * size + ntx;
          if (map.biomes[nIdx] !== BIOME.ASPHALT) continue;
          if (!isTileInStartViewport(sp.tx, sp.tz, ntx, ntz, 16 / 9)) {
            roadExitsViewport = true;
            break;
          }
          if (!visitedAsphalt.has(nIdx)) {
            visitedAsphalt.add(nIdx);
            queue.push(nIdx);
          }
        }
      }
      if (!roadExitsViewport) {
        let bestRoot = reachedTiles[0] ?? { tx: clampInt(sp.tx + 9, 3, size - 4), tz: sp.tz };
        let bestRootDist = -1;
        for (let ri = 0; ri < reachedTiles.length; ri++) {
          const rt = reachedTiles[ri];
          const d2 = (rt.tx - sp.tx) * (rt.tx - sp.tx) + (rt.tz - sp.tz) * (rt.tz - sp.tz);
          if (d2 > bestRootDist) {
            bestRootDist = d2;
            bestRoot = rt;
          }
        }
        const rawDirs: ReadonlyArray<readonly [number, number]> = [
          [1, 0],
          [0, -1],
          [1, -1],
          [-1, -1],
          [1, 1],
          [-1, 0],
          [0, 1],
          [-1, 1],
        ];
        const dirCandidates: Array<readonly [number, number]> = [...rawDirs].sort((a, b) => {
          const al = Math.hypot(a[0], a[1]) || 1;
          const bl = Math.hypot(b[0], b[1]) || 1;
          const dotA = (a[0] * inDirX + a[1] * inDirZ) / al;
          const dotB = (b[0] * inDirX + b[1] * inDirZ) / bl;
          if (Math.abs(dotB - dotA) > 1e-4) return dotB - dotA;
          const crossA = (-a[0] * inDirZ + a[1] * inDirX) / al;
          const crossB = (-b[0] * inDirZ + b[1] * inDirX) / bl;
          return crossB - crossA;
        });
        let chosenDir: readonly [number, number] = [1, 0];
        let bestSteps = Infinity;
        for (let di = 0; di < dirCandidates.length; di++) {
          const [ddx, ddz] = dirCandidates[di];
          let cx = bestRoot.tx;
          let cz = bestRoot.tz;
          let steps = 0;
          let ok = true;
          while (steps < 40 && isTileInStartViewport(sp.tx, sp.tz, cx, cz, 16 / 9)) {
            cx += ddx;
            cz += ddz;
            steps++;
            if (cx < 2 || cx >= size - 2 || cz < 2 || cz >= size - 2) {
              ok = false;
              break;
            }
            const cIdx = cz * size + cx;
            if (map.biomes[cIdx] === BIOME.WATER || map.biomes[cIdx] === BIOME.CLIFF) {
              ok = false;
              break;
            }
          }
          if (ok && steps < bestSteps) {
            bestSteps = steps;
            chosenDir = dirCandidates[di];
          }
        }
        let cx = bestRoot.tx;
        let cz = bestRoot.tz;
        for (let st = 0; st < 42; st++) {
          const inside = isTileInStartViewport(sp.tx, sp.tz, cx, cz, 16 / 9);
          if (cx >= 2 && cx < size - 2 && cz >= 2 && cz < size - 2) {
            const cIdx = cz * size + cx;
            const cb = map.biomes[cIdx];
            if (
              cb !== BIOME.WATER &&
              cb !== BIOME.SEEP &&
              cb !== BIOME.CLIFF &&
              !crystalTiles.has(cIdx) &&
              !(Math.abs(cx - sp.tx) <= 7 && Math.abs(cz - sp.tz) <= 7)
            ) {
              map.biomes[cIdx] = BIOME.ASPHALT;
              map.walkGrid[cIdx] = 1;
              map.buildGrid[cIdx] = 1;
              roadsEdited = true;
            }
          }
          if (!inside && st > 1) break;
          cx += chosenDir[0];
          cz += chosenDir[1];
        }
      }

      // (b) Lit non-abandoned scenic site inside start viewport & outside base stand-off (or outside 21x21 Yard build-pad if rim-boxed)
      let litSite: SceneSite | undefined = acceptedSites.find(
        (s) =>
          !s.rule &&
          !s.hazardKind &&
          s.state !== 'abandoned' &&
          litKitIds.has(s.kitId) &&
          (s.tx - sp.tx) * (s.tx - sp.tx) + (s.tz - sp.tz) * (s.tz - sp.tz) >= baseKeepoutSq &&
          isTileInStartViewport(sp.tx, sp.tz, s.tx, s.tz, 16 / 9)
      );

      if (!litSite && scenicSitesCount < maxSitesTotal) {
        const vistaCands: Array<{
          tx: number;
          tz: number;
          idx: number;
          outside18: number;
          in43: number;
          outskirt: number;
          clearLane: number;
          isAsphalt: boolean;
          d2: number;
          sym: number;
        }> = [];
        const vMinX = Math.max(4, sp.tx - 32);
        const vMaxX = Math.min(size - 5, sp.tx + 32);
        const vMinZ = Math.max(4, sp.tz - 32);
        const vMaxZ = Math.min(size - 5, sp.tz + 32);
        for (let tz = vMinZ; tz <= vMaxZ; tz++) {
          for (let tx = vMinX; tx <= vMaxX; tx++) {
            const d2 = (tx - sp.tx) * (tx - sp.tx) + (tz - sp.tz) * (tz - sp.tz);
            if (d2 < 121 || d2 > 1024) continue;
            if (!isTileInStartViewport(sp.tx, sp.tz, tx, tz, 16 / 9)) continue;
            const minSpawnDist = minDistToSpawns(tx, tz, map.spawns);
            if (minSpawnDist < 11) continue;
            const idx = tz * size + tx;
            if (
              occupied.has(idx) ||
              structureKeepout[idx] ||
              resourceKeepout[idx] ||
              crystalTiles.has(idx) ||
              bridgeDeckTiles.has(idx)
            ) {
              continue;
            }
            if (isInsideSpawnBuildZone(tx, tz, map.spawns) || map.walkGrid[idx] !== 1) continue;
            const b = map.biomes[idx];
            if (b !== BIOME.DIRT && b !== BIOME.MARSH && b !== BIOME.CONCRETE && b !== BIOME.ASPHALT) continue;
            vistaCands.push({
              tx,
              tz,
              idx,
              outside18: d2 >= baseKeepoutSq && minSpawnDist >= baseKeepoutRadius ? 0 : 1,
              in43: isTileInStartViewport(sp.tx, sp.tz, tx, tz, 4 / 3) ? 0 : 1,
              outskirt: outskirtsMask[idx] ? 0 : 1,
              clearLane: !fields.lanes[idx] && !linkCoreMask[idx] ? 0 : 1,
              isAsphalt: b === BIOME.ASPHALT,
              d2,
              sym: symCoord(tx, tz),
            });
          }
        }
        vistaCands.sort(
          (a, b) =>
            a.outside18 - b.outside18 ||
            a.outskirt - b.outskirt ||
            a.in43 - b.in43 ||
            a.clearLane - b.clearLane ||
            a.d2 - b.d2 ||
            a.sym - b.sym ||
            a.idx - b.idx
        );

        for (let pass = 0; pass < 4 && !litSite; pass++) {
          const minKeep = pass < 3 ? baseKeepoutRadius : 11;
          for (let ki = 0; ki < scenicVistaKits.length && !litSite; ki++) {
            const vKit = scenicVistaKits[ki];
            const cap = vKit.maxCount ?? (vKit.tier === 'hero' ? 1 : vKit.tier === 'major' ? 2 : 3);
            if (countPlacedByKit(vKit.id) >= cap) continue;
            const wantsAsphalt = vKit.nucleus.surface === 'asphalt_overhead';
            const [fpW, fpH] = vKit.site.footprint;
            const halfW = Math.max(1, Math.floor(fpW * 0.5));
            const halfH = Math.max(1, Math.floor(fpH * 0.5));
            const dummySector = new Int32Array(Math.max(1, map.spawns.length));
            const dummyPlaced: SceneSite[] = [];
            for (let ci = 0; ci < vistaCands.length; ci++) {
              const vc = vistaCands[ci];
              if (pass < 3 && vc.outside18 !== 0) continue;
              if (vc.isAsphalt !== wantsAsphalt) continue;
              if (!isClearFromAccepted(vc.tx, vc.tz, halfW, pass >= 2)) continue;
              if (!isKitFootprintValid(vKit, vc.tx, vc.tz, halfW, halfH, pass >= 1, minKeep, pass >= 3)) continue;
              const placed = tryComposeScenicCandidate(
                vKit,
                { tx: vc.tx, tz: vc.tz, idx: vc.idx, ownerSpawn: si },
                halfW,
                halfH,
                dummyPlaced,
                dummySector,
                { requireIntact: true, protectedStartVista: true, minKeepoutRadius: minKeep }
              );
              if (placed) {
                litSite = placed;
                break;
              }
            }
          }
        }
      }

      // (c) Live skyline sign mount inside start viewport & outside base stand-off / Yard build-pad
      let hasSkylineSign = false;
      for (let pi = 0; pi < map.props.length; pi++) {
        const p = map.props[pi];
        if (!SKYLINE_SIGN_PROP_TYPES.has(p.type)) continue;
        if (p.colorStyle === DEAD_COLOR_STYLE) continue;
        if (!p.stage || !p.stage.startsWith('scene_')) continue;
        const pt = map.worldToTile(p.x, p.z);
        if (isInsideSpawnBuildZone(pt.tx, pt.tz, map.spawns)) continue;
        if (minDistToSpawns(pt.tx, pt.tz, map.spawns) < 11) continue;
        if (
          (pt.tx - sp.tx) * (pt.tx - sp.tx) + (pt.tz - sp.tz) * (pt.tz - sp.tz) < baseKeepoutSq &&
          litSite &&
          (litSite.tx - sp.tx) * (litSite.tx - sp.tx) + (litSite.tz - sp.tz) * (litSite.tz - sp.tz) >= baseKeepoutSq
        ) {
          continue;
        }
        if (isTileInStartViewport(sp.tx, sp.tz, pt.tx, pt.tz, 16 / 9)) {
          hasSkylineSign = true;
          break;
        }
      }
      if (!hasSkylineSign) {
        const hostSite =
          litSite ??
          acceptedSites.find(
            (s) =>
              !s.rule &&
              !s.hazardKind &&
              s.state !== 'abandoned' &&
              !isInsideSpawnBuildZone(s.tx, s.tz, map.spawns) &&
              isTileInStartViewport(sp.tx, sp.tz, s.tx, s.tz, 16 / 9)
          );
        if (hostSite) {
          const signCands: Array<{
            tx: number;
            tz: number;
            idx: number;
            outside18: number;
            in43: number;
            clearLane: number;
            hostD2: number;
            sym: number;
          }> = [];
          const sMinX = Math.max(4, sp.tx - 32);
          const sMaxX = Math.min(size - 5, sp.tx + 32);
          const sMinZ = Math.max(4, sp.tz - 32);
          const sMaxZ = Math.min(size - 5, sp.tz + 32);
          for (let tz = sMinZ; tz <= sMaxZ; tz++) {
            for (let tx = sMinX; tx <= sMaxX; tx++) {
              const d2 = (tx - sp.tx) * (tx - sp.tx) + (tz - sp.tz) * (tz - sp.tz);
              if (d2 < 121 || d2 > 1024) continue;
              if (!isTileInStartViewport(sp.tx, sp.tz, tx, tz, 16 / 9)) continue;
              const minSpawnDist = minDistToSpawns(tx, tz, map.spawns);
              if (minSpawnDist < 11) continue;
              const idx = tz * size + tx;
              if (occupied.has(idx) || crystalTiles.has(idx) || bridgeDeckTiles.has(idx)) continue;
              if (isInsideSpawnBuildZone(tx, tz, map.spawns) || resourceKeepout[idx] || structureKeepout[idx]) continue;
              if (linkCoreMask[idx] || map.walkGrid[idx] !== 1) continue;
              const b = map.biomes[idx];
              if (b !== BIOME.DIRT && b !== BIOME.MARSH && b !== BIOME.CONCRETE) continue;
              signCands.push({
                tx,
                tz,
                idx,
                outside18: d2 >= baseKeepoutSq && minSpawnDist >= baseKeepoutRadius ? 0 : 1,
                in43: isTileInStartViewport(sp.tx, sp.tz, tx, tz, 4 / 3) ? 0 : 1,
                clearLane: fields.lanes[idx] ? 1 : 0,
                hostD2: (tx - hostSite.tx) * (tx - hostSite.tx) + (tz - hostSite.tz) * (tz - hostSite.tz),
                sym: symCoord(tx, tz),
              });
            }
          }
          signCands.sort(
            (a, b) =>
              a.outside18 - b.outside18 ||
              a.clearLane - b.clearLane ||
              a.in43 - b.in43 ||
              a.hostD2 - b.hostD2 ||
              a.sym - b.sym ||
              a.idx - b.idx
          );
          const pick = signCands[0];
          if (pick) {
            const stage = `scene_${hostSite.kitId}`;
            const { x: wx, z: wz } = map.tileToWorld(pick.tx, pick.tz);
            const wy = map.getHeightAtWorld(wx, wz);
            const signProp: MapProp = {
              id: allocatePropId(stage, pick.tx, pick.tz),
              stage,
              type: 'cantileverSignMast',
              x: wx,
              y: wy,
              z: wz,
              yaw: hostSite.yaw,
              scale: 1.0,
              colorStyle: -1,
            };
            map.props.push(signProp);
            occupied.add(pick.idx);
            if (signProp.id !== undefined) hostSite.propIds.push(signProp.id);
          }
        }
      }
    }
  }

  // Step 8: Validate <= 2% spawn-to-spawn path length change; drop failing sites in fixed reverse order
  let droppedForValidation = 0;
  const hasAnyBlockingSite = acceptedRecords.some((r) => r.hadBlockingProp);
  if (hasAnyBlockingSite && map.spawns.length >= 2) {
    const checkPathsValid = (): boolean => {
      const currentDists = computeSpawnPairDistances(map, blockedPropsGrid);
      for (const [pairKey, baseDist] of baselinePairDists.entries()) {
        if (!Number.isFinite(baseDist)) continue;
        const curDist = currentDists.get(pairKey) ?? Infinity;
        if (!Number.isFinite(curDist) || curDist > baseDist * MAX_PATH_DELTA_RATIO) {
          return false;
        }
      }
      return true;
    };

    while (!checkPathsValid()) {
      let dropIdx = -1;
      for (let i = acceptedRecords.length - 1; i >= 0; i--) {
        if (acceptedRecords[i].hadBlockingProp && !acceptedRecords[i].protectedStartVista) {
          dropIdx = i;
          break;
        }
      }
      if (dropIdx < 0) {
        for (let i = acceptedRecords.length - 1; i >= 0; i--) {
          if (acceptedRecords[i].hadBlockingProp) {
            dropIdx = i;
            break;
          }
        }
      }
      if (dropIdx < 0) break;

      const [dropped] = acceptedRecords.splice(dropIdx, 1);
      rollbackSite(dropped, map, occupied, blockedPropsGrid);
      const sitePos = acceptedSites.indexOf(dropped.site);
      if (sitePos >= 0) acceptedSites.splice(sitePos, 1);
      if (
        dropped.site.spurLinkId !== null &&
        (dropped.site.access === 'highway' || dropped.site.access === 'arterial')
      ) {
        spursAdded = Math.max(0, spursAdded - 1);
      }
      utilityLinksAdded = Math.max(0, utilityLinksAdded - dropped.site.utilityLinkIds.length);
      droppedForValidation++;
    }
  }

  // Ground hazards with physical causes, utility links, warning perimeters (sq_hazard), and reserved hues (#80)
  if (!options.skipHazardAnchors && kits.length > 5) {
    const ringOffsets: Array<readonly [number, number]> = [];
    for (let dz = -7; dz <= 7; dz++) {
      for (let dx = -7; dx <= 7; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 >= 4 && d2 <= 50) ringOffsets.push([dx, dz]);
      }
    }
    ringOffsets.sort((a, b) => {
      const da = a[0] * a[0] + a[1] * a[1];
      const db = b[0] * b[0] + b[1] * b[1];
      const prefA = da >= 9 && da <= 36 ? 0 : 1;
      const prefB = db >= 9 && db <= 36 ? 0 : 1;
      if (prefA !== prefB) return prefA - prefB;
      return da - db || a[0] - b[0] || a[1] - b[1];
    });
    const isHazardOffsetValid = (
      tx: number,
      tz: number,
      allowResourceTile: boolean,
      allowPlaza = false,
      allowFieldLane = false
    ): boolean => {
      if (tx < 3 || tx >= size - 3 || tz < 3 || tz >= size - 3) return false;
      const wIdx = tz * size + tx;
      if (occupied.has(wIdx) || crystalTiles.has(wIdx) || bridgeDeckTiles.has(wIdx)) return false;
      if (isInsideSpawnBuildZone(tx, tz, map.spawns)) return false;
      if (!allowResourceTile && resourceKeepout[wIdx]) return false;
      if (linkCoreMask[wIdx] || (!allowFieldLane && fields.lanes[wIdx])) return false;
      if (map.walkGrid[wIdx] !== 1) return false;
      const b = map.biomes[wIdx];
      return b === BIOME.DIRT || b === BIOME.MARSH || b === BIOME.CONCRETE || (allowPlaza && b === BIOME.ASPHALT);
    };
    const hazardMid = size * 0.5;
    const placeHazardProp = (
      stage: string,
      propType: string,
      anchorTx: number,
      anchorTz: number,
      allowResourceTile: boolean,
      propIds: number[]
    ): MapProp | null => {
      let rx = anchorTx - hazardMid;
      let rz = anchorTz - hazardMid;
      const rMag = Math.hypot(rx, rz);
      if (rMag < 1e-3) {
        rx = 1;
        rz = 0;
      } else {
        rx /= rMag;
        rz /= rMag;
      }
      const radialOrderedOffsets = [...ringOffsets].sort((a, b) => {
        const da = a[0] * a[0] + a[1] * a[1];
        const db = b[0] * b[0] + b[1] * b[1];
        const prefA = da >= 9 && da <= 36 ? 0 : 1;
        const prefB = db >= 9 && db <= 36 ? 0 : 1;
        if (prefA !== prefB) return prefA - prefB;
        if (da !== db) return da - db;
        const dotA = a[0] * rx + a[1] * rz;
        const dotB = b[0] * rx + b[1] * rz;
        if (Math.abs(dotB - dotA) > 1e-4) return dotB - dotA;
        const crossA = -a[0] * rz + a[1] * rx;
        const crossB = -b[0] * rz + b[1] * rx;
        return crossB - crossA;
      });
      for (let pass = 0; pass < 3; pass++) {
        const allowRes = allowResourceTile || pass >= 1;
        const allowPlaza = pass >= 1;
        const allowFieldLane = pass >= 2;
        for (let oi = 0; oi < radialOrderedOffsets.length; oi++) {
          const wtx = anchorTx + radialOrderedOffsets[oi][0];
          const wtz = anchorTz + radialOrderedOffsets[oi][1];
          if (!isHazardOffsetValid(wtx, wtz, allowRes, allowPlaza, allowFieldLane)) continue;
          const wIdx = wtz * size + wtx;
          const { x: wx, z: wz } = map.tileToWorld(wtx, wtz);
          const wy = map.getHeightAtWorld(wx, wz);
          const prop: MapProp = {
            id: allocatePropId(stage, wtx, wtz),
            stage,
            type: propType,
            x: wx,
            y: wy,
            z: wz,
            yaw: oi % 2 === 0 ? 0 : PI_4 * 2,
            scale: 1.0,
            colorStyle: -1,
          };
          map.props.push(prop);
          occupied.add(wIdx);
          if (!PASSABLE_SCENE_PROP_TYPES.has(propType)) {
            blockedPropsGrid[wIdx] = 1;
          }
          if (prop.id !== undefined) propIds.push(prop.id);
          return prop;
        }
      }
      return null;
    };

    const ensureHazardAnchored = (
      kind: 'heat' | 'cryo' | 'emp' | 'stealth' | 'choke' | 'acid',
      kitId: string,
      name: string,
      anchorId: string | number,
      tx: number,
      tz: number,
      causeProp: string | null,
      fenceProp: string,
      utilityCls: 'pipeline' | 'power' | null,
      warningHue: string | null,
      allowResourceTile = false
    ): void => {
      const stage = `scene_${kitId}`;
      const existing = acceptedSites.find(
        (s) =>
          Boolean(s.hazardKind) &&
          !s.rule &&
          ((s.anchorId !== undefined && s.anchorId === anchorId) ||
            (s.hazardKind === kind && Math.hypot(s.tx - tx, s.tz - tz) <= 4.0))
      );
      if (existing) {
        if (utilityCls && existing.utilityLinkIds.length === 0 && map.worldGraph) {
          let placeId = existing.placeId;
          if (placeId === null || placeId === undefined) {
            const np =
              findPlaceNear(map.worldGraph, 'scene', tx, tz, 6) ??
              addPlace(map.worldGraph, 'scene', tx, tz, existing.name);
            placeId = np.id;
            existing.placeId = placeId;
          }
          const nearHub = map.worldGraph.places
            .filter((p) => p.id !== placeId && (p.kind === 'district' || p.kind === 'base' || p.kind === 'scene'))
            .sort((a, b) => (a.tx - tx) ** 2 + (a.tz - tz) ** 2 - ((b.tx - tx) ** 2 + (b.tz - tz) ** 2))[0];
          if (nearHub && (nearHub.tx - tx) ** 2 + (nearHub.tz - tz) ** 2 <= MAX_UTILITY_DISTANCE ** 2) {
            const lnk = addLink(
              map.worldGraph,
              utilityCls,
              nearHub.id,
              placeId,
              [
                [nearHub.tx, nearHub.tz],
                [tx, tz],
              ],
              [],
              'intact'
            );
            existing.utilityLinkIds.push(lnk.id);
            utilityLinksAdded++;
          }
        }
        return;
      }

      const propIds: number[] = [];
      const fencePropPlaced = placeHazardProp(stage, fenceProp, tx, tz, allowResourceTile, propIds);
      if (!fencePropPlaced) return;
      if (causeProp) placeHazardProp(stage, causeProp, tx, tz, allowResourceTile, propIds);

      let placeId: number | null = null;
      const utilityLinkIds: number[] = [];
      if (utilityCls && map.worldGraph) {
        const hp = findPlaceNear(map.worldGraph, 'scene', tx, tz, 4) ?? addPlace(map.worldGraph, 'scene', tx, tz, name);
        placeId = hp.id;
        const nearHub = map.worldGraph.places
          .filter((p) => p.id !== hp.id && (p.kind === 'district' || p.kind === 'base' || p.kind === 'scene'))
          .sort((a, b) => (a.tx - tx) ** 2 + (a.tz - tz) ** 2 - ((b.tx - tx) ** 2 + (b.tz - tz) ** 2))[0];
        if (nearHub && (nearHub.tx - tx) ** 2 + (nearHub.tz - tz) ** 2 <= MAX_UTILITY_DISTANCE ** 2) {
          const lnk = addLink(
            map.worldGraph,
            utilityCls,
            nearHub.id,
            hp.id,
            [
              [nearHub.tx, nearHub.tz],
              [tx, tz],
            ],
            [],
            'intact'
          );
          utilityLinkIds.push(lnk.id);
          utilityLinksAdded++;
        }
      }

      if (warningHue && Array.isArray(map.ambientEmitters) && map.ambientEmitters.length < 240) {
        const wPos = map.tileToWorld(tx, tz);
        map.ambientEmitters.push({
          x: wPos.x,
          z: wPos.z,
          kind: kind === 'heat' ? 'vent' : kind === 'emp' ? 'hologram' : 'mist',
          intensity: 0.82,
          color: warningHue,
        });
      }

      const centerW = map.tileToWorld(tx, tz);
      acceptedSites.push({
        id: `scene_${kitId}_${anchorId}`,
        kitId,
        name,
        zone: getZoneAt(zones, tx, tz) ?? 'open_flats',
        state: 'intact',
        tier: 'minor',
        blocking: 'none',
        access: 'none',
        tx,
        tz,
        x: centerW.x,
        z: centerW.z,
        yaw: 0,
        footprint: [5, 5],
        placeId,
        spurLinkId: null,
        utilityLinkIds,
        propIds,
        anchorId,
        hazardKind: kind,
      });
    };

    for (let i = 0; i < (map.geoVents || []).length; i++) {
      const gv = map.geoVents![i];
      ensureHazardAnchored(
        'heat',
        'hazard_geo_wellhead',
        'Geothermal Wellhead',
        gv.id ?? `geo_vent_${i}`,
        gv.tx,
        gv.tz,
        'geothermalWellhead',
        'jerseyBarrierRun',
        'pipeline',
        HAZARD_FAMILY_HUES.heat
      );
    }
    for (let i = 0; i < (map.cryoLeaks || []).length; i++) {
      const cl = map.cryoLeaks![i];
      ensureHazardAnchored(
        'cryo',
        'hazard_cryo_rupture',
        'Ruptured Cryo Conduit',
        cl.id ?? `cryo_leak_${i}`,
        cl.pumpTx ?? cl.tx,
        cl.pumpTz ?? cl.tz,
        'pipelineJunctionValve',
        'checkpointBarricade',
        'pipeline',
        HAZARD_FAMILY_HUES.cryo
      );
    }
    for (let i = 0; i < (map.streetTransformers || []).length; i++) {
      const st = map.streetTransformers![i];
      ensureHazardAnchored(
        'emp',
        'hazard_transformer_node',
        'Substation Feeder Node',
        st.id ?? `transformer_${i}`,
        st.tx,
        st.tz,
        'plasmaSubstation',
        'checkpointBarricade',
        'power',
        HAZARD_FAMILY_HUES.emp
      );
    }
    for (let i = 0; i < (map.stealthParks || []).length; i++) {
      const sp = map.stealthParks![i];
      ensureHazardAnchored(
        'stealth',
        'hazard_stealth_edge',
        'Overgrown Bio-Park Glade',
        sp.id ?? `stealth_park_${i}`,
        sp.tx,
        sp.tz,
        'overgrownConservatoryArch',
        'jerseyBarrierRun',
        null,
        null
      );
    }
    for (let i = 0; i < (map.collapsibleChokes || []).length; i++) {
      const ch = map.collapsibleChokes![i];
      ensureHazardAnchored(
        'choke',
        'hazard_choke_perimeter',
        'Choke Warning Gate',
        ch.id ?? `choke_${i}`,
        ch.tx,
        ch.tz,
        null,
        'jerseyBarrierRun',
        null,
        null
      );
    }
    for (let i = 0; i < (map.seepNodes || []).length; i++) {
      const sn = map.seepNodes[i];
      ensureHazardAnchored(
        'acid',
        'hazard_acid_outfall',
        'Acid Outfall Weir',
        `seep_${i}`,
        sn.tx,
        sn.tz,
        'outfallWeir',
        'concreteRetainingWall',
        null,
        HAZARD_FAMILY_HUES.acid,
        true
      );
    }
  }

  map.sceneSites = acceptedSites;
  const coverHosts: SceneSite[] = [];
  for (let i = 0; i < acceptedSites.length; i++) {
    const s = acceptedSites[i];
    if (!s || !s.coverRadius || s.coverRadius <= 0) continue;
    const eligible =
      !s.rule &&
      !s.hazardKind &&
      !s.kitId.startsWith('rule_') &&
      !s.kitId.startsWith('hazard_') &&
      minDistToSpawns(s.tx, s.tz, map.spawns) >= 18;
    if (eligible) {
      coverHosts.push(s);
    } else {
      delete s.coverRadius;
      delete s.coverDamageMult;
    }
  }
  // Fairness (#112, #64): keep a field only where every spawn's walk to its nearest field is in the band.
  let fairHosts = coverHosts;
  if (coverHosts.length > 0 && map.spawns.length >= 2) {
    const walkDist = measureCoverFieldWalkDistances(map, coverHosts);
    const groupBySite = new Map<SceneSite, number>();
    for (let i = 0; i < acceptedRecords.length; i++) {
      const gid = acceptedRecords[i].coverGroupId;
      if (gid !== undefined) groupBySite.set(acceptedRecords[i].site, gid);
    }
    const groups: number[][] = [];
    const groupIndex = new Map<number, number>();
    for (let i = 0; i < coverHosts.length; i++) {
      const gid = groupBySite.get(coverHosts[i]);
      if (gid === undefined) {
        groups.push([i]);
        continue;
      }
      const at = groupIndex.get(gid);
      if (at === undefined) {
        groupIndex.set(gid, groups.length);
        groups.push([i]);
      } else {
        groups[at].push(i);
      }
    }
    const kept = new Set(selectFairCoverFields(walkDist, groups, map.spawns.length));
    fairHosts = coverHosts.filter((s, i) => {
      if (kept.has(i)) return true;
      delete s.coverRadius;
      delete s.coverDamageMult;
      return false;
    });
  }
  const coverFields: CoverField[] = [];
  for (let i = 0; i < fairHosts.length; i++) {
    const s = fairHosts[i];
    if (!s.coverRadius) continue;
    coverFields.push({
      id: `cover_${s.id}`,
      siteId: s.id,
      kitId: s.kitId,
      tx: s.tx,
      tz: s.tz,
      x: s.x,
      z: s.z,
      radius: s.coverRadius,
      damageMult: s.coverDamageMult ?? 0.78,
    });
  }
  map.coverFields = coverFields;
  if (!Array.isArray(map.vignettes)) map.vignettes = [];
  for (let i = 0; i < acceptedSites.length; i++) {
    const s = acceptedSites[i];
    const exists = map.vignettes.some(
      (v) => v.kind === s.kitId && Math.abs(v.cx - s.x) < 0.5 && Math.abs(v.cz - s.z) < 0.5
    );
    if (!exists) {
      map.vignettes.push({ kind: s.kitId, name: s.name, cx: s.x, cz: s.z, yaw: s.yaw });
    }
  }
  // Refresh fields/zones if any spurs/pads/roads altered asphalt/concrete tiles
  if (spursAdded > 0 || roadsEdited) {
    map.fields = computeMapFields(map);
    map.zones = assignLandUseZones(map, map.fields);
  }

  return {
    sites: acceptedSites,
    droppedForValidation,
    spursAdded,
    utilityLinksAdded,
  };
}
