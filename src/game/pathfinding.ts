/**
 * Binary-Heap A* Pathfinding on the tile grid with:
 * - Octile heuristic
 * - Diagonal corner-cut prevention
 * - Dynamic building obstacle grid
 * - Nearest-walkable fallback when goal is blocked
 * - Supercover line-of-sight path smoothing
 * - Smooth local steering & unit separation
 */

import * as world from '../engine/math.js';
import { BUILDINGS } from './config.js';
import { BIOME } from './mapGen.js';
import {
  BRIDGE_BLOCKED,
  BRIDGE_DECK,
  BRIDGE_END,
  BRIDGE_GAP,
  COLLAPSED_CHOKE,
  NEAR_BRIDGE,
  compileBridgeNavigation,
  crossesBridgeBarrier,
  type CrossingRoster,
  type NavigableBridge,
} from './map/bridgeNavigation.js';
import { SharedRoutes, type GoalField } from './sim/sharedRoutes.js';
import type { BuildingState, TeamState, UnitState } from './types.js';

// Resolve the fixed board dimensions and terrain codes once, outside the
// inner loops that visit the same neighbours for A* and path smoothing.
const { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp } = world;
const { CLIFF, DIRT, FORD, RAMP, SEEP, WATER } = BIOME;
const GROUND_STEP_THRESHOLD = 1.45;

export type MovementClass = 'ground' | 'hover' | 'air';

export interface TileCoord {
  tx: number;
  tz: number;
}

export interface WorldCoord {
  x: number;
  z: number;
}

export interface PathWork {
  limit: number;
  expanded: number;
  partial: boolean;
  interrupted?: boolean;
  reserveField?: (goal: number) => boolean;
}
export interface PathOptions {
  work?: PathWork;
  teamAlliance?: number;
  teamId?: number;
  movementClass?: MovementClass | string;
  smooth?: boolean;
  allowPartial?: boolean;
  clearance?: 1 | 2 | 3;
  /** Internal search footprint, including explored alternatives to the chosen route. */
  exploredBounds?: TileBounds;
  /** Share the search with everybody bound for the same tile. */
  shared?: boolean;
  /**
   * For an order with a place for each unit: hand in one list of tiles for all of its routes. Units
   * go by a tile near their own place, and the list collects the places that needed a search.
   */
  landmarks?: number[];
}

export type PathOptionInput = number | MovementClass | string | PathOptions;

export interface PathfinderMapLike {
  biomes?: Uint8Array;
  heights?: Float32Array;
  walkGrid: Uint8Array;
  bridges?: readonly NavigableBridge[];
  viaducts?: readonly NavigableBridge[];
  worldToTile: (wx: number, wz: number) => TileCoord;
  tileToWorld: (tx: number, tz: number) => WorldCoord;
}

export interface PropObstacleLike {
  state?: string;
  blocksPath?: boolean;
  blockedTiles?: Array<number | TileCoord>;
}

function normalizeMovementClass(movementClass: string | undefined): MovementClass {
  if (movementClass === 'hover' || movementClass === 'air') return movementClass;
  return 'ground';
}

function resolvePathOptions(
  teamAllianceOrOptions: PathOptionInput = -1,
  movementClassArg: string = 'ground'
): { teamAlliance: number; teamId: number; movementClass: MovementClass; moveCode: number; clearance?: 1 | 2 | 3 } {
  let teamAlliance = -1;
  let teamId = -1;
  let movementClass: MovementClass;
  if (teamAllianceOrOptions && typeof teamAllianceOrOptions === 'object') {
    teamAlliance = teamAllianceOrOptions.teamAlliance ?? -1;
    teamId = teamAllianceOrOptions.teamId ?? -1;
    movementClass = normalizeMovementClass(teamAllianceOrOptions.movementClass ?? movementClassArg);
  } else if (typeof teamAllianceOrOptions === 'string') {
    movementClass = normalizeMovementClass(teamAllianceOrOptions);
  } else {
    teamAlliance = typeof teamAllianceOrOptions === 'number' ? teamAllianceOrOptions : -1;
    movementClass = normalizeMovementClass(movementClassArg);
  }
  const moveCode = movementClass === 'air' ? 2 : movementClass === 'hover' ? 1 : 0;
  const clearance = typeof teamAllianceOrOptions === 'object' ? teamAllianceOrOptions?.clearance : undefined;
  return { teamAlliance, teamId, movementClass, moveCode, clearance };
}

type ResolvedPathOptions = ReturnType<typeof resolvePathOptions>;

// A* uses pairs of consecutive 16-bit open/closed stamps. A stand-alone
// visibility query cannot borrow the marks from an unrelated search.
const NO_SEARCH = 0x10000;

function canClimb(biomes: Uint8Array, heights: Float32Array, a: number, b: number, crossings?: Uint8Array): boolean {
  // Craters under an intact span do not change the road gradient.
  return (
    biomes[a] === RAMP ||
    biomes[b] === RAMP ||
    Math.abs(heights[a] - heights[b]) <= GROUND_STEP_THRESHOLD ||
    !!(crossings && crossings[a] & crossings[b] & BRIDGE_DECK)
  );
}

function canClimbCorner(
  biomes: Uint8Array,
  heights: Float32Array,
  from: number,
  a: number,
  b: number,
  to: number,
  crossings?: Uint8Array
): boolean {
  return (
    canClimb(biomes, heights, from, a, crossings) &&
    canClimb(biomes, heights, from, b, crossings) &&
    canClimb(biomes, heights, a, to, crossings) &&
    canClimb(biomes, heights, b, to, crossings)
  );
}

const SQRT2 = Math.SQRT2;
const OCTILE_D = SQRT2 - 2.0;

const NB_DX = new Int8Array([1, -1, 0, 0, 1, -1, 1, -1]);
const NB_DZ = new Int8Array([0, 0, 1, -1, 1, 1, -1, -1]);
const NB_INDEX = Int16Array.from(NB_DX, (dx, i) => dx + NB_DZ[i] * MAP_SIZE);
const NB_COST = [1.0, 1.0, 1.0, 1.0, SQRT2, SQRT2, SQRT2, SQRT2] as const;
// Required 4-bit cardinal walk+step mask for diagonals (bit 0:+X, 1:-X, 2:+Z, 3:-Z)
const NB_DIAG_REQ = new Uint8Array([0, 0, 0, 0, 1 | 4, 2 | 4, 1 | 8, 2 | 8]);

class MinHeap {
  nodes: Int32Array;
  scores: Float32Array;
  length: number;

  constructor(initialCap = 1024) {
    this.nodes = new Int32Array(initialCap);
    this.scores = new Float32Array(initialCap);
    this.length = 0;
  }
  clear(): void {
    this.length = 0;
  }
  get size(): number {
    return this.length;
  }
  push(node: number, score: number): void {
    let idx = this.length;
    if (idx >= this.nodes.length) {
      const nextCap = this.nodes.length * 2;
      const nextNodes = new Int32Array(nextCap);
      nextNodes.set(this.nodes);
      this.nodes = nextNodes;
      const nextScores = new Float32Array(nextCap);
      nextScores.set(this.scores);
      this.scores = nextScores;
    }
    this.length = idx + 1;
    const nodes = this.nodes;
    const scores = this.scores;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (scores[parent] <= score) break;
      nodes[idx] = nodes[parent];
      scores[idx] = scores[parent];
      idx = parent;
    }
    nodes[idx] = node;
    scores[idx] = score;
  }
  pop(): number {
    const nodes = this.nodes;
    const scores = this.scores;
    const top = nodes[0];
    const len = --this.length;
    if (len > 0) {
      const lastNode = nodes[len];
      const lastScore = scores[len];
      let idx = 0;
      const firstLeaf = len >> 1;
      while (idx < firstLeaf) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        // Keep the left child on a tie and the replacement ahead of either
        // equal child. Changing either tie break can change a unit's route.
        let child = left;
        if (right < len) child += Number(scores[right] < scores[left]);
        if (scores[child] >= lastScore) break;
        nodes[idx] = nodes[child];
        scores[idx] = scores[child];
        idx = child;
      }
      nodes[idx] = lastNode;
      scores[idx] = lastScore;
    }
    return top;
  }
}

export function octileHeuristic(ax: number, az: number, bx: number, bz: number): number {
  const dx = Math.abs(bx - ax);
  const dz = Math.abs(bz - az);
  return dx + dz + OCTILE_D * (dx < dz ? dx : dz);
}

// A failed search visits a closed set: no path from *any* visited tile
// can leave that set. Keep one proof per pathfinder, outside save/replay state.
interface ExhaustedSearch {
  clearance?: 1 | 2 | 3;
  visited: Uint8Array;
  teamAlliance: number;
  teamId: number;
  moveCode: number;
  stamp: number;
  start: number;
  goal: number;
  closest: number;
}

// What one kind of mover may do on the current grid. Bits 0-7 of each tile
// mark the legal steps out of it, in NB_DX order; MOVES_KNOWN marks a tile
// that was already worked out.
interface Mover {
  clearance?: 1 | 2 | 3;
  teamAlliance: number;
  teamId: number;
  moveCode: number;
  moves: Uint16Array;
  shared?: SharedRoutes;
}

// Results that hold until the grid changes. Every edit to the terrain codes,
// tile heights, walkable ground, buildings, gates, props, bridges or alliances
// must call invalidateReachabilityCache before the next search.
interface GridResults {
  stale: boolean;
  movers: Mover[];
  routes: Map<number, { tiles: TileCoord[]; bounds: TileBounds | null }>;
  fields: GoalField[];
}

export interface TileBounds {
  minTx: number;
  maxTx: number;
  minTz: number;
  maxTz: number;
  groundOnly?: boolean;
}

function includeTile(bounds: TileBounds, index: number): void {
  const x = index % MAP_SIZE,
    z = Math.floor(index / MAP_SIZE);
  if (x < bounds.minTx) bounds.minTx = x;
  if (z < bounds.minTz) bounds.minTz = z;
  if (x > bounds.maxTx) bounds.maxTx = x;
  if (z > bounds.maxTz) bounds.maxTz = z;
}

function emptyBounds(): TileBounds {
  return { minTx: MAP_SIZE, maxTx: -1, minTz: MAP_SIZE, maxTz: -1 };
}

// Bulk obstacle rebuilds happen on construction, death and ownership changes.
// Compare just the three occupancy channels, then repair each affected mover.
const previousObstacles = new WeakMap<Pathfinder, Uint8Array>();

const MOVES_KNOWN = 256;
const MAX_MOVERS = 32;
const MAX_ROUTES = 8192;
const MAX_ROUTE_TILES = 64;

function routeTileIndex({ tx, tz }: TileCoord): number {
  // Match findPath's normalization even for maps that return unclamped tiles.
  return clamp(Math.round(tz), 0, MAP_SIZE - 1) * MAP_SIZE + clamp(Math.round(tx), 0, MAP_SIZE - 1);
}

const exhaustedSearches = new WeakMap<Pathfinder, ExhaustedSearch>();
const gridResults = new WeakMap<Pathfinder, GridResults>();
const nearestSearches = new WeakMap<Pathfinder, { visited: Uint8Array; queue: Int32Array; stamp: number }>();

// Blocked starts and destinations are common in group orders. Retain one
// breadth-first queue per finder, outside the replay and save graphs.
function nearestSearch(finder: Pathfinder, radius: number) {
  const width = Math.min(MAP_SIZE, 2 * Math.ceil(Math.max(0, radius)) + 1);
  const capacity = width * width;
  let scratch = nearestSearches.get(finder);
  if (!scratch) {
    scratch = { visited: new Uint8Array(MAP_SIZE * MAP_SIZE), queue: new Int32Array(capacity), stamp: 0 };
    nearestSearches.set(finder, scratch);
  }
  if (scratch.queue.length < capacity) scratch.queue = new Int32Array(capacity);
  if (++scratch.stamp > 255) {
    scratch.visited.fill(0);
    scratch.stamp = 1;
  }
  return scratch;
}

// A Chebyshev ring of radius r has octile distance at least r. Usually
// only the first couple of rings matter, even on a very large component.
function closestPossibleDistance(
  gx: number,
  gz: number,
  possible: (idx: number, x: number, z: number) => boolean
): number {
  let best = Infinity;
  for (let r = 1; r < best && r < MAP_SIZE; r++) {
    for (let z = Math.max(0, gz - r); z <= Math.min(MAP_SIZE - 1, gz + r); z++) {
      const stride = Math.abs(z - gz) === r ? 1 : 2 * r;
      for (let x = gx - r; x <= gx + r; x += stride) {
        if (x < 0 || x >= MAP_SIZE) continue;
        const distance = octileHeuristic(x, z, gx, gz);
        if (distance < best && possible(z * MAP_SIZE + x, x, z)) best = distance;
      }
    }
  }
  return best;
}

export class Pathfinder {
  map: PathfinderMapLike;
  buildingGrid: Uint8Array;
  gateTeamGrid: Int8Array;
  gateOwnerGrid: Int8Array;
  allyMatrix: Uint8Array | null;
  propGrid: Uint8Array;
  _gScore: Float32Array;
  _cameFrom: Int32Array;
  _visitStamp: Uint16Array;
  _stamp: number;
  _heap: MinHeap;
  _gridVersion: number;
  private readonly _goalProbe = new Int32Array(12);
  private _crossings: ReturnType<typeof compileBridgeNavigation>;

  constructor(map: PathfinderMapLike) {
    this.map = map;
    const N = MAP_SIZE * MAP_SIZE;
    this.buildingGrid = new Uint8Array(N);
    this.gateTeamGrid = new Int8Array(N);
    this.gateTeamGrid.fill(-1);
    this.gateOwnerGrid = new Int8Array(N);
    this.gateOwnerGrid.fill(-1);
    this.allyMatrix = null;
    this.propGrid = new Uint8Array(N);

    // Pre-allocated A* scratch buffers (stamp-based, zero per-query allocations)
    this._gScore = new Float32Array(N);
    this._cameFrom = new Int32Array(N);
    this._visitStamp = new Uint16Array(N);
    this._stamp = 0;
    this._heap = new MinHeap();
    this._gridVersion = 1;
    this._crossings = compileBridgeNavigation(
      { bridges: [...(map.bridges ?? []), ...(map.viaducts ?? [])] },
      NB_DX,
      NB_DZ
    );
  }

  /**
   * Zero what searches before the last one left in the scratch buffers. No search reads it again,
   * and a replay keyframe packs smaller without it.
   */
  clearOldSearches(): void {
    const open = this._stamp - 1;
    for (let i = 0; i < this._visitStamp.length; i++) {
      if (this._visitStamp[i] >= open) continue;
      this._visitStamp[i] = 0;
      this._gScore[i] = 0;
      this._cameFrom[i] = 0;
    }
  }

  /** Supply the live roster after bridge destruction, repairs or restore. */
  invalidateReachabilityCache(edit?: CrossingRoster | TileBounds): void {
    this._gridVersion = (this._gridVersion + 1) >>> 0;
    if (this._gridVersion === 0) this._gridVersion = 1;
    if (!edit || !('minTx' in edit)) {
      if (edit) this._crossings = compileBridgeNavigation(edit, NB_DX, NB_DZ);
      this.forgetSearches();
      return;
    }
    const results = gridResults.get(this);
    exhaustedSearches.delete(this);
    if (!results || results.stale) return;
    // A changed tile can alter all eight neighbours' legal steps. Larger
    // hulls inspect a second ring when testing the destination's clearance.
    for (const mover of results.movers) {
      if (edit.groundOnly && mover.moveCode !== 0) continue;
      const pad = mover.clearance && mover.clearance > 1 ? 2 : 1;
      const minX = Math.max(0, edit.minTx - pad),
        maxX = Math.min(MAP_SIZE - 1, edit.maxTx + pad);
      const minZ = Math.max(0, edit.minTz - pad),
        maxZ = Math.min(MAP_SIZE - 1, edit.maxTz + pad);
      if (mover.shared) mover.shared.invalidate(minX, minZ, maxX, maxZ);
      for (let z = minZ; z <= maxZ; z++)
        for (let x = minX; x <= maxX; x++) {
          const idx = z * MAP_SIZE + x;
          mover.moves[idx] = mover.shared
            ? MOVES_KNOWN |
              (this._isTileWalkableFast(x, z, mover.teamAlliance, mover.moveCode, mover.teamId, mover.clearance)
                ? this.legalMoves(idx, mover)
                : 0)
            : 0;
        }
    }
    for (const [key, entry] of results.routes) {
      const mover = results.movers[Math.floor(key / 4) % MAX_MOVERS];
      if (edit.groundOnly && mover.moveCode !== 0) continue;
      const b = entry.bounds;
      if (
        !b ||
        !(b.maxTx < edit.minTx - 2 || b.minTx > edit.maxTx + 2 || b.maxTz < edit.minTz - 2 || b.minTz > edit.maxTz + 2)
      )
        results.routes.delete(key);
    }
  }

  /** Drop every remembered result without counting as a grid edit, for a replay seek. */
  forgetSearches(): void {
    exhaustedSearches.delete(this);
    const results = gridResults.get(this);
    if (results) results.stale = true;
  }

  updateBuildingObstacles(buildings: BuildingState[] | null | undefined, teams: TeamState[] | null = null): void {
    let before = previousObstacles.get(this);
    if (!before) {
      before = new Uint8Array(this.buildingGrid.length * 3);
      previousObstacles.set(this, before);
    }
    const count = this.buildingGrid.length;
    before.set(this.buildingGrid);
    before.set(this.gateTeamGrid, count);
    before.set(this.gateOwnerGrid, 2 * count);
    this.buildingGrid.fill(0);
    this.gateTeamGrid.fill(-1);
    this.gateOwnerGrid.fill(-1);
    buildings ??= [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0) continue;
      if (BUILDINGS[b.type]?.isGate) {
        const alliance = teams?.[b.team]?.allianceTeam ?? b.allianceTeam ?? b.team ?? 0;
        const ownerTeam = b.team ?? -1;
        for (let dz = 0; dz < b.h; dz++) {
          for (let dx = 0; dx < b.w; dx++) {
            const x = b.tx + dx;
            const z = b.tz + dz;
            if (x >= 0 && x < MAP_SIZE && z >= 0 && z < MAP_SIZE) {
              const gIdx = z * MAP_SIZE + x;
              this.gateTeamGrid[gIdx] = alliance;
              this.gateOwnerGrid[gIdx] = ownerTeam;
            }
          }
        }
        continue;
      }
      this.writeFootprint(b.tx, b.tz, b.w, b.h, 1);
    }
    const bounds = emptyBounds();
    for (let idx = 0; idx < count; idx++) {
      if (
        before[idx] !== this.buildingGrid[idx] ||
        before[idx + count] !== (this.gateTeamGrid[idx] & 255) ||
        before[idx + 2 * count] !== (this.gateOwnerGrid[idx] & 255)
      )
        includeTile(bounds, idx);
    }
    if (bounds.maxTx >= 0) this.invalidateReachabilityCache(bounds);
  }

  updatePropObstacles(props: PropObstacleLike[] | null | undefined): void {
    const prior = this.propGrid.slice();
    this.propGrid.fill(0);
    props ??= [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.state === 'destroyed' || !p.blocksPath || !Array.isArray(p.blockedTiles)) continue;
      for (let j = 0; j < p.blockedTiles.length; j++) {
        const t: number | TileCoord = p.blockedTiles[j];
        const idx = typeof t === 'number' ? t : t && typeof t.tz === 'number' ? t.tz * MAP_SIZE + t.tx : -1;
        if (idx >= 0 && idx < this.propGrid.length) {
          this.propGrid[idx] = 1;
        }
      }
    }
    const bounds = emptyBounds();
    for (let idx = 0; idx < prior.length; idx++) if (prior[idx] !== this.propGrid[idx]) includeTile(bounds, idx);
    if (bounds.maxTx >= 0) this.invalidateReachabilityCache(bounds);
  }

  clearPropTiles(tiles: Array<number | TileCoord> | null | undefined): void {
    if (!Array.isArray(tiles)) return;
    const bounds = emptyBounds();
    for (let i = 0; i < tiles.length; i++) {
      const t: number | TileCoord = tiles[i];
      const idx = typeof t === 'number' ? t : t && typeof t.tz === 'number' ? t.tz * MAP_SIZE + t.tx : -1;
      if (idx >= 0 && idx < this.propGrid.length) {
        this.propGrid[idx] = 0;
        includeTile(bounds, idx);
      }
    }
    if (bounds.maxTx >= 0) this.invalidateReachabilityCache(bounds);
  }

  setBuildingFootprint(tx: number, tz: number, w: number, h: number, blocked: number | boolean = 1): void {
    this.writeFootprint(tx, tz, w, h, blocked);
    this.invalidateReachabilityCache({ minTx: tx, minTz: tz, maxTx: tx + w - 1, maxTz: tz + h - 1 });
  }

  private writeFootprint(tx: number, tz: number, w: number, h: number, blocked: number | boolean): void {
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const x = tx + dx;
        const z = tz + dz;
        if (x >= 0 && x < MAP_SIZE && z >= 0 && z < MAP_SIZE) {
          this.buildingGrid[z * MAP_SIZE + x] = blocked ? 1 : 0;
        }
      }
    }
  }

  getBiomeAtWorld(wx: number, wz: number): number {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !this.map?.biomes) return DIRT;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    return this.map.biomes[tz * MAP_SIZE + tx];
  }

  _isTileWalkableFast(
    tx: number,
    tz: number,
    teamAlliance: number,
    moveCode: number,
    teamId = -1,
    clearance = 1
  ): boolean {
    if (!this.openTile(tx, tz, teamAlliance, moveCode, teamId)) return false;
    if (clearance <= 1 || moveCode === 2) return true;
    const across =
      this.openTile(tx - 1, tz, teamAlliance, moveCode, teamId) ||
      this.openTile(tx + 1, tz, teamAlliance, moveCode, teamId);
    const along =
      this.openTile(tx, tz - 1, teamAlliance, moveCode, teamId) ||
      this.openTile(tx, tz + 1, teamAlliance, moveCode, teamId);
    // Medium hulls need an exit. Heavy hulls need lateral room on both axes.
    return clearance === 2 ? across || along : across && along;
  }

  private openTile(tx: number, tz: number, teamAlliance: number, moveCode: number, teamId: number): boolean {
    if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) return false;
    if (moveCode === 2) return true;

    const idx = tz * MAP_SIZE + tx;
    if (this.buildingGrid[idx] !== 0 || this.propGrid[idx] !== 0) return false;
    const gateOwner = this.gateOwnerGrid[idx];
    if (gateOwner >= 0) {
      if (teamId >= 0 && this.allyMatrix) {
        if (
          gateOwner !== teamId &&
          (gateOwner >= 8 || teamId >= 8 || this.allyMatrix[(teamId << 3) | gateOwner] !== 1)
        ) {
          return false;
        }
      } else {
        const gateTeam = this.gateTeamGrid[idx];
        if (gateTeam >= 0 && gateTeam !== teamAlliance) return false;
      }
    } else {
      const gateTeam = this.gateTeamGrid[idx];
      if (gateTeam >= 0 && gateTeam !== teamAlliance) return false;
    }

    const biome = this.map.biomes ? this.map.biomes[idx] : DIRT;
    const crossing = this._crossings ? this._crossings.tiles[idx] : 0;
    if (moveCode === 1) {
      if (biome === CLIFF || crossing & COLLAPSED_CHOKE) return false;
      if (biome === WATER || biome === SEEP || biome === FORD || biome === RAMP || crossing & BRIDGE_GAP) return true;
      return this.map.walkGrid[idx] === 1;
    }

    // Ground units: blocked by CLIFF, SEEP, WATER; allowed on FORD, RAMP, and walkable land
    if (biome === CLIFF || crossing & (BRIDGE_BLOCKED | COLLAPSED_CHOKE)) return false;
    // A wet tile straddling an abutment extends beyond the deck. Never
    // turn the exposed part into a ford just because its centre is dry.
    if (biome === SEEP || biome === WATER) return (crossing & (BRIDGE_DECK | BRIDGE_END)) === BRIDGE_DECK;
    return this.map.walkGrid[idx] === 1;
  }

  _canStepBetweenFast(ax: number, az: number, bx: number, bz: number, moveCode: number): boolean {
    if (moveCode !== 0) return true;
    if (
      this._crossings &&
      (this._crossings.tiles[az * MAP_SIZE + ax] & NEAR_BRIDGE || Math.abs(bx - ax) > 1 || Math.abs(bz - az) > 1) &&
      crossesBridgeBarrier(
        this._crossings.spans,
        (ax + 0.5) * TILE_SIZE,
        (az + 0.5) * TILE_SIZE,
        (bx + 0.5) * TILE_SIZE,
        (bz + 0.5) * TILE_SIZE
      )
    )
      return false;
    const heights = this.map?.heights;
    const biomes = this.map?.biomes;
    if (!heights || !biomes) return true;
    const idxA = az * MAP_SIZE + ax;
    const idxB = bz * MAP_SIZE + bx;
    return canClimb(biomes, heights, idxA, idxB, this._crossings?.tiles);
  }

  canStepBetweenTiles(ax: number, az: number, bx: number, bz: number, movementClass: string = 'ground'): boolean {
    if (movementClass !== 'ground') return true;
    return this._canStepBetweenFast(ax, az, bx, bz, 0);
  }

  isTileWalkable(
    tx: number,
    tz: number,
    teamAllianceOrOptions: PathOptionInput = -1,
    movementClassArg: string = 'ground'
  ): boolean {
    const { teamAlliance, teamId, moveCode, clearance } = resolvePathOptions(teamAllianceOrOptions, movementClassArg);
    return this._isTileWalkableFast(tx, tz, teamAlliance, moveCode, teamId, clearance);
  }

  isWorldWalkableFast(wx: number, wz: number, teamAlliance: number, moveCode: number, teamId = -1): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    if (wx < 0 || wx >= WORLD_SIZE || wz < 0 || wz >= WORLD_SIZE) return false;
    const tx = Math.floor(wx / TILE_SIZE);
    const tz = Math.floor(wz / TILE_SIZE);
    const crossings = this._crossings;
    if (
      moveCode === 0 &&
      crossings &&
      crossings.tiles[tz * MAP_SIZE + tx] & NEAR_BRIDGE &&
      crossesBridgeBarrier(crossings.spans, wx, wz, (tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE)
    )
      return false;
    return this._isTileWalkableFast(tx, tz, teamAlliance, moveCode, teamId);
  }

  isWorldWalkable(
    wx: number,
    wz: number,
    teamAllianceOrOptions: PathOptionInput = -1,
    movementClassArg: string = 'ground'
  ): boolean {
    const { teamAlliance, teamId, moveCode } = resolvePathOptions(teamAllianceOrOptions, movementClassArg);
    return this.isWorldWalkableFast(wx, wz, teamAlliance, moveCode, teamId);
  }

  /**
   * Sweep from the unit's actual position, including off-centre waypoints,
   * slides and crowd pushes. Check every tile boundary crossed, even when
   * both endpoints are legal and the step skips a whole obstacle. Allow a
   * unit to step out of a newly occupied starting cell.
   */
  canMoveWorldFast(
    x: number,
    z: number,
    endX: number,
    endZ: number,
    teamAlliance: number,
    moveCode: number,
    teamId = -1,
    avoidFord = false,
    moves?: Uint16Array // The mover's legal steps, if at hand. They say nothing of fords.
  ): boolean {
    if (!(
      x >= 0 &&
      x < WORLD_SIZE &&
      z >= 0 &&
      z < WORLD_SIZE &&
      endX >= 0 &&
      endX < WORLD_SIZE &&
      endZ >= 0 &&
      endZ < WORLD_SIZE
    ))
      return false;
    if (moveCode === 2) return true;
    let tx = Math.floor(x / TILE_SIZE);
    let tz = Math.floor(z / TILE_SIZE);
    const gx = Math.floor(endX / TILE_SIZE);
    const gz = Math.floor(endZ / TILE_SIZE);
    if (!this._isTileWalkableFast(gx, gz, teamAlliance, moveCode, teamId)) return false;
    const noFords = avoidFord && moveCode === 0 ? this.map.biomes : undefined;
    if (noFords && noFords[tz * MAP_SIZE + tx] === FORD) return false;
    const dx = Math.abs(endX - x);
    const dz = Math.abs(endZ - z);
    const crossings = this._crossings;
    if (moveCode === 0 && crossings) {
      if (
        (dx > TILE_SIZE || dz > TILE_SIZE || crossings.tiles[tz * MAP_SIZE + tx] & NEAR_BRIDGE) &&
        crossesBridgeBarrier(crossings.spans, x, z, endX, endZ)
      )
        return false;
      // A rail tip can split one tile into two regions. Crowd pressure
      // must not strand a unit on the wrong side of its own waypoint.
      if (
        crossings.tiles[gz * MAP_SIZE + gx] & BRIDGE_END &&
        crossesBridgeBarrier(crossings.spans, endX, endZ, (gx + 0.5) * TILE_SIZE, (gz + 0.5) * TILE_SIZE)
      )
        return false;
    }
    if (tx === gx && tz === gz) return true;

    const biomes = moveCode === 0 ? this.map.biomes : undefined;
    const heights = biomes ? this.map.heights : undefined;
    const sx = x < endX ? 1 : -1;
    const sz = z < endZ ? 1 : -1;
    // Compare the distance to the next X and Z grid lines in the
    // same parameter space, without division by near-zero components.
    let nextX = (sx > 0 ? (tx + 1) * TILE_SIZE - x : x - tx * TILE_SIZE) * dz;
    let nextZ = (sz > 0 ? (tz + 1) * TILE_SIZE - z : z - tz * TILE_SIZE) * dx;
    while (tx !== gx || tz !== gz) {
      const stepX = tx !== gx && (tz === gz || nextX <= nextZ);
      const stepZ = tz !== gz && (tx === gx || nextZ <= nextX);
      const nx = stepX ? tx + sx : tx;
      const nz = stepZ ? tz + sz : tz;
      const current = tz * MAP_SIZE + tx;
      const next = nz * MAP_SIZE + nx;
      if (noFords && noFords[next] === FORD) return false;
      // A step known to be legal passed all of these checks before.
      const bit = stepX ? (stepZ ? (sz > 0 ? 16 : 64) << Number(sx < 0) : sx > 0 ? 1 : 2) : sz > 0 ? 4 : 8;
      if (!moves || !(moves[current] & bit)) {
        if ((nx !== gx || nz !== gz) && !this._isTileWalkableFast(nx, nz, teamAlliance, moveCode, teamId)) return false;
        if (stepX && stepZ) {
          if (
            !this._isTileWalkableFast(nx, tz, teamAlliance, moveCode, teamId) ||
            !this._isTileWalkableFast(tx, nz, teamAlliance, moveCode, teamId)
          )
            return false;
          const a = tz * MAP_SIZE + nx;
          const b = nz * MAP_SIZE + tx;
          if (noFords && (noFords[a] === FORD || noFords[b] === FORD)) return false;
          if (biomes && heights && !canClimbCorner(biomes, heights, current, a, b, next, crossings?.tiles))
            return false;
        } else if (biomes && heights && !canClimb(biomes, heights, current, next, crossings?.tiles)) return false;
      }
      tx = nx;
      tz = nz;
      if (stepX) nextX += dz * TILE_SIZE;
      if (stepZ) nextZ += dx * TILE_SIZE;
    }
    return true;
  }

  findNearestWalkable(
    tx: number,
    tz: number,
    maxRadius = 14,
    preferTowardsX = tx,
    preferTowardsZ = tz,
    teamAllianceOrOptions: PathOptionInput = -1,
    movementClassArg: string = 'ground'
  ): TileCoord | null {
    const cx = clamp(tx, 0, MAP_SIZE - 1);
    const cz = clamp(tz, 0, MAP_SIZE - 1);
    const { teamAlliance, teamId, movementClass, clearance } = resolvePathOptions(
      teamAllianceOrOptions,
      movementClassArg
    );
    const moveCode = movementClass === 'air' ? 2 : movementClass === 'hover' ? 1 : 0;
    if (this._isTileWalkableFast(cx, cz, teamAlliance, moveCode, teamId, clearance)) return { tx: cx, tz: cz };

    const biomes = this.map?.biomes;
    const heights = this.map?.heights;
    const cIdx = cz * MAP_SIZE + cx;
    const cBiome = biomes ? biomes[cIdx] : DIRT;
    // A point on a rail or a missing span has no legal outgoing edge.
    // Search nearby rings as for water instead of flooding from inside it.
    const originBlockedTerrain =
      moveCode === 0 &&
      (cBiome === CLIFF ||
        cBiome === WATER ||
        cBiome === SEEP ||
        (this._crossings && this._crossings.tiles[cIdx] & (BRIDGE_BLOCKED | COLLAPSED_CHOKE)));

    const scoreCandidate = (nx: number, nz: number): number =>
      Math.hypot(nx - cx, nz - cz) + Math.hypot(nx - preferTowardsX, nz - preferTowardsZ) * 0.05;

    if (moveCode === 0 && heights && biomes && !originBlockedTerrain) {
      const { visited, queue, stamp } = nearestSearch(this, maxRadius);
      visited[cIdx] = stamp;
      queue[0] = cIdx;
      let head = 0;
      let tail = 1;
      const maxSteps = maxRadius * 2;
      for (let step = 1; step <= maxSteps && head < tail; step++) {
        // Only score this depth, preserving the original tie order.
        const end = tail;
        let bestIdx = -1;
        let bestScore = Infinity;
        while (head < end) {
          const pIdx = queue[head++];
          const px = pIdx % MAP_SIZE;
          const pz = (pIdx - px) / MAP_SIZE;
          for (let d = 0; d < 8; d++) {
            const dx = NB_DX[d];
            const dz = NB_DZ[d];
            const nx = px + dx;
            const nz = pz + dz;
            if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
            if (Math.max(Math.abs(nx - cx), Math.abs(nz - cz)) > maxRadius) continue;
            const nIdx = nz * MAP_SIZE + nx;
            if (visited[nIdx] === stamp) continue;
            const nb = biomes[nIdx];
            if (nb === CLIFF || nb === WATER || nb === SEEP) continue;
            if (d >= 4) {
              const bx1 = biomes[pz * MAP_SIZE + (px + dx)];
              const bx2 = biomes[(pz + dz) * MAP_SIZE + px];
              if (
                bx1 === CLIFF ||
                bx1 === WATER ||
                bx1 === SEEP ||
                bx2 === CLIFF ||
                bx2 === WATER ||
                bx2 === SEEP ||
                !this._canStepBetweenFast(px, pz, px + dx, pz, 0) ||
                !this._canStepBetweenFast(px, pz, px, pz + dz, 0) ||
                !this._canStepBetweenFast(px + dx, pz, nx, nz, 0) ||
                !this._canStepBetweenFast(px, pz + dz, nx, nz, 0)
              ) {
                continue;
              }
            } else if (!this._canStepBetweenFast(px, pz, nx, nz, 0)) {
              continue;
            }
            visited[nIdx] = stamp;
            queue[tail++] = nIdx;
            if (this._isTileWalkableFast(nx, nz, teamAlliance, moveCode, teamId, clearance)) {
              const score = scoreCandidate(nx, nz);
              if (score < bestScore) {
                bestScore = score;
                bestIdx = nIdx;
              }
            }
          }
        }
        if (bestIdx >= 0) return { tx: bestIdx % MAP_SIZE, tz: Math.floor(bestIdx / MAP_SIZE) };
      }
      return null;
    }

    let best: TileCoord | null = null;
    let bestScore = Infinity;

    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this._isTileWalkableFast(nx, nz, teamAlliance, moveCode, teamId, clearance)) continue;
          const score = scoreCandidate(nx, nz);
          if (score < bestScore) {
            bestScore = score;
            best = { tx: nx, tz: nz };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * Supercover grid line-of-sight check that also blocks diagonal corner cuts and steep steps.
   */
  hasLineOfSight(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    teamAllianceOrOptions: PathOptionInput = -1,
    movementClassArg: string = 'ground',
    avoidFord = false
  ): boolean {
    return this._lineOfSight(
      x0,
      z0,
      x1,
      z1,
      resolvePathOptions(teamAllianceOrOptions, movementClassArg),
      avoidFord,
      NO_SEARCH
    );
  }

  private _lineOfSight(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    options: ResolvedPathOptions,
    avoidFord: boolean,
    open: number
  ): boolean {
    if (!(x0 >= 0 && x0 < MAP_SIZE && z0 >= 0 && z0 < MAP_SIZE && x1 >= 0 && x1 < MAP_SIZE && z1 >= 0 && z1 < MAP_SIZE))
      return false;
    const { teamAlliance, teamId, moveCode } = options;
    if (moveCode === 2) return true;

    const biomes = moveCode === 0 ? this.map.biomes : undefined;
    const heights = biomes ? this.map.heights : undefined;
    const noFords = avoidFord ? biomes : undefined;
    const crossingTiles = this._crossings?.tiles;
    const visited = this._visitStamp;
    let cx = x0;
    let cz = z0;
    let current = z0 * MAP_SIZE + x0;
    const dx = Math.abs(x1 - x0);
    const dz = Math.abs(z1 - z0);
    const sx = x0 < x1 ? 1 : -1;
    const sz = z0 < z1 ? 1 : -1;
    let err = dx - dz;

    // Smoothing probes overlap the just-finished search. Every tile it
    // opened is walkable, but heights, fords and corners still need checks.
    if (
      !(visited[current] >= open) &&
      !this._isTileWalkableFast(cx, cz, teamAlliance, moveCode, teamId, options.clearance)
    )
      return false;
    if (noFords && noFords[current] === FORD) return false;
    // A narrow diagonal deck can be only two tiles wide. Bresenham's
    // conservative side samples would reject turns the wheels never take.
    if (
      moveCode === 0 &&
      this._crossings &&
      (this._crossings.tiles[current] | this._crossings.tiles[z1 * MAP_SIZE + x1]) & NEAR_BRIDGE
    ) {
      return this.canMoveWorldFast(
        (x0 + 0.5) * TILE_SIZE,
        (z0 + 0.5) * TILE_SIZE,
        (x1 + 0.5) * TILE_SIZE,
        (z1 + 0.5) * TILE_SIZE,
        teamAlliance,
        moveCode,
        teamId,
        avoidFord
      );
    }
    while (cx !== x1 || cz !== z1) {
      const e2 = 2 * err;
      const stepX = e2 > -dz;
      const stepZ = e2 < dx;
      if (stepX) err -= dz;
      if (stepZ) err += dx;
      const nx = stepX ? cx + sx : cx;
      const nz = stepZ ? cz + sz : cz;
      const next = nz * MAP_SIZE + nx;

      if (
        !(visited[next] >= open) &&
        !this._isTileWalkableFast(nx, nz, teamAlliance, moveCode, teamId, options.clearance)
      )
        return false;
      if (noFords && noFords[next] === FORD) return false;
      if (stepX && stepZ) {
        const a = cz * MAP_SIZE + nx;
        const b = nz * MAP_SIZE + cx;
        if (
          (!(visited[a] >= open) &&
            !this._isTileWalkableFast(nx, cz, teamAlliance, moveCode, teamId, options.clearance)) ||
          (!(visited[b] >= open) &&
            !this._isTileWalkableFast(cx, nz, teamAlliance, moveCode, teamId, options.clearance)) ||
          (noFords && (noFords[a] === FORD || noFords[b] === FORD))
        )
          return false;
        if (heights && biomes && !canClimbCorner(biomes, heights, current, a, b, next, crossingTiles)) return false;
      } else if (heights && biomes && !canClimb(biomes, heights, current, next, crossingTiles)) return false;

      cx = nx;
      cz = nz;
      current = next;
    }
    return (
      moveCode !== 0 ||
      !this._crossings ||
      !crossesBridgeBarrier(
        this._crossings.spans,
        (x0 + 0.5) * TILE_SIZE,
        (z0 + 0.5) * TILE_SIZE,
        (x1 + 0.5) * TILE_SIZE,
        (z1 + 0.5) * TILE_SIZE
      )
    );
  }

  smoothTilePath(
    tilePath: TileCoord[],
    teamAllianceOrOptions: PathOptionInput = -1,
    movementClassArg: string = 'ground'
  ): TileCoord[] {
    return this._smoothTilePath(tilePath, resolvePathOptions(teamAllianceOrOptions, movementClassArg), NO_SEARCH);
  }

  private _smoothTilePath(tilePath: TileCoord[], opts: ResolvedPathOptions, open: number): TileCoord[] {
    if (!tilePath || tilePath.length <= 2) return tilePath;
    if (opts.movementClass === 'air') return [tilePath[0], tilePath[tilePath.length - 1]];
    const biomes = opts.movementClass === 'ground' ? this.map?.biomes : undefined;
    const out: TileCoord[] = [tilePath[0]];
    let anchor = 0;
    while (anchor < tilePath.length - 1) {
      let farthest = anchor + 1;
      // As probes move back, the subpath includes a ford iff they have
      // not yet passed the first ford after (or at) this anchor.
      let firstFord = tilePath.length;
      if (biomes) {
        for (let k = anchor; k < tilePath.length; k++) {
          if (biomes[tilePath[k].tz * MAP_SIZE + tilePath[k].tx] === FORD) {
            firstFord = k;
            break;
          }
        }
      }
      for (let probe = tilePath.length - 1; probe > anchor + 1; probe--) {
        if (
          this._lineOfSight(
            tilePath[anchor].tx,
            tilePath[anchor].tz,
            tilePath[probe].tx,
            tilePath[probe].tz,
            opts,
            probe < firstFord,
            open
          )
        ) {
          farthest = probe;
          break;
        }
      }
      out.push(tilePath[farthest]);
      anchor = farthest;
    }
    return out;
  }

  // A walkable goal can be isolated by buildings, cliffs or closed gates.
  // Flood a small area backwards before paying for a search of the entire
  // board. Ignoring slopes only enlarges the reachable set. Every legal
  // diagonal also has two walkable cardinal neighbours, so four directions
  // suffice to prove disconnection. Any uncertainty falls through to A*.
  private sealedGoal(start: number, goal: number, teamAlliance: number, moveCode: number, teamId: number): boolean {
    const cells = this._goalProbe;
    cells[0] = goal;
    let count = 1;
    for (let head = 0; head < count; head++) {
      const idx = cells[head],
        x = idx % MAP_SIZE,
        z = (idx - x) / MAP_SIZE;
      neighbors: for (let i = 0; i < 4; i++) {
        const nx = x + NB_DX[i],
          nz = z + NB_DZ[i];
        if (!this._isTileWalkableFast(nx, nz, teamAlliance, moveCode, teamId)) continue;
        const next = nz * MAP_SIZE + nx;
        if (next === start) return false;
        for (let k = 0; k < count; k++) if (cells[k] === next) continue neighbors;
        cells[count++] = next;
        if (count === cells.length) return false;
      }
    }
    return true;
  }

  /**
   * Computes a tile path [{tx, tz}, ...] from (startTx, startTz) to (goalTx, goalTz).
   * Supports options.movementClass = 'ground' | 'hover' | 'air'.
   * Returns [] if unreachable.
   */
  findPath(startTx: number, startTz: number, goalTx: number, goalTz: number, options: PathOptions = {}): TileCoord[] {
    const smooth = typeof options === 'object' ? options.smooth !== false : true;
    const allowPartial = typeof options === 'object' ? !!options.allowPartial : false;
    const resolvedOpts = resolvePathOptions(options);
    const { teamAlliance, teamId, movementClass } = resolvedOpts;
    const moveCode = movementClass === 'air' ? 2 : movementClass === 'hover' ? 1 : 0;
    let sx = clamp(Math.round(startTx), 0, MAP_SIZE - 1);
    let sz = clamp(Math.round(startTz), 0, MAP_SIZE - 1);
    let gx = clamp(Math.round(goalTx), 0, MAP_SIZE - 1);
    let gz = clamp(Math.round(goalTz), 0, MAP_SIZE - 1);

    if (moveCode === 2) {
      if (sx === gx && sz === gz) return [{ tx: gx, tz: gz }];
      return [
        { tx: sx, tz: sz },
        { tx: gx, tz: gz },
      ];
    }

    if (!this._isTileWalkableFast(sx, sz, teamAlliance, moveCode, teamId, resolvedOpts.clearance)) {
      const nearestStart = this.findNearestWalkable(sx, sz, 6, gx, gz, resolvedOpts);
      if (!nearestStart) return [];
      sx = nearestStart.tx;
      sz = nearestStart.tz;
    }

    if (!this._isTileWalkableFast(gx, gz, teamAlliance, moveCode, teamId, resolvedOpts.clearance)) {
      const nearestGoal = this.findNearestWalkable(gx, gz, 14, sx, sz, resolvedOpts);
      if (!nearestGoal) return [];
      gx = nearestGoal.tx;
      gz = nearestGoal.tz;
    }

    if (sx === gx && sz === gz) {
      return [{ tx: gx, tz: gz }];
    }

    const startIdx = sz * MAP_SIZE + sx;
    const goalIdx = gz * MAP_SIZE + gx;
    if (smooth && (options.shared || options.landmarks)) {
      const tiles = this.sharedRoutes(resolvedOpts).route(
        startIdx,
        goalIdx,
        options.landmarks ?? [],
        allowPartial,
        options.work?.reserveField
      );
      if (tiles) return tiles.map((idx) => ({ tx: idx % MAP_SIZE, tz: Math.floor(idx / MAP_SIZE) }));
    }
    // Smoothing probes the whole segment first. If it passes even the
    // stricter no-ford test, that probe always returns just the endpoints.
    // Each diagonal also has a legal two-cardinal route through its corners.
    if (smooth && this._lineOfSight(sx, sz, gx, gz, resolvedOpts, true, NO_SEARCH)) {
      return [
        { tx: sx, tz: sz },
        { tx: gx, tz: gz },
      ];
    }
    const prior = options.work ? undefined : exhaustedSearches.get(this);
    let partialBound = -1;
    if (
      prior &&
      prior.teamAlliance === teamAlliance &&
      prior.teamId === teamId &&
      prior.moveCode === moveCode &&
      prior.clearance === resolvedOpts.clearance &&
      prior.visited[startIdx] &&
      !prior.visited[goalIdx]
    ) {
      if (!allowPartial) return [];
      // Orders retry a blocked goal with allowPartial. The exhaustive search
      // already selected the exact fallback and its predecessor chain.
      if (prior.stamp === this._stamp && prior.start === startIdx && prior.goal === goalIdx) {
        return this._tracePath(startIdx, prior.closest, smooth, resolvedOpts);
      }
      partialBound = closestPossibleDistance(gx, gz, (idx) => !!prior.visited[idx]);
    }

    if (prior) prior.stamp = 0; // The scratch predecessor buffer is about to be overwritten.
    // Two consecutive values per search. Open is odd, closed is even,
    // and every earlier search is below both until we clear on wrap.
    this._stamp = (this._stamp + 2) & 0xfffe;
    if (this._stamp === 0) {
      this._visitStamp.fill(0);
      this._stamp = 2;
    }
    const open = this._stamp - 1;
    const closed = this._stamp;

    const heap = this._heap;
    heap.clear();

    this._gScore[startIdx] = 0;
    this._cameFrom[startIdx] = -1;
    this._visitStamp[startIdx] = open;
    heap.push(startIdx, octileHeuristic(sx, sz, gx, gz));

    let found = false;
    let closestIdx = startIdx;
    let closestH = octileHeuristic(sx, sz, gx, gz);

    // Only ground routes pay ford costs.
    const biomes = moveCode === 0 ? this.map.biomes : undefined;
    const moves = this.moverFor(resolvedOpts).moves;
    let probeAfter = partialBound < 0 ? 48 : -1;
    while (heap.size > 0) {
      if (--probeAfter === 0 && this.sealedGoal(startIdx, goalIdx, teamAlliance, moveCode, teamId)) {
        if (!allowPartial) return [];
        // Nearby walkable cells can belong to *other* isolated pockets.
        // Rule out only proven disconnections. Overestimating reachability
        // just gives a looser bound and A* continues in its original order.
        partialBound = closestPossibleDistance(gx, gz, (idx, x, z) => {
          if (this._visitStamp[idx] >= open) return true;
          return (
            this._isTileWalkableFast(x, z, teamAlliance, moveCode, teamId) &&
            // Cap the work on maps filled with many small islands. Further
            // walkable cells remain candidates until A* rules them out.
            (Math.max(Math.abs(x - gx), Math.abs(z - gz)) > 6 ||
              !this.sealedGoal(startIdx, idx, teamAlliance, moveCode, teamId))
          );
        });
        if (closestH === partialBound && this._visitStamp[closestIdx] === closed) {
          return this._tracePath(startIdx, closestIdx, smooth, resolvedOpts);
        }
      }
      const curIdx = heap.pop();
      if (curIdx === goalIdx) {
        found = true;
        break;
      }
      // Keep normal A* ordering and tie breaks. Once the best possible
      // fallback is popped, neither it nor its predecessors can change.
      if (curIdx === closestIdx && closestH === partialBound) {
        return this._tracePath(startIdx, closestIdx, smooth, resolvedOpts);
      }
      if (this._visitStamp[curIdx] === closed) continue;
      this._visitStamp[curIdx] = closed;

      if (options.work) {
        if (options.work.expanded >= options.work.limit) {
          // Very long detours can exceed a full forward-search allowance.
          // A reserved reverse field can finish without repeating that A*.
          if (!options.shared && options.work.reserveField?.(goalIdx)) {
            const route = this.sharedRoutes(resolvedOpts).route(
              startIdx,
              goalIdx,
              [],
              false,
              options.work.reserveField
            );
            if (route) return route.map((idx) => ({ tx: idx % MAP_SIZE, tz: Math.floor(idx / MAP_SIZE) }));
          }
          options.work.interrupted = true;
          options.work.partial = true;
          return allowPartial ? this._tracePath(startIdx, closestIdx, smooth, resolvedOpts) : [];
        }
        options.work.expanded++;
      }
      const cx = curIdx % MAP_SIZE;
      const cz = (curIdx - cx) / MAP_SIZE;
      if (options.exploredBounds) includeTile(options.exploredBounds, curIdx);
      const curG = this._gScore[curIdx];
      let legal = moves[curIdx];
      if (legal === 0) moves[curIdx] = legal = this.legalMoves(curIdx, resolvedOpts) | MOVES_KNOWN;

      for (let i = 0; i < 8; i++) {
        if ((legal & (1 << i)) === 0) continue;
        const nIdx = curIdx + NB_INDEX[i];
        const state = this._visitStamp[nIdx];
        if (state === closed) continue;

        const cost = NB_COST[i];
        const stepCost = biomes && biomes[nIdx] === FORD ? cost * 1.25 : cost;
        const tentativeG = curG + stepCost;
        if (state < open || tentativeG < this._gScore[nIdx]) {
          this._cameFrom[nIdx] = curIdx;
          this._gScore[nIdx] = tentativeG;
          this._visitStamp[nIdx] = open;
          const h = octileHeuristic(cx + NB_DX[i], cz + NB_DZ[i], gx, gz);
          if (h < closestH) {
            closestH = h;
            closestIdx = nIdx;
          }
          heap.push(nIdx, tentativeG + h);
        }
      }
    }

    if (!found) {
      const visited = prior?.visited ?? new Uint8Array(this._visitStamp.length);
      for (let i = 0; i < visited.length; i++) visited[i] = this._visitStamp[i] === closed ? 1 : 0;
      exhaustedSearches.set(this, {
        visited,
        teamAlliance,
        teamId,
        moveCode,
        clearance: resolvedOpts.clearance,
        stamp: closed,
        start: startIdx,
        goal: goalIdx,
        closest: closestIdx,
      });
      if (!allowPartial) return [];
    }
    return this._tracePath(startIdx, found ? goalIdx : closestIdx, smooth, resolvedOpts);
  }

  private currentResults(): GridResults {
    let results = gridResults.get(this);
    if (!results) {
      results = { stale: false, movers: [], routes: new Map(), fields: [] };
      gridResults.set(this, results);
    } else if (results.stale) {
      // Buildings often change several times between searches. Clear once.
      results.stale = false;
      for (const mover of results.movers) {
        mover.moves.fill(0);
        mover.shared = undefined;
      }
      results.routes.clear();
    }
    return results;
  }

  private moverFor({ teamAlliance, teamId, moveCode, clearance }: ResolvedPathOptions): Mover {
    // Small and medium hulls have identical outgoing edges. A medium
    // hull only rejects isolated starts and goals, before route lookup.
    clearance = clearance === 3 ? 3 : 1;
    const { movers, routes } = this.currentResults();
    for (const m of movers) {
      if (
        m.teamId === teamId &&
        m.moveCode === moveCode &&
        m.teamAlliance === teamAlliance &&
        (m.clearance ?? 1) === (clearance ?? 1)
      )
        return m;
    }
    if (movers.length >= MAX_MOVERS) {
      // Routes are filed under their mover's position in the list.
      movers.length = 0;
      routes.clear();
    }
    const mover = { teamAlliance, teamId, moveCode, clearance, moves: new Uint16Array(MAP_SIZE * MAP_SIZE) };
    movers.push(mover);
    return mover;
  }

  /** The legal steps out of one tile, as a bit per direction in NB_DX order. */
  private legalMoves(idx: number, { teamAlliance, teamId, moveCode, clearance }: Mover | ResolvedPathOptions): number {
    // Only ground routes test elevation. A ramp at either end bypasses the
    // limit, as in _canStepBetweenFast.
    const biomes = moveCode === 0 ? this.map.biomes : undefined;
    const heights = biomes ? this.map.heights : undefined;
    const crossingTiles = this._crossings?.tiles;
    const blocked = (moveCode === 0 && this._crossings?.edges[idx]) || 0;
    const x = idx % MAP_SIZE;
    const z = (idx - x) / MAP_SIZE;
    let legal = 0;
    for (let i = 0; i < 8; i++) {
      if (blocked & (1 << i)) continue;
      const req = NB_DIAG_REQ[i];
      if ((legal & req) !== req) continue;
      if (!this._isTileWalkableFast(x + NB_DX[i], z + NB_DZ[i], teamAlliance, moveCode, teamId, clearance)) continue;
      const next = idx + NB_INDEX[i];
      if (biomes && heights) {
        // Diagonals use the same four cardinal slopes as canClimbCorner
        // and fillMoves. A fifth, end-to-end slope test would disagree
        // with the cached board on stepped terrain and ramps.
        if (i < 4 && !canClimb(biomes, heights, idx, next, crossingTiles)) continue;
        // The first two legs of a diagonal are the cardinal steps already
        // required above. These are the other two.
        if (
          i >= 4 &&
          (!canClimb(biomes, heights, idx + NB_DX[i], next, crossingTiles) ||
            !canClimb(biomes, heights, next - NB_DX[i], next, crossingTiles))
        )
          continue;
      }
      legal |= 1 << i;
    }
    return legal;
  }

  private sharedRoutes(options: ResolvedPathOptions): SharedRoutes {
    const mover = this.moverFor(options);
    if (mover.shared) return mover.shared;
    this.fillMoves(mover);
    const { moves } = mover;
    const fords = new Uint8Array(moves.length);
    const biomes = options.moveCode === 0 ? this.map.biomes : undefined;
    const crossings = options.moveCode === 0 ? this._crossings : undefined;
    if (biomes) for (let idx = 0; idx < fords.length; idx++) fords[idx] = Number(biomes[idx] === FORD);
    return (mover.shared = new SharedRoutes(
      {
        moves,
        fords,
        sees: (from, to, avoidFord) => {
          const x0 = from % MAP_SIZE;
          const z0 = (from - x0) / MAP_SIZE;
          const x1 = to % MAP_SIZE;
          const z1 = (to - x1) / MAP_SIZE;
          // Rails and abutments are finer than tiles.
          if (crossings && (crossings.tiles[from] | crossings.tiles[to]) & NEAR_BRIDGE)
            return this.canMoveWorldFast(
              (x0 + 0.5) * TILE_SIZE,
              (z0 + 0.5) * TILE_SIZE,
              (x1 + 0.5) * TILE_SIZE,
              (z1 + 0.5) * TILE_SIZE,
              options.teamAlliance,
              options.moveCode,
              options.teamId,
              avoidFord,
              moves
            );
          const noFords = avoidFord ? biomes : undefined;
          if (noFords && noFords[from] === FORD) return false;
          const dx = Math.abs(x1 - x0);
          const dz = Math.abs(z1 - z0);
          const sx = x0 < x1 ? 1 : -1;
          const sz = z0 < z1 ? 1 : -1;
          // The bits of a step along x, along z and along both, as in NB_DX order.
          const bitX = sx > 0 ? 1 : 2;
          const bitZ = sz > 0 ? 4 : 8;
          const bitXZ = sz > 0 ? (sx > 0 ? 16 : 32) : sx > 0 ? 64 : 128;
          // The same tiles as _lineOfSight, with every check already in the legal steps.
          let err = dx - dz;
          for (let at = from; at !== to;) {
            const e2 = 2 * err;
            const stepX = e2 > -dz;
            const stepZ = e2 < dx;
            if (!(moves[at] & (stepX ? (stepZ ? bitXZ : bitX) : bitZ))) return false;
            if (stepX) {
              err -= dz;
              at += sx;
            }
            if (stepZ) {
              err += dx;
              at += sz * MAP_SIZE;
            }
            if (noFords && noFords[at] === FORD) return false;
          }
          return (
            !crossings ||
            !crossesBridgeBarrier(
              crossings.spans,
              (x0 + 0.5) * TILE_SIZE,
              (z0 + 0.5) * TILE_SIZE,
              (x1 + 0.5) * TILE_SIZE,
              (z1 + 0.5) * TILE_SIZE
            )
          );
        },
      },
      this.currentResults().fields
    ));
  }

  /** legalMoves for the whole board at once, without checking any tile or slope twice. */
  private fillMoves({ moves, ...options }: Mover): void {
    const { teamAlliance, teamId, moveCode } = options;
    const biomes = moveCode === 0 ? this.map.biomes : undefined;
    const heights = biomes ? this.map.heights : undefined;
    const crossings = this._crossings;
    const edges = moveCode === 0 ? crossings?.edges : undefined;
    const tiles = moves.length;
    const open = new Uint8Array(tiles);
    for (let idx = 0; idx < tiles; idx++) {
      const x = idx % MAP_SIZE;
      open[idx] = Number(
        this._isTileWalkableFast(x, (idx - x) / MAP_SIZE, teamAlliance, moveCode, teamId, options.clearance)
      );
    }
    // Whether the slope to the next tile along x (1) and z (2) can be driven.
    const slopes = new Uint8Array(tiles).fill(3);
    if (biomes && heights) {
      for (let idx = 0; idx < tiles; idx++) {
        const alongX = idx + 1 < tiles && canClimb(biomes, heights, idx, idx + 1, crossings?.tiles);
        const alongZ = idx + MAP_SIZE < tiles && canClimb(biomes, heights, idx, idx + MAP_SIZE, crossings?.tiles);
        slopes[idx] = Number(alongX) | (Number(alongZ) << 1);
      }
    }
    for (let idx = 0; idx < tiles; idx++) {
      moves[idx] = MOVES_KNOWN;
      if (!open[idx]) continue;
      const x = idx % MAP_SIZE;
      const up = idx - MAP_SIZE;
      const down = idx + MAP_SIZE;
      let legal = 0;
      if (x < MAP_SIZE - 1 && open[idx + 1] && slopes[idx] & 1) legal |= 1;
      if (x > 0 && open[idx - 1] && slopes[idx - 1] & 1) legal |= 2;
      if (down < tiles && open[down] && slopes[idx] & 2) legal |= 4;
      if (up >= 0 && open[up] && slopes[up] & 2) legal |= 8;
      const blocked = edges ? edges[idx] : 0;
      legal &= ~blocked;
      if ((legal & 5) === 5 && open[down + 1] && slopes[idx + 1] & 2 && slopes[down] & 1) legal |= 16;
      if ((legal & 6) === 6 && open[down - 1] && slopes[idx - 1] & 2 && slopes[down - 1] & 1) legal |= 32;
      if ((legal & 9) === 9 && open[up + 1] && slopes[up + 1] & 2 && slopes[up] & 1) legal |= 64;
      if ((legal & 10) === 10 && open[up - 1] && slopes[up - 1] & 2 && slopes[up - 1] & 1) legal |= 128;
      moves[idx] |= legal & ~blocked;
    }
  }

  private _tracePath(
    startIdx: number,
    endIdx: number,
    smooth: boolean,
    resolvedOpts: ResolvedPathOptions
  ): TileCoord[] {
    if (endIdx === startIdx) return [];
    const reversed: TileCoord[] = [];
    let trace = endIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tx = trace % MAP_SIZE;
      const tz = (trace - tx) / MAP_SIZE;
      reversed.push({ tx, tz });
      trace = this._cameFrom[trace];
    }
    reversed.push({ tx: startIdx % MAP_SIZE, tz: Math.floor(startIdx / MAP_SIZE) });
    reversed.reverse();

    return smooth ? this._smoothTilePath(reversed, resolvedOpts, this._stamp - 1) : reversed;
  }

  /**
   * Returns world-space waypoints [{x, z}, ...] omitting the start tile.
   */
  findPathWorld(wx0: number, wz0: number, wx1: number, wz1: number, options: PathOptions = {}): WorldCoord[] {
    if (options.work) {
      options.work.expanded = 0;
      options.work.partial = false;
      options.work.interrupted = false;
    }
    const start = this.map.worldToTile(wx0, wz0);
    const goal = this.map.worldToTile(wx1, wz1);
    const resolved = resolvePathOptions(options);
    const { teamAlliance, moveCode, teamId } = resolved;
    if (
      moveCode === 0 &&
      options.smooth !== false &&
      this._crossings &&
      (this._crossings.tiles[start.tz * MAP_SIZE + start.tx] | this._crossings.tiles[goal.tz * MAP_SIZE + goal.tx]) &
        NEAR_BRIDGE &&
      this._isTileWalkableFast(start.tx, start.tz, teamAlliance, moveCode, teamId) &&
      this.canMoveWorldFast(wx0, wz0, wx1, wz1, teamAlliance, moveCode, teamId, true)
    ) {
      return [{ x: clamp(wx1, 1, WORLD_SIZE - 1), z: clamp(wz1, 1, WORLD_SIZE - 1) }];
    }
    const tilePath = this.worldRoute(start, goal, options);
    if (tilePath.length === 0) return [];
    const moves = moveCode === 2 ? undefined : this.moverFor(resolved).moves;

    const waypoints: WorldCoord[] = [];
    for (let i = 1; i < tilePath.length - 1; i++) {
      waypoints.push(this.map.tileToWorld(tilePath[i].tx, tilePath[i].tz));
    }

    // A tile-centre line can be clear while a unit starts or ends off to
    // one side of it. Retain a centre waypoint on either end only where the
    // exact world segment would otherwise clip a rail, shore or obstacle.
    const first = tilePath[0];
    const last = tilePath[tilePath.length - 1];
    if (
      options.work &&
      (last.tx !== goal.tx || last.tz !== goal.tz) &&
      this._isTileWalkableFast(goal.tx, goal.tz, teamAlliance, moveCode, teamId, resolved.clearance)
    )
      options.work.partial = true;
    const center = this.map.tileToWorld(last.tx, last.tz);
    const direct =
      last.tx === goal.tx && last.tz === goal.tz && this.isWorldWalkableFast(wx1, wz1, teamAlliance, moveCode, teamId);
    const end = direct ? { x: clamp(wx1, 1, WORLD_SIZE - 1), z: clamp(wz1, 1, WORLD_SIZE - 1) } : center;
    if (moveCode !== 2) {
      const next = waypoints[0] ?? end;
      const origin = this.map.tileToWorld(first.tx, first.tz);
      if (
        (origin.x !== wx0 || origin.z !== wz0) &&
        !this.canMoveWorldFast(wx0, wz0, next.x, next.z, teamAlliance, moveCode, teamId, false, moves)
      )
        waypoints.unshift(origin);
      const prev = waypoints[waypoints.length - 1];
      if (
        (center.x !== end.x || center.z !== end.z) &&
        (prev || (wx0 === origin.x && wz0 === origin.z)) &&
        !this.canMoveWorldFast(
          prev?.x ?? wx0,
          prev?.z ?? wz0,
          end.x,
          end.z,
          teamAlliance,
          moveCode,
          teamId,
          false,
          moves
        )
      ) {
        waypoints.push(center);
      }
    }
    waypoints.push(end);
    return waypoints;
  }

  // Only the world API owns its tile arrays. Units consume and mutate
  // their own waypoints, including the exact destination within a tile.
  private worldRoute(start: TileCoord, goal: TileCoord, options: PathOptions): TileCoord[] {
    const resolved = resolvePathOptions(options);
    if (
      typeof options !== 'object' ||
      options.smooth === false ||
      resolved.moveCode === 2 ||
      options.landmarks ||
      options.work
    ) {
      return this.findPath(start.tx, start.tz, goal.tx, goal.tz, options);
    }
    const mover = this.moverFor(resolved);
    const { movers, routes } = this.currentResults();
    const key =
      (routeTileIndex(start) * (MAP_SIZE * MAP_SIZE) + routeTileIndex(goal)) * (MAX_MOVERS * 4) +
      movers.indexOf(mover) * 4 +
      Number(!!options.shared) * 2 +
      Number(!!options.allowPartial);
    const known = routes.get(key);
    if (known) return known.tiles;
    const bounds = emptyBounds();
    includeTile(bounds, routeTileIndex(start));
    includeTile(bounds, routeTileIndex(goal));
    const tiles = this.findPath(start.tx, start.tz, goal.tx, goal.tz, { ...options, exploredBounds: bounds });
    // Keep failed searches too: a blocked army asks again every few ticks.
    // Bound retained waypoint storage on winding maps.
    if (tiles.length <= MAX_ROUTE_TILES) {
      if (routes.size >= MAX_ROUTES) routes.clear();
      // Detached shores, snapped endpoints and shared fields can depend
      // on cells outside an A* frontier. Shared fields track their own extent.
      const exact =
        tiles.length &&
        tiles[0].tx === start.tx &&
        tiles[0].tz === start.tz &&
        tiles.at(-1)?.tx === goal.tx &&
        tiles.at(-1)?.tz === goal.tz;
      routes.set(key, { tiles, bounds: exact && !options.shared ? bounds : null });
    }
    return tiles;
  }
}

export function accumulateSeparationPush(
  acc: { sx: number; sz: number },
  unitId: number,
  dx: number,
  dz: number,
  distSq: number,
  minDist: number,
  strength: number
): void {
  if (distSq >= minDist * minDist) return;
  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = ((minDist - dist) / minDist) * strength;
    acc.sx += (dx / dist) * push;
    acc.sz += (dz / dist) * push;
  } else {
    // Deterministic fallback nudge if exactly overlapped
    const angle = ((unitId * 1.618) % 1) * Math.PI * 2;
    acc.sx += Math.cos(angle) * strength * 0.5;
    acc.sz += Math.sin(angle) * strength * 0.5;
  }
}

/**
 * Computes smooth local separation steering vector { sx, sz } for `unit` against nearby units.
 */
export function computeSeparation(unit: UnitState, units: UnitState[], strength = 2.6): { sx: number; sz: number } {
  const acc = { sx: 0, sz: 0 };
  const rA = unit.radius || 0.5;
  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (!other || other === unit || other.hp <= 0) continue;
    const dx = unit.x - other.x;
    const dz = unit.z - other.z;
    const distSq = dx * dx + dz * dz;
    const minDist = rA + (other.radius || 0.5) + 0.35;
    accumulateSeparationPush(acc, unit.id, dx, dz, distSq, minDist, strength);
  }
  return acc;
}
