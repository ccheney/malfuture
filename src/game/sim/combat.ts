/**
 * Unit spatial grid, separation steering, unit update loop, engineer actions, combat targeting, and path following.
 */

import { upkeepFactor } from './upkeep.js';
import { groundMoveCode, movementHeight } from './movementHeight.js';
import { operationalSapper, SAPPER_REACH } from './structureRepair.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';
import { columnSpeed } from '../ai/timedAssault.js';
import {
  COLUMN_NEIGHBOR_RADIUS,
  OUTPOST_RADIUS,
  atOutpost,
  bypassOutpost,
  insideYard,
  quietGuard,
  marchingToObjective,
  passageObjective,
  passingRival,
  pursuingWonder,
  rivalResponder,
  reinforcesPassage,
  type Passage,
} from '../ai/countdownPassage.js';
import { popupText } from '../simTextKeys.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, angleDiff, lerpAngle } from '../../engine/math.js';
import { EMP_FIRE_THRESHOLD, RECOIL_DECAY, REPAIR_CONFIG, BUILDINGS, UNITS, VETERANCY } from '../config.js';
import type { CoverField, WeaponDef } from '../types.js';
import type { SimBuildingState, SimTarget, SimUnitState, Simulation } from '../simulation.js';
import { ARMY_SIZE, type ExtendedWaypoint } from './commands.js';
import { HARV_STATE, SALVAGER_STATE } from './harvesters.js';
import { canAttackLayer } from './airCombat.js';
import { getPreyChaseSpeedMult, getSiegeAnchorModifiers } from './factionMechanics.js';
import { isUnitInCombatForSelfRepair } from './repairDrones.js';
import { stepSupportOrder } from './supportOrders.js';
import { canTargetHeavyDrone } from './logisticsTriage.js';
import { acquireRange } from './pursuit.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import {
  BUILDING_LOS_EYE_OFFSET,
  UNIT_LOS_EYE_OFFSET,
  computeObserverSightTiles,
  hasTerrainLineOfSight,
} from '../fogOfWar.js';
import { accumulateSeparationPush } from '../pathfinding.js';
import {
  assignHarvesterCrystalPath,
  ensureUnitSpatialGrid,
  forEachGridCellRange,
  forEachSpatialBuildingInRadius,
  forEachSpatialUnitInRadius,
  indexBuildingCells,
  unitGridTeamMasks,
  unitTeamBit,
} from './simHelpers.js';

function isTargetVisibleInFog(
  teamFog:
    | { isWorldVisible?: (wx: number, wz: number) => boolean; isVisible?: (tx: number, tz: number) => boolean }
    | null
    | undefined,
  target: { x: number; z: number; kind?: string; tx?: number; tz?: number; w?: number; h?: number }
): boolean {
  if (!teamFog) return false;
  if (teamFog.isWorldVisible?.(target.x, target.z)) return true;
  if (
    target.kind === 'building' &&
    typeof target.tx === 'number' &&
    typeof target.tz === 'number' &&
    teamFog.isVisible
  ) {
    const tx0 = target.tx;
    const tz0 = target.tz;
    const tx1 = tx0 + Math.max(1, target.w ?? 1) - 1;
    const tz1 = tz0 + Math.max(1, target.h ?? 1) - 1;
    return (
      teamFog.isVisible(tx0, tz0) ||
      teamFog.isVisible(tx1, tz0) ||
      teamFog.isVisible(tx0, tz1) ||
      teamFog.isVisible(tx1, tz1)
    );
  }
  return false;
}

/**
 * Vision-gated target visibility check (team FoW + unobstructed direct self-sight fallback).
 * Preserves all existing stealth/concealment gates while preventing blind firing into shroud
 * or uphill across blocking cliffs without a spotter.
 */
function canActorSeeTarget(
  sim: Simulation,
  team: number,
  x: number,
  z: number,
  target: {
    x: number;
    z: number;
    kind?: string;
    tx?: number;
    tz?: number;
    w?: number;
    h?: number;
    radius?: number;
    flying?: boolean;
  },
  actor?: SimUnitState | SimBuildingState
): boolean {
  if (sim.teams?.[team]?.isWaveDirector) return true;
  const teamFog = sim.getTeamFog?.(team) ?? sim.teamFogs?.[team] ?? (team === (sim.localTeam ?? 0) ? sim.fog : null);
  if (!sim.fog && !teamFog) return true;
  if (isTargetVisibleInFog(teamFog, target)) return true;
  const ox = actor ? actor.x : x;
  const oz = actor ? actor.z : z;
  const isFlying = Boolean(actor && actor.kind === 'unit' && actor.flying);
  const baseSight = actor
    ? actor.sight || (actor.kind === 'building' ? BUILDINGS[actor.type]?.sight : UNITS[actor.type]?.sight) || 12
    : 12;
  const effSightTiles = computeObserverSightTiles(
    baseSight,
    sim.map,
    ox / TILE_SIZE,
    oz / TILE_SIZE,
    isFlying,
    actor?.sightJamTimer,
    actor?.sightJamMult
  );
  const targetRadius =
    target.kind === 'building' ? Math.max(target.w ?? 1, target.h ?? 1) * TILE_SIZE * 0.5 : target.radius || 0.5;
  const maxSightWorld = effSightTiles * TILE_SIZE + targetRadius;
  const dx = target.x - ox;
  const dz = target.z - oz;
  if (dx * dx + dz * dz > maxSightWorld * maxSightWorld) return false;
  if (isFlying || target.flying || !sim.map?.heights) return true;
  const eyeOffset = actor?.kind === 'building' ? BUILDING_LOS_EYE_OFFSET : UNIT_LOS_EYE_OFFSET;
  return hasTerrainLineOfSight(sim.map, ox, oz, target.x, target.z, { eyeOffset });
}

function ignorePassingColumn(
  sim: Simulation,
  team: number,
  goal: Passage,
  unit: SimUnitState,
  marching: boolean,
  staticDefense: boolean
): boolean {
  const fog = sim.teamFogs[team];
  if (!fog?.isWorldVisible?.(unit.x, unit.z) || isEnemyUnitConcealedToViewer(unit, sim, team))
    return goal.kind === 'wonder' && rivalResponder(sim, team, goal, unit.team);
  if (marching && quietGuard(unit) && (goal.kind !== 'wonder' || unit.state === 'IDLE')) {
    if (pursuingWonder(sim, team, goal) && rivalResponder(sim, team, goal, unit.team)) return true;
    return forEachSpatialBuildingInRadius(
      sim,
      unit.x,
      unit.z,
      OUTPOST_RADIUS,
      (b) =>
        b.hp > 0 &&
        b.team === unit.team &&
        atOutpost(unit, b) &&
        !!fog.isWorldVisible?.(b.x, b.z) &&
        !isEnemySleeperHiddenToViewer(b, sim, team) &&
        bypassOutpost(sim, team, goal, b)
    );
  }
  const passing = passingRival(
    sim,
    team,
    goal,
    unit,
    () =>
      forEachSpatialUnitInRadius(
        sim,
        unit.x,
        unit.z,
        COLUMN_NEIGHBOR_RADIUS,
        sim._unitGridCells,
        (peer) =>
          peer.team === unit.team &&
          peer.hp > 0 &&
          !!fog.isWorldVisible?.(peer.x, peer.z) &&
          !isEnemyUnitConcealedToViewer(peer, sim, team) &&
          reinforcesPassage(goal, unit, peer)
      ),
    !marching
  );
  if (!passing || marching) return passing;
  let nearby = staticDefense || pursuingWonder(sim, team, goal);
  const home = forEachSpatialBuildingInRadius(sim, unit.x, unit.z, OUTPOST_RADIUS, (b) => {
    if (b.hp <= 0 || b.team !== team) return;
    if (atOutpost(unit, b)) nearby = true;
    return insideYard(unit, b);
  });
  return nearby && !home;
}

function forEachCell3x3<T>(
  sim: Simulation,
  wx: number,
  wz: number,
  grid: T[][],
  visitor: (item: T) => boolean | void
): boolean {
  const invCell = 1.0 / sim._unitGridCellSize;
  const dim = sim._unitGridDim;
  const maxC = dim - 1;
  const cx0 = clamp(Math.floor(wx * invCell), 0, maxC);
  const cz0 = clamp(Math.floor(wz * invCell), 0, maxC);
  return forEachGridCellRange(
    dim,
    cx0 > 0 ? cx0 - 1 : 0,
    cx0 < maxC ? cx0 + 1 : maxC,
    cz0 > 0 ? cz0 - 1 : 0,
    cz0 < maxC ? cz0 + 1 : maxC,
    grid,
    visitor
  );
}

function getTargetEngagementRange(
  u: SimUnitState,
  target: SimTarget,
  effWeaponRange: number
): { dist: number; targetRadius: number; effectiveRange: number } {
  const dist = Math.hypot(target.x - u.x, target.z - u.z);
  const targetRadius = target.kind === 'building' ? Math.max(target.w ?? 1, target.h ?? 1) * 0.8 : target.radius || 0.5;
  return { dist, targetRadius, effectiveRange: effWeaponRange + targetRadius };
}

/** A unit this close to its post is home. */
const POST_SLACK = 1.2;
/** A unit that cannot get closer than this to its post, because others took the spot, settles where it is. */
const POST_CROWDED = 4.0;
const POST_STUCK_S = 1.1;
/**
 * Share of the leash that frees a unit which ran to the end of it. It starts a new chase only for a
 * target this near its post, or once it is this far further along its march, so a raider at the end of
 * the leash cannot hold it there.
 */
const LEASH_RESET = 0.5;

/**
 * Keeps a Guard unit from being led away. `guardAnchor` is the post: where the unit stood, or left its
 * attack-move route, when the chase began. It chases only what is within `reach` of the post. When it
 * gives up it goes back, or marches on, and shoots only what comes into weapon range.
 */
function leashTarget(
  sim: Simulation,
  u: SimUnitState,
  found: SimTarget | null,
  reach: number,
  weapon: WeaponDef,
  weaponRange: number
): SimTarget | null {
  const post = u.guardAnchor;
  if (!post) return found;
  const away = Math.hypot(post.x - u.x, post.z - u.z);
  const goal = u.state === 'ATTACK_MOVE' ? u.moveGoal : null;
  if (goal) {
    // A chase alone never takes a unit a full leash from its post, so one that far out has marched there.
    const gained = Math.hypot(goal.x - post.x, goal.z - post.z) - Math.hypot(goal.x - u.x, goal.z - u.z);
    if (away >= reach || gained >= reach * LEASH_RESET) {
      u.guardAnchor = null;
      return found;
    }
  }
  if (found) {
    const { dist, targetRadius, effectiveRange } = getTargetEngagementRange(u, found, weaponRange);
    if (dist <= effectiveRange) return found;
    const leash = post.back === 'leashed' ? (goal ? 0 : reach * LEASH_RESET) : reach;
    const target =
      Math.hypot(found.x - post.x, found.z - post.z) <= leash + targetRadius
        ? found
        : sim._findBestTarget(post.x, post.z, u.team, leash, weapon, u);
    if (target) {
      if (post.back) {
        post.back = undefined;
        u.path = [];
      }
      return target;
    }
    if (post.back !== 'leashed') {
      post.back = 'leashed';
      u.path = [];
    }
  } else if (!post.back && (goal || away > POST_SLACK)) {
    // Drop the path to where the target was.
    post.back = 'lost';
    u.path = [];
  }
  return null;
}

/** Walks an idle Guard unit back after a chase. False once it is home. */
function returnToPost(sim: Simulation, u: SimUnitState, dt: number): boolean {
  const post = u.guardAnchor;
  if (!post?.back) return false;
  const away = Math.hypot(post.x - u.x, post.z - u.z);
  const crowdedOut = away <= POST_CROWDED && (u.stuckTimer || 0) >= POST_STUCK_S;
  if (away <= POST_SLACK || crowdedOut) {
    u.path = [];
    u.stuckTimer = 0;
    if (crowdedOut) u.guardAnchor = null;
    else post.back = undefined;
    return false;
  }
  if (u.path.length === 0 || (sim.tick + u.id) % 20 === 0) {
    if (u.path.length === 0) {
      u.stuckTimer = 0;
      u.lastDistToWaypoint = Infinity;
    }
    u.path = sim._computePathForUnit(u, post.x, post.z);
    // Something was built on the post, or the way back is cut: the nearest ground it can reach will do.
    const end = u.path[u.path.length - 1];
    if (!end) {
      u.guardAnchor = null;
      return false;
    }
    post.x = end.x;
    post.z = end.z;
  }
  sim._followPath(u, dt);
  return true;
}

export const COVER_DEFAULT_DAMAGE_MULT = 0.78;

export interface CoverEligibleUnit {
  type?: string;
  category?: string;
  flying?: boolean;
  isAir?: boolean;
  x?: number;
  z?: number;
  hp?: number;
  garrisonedIn?: number | string | null;
}

export interface CoverSimLike {
  mutators?: { sceneRules?: boolean } | null;
  map?: { coverFields?: ReadonlyArray<CoverField> } | null;
}

/**
 * Returns true only for ground infantry (`category === 'droid'` and not airborne).
 * Vehicles (`category === 'vehicle'`) and aircraft (`flying` / `isAir`) return false.
 */
export function isInfantryUnit(unit: CoverEligibleUnit | null | undefined): boolean {
  if (!unit) return false;
  if (unit.flying || unit.isAir) return false;
  if (unit.category === 'droid') return true;
  if (!unit.category && unit.type && UNITS[unit.type]) {
    const def = UNITS[unit.type];
    return def.category === 'droid' && !def.flying;
  }
  return false;
}

/**
 * Returns the active CoverField containing `unit`, or null if inert (`sceneRules === false`),
 * non-infantry, or outside every cover field perimeter.
 */
export function getUnitCoverField(
  sim: CoverSimLike | null | undefined,
  unit: CoverEligibleUnit | null | undefined
): CoverField | null {
  if (!sim || !unit) return null;
  if (unit.hp !== undefined && unit.hp <= 0) return null;
  if (unit.garrisonedIn) return null;
  if (sim.mutators?.sceneRules === false) return null;
  if (!isInfantryUnit(unit)) return null;
  const fields = sim.map?.coverFields;
  if (!Array.isArray(fields) || fields.length === 0) return null;
  const ux = unit.x;
  const uz = unit.z;
  if (typeof ux !== 'number' || typeof uz !== 'number' || !Number.isFinite(ux) || !Number.isFinite(uz)) {
    return null;
  }
  let best: CoverField | null = null;
  let bestD2 = Infinity;
  for (let i = 0; i < fields.length; i++) {
    const cf = fields[i];
    if (!cf || cf.radius <= 0) continue;
    const dx = ux - cf.x;
    const dz = uz - cf.z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= cf.radius * cf.radius && d2 < bestD2) {
      bestD2 = d2;
      best = cf;
    }
  }
  return best;
}

/** True when `unit` is ground infantry standing inside an active CoverField. */
export function isUnitInCover(
  sim: CoverSimLike | null | undefined,
  unit: CoverEligibleUnit | null | undefined
): boolean {
  return getUnitCoverField(sim, unit) !== null;
}

/** An army farther than this from its target looks for a new way only every `MARCH_TICKS`, one unit at a time. */
const MARCH_DIST = 24 * TILE_SIZE;
const MARCH_TICKS = 100;

/** Damage multiplier behind a friendly fortress wall (applied in `damageUnit`). */
export const WALL_COVER_DAMAGE_MULT = 0.7;

/**
 * Extra multiplier a cover field adds on top of wall cover. Field cover and wall cover do not
 * stack: the stronger of the two applies, so behind a wall (0.7) a 0.78 field adds nothing.
 */
export function coverFieldMultiplierAfterWall(fieldMult: number, behindWall: boolean): number {
  if (!(fieldMult < 1)) return 1;
  if (!behindWall) return fieldMult;
  return Math.min(1, fieldMult / WALL_COVER_DAMAGE_MULT);
}

/**
 * Incoming damage multiplier for `unit` from a cover field (e.g. 0.78 for infantry in a field,
 * 1.0 otherwise). `damageUnit` applies it to every hit except radiation: direct fire, projectiles,
 * splash, support powers and hazards.
 */
export function getCoverDamageMultiplier(
  sim: CoverSimLike | null | undefined,
  unit: CoverEligibleUnit | null | undefined
): number {
  const field = getUnitCoverField(sim, unit);
  if (!field) return 1.0;
  const mult = field.damageMult;
  return Number.isFinite(mult) && mult > 0 && mult <= 1.0 ? mult : COVER_DEFAULT_DAMAGE_MULT;
}

/** An attack-moving unit this close to its goal has arrived. */
const MARCH_ARRIVED = 1.2;

function isShortOf(goal: { x: number; z: number } | null | undefined, at: { x: number; z: number }): boolean {
  return !!goal && Math.hypot(goal.x - at.x, goal.z - at.z) > MARCH_ARRIVED;
}

/**
 * Moves an attack-moving unit along its path. A chase swaps the path to the goal for one to the target,
 * so a unit that is still `fighting` when its path runs out short of the goal has not arrived: it
 * stands and fights.
 */
function stepAttackMovePath(sim: Simulation, u: SimUnitState, dt: number, fighting: boolean): void {
  if (!fighting && u.path.length === 0 && u.moveGoal && isShortOf(u.moveGoal, u)) {
    u.path = sim._computePathForUnit(u, u.moveGoal.x, u.moveGoal.z);
  }
  if (sim._followPath(u, dt) && !(fighting && isShortOf(u.moveGoal, u))) {
    sim._advanceWaypointOrPatrol(u);
  }
}

function attackerFallbackPos(sim: Simulation, team: number): { x: number; z: number } {
  const b = sim?.buildings?.find((x) => x && x.team === team && x.hp > 0);
  return b || { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
}

// Grid membership stays fixed during the sweep. A unit already pushed
// past a cell edge can still overlap a later unit in the adjacent cell.
function movedUnitReach(unit: SimUnitState, nextX: number, nextZ: number): number {
  return (unit.radius || 0.5) + Math.max(Math.abs(nextX - unit.x), Math.abs(nextZ - unit.z));
}

export const combatMethods = {
  _rebuildUnitSpatialGrid(this: Simulation): number {
    const dirty = this._unitGridDirtyCells;
    const allCells = this._unitGridCells;
    let teams = unitGridTeamMasks.get(allCells);
    if (!teams) {
      teams = new Uint8Array(allCells.length);
      unitGridTeamMasks.set(allCells, teams);
    } else {
      teams.fill(0);
    }
    const gCells = this._unitGridGroundCells;
    const aCells = this._unitGridAirCells;
    for (let i = 0; i < dirty.length; i++) {
      const cIdx = dirty[i];
      allCells[cIdx].length = 0;
      gCells[cIdx].length = 0;
      aCells[cIdx].length = 0;
    }
    dirty.length = 0;

    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    const units = this.units;
    let maxRadius = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0) continue;
      u._simIdx = i;
      maxRadius = Math.max(maxRadius, u.radius || 0.5);
      const cx = clamp(Math.floor(u.x * invCell) || 0, 0, maxC);
      const cz = clamp(Math.floor(u.z * invCell) || 0, 0, maxC);
      const cIdx = cz * dim + cx;
      const cell = allCells[cIdx];
      teams[cIdx] |= unitTeamBit(u.team) || 0xff;
      if (cell.length === 0) dirty.push(cIdx);
      cell.push(u);
      if (u.flying) aCells[cIdx].push(u);
      else gCells[cIdx].push(u);
    }
    this._unitGridBuiltTick = this.tick;
    return maxRadius;
  },

  _ensureBuildingSpatialGrid(this: Simulation): void {
    const bLen = this.buildings.length;
    if (this._bldSpatialBuiltVer === this._bldSpatialVer && this._bldSpatialBuiltLen === bLen) {
      return;
    }
    const dirty = this._bldGridDirtyCells;
    const cells = this._bldGridCells;
    for (let i = 0; i < dirty.length; i++) {
      cells[dirty[i]].length = 0;
    }
    dirty.length = 0;
    this._wallBuildings.length = 0;

    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    for (let i = 0; i < bLen; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b._deadHandled) continue;
      b._simIdx = i;
      if (BUILDINGS[b.type]?.isWall) {
        this._wallBuildings.push(b);
      }
      const halfW = (b.w || 2) * TILE_SIZE * 0.5;
      const halfH = (b.h || 2) * TILE_SIZE * 0.5;
      const minCx = clamp(Math.floor((b.x - halfW) * invCell) || 0, 0, maxC);
      const maxCx = clamp(Math.floor((b.x + halfW) * invCell) || 0, 0, maxC);
      const minCz = clamp(Math.floor((b.z - halfH) * invCell) || 0, 0, maxC);
      const maxCz = clamp(Math.floor((b.z + halfH) * invCell) || 0, 0, maxC);
      for (let cz = minCz; cz <= maxCz; cz++) {
        const rowOff = cz * dim;
        for (let cx = minCx; cx <= maxCx; cx++) {
          const cIdx = rowOff + cx;
          const cell = cells[cIdx];
          if (cell.length === 0) dirty.push(cIdx);
          cell.push(b);
        }
      }
    }
    indexBuildingCells(cells);
    this._bldSpatialBuiltVer = this._bldSpatialVer;
    this._bldSpatialBuiltLen = bLen;
  },

  _acquireAoeUnitsBuf(this: Simulation): SimUnitState[] {
    const idx = this._aoeUnitsPoolDepth++;
    let buf = this._aoeUnitsPool[idx];
    if (!buf) {
      buf = [];
      this._aoeUnitsPool[idx] = buf;
    }
    buf.length = 0;
    return buf;
  },

  _releaseAoeUnitsBuf(this: Simulation, buf: SimUnitState[]): void {
    buf.length = 0;
    if (this._aoeUnitsPoolDepth > 0) this._aoeUnitsPoolDepth--;
  },

  _acquireAoeBuildingsBuf(this: Simulation): SimBuildingState[] {
    const idx = this._aoeBuildingsPoolDepth++;
    let buf = this._aoeBuildingsPool[idx];
    if (!buf) {
      buf = [];
      this._aoeBuildingsPool[idx] = buf;
    }
    buf.length = 0;
    return buf;
  },

  _releaseAoeBuildingsBuf(this: Simulation, buf: SimBuildingState[]): void {
    buf.length = 0;
    if (this._aoeBuildingsPoolDepth > 0) this._aoeBuildingsPoolDepth--;
  },

  _querySpatialUnits(
    this: Simulation,
    wx: number,
    wz: number,
    searchR: number,
    includeAir: boolean,
    out: SimUnitState[],
    airOnly = false
  ): SimUnitState[] {
    out.length = 0;
    if (this.units.length === 0) return out;
    ensureUnitSpatialGrid(this);
    const grid = airOnly ? this._unitGridAirCells : includeAir ? this._unitGridCells : this._unitGridGroundCells;
    forEachSpatialUnitInRadius(this, wx, wz, searchR, grid, (u) => {
      if (u && u.hp > 0) out.push(u);
    });
    if (out.length > 1) {
      out.sort((a, b) => (a._simIdx ?? 0) - (b._simIdx ?? 0));
    }
    return out;
  },

  _querySpatialBuildings(
    this: Simulation,
    wx: number,
    wz: number,
    searchR: number,
    out: SimBuildingState[]
  ): SimBuildingState[] {
    out.length = 0;
    if (this.buildings.length === 0) return out;
    forEachSpatialBuildingInRadius(this, wx, wz, searchR, (b) => {
      if (b.hp > 0 && !b._deadHandled) out.push(b);
    });
    if (out.length > 1) {
      out.sort((a, b) => (a._simIdx ?? 0) - (b._simIdx ?? 0));
    }
    return out;
  },

  _computeSeparationFast(
    this: Simulation,
    unit: SimUnitState,
    isFlying: boolean,
    strength = 2.4,
    extraPad = 0,
    neighborReach = Infinity
  ): void {
    const acc = { sx: 0, sz: 0 };
    const rA = unit.radius || 0.5;
    const grid = isFlying ? this._unitGridAirCells : this._unitGridGroundCells;
    // Keep the 3x3 traversal order. Outside the sweep there is no bound
    // on how far units have moved since indexing, so visit every neighbor.
    const x = unit.x;
    const z = unit.z;
    const invCell = 1 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const cx = clamp(Math.floor(x * invCell), 0, dim - 1);
    const cz = clamp(Math.floor(z * invCell), 0, dim - 1);
    const size = this._unitGridCellSize;
    const lookAhead = isFlying ? 0 : 3.5;
    const reach = rA + neighborReach + 0.35 + extraPad + 1e-6 + lookAhead;
    const first = cx > 0 && x - cx * size <= reach ? cx - 1 : cx;
    const last = cx < dim - 1 && (cx + 1) * size - x <= reach ? cx + 1 : cx;
    const startRow = cz > 0 && z - cz * size <= reach ? cz - 1 : cz;
    const endRow = cz < dim - 1 && (cz + 1) * size - z <= reach ? cz + 1 : cz;
    for (let row = startRow; row <= endRow; row++) {
      for (let col = first; col <= last; col++) {
        const cell = grid[row * dim + col];
        for (let i = 0; i < cell.length; i++) {
          const other = cell[i];
          if (other === unit || other.hp <= 0) continue;
          const dx = x - other.x;
          const minDist = rA + (other.radius || 0.5) + 0.35 + extraPad;
          if (Math.abs(dx) >= minDist + lookAhead) continue;
          const dz = z - other.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            accumulateSeparationPush(acc, unit.id, dx, dz, distSq, minDist, strength);
            continue;
          }
          // Project the closest approach over the next half-second. Both
          // movers slide to their right. An idle ally yields a larger share.
          if (isFlying || unit.team !== other.team || Math.abs(dz) >= minDist + lookAhead) continue;
          const vx = (unit.vx || 0) - (other.vx || 0),
            vz = (unit.vz || 0) - (other.vz || 0);
          const closing = -(dx * vx + dz * vz);
          const speedSq = vx * vx + vz * vz;
          if (closing <= 0 || speedSq < 0.04) continue;
          const t = Math.min(0.5, closing / speedSq);
          const px = dx + t * vx,
            pz = dz + t * vz;
          const overlap = minDist * minDist - px * px - pz * pz;
          if (overlap <= 0) continue;
          const side = px * vz - pz * vx;
          const share = unit.state === 'IDLE' ? 1.3 : other.state === 'IDLE' ? 0.35 : 0.72;
          const slide = ((side < -0.01 ? -1 : 1) * share * overlap) / (minDist * minDist * Math.sqrt(speedSq));
          acc.sx += vz * slide;
          acc.sz -= vx * slide;
        }
      }
    }
    this._sepX = acc.sx;
    this._sepZ = acc.sz;
  },

  _updateUnits(this: Simulation, dt: number): void {
    const groundUnits = this._groundUnitsBuf;
    const flyingUnits = this._flyingUnitsBuf;
    groundUnits.length = 0;
    flyingUnits.length = 0;
    const chasers = this._chasersBuf;
    chasers.clear();
    for (const { hp, attackTargetId } of this.units) {
      if (hp > 0 && attackTargetId != null) chasers.set(attackTargetId, (chasers.get(attackTargetId) ?? 0) + 1);
    }
    const recoilDecay = Math.exp(-dt * RECOIL_DECAY);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;

      u.cooldown = Math.max(
        0,
        u.cooldown - dt * upkeepFactor(this.teams[u.team]?.upkeepShortfallSec) * ((u.empTimer || 0) > 0 ? 0.35 : 1.0)
      );
      u.recoil *= recoilDecay;
      if ((u.blindFlashTimer ?? 0) > 0) {
        u.blindFlashTimer = Math.max(0, u.blindFlashTimer! - dt);
      }
      if (u.isBroodling && u.broodlingTimer != null) {
        u.broodlingTimer -= dt;
        if (u.broodlingTimer <= 0) {
          u.hp = 0;
          continue;
        }
      }

      // Faction state-transition audio cues (Ironbloom Siege Anchor, Chitin Cocoon Morph, Rustborn Scrap-Tier upgrade)
      if (this._simInitialized) {
        const curAnchorTarget = Boolean(u.anchorTarget);
        const curAnchored = Boolean(u.anchored);
        if (
          u._prevAnchorTarget !== undefined &&
          (curAnchorTarget !== u._prevAnchorTarget || (curAnchored && !u._prevAnchored))
        ) {
          this._emitAudioEvent({ kind: 'siege_anchor', x: u.x, z: u.z, team: u.team, anchored: curAnchored });
        }
        u._prevAnchorTarget = curAnchorTarget;
        u._prevAnchored = curAnchored;

        const curMorphing = Boolean(u.morphing);
        if (u._prevMorphing !== undefined && curMorphing && !u._prevMorphing) {
          this._emitAudioEvent({ kind: 'cocoon_morph', x: u.x, z: u.z, team: u.team });
        }
        u._prevMorphing = curMorphing;

        const curScrapTier = u.scrapTier ?? 0;
        if (u._prevScrapTier !== undefined && curScrapTier > u._prevScrapTier) {
          this._emitAudioEvent({ kind: 'scrap_bolt', x: u.x, z: u.z, team: u.team, scrapTier: curScrapTier });
        }
        u._prevScrapTier = curScrapTier;
      }

      // Regenerate ONLY destroyed drones in Swarmer magazine
      if (u.droneMax > 0 && u.droneRegenRate > 0) {
        const deployed = u.droneDeployed || 0;
        const reserve = u.droneReserve || 0;
        const missing = Math.max(0, u.droneMax - reserve - deployed);
        if (missing > 0) {
          const maxCap = Math.max(0, u.droneMax - deployed);
          u.droneReserve = Math.min(maxCap, reserve + Math.min(missing, u.droneRegenRate * dt));
        }
      }

      // Harvester self-repair + Elite Veterancy regen
      if (u.hp < (u._prevHp ?? u.hp)) {
        u.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
        u.selfRepairActive = false;
      }
      u.selfRepairCooldown = Math.max(0, (u.selfRepairCooldown || 0) - dt);

      if (u.hp < u.maxHp) {
        const vetRegen = VETERANCY[u.vetRank || 0]?.regen || 0;
        if (u.selfRepair > 0 || vetRegen > 0) {
          const mult =
            (this.relics?.getTeamBonuses?.(u.team)?.vitrixRegenMult ?? 1.0) *
            (this.strategy?.getDoctrineBonuses?.(u.team)?.regenMult ?? 1.0);
          const amount = Math.min(u.maxHp - u.hp, ((u.selfRepair || 0) + vetRegen) * mult * dt);
          u.hp += this._consumeRepairAlloy(u.team, amount, REPAIR_CONFIG.selfAlloyPerHp, dt);
        }
      }

      // Built-in vehicle self-repair micro-drones (slow trickle out of combat, drains Alloy)
      const wantsSelfRepair =
        u.category === 'vehicle' &&
        u.hp < u.maxHp &&
        u.selfRepairCooldown <= 0 &&
        (u.selfRepairDrones ?? 1) > 0 &&
        !isUnitInCombatForSelfRepair(u) &&
        (this.teams[u.team]?.alloy ?? 0) > 0.005;
      if (wantsSelfRepair) {
        this._ensureUnitRepairDronesDeployed(u);
      } else {
        u.selfRepairActive = false;
      }
      u._prevHp = u.hp;

      if (u._pendingGarrisonId != null && this.worldMechanics) {
        if (this.worldMechanics.enterGarrison(u, u._pendingGarrisonId)) {
          u._pendingGarrisonId = undefined;
          continue;
        }
      }
      if (u.type === 'harvester') {
        this._updateHarvester(u, dt);
      } else if (u.type === 'salvager' || u.isSalvager) {
        this._updateSalvager(u, dt);
      } else if (u.isEngineer) {
        this._updateEngineer(u, dt);
      } else {
        this._updateCombatUnit(u, dt);
      }

      if (u.hp > 0 && u.flying) {
        this._applyWindToFlyingUnit(u, dt);
      }

      // Update per-unit snow accumulation & carve ground tracks in snow
      if (u.hp > 0) {
        const snowDepth = this.weather?.snowDepth || 0;
        if (snowDepth > 0.01 && !u.flying) {
          const movedDist = Math.hypot(u.x - (u.prevX ?? u.x), u.z - (u.prevZ ?? u.z));
          if (snowDepth > 0.08 && movedDist > 0.14) this._stampSnowTrack(u);
          const moving = movedDist > 0.04;
          const targetSnow = moving ? snowDepth * 0.34 : snowDepth;
          const accel = moving ? 0.35 : 0.06;
          u.snowCover = lerp(u.snowCover || 0, targetSnow, Math.min(1, dt * accel));
        } else {
          u.snowCover = Math.max(0, (u.snowCover || 0) - dt * (u.flying ? 0.45 : 0.15));
        }
        if (u.flying) flyingUnits.push(u);
        else groundUnits.push(u);
      }
    }

    // Refresh spatial hash with post-movement positions for O(1) separation queries
    let neighborReach = this._rebuildUnitSpatialGrid();

    // Apply gentle separation steering separately for ground and air units
    for (let i = 0; i < groundUnits.length; i++) {
      const u = groundUnits[i];
      if (
        u.state === HARV_STATE.UNLOADING ||
        u.state === HARV_STATE.HARVESTING ||
        u.state === SALVAGER_STATE.GATHER_SCRAP ||
        u.state === SALVAGER_STATE.UNLOAD_SCRAP ||
        u.anchored ||
        u.morphing ||
        (u.morphProgress ?? 0) > 0
      )
        continue;
      const isAnchoring = Boolean((u as { anchorTarget?: boolean }).anchorTarget && !u.anchored);
      this._computeSeparationFast(u, false, isAnchoring ? 6.2 : 2.4, isAnchoring ? 0.95 : 0, neighborReach);
      let sx = this._sepX;
      let sz = this._sepZ;
      if (
        !isAnchoring &&
        (sx !== 0 || sz !== 0) &&
        (u.hasRelicId != null || (u.stuckTimer || 0) >= 0.8) &&
        (u.state === 'MOVING' || u.state === 'ATTACK_MOVE') &&
        u.path &&
        u.path.length > 0
      ) {
        const sepMag = Math.hypot(sx, sz);
        const maxMoveSep = Math.min(2.4, Math.max(0.45, (u.speed || 3.0) * 0.42));
        if (sepMag > maxMoveSep) {
          const scale = maxMoveSep / sepMag;
          sx *= scale;
          sz *= scale;
        }
      }
      if (sx !== 0 || sz !== 0) {
        const nextX = clamp(u.x + sx * dt, 1.0, WORLD_SIZE - 1.0);
        const nextZ = clamp(u.z + sz * dt, 1.0, WORLD_SIZE - 1.0);
        const moveCode = groundMoveCode(u);
        if (this.pathfinder.canMoveWorldFast(u.x, u.z, nextX, nextZ, this._getAlliance(u.team), moveCode, u.team)) {
          neighborReach = Math.max(neighborReach, movedUnitReach(u, nextX, nextZ));
          u.x = nextX;
          u.z = nextZ;
          u.y = movementHeight(this, u, u.x, u.z);
        }
      }
    }

    for (let i = 0; i < flyingUnits.length; i++) {
      const u = flyingUnits[i];
      this._computeSeparationFast(u, true, 2.4, 0, neighborReach);
      const sx = this._sepX;
      const sz = this._sepZ;
      if (sx !== 0 || sz !== 0) {
        const nextX = clamp(u.x + sx * dt, 1.0, WORLD_SIZE - 1.0);
        const nextZ = clamp(u.z + sz * dt, 1.0, WORLD_SIZE - 1.0);
        neighborReach = Math.max(neighborReach, movedUnitReach(u, nextX, nextZ));
        u.x = nextX;
        u.z = nextZ;
        u.y = this.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
      }
    }
  },

  _advanceWaypointOrPatrol(this: Simulation, u: SimUnitState): boolean {
    // The post of a finished order is wherever the unit comes to rest.
    u.guardAnchor = null;
    while (u.waypoints && u.waypoints.length > 0) {
      const nextWp = u.waypoints.shift() as ExtendedWaypoint;
      const kind = nextWp.kind || 'move';

      if (kind === 'attack') {
        const target = nextWp.targetId != null ? this.findEntityById(nextWp.targetId) : null;
        if (!target || target.hp <= 0 || !canTargetHeavyDrone(this, u.team, target)) {
          continue;
        }
        if (u.isEngineer && target.kind === 'building') {
          u.engineerTargetId = target.id as number;
          u.attackTargetId = null;
          u.attackPropId = null;
          u.attackMove = false;
          u.moveGoal = { x: target.x, z: target.z };
          u.path = this._computePathForUnit(u, target.x, target.z);
          u.state = 'ENGINEER_ACTION';
          u.stuckTimer = 0;
          return true;
        }
        if (target.kind === 'building' && this.isAllyTeam(u.team, target.team)) continue;
        if (!u.weapon || !canAttackLayer(u.weapon, target.flying)) {
          continue;
        }
        u.engineerTargetId = null;
        u.attackPropId = null;
        u.attackTargetId = target.id;
        u.attackMove = false;
        u.moveGoal = { x: target.x, z: target.z };
        u.path = this._computePathForUnit(u, target.x, target.z);
        u.state = 'ATTACKING';
        u.stuckTimer = 0;
        return true;
      }

      if (kind === 'harvest' && u.type === 'harvester') {
        const tx = nextWp.tx;
        const tz = nextWp.tz;
        if (typeof tx === 'number' && typeof tz === 'number' && this._isHarvestableCrystalTile(tx, tz)) {
          assignHarvesterCrystalPath(this, u, tx, tz, true);
          u.state = HARV_STATE.MOVE_TO_CRYSTAL;
          u.stuckTimer = 0;
          return true;
        }
        if (typeof tx === 'number' && typeof tz === 'number') {
          const w = this.map.tileToWorld(tx, tz);
          u.moveGoal = { x: w.x, z: w.z };
          u.path = this._computePathForUnit(u, w.x, w.z);
          u.state = HARV_STATE.SEEK_CRYSTAL;
          u.stuckTimer = 0;
          return true;
        }
        continue;
      }

      if (kind === 'salvage' && (u.type === 'salvager' || u.isSalvager)) {
        const fieldId = nextWp.scrapFieldId;
        const candField = fieldId != null ? this.scrapFieldById.get(fieldId) : undefined;
        const field = candField && candField.amount > 0 ? candField : null;
        if (field) {
          u.targetScrapId = field.id;
          u.moveGoal = { x: field.x, z: field.z };
          u.path = this._computePathForUnit(u, field.x, field.z);
          u.state = SALVAGER_STATE.MOVE_TO_SCRAP;
          u.stuckTimer = 0;
          return true;
        }
        u.targetScrapId = null;
        u.state = SALVAGER_STATE.SEEK_SCRAP;
        u.stuckTimer = 0;
        return true;
      }

      if (kind === 'returnCargo') {
        if (u.type === 'salvager' || u.isSalvager) {
          const bCand = nextWp.refineryId != null ? this.buildingById.get(nextWp.refineryId) : undefined;
          const drop =
            bCand && bCand.hp > 0 && bCand.team === u.team && (bCand.type === 'extractor' || bCand.type === 'yard')
              ? bCand
              : null;
          u.targetSmelterId = drop ? drop.id : null;
          u.state = SALVAGER_STATE.RETURN_SMELTER;
          u.path = [];
          u.stuckTimer = 0;
          return true;
        }
        if (u.type === 'harvester') {
          const bCand = nextWp.refineryId != null ? this.buildingById.get(nextWp.refineryId) : undefined;
          const ref = bCand && bCand.hp > 0 && bCand.team === u.team && bCand.type === 'refinery' ? bCand : null;
          u.targetRefineryId = ref ? ref.id : null;
          u.state = HARV_STATE.RETURN_REFINERY;
          u.path = [];
          u.stuckTimer = 0;
          return true;
        }
        continue;
      }

      u.moveGoal = { x: nextWp.x, z: nextWp.z };
      u.attackMove = !!nextWp.attackMove;
      u.supportOrder = nextWp.supportOrder;
      u.path = u.supportOrder ? [] : this._computePathForUnit(u, nextWp.x, nextWp.z);
      if (u.supportOrder) u.moveGoal = null;
      u.state = nextWp.attackMove ? 'ATTACK_MOVE' : 'MOVING';
      u.stuckTimer = 0;
      return true;
    }

    if (u.patrolPoints && u.patrolPoints.length >= 2) {
      u.patrolIndex = (u.patrolIndex + 1) % u.patrolPoints.length;
      const goal = u.patrolPoints[u.patrolIndex];
      u.moveGoal = { x: goal.x, z: goal.z };
      u.attackMove = true;
      u.path = this._computePathForUnit(u, goal.x, goal.z);
      u.state = 'ATTACK_MOVE';
      u.stuckTimer = 0;
      return true;
    }

    u.state = 'IDLE';
    return false;
  },

  _updateEngineer(this: Simulation, u: SimUnitState, dt: number): void {
    if (u.state === 'ENGINEER_ACTION') {
      const candB = u.engineerTargetId != null ? this.buildingById.get(u.engineerTargetId) : undefined;
      const target = candB && candB.hp > 0 ? candB : null;
      if (!target) {
        u.engineerTargetId = null;
        u.path = [];
        this._advanceWaypointOrPatrol(u);
        return;
      }

      if (getBuildingEdgeDist(u.x, u.z, target) > SAPPER_REACH) {
        if (u.path.length === 0 || (this.tick + u.id) % 15 === 0) {
          u.path = this._computePathForUnit(u, target.x, target.z);
        }
        this._followPath(u, dt);
        return;
      }

      // Within range 2.4 of target building edge
      u.path = [];
      u.vx = 0;
      u.vz = 0;
      const faceYaw = Math.atan2(target.x - u.x, target.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;

      if (this.isAllyTeam(u.team, target.team)) {
        // The Sapper's owner pays only for missing HP. Keep the order
        // while waiting on Alloy, with no welding effects during a stall.
        if (target.hp < target.maxHp && (target.buildProgress ?? 1) >= 1) {
          if (!operationalSapper(u)) return;
          const wonder = target.type === 'wonder';
          const rate = wonder ? REPAIR_CONFIG.wonderSapperRate : REPAIR_CONFIG.sapperRate;
          const cost = wonder ? REPAIR_CONFIG.wonderAlloyPerHp : REPAIR_CONFIG.sapperAlloyPerHp;
          const restored = this._consumeRepairAlloy(u.team, Math.min(target.maxHp - target.hp, rate * dt), cost, dt);
          if (restored <= 0) return;
          target.hp = Math.min(target.maxHp, target.hp + restored);
          u.sparkTimer = Math.max(0, (u.sparkTimer || 0) - dt);
          if (u.sparkTimer <= 0) {
            u.sparkTimer = 0.35;
            this.pushEffect({
              type: 'repair_spark',
              x: target.x,
              y: target.y + 1.0,
              z: target.z,
              bx: u.x,
              bz: u.z,
              life: 0.3,
              maxLife: 0.3,
            });
          }
        } else {
          u.engineerTargetId = null;
          u.path = [];
          this._advanceWaypointOrPatrol(u);
        }
      } else {
        const stolenRelics = this.relics?.infiltrateSocket?.(u, target);
        if (stolenRelics && stolenRelics.length > 0) {
          u.engineerTargetId = null;
          u.path = [];
          this._advanceWaypointOrPatrol(u);
          return;
        }
        // Enemy building: CAPTURE!
        const prevTeam = target.team;
        target.team = u.team;
        target.allianceTeam = this._getAlliance(u.team);
        target.repairing = false;
        target.poweredOff = false;
        target.lowPower = false;
        target.cooldown = 0;
        u.engineerTargetId = null;

        for (let di = 0; di < this.repairDrones.length; di++) {
          const dr = this.repairDrones[di];
          if (dr && dr.depotId === target.id) {
            dr.team = u.team;
            dr.targetId = null;
            dr.phase = 'returning';
            dr.beamActive = false;
          }
        }

        this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
        this._influenceVersion = (this._influenceVersion || 0) + 1;
        this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
        this._updateWallConnections();
        if (this.tacticalGauntlet?.active) {
          this.tacticalGauntlet.onPowerGridChanged?.();
        }
        this.recalculateEconomy();
        if (prevTeam === this.localTeam || u.team === this.localTeam) {
          this._rebuildInfluenceField();
        }

        // Consume Sapper Droid without combat-death penalty
        u.hp = 0;
        u._deadHandled = true;

        this.pushEffect({
          type: 'repair_spark',
          x: target.x,
          y: target.y + 1.4,
          z: target.z,
          bx: u.x,
          bz: u.z,
          life: 0.6,
          maxLife: 0.6,
        });
        this.popups.push({
          ...popupText('popup.captured'),
          x: target.x,
          y: target.y + 3.2,
          z: target.z,
          team: u.team,
          color: '#3ef7ff',
          life: 1.8,
          maxLife: 1.8,
        });
        this.pushAlert('capture', 'STRUCTURE CAPTURED!', target.x, target.z, u.team, {
          key: 'alert.structureCaptured',
        });
        this._emitAudioEvent({ kind: 'capture', x: target.x, z: target.z, team: u.team });
        const lt = this.localTeam ?? 0;
        if (lt < 0 || this.isAllyTeam(lt, u.team) || this.isAllyTeam(lt, prevTeam)) {
          this._updateFog();
        }
      }
      return;
    }

    if (u.state === 'MOVING' || u.state === 'ATTACK_MOVE') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        this._advanceWaypointOrPatrol(u);
      }
      return;
    }

    u.vx = 0;
    u.vz = 0;
    u.roll *= Math.exp(-dt * 8);
  },

  _updateCombatUnit(this: Simulation, u: SimUnitState, dt: number): void {
    if (u.supportOrder && u.state === 'ATTACK_MOVE') {
      stepSupportOrder(this, u, dt);
      return;
    }
    // Chitin Cocoon Morph immobilizes unit while transforming into its apex form.
    if (u.morphing || (u.morphProgress ?? 0) > 0) {
      u.vx = 0;
      u.vz = 0;
      u.path = [];
      u.roll *= Math.exp(-dt * 8);
      return;
    }

    const weapon = u.weapon;
    const stance = u.stance || 'aggressive';
    const isAnchored = u.type === 'siege' && getSiegeAnchorModifiers(u).speedMult <= 0;
    const canFireOnMove = Boolean(weapon?.fireOnMove);

    // 0. Explicit force-fire order against a destructible city building/prop
    if (u.state === 'ATTACK_PROP' && weapon) {
      const prop = u.attackPropId != null ? this._propById.get(u.attackPropId) : null;
      if (!prop || prop.state !== 'intact' || weapon.airOnly) {
        u.attackPropId = null;
        u.path = [];
        this._advanceWaypointOrPatrol(u);
        return;
      }
      const dist = Math.hypot(prop.x - u.x, prop.z - u.z);
      const propRad = prop.radius || 1.2;
      const minRange = weapon.minRange ?? 0;
      const effRange = this._getEffectiveRange(u.team, weapon, u) + propRad;
      const targetYaw = Math.atan2(prop.x - u.x, prop.z - u.z);

      if (dist > effRange) {
        if (isAnchored) {
          u.path = [];
          u.vx = 0;
          u.vz = 0;
          u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.0 * dt, 0, 1));
          return;
        }
        if (u.path.length === 0 || (this.tick + u.id) % 10 === 0) {
          u.path = this._computePathForUnit(u, prop.x, prop.z);
        }
        this._followPath(u, dt);
        u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.0 * dt, 0, 1));
      } else if (minRange > 0 && dist < minRange) {
        u.path = [];
        u.vx = 0;
        u.vz = 0;
        u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.2 * dt, 0, 1));
      } else {
        u.path = [];
        u.vx = 0;
        u.vz = 0;
        u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.2 * dt, 0, 1));
        u.yaw = lerpAngle(u.yaw, targetYaw, clamp(u.turnRate * dt, 0, 1));
        if (
          (u.empTimer || 0) <= EMP_FIRE_THRESHOLD &&
          u.cooldown <= 0 &&
          Math.abs(angleDiff(u.turretYaw, targetYaw)) < 0.45
        ) {
          const propTarget: SimTarget = {
            id: null as unknown as number,
            kind: 'prop',
            propId: prop.propId,
            x: prop.x,
            y: prop.y + 0.8,
            z: prop.z,
            hp: prop.hp,
            radius: propRad,
            flying: false,
            _propRef: prop,
          };
          this._fireWeapon(u, weapon, propTarget);
        }
      }
      return;
    }

    // 1. Validate explicit attack target
    let target = u.attackTargetId ? this.findEntityById(u.attackTargetId) : null;
    const targetConcealed =
      target &&
      typeof target.team === 'number' &&
      this.isEnemyTeam(u.team, target.team) &&
      (target.kind === 'unit'
        ? isEnemyUnitConcealedToViewer(target, this, u.team, false)
        : target.kind === 'building'
          ? isEnemySleeperHiddenToViewer(target, this, u.team, false)
          : false);
    // A Sapper may have captured the building while the column was moving.
    // Its ID is unchanged and the structure can still have full health.
    if (
      target &&
      (target.hp <= 0 ||
        !weapon ||
        !canAttackLayer(weapon, target.flying) ||
        !canTargetHeavyDrone(this, u.team, target) ||
        targetConcealed ||
        (target.kind === 'building' && this.isAllyTeam(u.team, target.team)))
    ) {
      u.attackTargetId = null;
      target = null;
    }

    // 2. Auto-acquire enemy when IDLE or ATTACK_MOVE based on stance
    const effWeaponRange = weapon ? this._getEffectiveRange(u.team, weapon, u) : 0;
    const isRetreatingRig = u.type === 'towrig' && Boolean(this.strategy?.towAuto?.isRetreating?.(u.id));
    if (!target && weapon && !isRetreatingRig && (u.state === 'IDLE' || u.state === 'ATTACK_MOVE')) {
      const scanRange = acquireRange(this, u, effWeaponRange);
      target = this._findBestTarget(u.x, u.z, u.team, scanRange, weapon, u);
      if (stance === 'guard') target = leashTarget(this, u, target, scanRange, weapon, effWeaponRange);
    }

    // 3. Pure MOVING (ignores chasing, fires opportunistically within range)
    if (u.state === 'MOVING') {
      u._engagedTargetId = null;
      const arrived = this._followPath(u, dt);
      if (arrived) {
        this._advanceWaypointOrPatrol(u);
      }
      if (weapon) {
        const opp = this._findBestTarget(u.x, u.z, u.team, effWeaponRange, weapon, u);
        if (opp) {
          u._engagedTargetId = opp.id;
          this._aimAndFire(u, opp, dt);
        } else u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
    }

    // 4. Hold stance and anchored units never leave their position
    const minWeaponRange = weapon?.minRange ?? 0;
    if (target && weapon && (isAnchored || stance === 'hold')) {
      const { dist, effectiveRange } = getTargetEngagementRange(u, target, effWeaponRange);

      if (dist > effectiveRange || (minWeaponRange > 0 && dist < minWeaponRange)) {
        // 'hold' and anchored artillery never chase out of weapon range and switch off blind-spot targets
        if (stance === 'hold') u.attackTargetId = null;
        target =
          minWeaponRange > 0 && dist < minWeaponRange
            ? this._findBestTarget(u.x, u.z, u.team, effWeaponRange, weapon, u)
            : null;
      }
    }

    // 5. Engage or chase acquired target
    if (target && weapon) {
      u._engagedTargetId = typeof target.id === 'number' ? target.id : null;
      let { dist, effectiveRange } = getTargetEngagementRange(u, target, effWeaponRange);

      if (minWeaponRange > 0 && dist < minWeaponRange) {
        // Enemy is inside minimum range blind spot: prefer another valid target outside minRange, or back up if able.
        const alt = this._findBestTarget(u.x, u.z, u.team, effWeaponRange, weapon, u);
        if (alt && (u.attackTargetId == null || stance === 'hold' || isAnchored)) {
          target = alt;
          u._engagedTargetId = typeof target.id === 'number' ? target.id : null;
          ({ dist, effectiveRange } = getTargetEngagementRange(u, target, effWeaponRange));
        } else if (isAnchored || stance === 'hold') {
          u.path = [];
          u.vx = 0;
          u.vz = 0;
          this._aimAndFire(u, target, dt, false);
          return;
        } else {
          // Back away to clear minimum range blind spot
          const awayDx = u.x - target.x;
          const awayDz = u.z - target.z;
          const awayLen = Math.hypot(awayDx, awayDz);
          const ax = awayLen > 0.01 ? awayDx / awayLen : -Math.sin(u.yaw);
          const az = awayLen > 0.01 ? awayDz / awayLen : -Math.cos(u.yaw);
          const desiredDist = minWeaponRange + 2.5;
          const alliance = this._getAlliance(u.team);
          const moveCode = u.flying ? 2 : u.maglev || u.movementClass === 'hover' || u.canCrossWater ? 1 : 0;
          if (u.path.length === 0 || (this.tick + u.id) % 10 === 0) {
            const angles = [0, 0.7, -0.7, 1.35, -1.35];
            let retreatPath: Array<{ x: number; z: number }> = [];
            for (let ai = 0; ai < angles.length; ai++) {
              const ca = Math.cos(angles[ai]);
              const sa = Math.sin(angles[ai]);
              const dirX = ax * ca - az * sa;
              const dirZ = ax * sa + az * ca;
              const rx = clamp(target.x + dirX * desiredDist, 2.0, WORLD_SIZE - 2.0);
              const rz = clamp(target.z + dirZ * desiredDist, 2.0, WORLD_SIZE - 2.0);
              if (u.flying || this.pathfinder.isWorldWalkableFast(rx, rz, alliance, moveCode, u.team)) {
                retreatPath = this._computePathForUnit(u, rx, rz);
                break;
              }
            }
            u.path = retreatPath;
          }
          if (u.path.length > 0) {
            this._followPath(u, dt);
            this._aimAndFire(u, target, dt, false);
            return;
          }
          // Blocked from backing up: fire at an alternative valid target if one exists
          if (alt) {
            target = alt;
            u._engagedTargetId = typeof target.id === 'number' ? target.id : null;
            ({ dist, effectiveRange } = getTargetEngagementRange(u, target, effWeaponRange));
          } else {
            u.vx = 0;
            u.vz = 0;
            this._aimAndFire(u, target, dt, false);
            return;
          }
        }
      }

      const hasVision = canActorSeeTarget(this, u.team, u.x, u.z, target, u);
      if (dist > effectiveRange || !hasVision) {
        if (isAnchored || (stance === 'hold' && !hasVision)) {
          u.path = [];
          u.vx = 0;
          u.vz = 0;
          this._aimAndFire(u, target, dt, false);
          return;
        }
        if (stance === 'guard' && !u.guardAnchor && u.state !== 'ATTACKING') {
          u.guardAnchor = { x: u.x, z: u.z };
        }
        const army = u.attackTargetId === target.id && (this._chasersBuf.get(target.id) ?? 0) >= ARMY_SIZE;
        // On a long march each unit keeps the way it has, unless it is stuck. Putting a whole army back on
        // the one best line every half second makes it arrive weaker.
        const marching = army && dist > MARCH_DIST && u.path.length > 0;
        const settled = marching && (u.stuckTimer || 0) < 0.5;
        if (u.path.length === 0 || (settled ? (this.tick + u.id) % MARCH_TICKS === 0 : (this.tick + u.id) % 10 === 0)) {
          u.path = this._computePathForUnit(u, target.x, target.z, army && !marching);
        }
        this._followPath(u, dt);
        this._aimAndFire(u, target, dt, false);
      } else {
        if (u.state === 'ATTACK_MOVE' && canFireOnMove && !isAnchored) {
          stepAttackMovePath(this, u, dt, true);
        } else if (u.state === 'ATTACKING') {
          u.path = [];
        }
        this._aimAndFire(u, target, dt, true);
      }
      return;
    }

    const foughtLastTick = u._engagedTargetId != null;
    u._engagedTargetId = null;
    // 6. Resume ATTACK_MOVE / patrol / waypoints if target cleared
    if (u.state === 'ATTACK_MOVE') {
      const pathEnd = u.path[u.path.length - 1];
      // Drop the path to where the target was.
      if (foughtLastTick && pathEnd && isShortOf(u.moveGoal, pathEnd)) u.path = [];
      stepAttackMovePath(this, u, dt, false);
      if (weapon) {
        u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
    }

    if (u.state === 'ATTACKING') {
      if (this._advanceWaypointOrPatrol(u)) {
        return;
      }
    }

    // 7. Guard stance returns to its post after a chase
    if (stance === 'guard' && returnToPost(this, u, dt)) return;

    // IDLE
    u.vx = 0;
    u.vz = 0;
    u.roll *= Math.exp(-dt * 8);
    if (weapon) {
      u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
    }
  },

  _aimAndFire(this: Simulation, u: SimUnitState, target: SimTarget, dt: number, canFire = true): void {
    if (!u.weapon || !target || target.hp <= 0) return;
    const targetYaw = Math.atan2(target.x - u.x, target.z - u.z);
    const slewRate = u.weapon.projectile === 'shell' ? u.turnRate * 1.8 : u.turnRate * 2.2;
    u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(slewRate * dt, 0, 1));
    if (u.state !== 'MOVING' && u.state !== 'ATTACK_MOVE') {
      u.yaw = lerpAngle(u.yaw, targetYaw, clamp(u.turnRate * dt, 0, 1));
    }

    if (!canFire || (u.empTimer || 0) > EMP_FIRE_THRESHOLD) return;
    const dist = Math.hypot(target.x - u.x, target.z - u.z);
    const minRange = u.weapon.minRange ?? 0;
    const targetRadius =
      target.kind === 'building' ? Math.max(target.w ?? 1, target.h ?? 1) * 0.8 : target.radius || 0.5;
    const effRange = this._getEffectiveRange(u.team, u.weapon, u);
    if (
      dist >= minRange &&
      dist <= effRange + targetRadius &&
      u.cooldown <= 0 &&
      Math.abs(angleDiff(u.turretYaw, targetYaw)) < 0.4 &&
      (target.kind === 'prop' || canActorSeeTarget(this, u.team, u.x, u.z, target, u))
    ) {
      this._fireWeapon(u, u.weapon, target);
    }
  },

  _followPath(this: Simulation, u: SimUnitState, dt: number): boolean {
    if ((u.type === 'siege' && getSiegeAnchorModifiers(u).speedMult <= 0) || u.morphing || (u.morphProgress ?? 0) > 0) {
      u.vx = 0;
      u.vz = 0;
      u.roll *= Math.exp(-dt * 8);
      return false;
    }
    if (!u.path || u.path.length === 0) {
      if (this.pathRequests?.pending.has(u.id)) return false;
      u.vx = 0;
      u.vz = 0;
      u.roll *= Math.exp(-dt * 8);
      return true;
    }

    const wp = u.path[0];
    const dx = wp.x - u.x;
    const dz = wp.z - u.z;
    const dist = Math.hypot(dx, dz);

    const alliance = this._getAlliance(u.team);
    const moveCode = u.flying ? 2 : groundMoveCode(u);
    const arriveDist = u.flying ? 0.65 : u.hasRelicId != null && u.path.length > 1 ? 0.72 : 0.45;
    const near = dist < arriveDist || (!u.flying && u.path.length > 1 && dist < 1.65 && (u.stuckTimer || 0) >= 0.75);
    // A short cut around the corner may put a vehicle across a rail or
    // into deep water. Finish the turn before consuming that waypoint.
    const next = u.path[1];
    if (
      near &&
      (!next ||
        u.flying ||
        dist < 1e-6 ||
        this.pathfinder.canMoveWorldFast(u.x, u.z, next.x, next.z, alliance, moveCode, u.team))
    ) {
      u.path.shift();
      u.stuckTimer = 0;
      u.lastDistToWaypoint = Infinity;
      if (u.path.length === 0) {
        u._lastArrivedTick = this.tick;
        u.pathBlocked = false;
        u.pathBlockedReason = undefined;
      }
      return u.path.length === 0;
    }

    if (dist >= u.lastDistToWaypoint - 0.02) {
      u.stuckTimer += dt;
    } else {
      u.stuckTimer = Math.max(0, u.stuckTimer - dt);
    }
    u.lastDistToWaypoint = dist;

    const desiredYaw = Math.atan2(dx, dz);
    const prevYaw = u.yaw;
    u.yaw = lerpAngle(u.yaw, desiredYaw, clamp(u.turnRate * dt, 0, 1));
    const angVel = angleDiff(prevYaw, u.yaw) / dt;
    u.roll = clamp(angVel * 0.15, -0.18, 0.18);

    const empSpeedMult = (u.empTimer || 0) > 0 ? 0.35 : 1.0;
    let craterSpeedMult = 1.0;
    if (!u.flying && this.map.craterDepth) {
      const cTile = this.map.worldToTile(u.x, u.z);
      const craterVal = this.map.craterDepth[cTile.tz * MAP_SIZE + cTile.tx] || 0;
      if (craterVal > 0.12) {
        craterSpeedMult = clamp(1.0 - craterVal * 0.45, 0.52, 1.0);
      }
    }
    const disasterSpeedMult = this.disasters?.getUnitSpeedMult?.(u) ?? 1.0;
    const terrainSpeedMult = this.hazards?.getTerrainSpeedMult?.(u) ?? 1.0;
    const docBonus = this.strategy?.getDoctrineBonuses?.(u.team);
    const docSpeedMult = docBonus?.speedMult ?? 1.0;
    const dirSpeedMult = this.strategy?.getDirectiveBonuses?.(u.team)?.speedMult ?? 1.0;
    const harpoonSpeedMult =
      this.strategy?.getHarpoonSpeedMult?.(u) ?? ((u.harpoonedTimer ?? 0) > 0 ? (u.harpoonSlowMult ?? 0.4) : 1.0);
    const preySpeedMult = getPreyChaseSpeedMult(u);
    const slagSlowMult = (u.slagSlowTimer ?? 0) > 0 ? (u.slagSlowMult ?? 0.75) : 1.0;
    const magneticSlowMult = (u.magneticSlowTimer ?? 0) > 0 ? (u.magneticSlowMult ?? 0.5) : 1.0;
    const scrapTier = u.scrapTier ?? 0;
    const scrapSpeedMult = scrapTier >= 2 ? (docBonus?.nitroCharge ? 1.25 : 1.1) : scrapTier >= 1 ? 1.05 : 1.0;
    const stepDist = Math.min(
      dist,
      columnSpeed(this, u) *
        upkeepFactor(this.teams[u.team]?.upkeepShortfallSec) *
        (this.legends?.mobility(u) ?? 1) *
        empSpeedMult *
        craterSpeedMult *
        disasterSpeedMult *
        terrainSpeedMult *
        docSpeedMult *
        dirSpeedMult *
        harpoonSpeedMult *
        preySpeedMult *
        slagSlowMult *
        magneticSlowMult *
        scrapSpeedMult *
        dt
    );
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const nx = clamp(u.x + dirX * stepDist, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + dirZ * stepDist, 1.0, WORLD_SIZE - 1.0);

    if (u.flying || this.pathfinder.canMoveWorldFast(u.x, u.z, nx, nz, alliance, moveCode, u.team)) {
      u.vx = (nx - u.x) / dt;
      u.vz = (nz - u.z) / dt;
      u.x = nx;
      u.z = nz;
      u.y = movementHeight(this, u, u.x, u.z);
    } else if (nx !== u.x && this.pathfinder.canMoveWorldFast(u.x, u.z, nx, u.z, alliance, moveCode, u.team)) {
      u.x = nx;
      u.y = movementHeight(this, u, u.x, u.z);
    } else if (nz !== u.z && this.pathfinder.canMoveWorldFast(u.x, u.z, u.x, nz, alliance, moveCode, u.team)) {
      u.z = nz;
      u.y = movementHeight(this, u, u.x, u.z);
    } else if (!this.pathfinder.isWorldWalkableFast(u.x, u.z, alliance, moveCode, u.team)) {
      // Unit is currently trapped on an unwalkable tile (e.g. inside a structure footprint): guide straight out to nearest walkable ground
      const curTile = this.map.worldToTile(u.x, u.z);
      const goalTile = this.map.worldToTile(wp.x, wp.z);
      const movementClass = moveCode === 1 ? 'hover' : 'ground';
      const escapeTile = this.pathfinder.findNearestWalkable(curTile.tx, curTile.tz, 6, goalTile.tx, goalTile.tz, {
        teamAlliance: alliance,
        teamId: u.team,
        movementClass,
      });
      if (escapeTile) {
        const ew = this.map.tileToWorld(escapeTile.tx, escapeTile.tz);
        const edx = ew.x - u.x;
        const edz = ew.z - u.z;
        const ed = Math.hypot(edx, edz);
        const escStep = Math.max(stepDist, 2.5 * dt);
        if (ed <= escStep) {
          u.x = ew.x;
          u.z = ew.z;
        } else {
          u.x = clamp(u.x + (edx / ed) * escStep, 1.0, WORLD_SIZE - 1.0);
          u.z = clamp(u.z + (edz / ed) * escStep, 1.0, WORLD_SIZE - 1.0);
        }
        u.y = movementHeight(this, u, u.x, u.z);
        u.stuckTimer = 0;
      } else {
        u.stuckTimer += dt * 2;
      }
    } else {
      u.stuckTimer += dt * 2;
    }

    if (!u.flying && (u.stuckTimer || 0) >= 1.1 && (u.state === 'MOVING' || u.state === 'ATTACK_MOVE') && u.moveGoal) {
      const goalDist = Math.hypot(u.moveGoal.x - u.x, u.moveGoal.z - u.z);
      u.stuckTimer = 0;
      u.lastDistToWaypoint = Infinity;
      if (goalDist < 1.85) {
        u.path = [];
        u._lastArrivedTick = this.tick;
        return true;
      }
      u.path = this._computePathForUnit(u, u.moveGoal.x, u.moveGoal.z);
    }

    u.walkPhase += stepDist * 2.2;
    return false;
  },

  // Occupied ruins use their own targeting loop, but follow the same
  // rule as a tower owned by that commander.
  _passingGarrison(this: Simulation, team: number, unit: SimUnitState): boolean {
    const goal = passageObjective(this, team);
    return !!goal && ignorePassingColumn(this, team, goal, unit, false, true);
  },

  _findBestTarget(
    this: Simulation,
    x: number,
    z: number,
    team: number,
    maxRange: number,
    weapon: WeaponDef | null = null,
    actor?: SimUnitState | SimBuildingState
  ): SimTarget | null {
    const passage = actor ? passageObjective(this, team) : null;
    const marching = !!passage && actor?.kind === 'unit' && marchingToObjective(actor, passage);
    const focused = !!passage && (marching || pursuingWonder(this, team, passage));
    const canHitAir = Boolean(weapon?.canHitAir);
    const airOnly = Boolean(weapon?.airOnly);
    const minRange = weapon?.minRange ?? 0;
    const minRange2 = minRange * minRange;
    let best: SimTarget | null = null;
    let bestScore = Infinity;

    // Use pre-allocated O(1) unit spatial hash when populated this tick
    ensureUnitSpatialGrid(this);
    let bestUnitIdx = Infinity;
    // Only visit the movement layers this weapon can hit. Preserve the
    // simulation-index tie break even when units span multiple grid cells.
    const cells = airOnly ? this._unitGridAirCells : canHitAir ? this._unitGridCells : this._unitGridGroundCells;
    const teams = unitGridTeamMasks.get(this._unitGridCells);
    const otherTeams = ~unitTeamBit(team);
    const invCell = 1 / this._unitGridCellSize;
    const maxCell = this._unitGridDim - 1;
    const cellOf = (v: number) => clamp(Math.floor(v * invCell), 0, maxCell);
    let reach = maxRange + 1.5;
    let z0 = cellOf(z - reach);
    let z1 = cellOf(z + reach);
    const mid = cellOf(z);
    // Work outward from the shooter's row: once a target is held, cells too far
    // away to hold a better one are never visited.
    for (let step = 0; mid - (step >> 1) >= z0 || mid + ((step + 1) >> 1) <= z1; step++) {
      const cz = step & 1 ? mid + ((step + 1) >> 1) : mid - (step >> 1);
      if (cz < z0 || cz > z1) continue;
      const row = cz * this._unitGridDim;
      const end = row + cellOf(x + reach);
      for (let cellIdx = row + cellOf(x - reach); cellIdx <= end; cellIdx++) {
        if (teams && !(teams[cellIdx] & otherTeams)) continue;
        const cell = cells[cellIdx];
        for (let i = 0; i < cell.length; i++) {
          const u = cell[i];
          if (!u || u.team === team || u.hp <= 0) continue;
          if (u.flying ? !canHitAir : airOnly) continue;
          const dx = u.x - x;
          const dz = u.z - z;
          const lim = maxRange + (u.radius || 0.5);
          const d2 = dx * dx + dz * dz;
          if (d2 < minRange2 || d2 > lim * lim) continue;
          const airBonus = u.flying && weapon?.bonusVsAir ? -2.0 : 0;
          const score = Math.sqrt(d2) + (u.type === 'harvester' ? 2.0 : 0) + airBonus;
          const uIdx = u._simIdx ?? i;
          if (score < bestScore || (score === bestScore && uIdx < bestUnitIdx)) {
            // Only candidates that can win need a live diplomacy, concealment, and vision check.
            if (!this.isEnemyTeam(team, u.team)) continue;
            if (airOnly ? isEnemyUnitConcealedToViewer(u, this, team) : this.hazards?.isUnitConcealed?.(u, team))
              continue;
            if (!canActorSeeTarget(this, team, x, z, u, actor)) continue;
            if (passage && ignorePassingColumn(this, team, passage, u, marching, actor?.kind === 'building')) continue;
            bestScore = score;
            bestUnitIdx = uIdx;
            best = u;
            // The air bonus is worth 2, and units drift from their cell during a tick.
            reach = Math.min(reach, score + 6);
            z0 = cellOf(z - reach);
            z1 = cellOf(z + reach);
          }
        }
      }
    }

    return best ?? findSecondaryTarget(this, x, z, team, maxRange, weapon, minRange, focused ? passage : null, actor);
  },

  isUnitBehindFriendlyWall(
    this: Simulation,
    unit: SimUnitState | { flying?: boolean; x: number; z: number; team: number }
  ): boolean {
    if (!unit || unit.flying) return false;
    this._ensureBuildingSpatialGrid();
    if (this._wallBuildings.length === 0) return false;
    const ux = unit.x;
    const uz = unit.z;
    const uCache = unit as SimUnitState;
    const bldVer = this._bldSpatialVer;
    if (
      uCache._wallTick === this.tick &&
      uCache._wallBldVer === bldVer &&
      uCache._wallX === ux &&
      uCache._wallZ === uz &&
      uCache._wallBehind !== undefined
    ) {
      return uCache._wallBehind;
    }

    let behind = false;
    forEachCell3x3(this, ux, uz, this._bldGridCells, (b) => {
      if (!b || b.hp <= 0 || b._deadHandled || (b.buildProgress ?? 1.0) < 1.0) return;
      if (!BUILDINGS[b.type]?.isWall) return;
      if (!this.isAllyTeam(unit.team, b.team)) return;
      const dx = ux - b.x;
      const dz = uz - b.z;
      if (dx * dx + dz * dz <= 20.25) {
        behind = true;
        return true;
      }
    });

    uCache._wallTick = this.tick;
    uCache._wallBldVer = bldVer;
    uCache._wallX = ux;
    uCache._wallZ = uz;
    uCache._wallBehind = behind;
    return behind;
  },

  isUnitInCover(this: Simulation, unit: CoverEligibleUnit | null | undefined): boolean {
    return isUnitInCover(this, unit);
  },

  getCoverDamageMultiplier(this: Simulation, unit: CoverEligibleUnit | null | undefined): number {
    return getCoverDamageMultiplier(this, unit);
  },

  _getEffectiveRange(
    this: Simulation,
    team: number,
    weapon: WeaponDef | null,
    attacker: SimUnitState | SimBuildingState | null = null
  ): number {
    if (!weapon) return 0;
    const ts = this.teams[team];
    const docRangeMult = this.strategy?.getDoctrineBonuses?.(team)?.rangeMult ?? 1.0;
    let r = weapon.range * (ts?.research?.has('upg_sat_optics') ? 1.2 : 1.0) * docRangeMult;
    if (attacker && attacker.kind === 'unit') {
      if (attacker.type === 'siege') r *= getSiegeAnchorModifiers(attacker).rangeMult;
      if (this.isUnitBehindFriendlyWall(attacker)) {
        r *= 1.15;
      }
    }
    if (attacker && (attacker.orbitalMirrorTimer ?? 0) > 0) {
      r *= attacker.orbitalMirrorRangeMult ?? 1.15;
    }
    if (attacker && (attacker.blindFlashTimer ?? 0) > 0) {
      r *= 0.55;
    }
    if (weapon?.projectile === 'swarm' && this.disasters) {
      r *= this.disasters.getSortieRangeMult(attacker || attackerFallbackPos(this, team));
    }
    return r;
  },
};

// Distant secondary targets usually miss on one axis. Returning infinity
// makes an out-of-range score lose even when no candidate has won yet.
function distanceInRange(target: { x: number; z: number }, x: number, z: number, min: number, max: number): number {
  const dx = target.x - x;
  if (Math.abs(dx) > max) return Infinity;
  const dz = target.z - z;
  if (Math.abs(dz) > max) return Infinity;
  const d = Math.hypot(dx, dz);
  return d >= min && d <= max ? d : Infinity;
}

// Keep the building visitor's captured scores out of the unit scan. Units
// always win. Structures and drones compete before garrisons and guards.
function findSecondaryTarget(
  sim: Simulation,
  x: number,
  z: number,
  team: number,
  maxRange: number,
  weapon: WeaponDef | null,
  minRange: number,
  mission: Passage | null,
  actor?: SimUnitState | SimBuildingState
): SimTarget | null {
  const canHitAir = weapon?.canHitAir;
  const airOnly = weapon?.airOnly;
  let best: SimTarget | null = null;
  let bestScore = Infinity;
  if (!airOnly) {
    const minRange2 = minRange * minRange;
    let bestBldIdx = Infinity;
    forEachSpatialBuildingInRadius(sim, x, z, maxRange + 5.5, (b, i) => {
      if (b.hp <= 0 || b._deadHandled || !sim.isEnemyTeam(team, b.team)) return;
      const bRadius = Math.max(b.w, b.h) * 0.8;
      const lim = maxRange + bRadius;
      const dx = b.x - x;
      const dz = b.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minRange2 && d2 <= lim * lim) {
        if (b.type === 'sleeper' && sim.sleepers && !sim.sleepers.isVisibleToTeam(b, team)) return;
        if (!canActorSeeTarget(sim, team, x, z, b, actor)) return;
        if (
          mission &&
          (mission.kind === 'wonder' || sim.teamFogs[team]?.isWorldVisible?.(b.x, b.z)) &&
          bypassOutpost(sim, team, mission, b)
        )
          return;
        const d = Math.sqrt(d2);
        const score = d + (b.weapon ? -1.5 : 3.0);
        const bIdx = b._simIdx ?? i;
        if (score < bestScore || (score === bestScore && bIdx < bestBldIdx)) {
          bestScore = score;
          bestBldIdx = bIdx;
          best = b;
        }
      }
    });
  }

  if (canHitAir && sim.repairDrones && sim.repairDrones.length > 0) {
    for (let i = 0; i < sim.repairDrones.length; i++) {
      const d = sim.repairDrones[i];
      if (!d || d.hp <= 0 || !sim.isEnemyTeam(team, d.team)) continue;
      if (!canTargetHeavyDrone(sim, team, d)) continue;
      if (mission?.kind === 'wonder' && rivalResponder(sim, team, mission, d.team)) continue;
      const score = distanceInRange(d, x, z, minRange, maxRange + (d.radius || 0.45)) + 3.0;
      if (score < bestScore && canActorSeeTarget(sim, team, x, z, d, actor)) {
        bestScore = score;
        best = d;
      }
    }
  }

  if ((canHitAir || !weapon?.splash) && sim.unitRepairDrones && sim.unitRepairDrones.length > 0) {
    for (let i = 0; i < sim.unitRepairDrones.length; i++) {
      const d = sim.unitRepairDrones[i];
      if (!d || d.hp <= 0 || !sim.isEnemyTeam(team, d.team)) continue;
      if (mission?.kind === 'wonder' && rivalResponder(sim, team, mission, d.team)) continue;
      const score = distanceInRange(d, x, z, minRange, maxRange + (d.radius || 0.22)) + 2.6;
      if (score < bestScore && canActorSeeTarget(sim, team, x, z, d, actor)) {
        bestScore = score;
        best = d;
      }
    }
  }

  // Both repair drone classes fly. Garrisons, structures and vault guards do not.
  if (airOnly) return best;

  if (!best && sim.worldMechanics?.garrisons) {
    for (let i = 0; i < sim.worldMechanics.garrisons.length; i++) {
      const g = sim.worldMechanics.garrisons[i];
      if (!g || g.destroyed || !g.occupants?.length || g.owner < 0 || !sim.isEnemyTeam(team, g.owner)) continue;
      const dist = distanceInRange(g, x, z, minRange, maxRange + (g.radius || 2.2));
      if (dist < bestScore) {
        if (!canActorSeeTarget(sim, team, x, z, g, actor)) continue;
        if (
          mission &&
          sim.teamFogs[team]?.isWorldVisible?.(g.x, g.z) &&
          bypassOutpost(sim, team, mission, {
            x: g.x,
            z: g.z,
            type: 'garrison',
            team: g.owner,
            weapon: true,
            cooldown: Number(g.cooldown),
          })
        )
          continue;
        bestScore = dist;
        best = sim._getPooledStringTarget(
          'garrison:' + g.id,
          'garrison',
          g.id,
          g as unknown as Record<string, unknown>,
          (g.hp as number) ?? 1
        );
      }
    }
  }

  if (!best && sim.caches) {
    const nt = sim.caches.getNearestNeutralTarget(x, z, maxRange);
    if (
      nt &&
      (!nt.flying || canHitAir) &&
      Math.hypot(nt.x - x, nt.z - z) >= minRange &&
      canActorSeeTarget(sim, team, x, z, nt, actor)
    ) {
      best = sim._getPooledStringTarget(
        'neutral:' + nt.id,
        'neutral',
        nt.id,
        nt as unknown as Record<string, unknown>,
        nt.hp
      );
    }
  }

  return best;
}
