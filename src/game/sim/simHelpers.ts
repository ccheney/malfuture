/**
 * Shared simulation helpers for spatial queries, tile iteration, combat bookkeeping,
 * drone step decay, and mode/AI initialization across src/game/sim/ and simulation.ts.
 */

import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, normalizeGauntletConfig } from '../config.js';
import { BIOME } from '../mapGen.js';
import { maglevBlocksTile } from '../map/maglevClearance.js';
import { AIController } from '../ai.js';
import type { BuildingDef } from '../types.js';
import type { SimAIController, SimBuildingState, SimProp, SimUnitState, Simulation } from '../simulation.js';

export const PROP_HASH_CELL = 8;

// V8 can store an initial integer in a small-integer field. The first
// fractional write then migrates every instance sharing that layout. Load
// continuous values as doubles at construction, preserving the exact number.
const spawnValue = new Float64Array(1);
export const DOUBLE_ZERO = spawnValue[0];

export function initialDouble(value: number): number {
  spawnValue[0] = value;
  return spawnValue[0];
}

export function propBucketKey(cx: number, cz: number): number {
  return ((cx + 256) << 12) | (cz + 256);
}

export function insertPropIntoHash(propHash: Map<number, SimProp[]>, prop: SimProp): void {
  const hx = Math.floor(prop.x / PROP_HASH_CELL);
  const hz = Math.floor(prop.z / PROP_HASH_CELL);
  const key = propBucketKey(hx, hz);
  let bucket = propHash.get(key);
  if (!bucket) {
    bucket = [];
    propHash.set(key, bucket);
  }
  bucket.push(prop);
}

/**
 * Iterate intact props in a prop-hash cell range. Return `true` from `visitor` to stop early.
 */
export function forEachIntactPropInCellRange(
  propHash: Map<number, SimProp[]>,
  minCx: number,
  maxCx: number,
  minCz: number,
  maxCz: number,
  visitor: (prop: SimProp) => boolean | void
): boolean {
  for (let cz = minCz; cz <= maxCz; cz++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = propHash.get(propBucketKey(cx, cz));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const p = bucket[i];
        if (!p || p.state !== 'intact') continue;
        if (visitor(p) === true) return true;
      }
    }
  }
  return false;
}

export function forEachIntactPropInWorldRadius(
  propHash: Map<number, SimProp[]>,
  wx: number,
  wz: number,
  searchR: number,
  visitor: (prop: SimProp) => boolean | void
): boolean {
  const minCx = Math.floor((wx - searchR) / PROP_HASH_CELL);
  const maxCx = Math.floor((wx + searchR) / PROP_HASH_CELL);
  const minCz = Math.floor((wz - searchR) / PROP_HASH_CELL);
  const maxCz = Math.floor((wz + searchR) / PROP_HASH_CELL);
  return forEachIntactPropInCellRange(propHash, minCx, maxCx, minCz, maxCz, visitor);
}

export function forEachGridCellRange<T>(
  dim: number,
  minCx: number,
  maxCx: number,
  minCz: number,
  maxCz: number,
  grid: T[][],
  visitor: (item: T, cellIdx: number) => boolean | void
): boolean {
  for (let cz = minCz; cz <= maxCz; cz++) {
    const rowOff = cz * dim;
    for (let cx = minCx; cx <= maxCx; cx++) {
      const cell = grid[rowOff + cx];
      for (let i = 0; i < cell.length; i++) {
        if (visitor(cell[i], i) === true) return true;
      }
    }
  }
  return false;
}

/**
 * Iterate units in a spatial grid bounding box. Return `true` from `visitor` to stop early.
 */
export function forEachSpatialUnitInBox(
  sim: Simulation,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  grid: SimUnitState[][],
  visitor: (unit: SimUnitState, cellIdx: number) => boolean | void
): boolean {
  const invCell = 1.0 / sim._unitGridCellSize;
  const dim = sim._unitGridDim;
  const maxC = dim - 1;
  const minCx = clamp(Math.floor(minX * invCell), 0, maxC);
  const maxCx = clamp(Math.floor(maxX * invCell), 0, maxC);
  const minCz = clamp(Math.floor(minZ * invCell), 0, maxC);
  const maxCz = clamp(Math.floor(maxZ * invCell), 0, maxC);
  return forEachGridCellRange(dim, minCx, maxCx, minCz, maxCz, grid, visitor);
}

// Derived from the current cell membership. Only reject empty cells and
// cells belonging to the querying team. Diplomacy and visibility stay live.
export const unitGridTeamMasks = new WeakMap<SimUnitState[][], Uint8Array>();

export function unitTeamBit(team: number): number {
  return Number.isInteger(team) && team >= 0 && team < 8 ? 1 << team : 0;
}

export function ensureUnitSpatialGrid(sim: Simulation): void {
  if (sim._unitGridBuiltTick !== sim.tick && sim.units.length > 0) {
    sim._rebuildUnitSpatialGrid();
  }
}

export function forEachSpatialUnitInRadius(
  sim: Simulation,
  wx: number,
  wz: number,
  searchR: number,
  grid: SimUnitState[][],
  visitor: (unit: SimUnitState, cellIdx: number) => boolean | void
): boolean {
  return forEachSpatialUnitInBox(sim, wx - searchR, wx + searchR, wz - searchR, wz + searchR, grid, visitor);
}

/**
 * The unit grid as numbers for a replay keyframe: cell, unit count, then unit ids (`~id` when in
 * the air). The grid holds the positions from the middle of the last tick, and commands that run
 * before the next tick search it, so building a new one from the final positions is not the same.
 */
export function captureUnitGrid(sim: Simulation): Int32Array {
  const out: number[] = [];
  for (const cell of sim._unitGridDirtyCells) {
    const units = sim._unitGridCells[cell];
    const air = sim._unitGridAirCells[cell];
    out.push(cell, units.length);
    for (const u of units) out.push(air.includes(u) ? ~u.id : u.id);
  }
  return Int32Array.from(out);
}

export function restoreUnitGrid(sim: Simulation, saved: Int32Array): void {
  const { _unitGridCells: all, _unitGridGroundCells: ground, _unitGridAirCells: air } = sim;
  for (const cells of [all, ground, air]) for (const cell of cells) cell.length = 0;
  sim._unitGridDirtyCells.length = 0;
  const teams = new Uint8Array(all.length);
  unitGridTeamMasks.set(all, teams);
  for (let i = 0; i < saved.length;) {
    const cell = saved[i++];
    sim._unitGridDirtyCells.push(cell);
    for (let left = saved[i++]; left > 0; left--) {
      const id = saved[i++];
      // A unit that died after the grid was built is gone, and every search skips the dead.
      const unit = sim.unitById.get(id < 0 ? ~id : id);
      if (!unit) continue;
      teams[cell] |= unitTeamBit(unit.team) || 0xff;
      all[cell].push(unit);
      (id < 0 ? air : ground)[cell].push(unit);
    }
  }
}

// Each slot points to the first occupied cell at or after it in row order.
// Rebuild with the building grid, including on keyframe restore. The sentinel
// lets a query finish a row without touching any of its trailing empty cells.
const occupiedBuildingCells = new WeakMap<SimBuildingState[][], Uint32Array>();

export function indexBuildingCells(cells: SimBuildingState[][]): void {
  const count = cells.length;
  let next = occupiedBuildingCells.get(cells);
  if (!next || next.length !== count + 1) {
    next = new Uint32Array(count + 1);
    occupiedBuildingCells.set(cells, next);
  }
  next[count] = count;
  for (let i = count - 1; i >= 0; i--) {
    next[i] = cells[i].length ? i : next[i + 1];
  }
}

export function forEachSpatialBuildingInRadius(
  sim: Simulation,
  wx: number,
  wz: number,
  searchR: number,
  visitor: (building: SimBuildingState, cellIdx: number) => boolean | void
): boolean {
  sim._ensureBuildingSpatialGrid();
  const invCell = 1.0 / sim._unitGridCellSize;
  const dim = sim._unitGridDim;
  const maxC = dim - 1;
  const minCx = clamp(Math.floor((wx - searchR) * invCell), 0, maxC);
  const maxCx = clamp(Math.floor((wx + searchR) * invCell), 0, maxC);
  const minCz = clamp(Math.floor((wz - searchR) * invCell), 0, maxC);
  const maxCz = clamp(Math.floor((wz + searchR) * invCell), 0, maxC);
  const bCells = sim._bldGridCells;
  const next = occupiedBuildingCells.get(bCells)!;
  const visitSeq = ++sim._bldVisitSeq;
  for (let cz = minCz; cz <= maxCz; cz++) {
    const rowOff = cz * dim;
    const end = rowOff + maxCx;
    for (let ci = next[rowOff + minCx]; ci <= end; ci = next[ci + 1]) {
      const cell = bCells[ci];
      for (let i = 0; i < cell.length; i++) {
        const b = cell[i];
        if (b._visitSeq === visitSeq) continue;
        b._visitSeq = visitSeq;
        if (visitor(b, i) === true) return true;
      }
    }
  }
  return false;
}

export function forEachFootprintTile(
  map: { inBounds: (tx: number, tz: number) => boolean },
  tx: number,
  tz: number,
  w: number,
  h: number,
  visitor: (cx: number, cz: number, idx: number) => boolean | void
): boolean {
  for (let dz = 0; dz < h; dz++) {
    for (let dx = 0; dx < w; dx++) {
      const cx = tx + dx;
      const cz = tz + dz;
      if (!map.inBounds(cx, cz)) continue;
      if (visitor(cx, cz, cz * MAP_SIZE + cx) === true) return true;
    }
  }
  return false;
}

export function forEachRadiusTile(
  map: { inBounds: (tx: number, tz: number) => boolean },
  centerTx: number,
  centerTz: number,
  rTiles: number,
  visitor: (cx: number, cz: number, idx: number) => void
): void {
  for (let dz = -rTiles; dz <= rTiles; dz++) {
    for (let dx = -rTiles; dx <= rTiles; dx++) {
      const cx = centerTx + dx;
      const cz = centerTz + dz;
      if (!map.inBounds(cx, cz)) continue;
      visitor(cx, cz, cz * MAP_SIZE + cx);
    }
  }
}

export interface KillAttackerRef {
  team?: number;
  kind?: string;
  kills?: number;
  x?: number;
  z?: number;
  weapon?: { projectile?: string } | null;
}

export function recordKillCredit(sim: Simulation, attacker: KillAttackerRef | null, victimTeam: number): void {
  if (attacker && attacker.team !== undefined && sim.isEnemyTeam(attacker.team, victimTeam)) {
    sim.stats[attacker.team].kills++;
    attacker.kills = (attacker.kills || 0) + 1;
  }
}

export function recordLastHitInfo(
  entity: { x: number; z: number },
  tick: number,
  attacker: KillAttackerRef | null,
  meta: { isRadiation?: boolean; isCrystalBlast?: boolean; projectile?: string } | null | undefined
): void {
  const rec = entity as unknown as Record<string, unknown>;
  rec._lastHitTick = tick;
  rec._lastHitType = meta?.isRadiation
    ? 'radiation'
    : meta?.isCrystalBlast
      ? 'crystal_blast'
      : meta?.projectile || attacker?.weapon?.projectile || 'direct';
  if (
    attacker &&
    typeof attacker.x === 'number' &&
    Number.isFinite(attacker.x) &&
    typeof attacker.z === 'number' &&
    Number.isFinite(attacker.z)
  ) {
    const dx = attacker.x - entity.x;
    const dz = attacker.z - entity.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) {
      rec._lastHitDirX = dx / d;
      rec._lastHitDirZ = dz / d;
    }
  }
}

export function resetUnitCombatOrders(u: SimUnitState): void {
  if (u.supportOrder) u.supportOrder = undefined;
  if (u.boardTargetId != null) delete u.boardTargetId;
  if (u.dropTarget) delete u.dropTarget;
  u.waypoints = [];
  u.patrolPoints = [];
  u.engineerTargetId = null;
  u.attackTargetId = null;
  u.attackPropId = null;
  u.attackMove = false;
}

/** Commit a planned path, including a ground unit's reachable endpoint for a blocked destination. */
export function startUnitMove(
  u: SimUnitState,
  tx: number,
  tz: number,
  path: SimUnitState['path'],
  attackMove: boolean
): void {
  resetUnitCombatOrders(u);
  if (u.type === 'harvester') u.harvestAnchor = null;
  u.path = path;
  const last = !u.flying && path.length ? path[path.length - 1] : null;
  u.moveGoal = last ? { x: last.x, z: last.z } : { x: tx, z: tz };
  u.attackMove = attackMove;
  u._engagedTargetId = null;
  u.state = attackMove ? 'ATTACK_MOVE' : 'MOVING';
  u.guardAnchor = u.stance === 'guard' ? { x: tx, z: tz } : null;
  u.stuckTimer = 0;
}

export interface SteppableDrone {
  x: number;
  y: number;
  z: number;
  prevX?: number;
  prevY?: number;
  prevZ?: number;
  hitFlash?: number;
  empTimer?: number;
}

export function snapshotUnitPrevPose(u: SimUnitState): void {
  u.prevX = u.x;
  u.prevZ = u.z;
  u.prevYaw = u.yaw;
}

export function stepSingleDronePrevAndFlash(d: SteppableDrone, stepDt: number): void {
  d.prevX = d.x;
  d.prevY = d.y;
  d.prevZ = d.z;
  d.hitFlash = Math.max(0, (d.hitFlash || 0) - stepDt * 6);
}

export function stepDronePrevAndDecay(drones: SteppableDrone[], stepDt: number, decayEmp = false): void {
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    if (!d) continue;
    stepSingleDronePrevAndFlash(d, stepDt);
    if (decayEmp) {
      d.empTimer = Math.max(0, (d.empTimer || 0) - stepDt);
    }
  }
}

export function packModeConfigFields(sim: Simulation): {
  mutators: Record<string, unknown> | null;
  gameMode: Simulation['gameMode'];
  siegeConfig: Simulation['siegeConfig'];
  monolithSiegeConfig: Simulation['monolithSiegeConfig'];
  nomadicConfig: Simulation['nomadicConfig'];
  superweaponConfig: Simulation['superweaponConfig'];
  gauntletConfig: Simulation['gauntletConfig'];
  victoryReason: string | null;
} {
  return {
    mutators: sim.mutators ? { ...sim.mutators } : null,
    gameMode: sim.gameMode || 'skirmish',
    siegeConfig: sim.siegeConfig ? { ...sim.siegeConfig } : null,
    monolithSiegeConfig: sim.monolithSiegeConfig ? { ...sim.monolithSiegeConfig } : null,
    nomadicConfig: sim.nomadicConfig ? { ...sim.nomadicConfig } : null,
    superweaponConfig: sim.superweaponConfig ? { ...sim.superweaponConfig } : null,
    gauntletConfig: sim.gauntletConfig ? normalizeGauntletConfig(sim.gauntletConfig) : null,
    victoryReason: sim.victoryReason || null,
  };
}

export function createAiControllersForSim(
  sim: Simulation,
  isGauntletExcluded: (teamIndex: number) => boolean
): SimAIController[] {
  // Chapter scripts own patrols and reinforcements, including forces with a working yard.
  if (sim.campaignRuntime) return [];
  const controllers: SimAIController[] = [];
  for (let i = 0; i < sim.teams.length; i++) {
    const t = sim.teams[i];
    if (!t.isHuman && t.isAI !== false && !t.isWaveDirector && !isGauntletExcluded(i)) {
      controllers.push(new AIController(sim, i, { difficulty: t.difficulty }) as unknown as SimAIController);
    }
  }
  return controllers;
}

// Both placement and MCV deployment validate the outer bounds first.
// Entity collisions have priority over blocked exits, then terrain.
export function getFootprintBlocker(
  sim: Simulation,
  tx: number,
  tz: number,
  def: BuildingDef,
  wallUpgrade = false
): 'BLOCKED_ENTITY' | 'BLOCKED_EXIT_ZONE' | 'BLOCKED_TERRAIN' | null {
  const { biomes, walkGrid, maglevRoute, salvageNodes } = sim.map;
  const { buildingGrid, gateTeamGrid, propGrid } = sim.pathfinder;
  const apronGrid = sim._ensureExitApronGrid();
  const endX = tx + def.w;
  const endZ = tz + def.h;
  let blockedByExit = false;
  let blockedByTerrain = false;
  for (let z = tz; z < endZ; z++) {
    const offset = z * MAP_SIZE;
    for (let x = tx; x < endX; x++) {
      const idx = offset + x;
      if ((gateTeamGrid && gateTeamGrid[idx] >= 0) || (!wallUpgrade && buildingGrid[idx] !== 0)) {
        return 'BLOCKED_ENTITY';
      }
      if (!wallUpgrade && apronGrid[idx] !== 0) blockedByExit = true;
      const biome = biomes[idx];
      if (
        biome === BIOME.SEEP ||
        biome === BIOME.WATER ||
        maglevBlocksTile(maglevRoute, idx) ||
        (!def.isWall && biome === BIOME.CLIFF && walkGrid[idx] === 0 && propGrid[idx] === 0)
      )
        blockedByTerrain = true;
    }
  }
  // A one-tile margin around every tile is the expanded rectangle.
  if (!def.isWall && salvageNodes) {
    for (let i = 0; i < salvageNodes.length; i++) {
      const sn = salvageNodes[i];
      if (sn.tx >= tx - 1 && sn.tx <= endX && sn.tz >= tz - 1 && sn.tz <= endZ) return 'BLOCKED_ENTITY';
    }
  }
  if (blockedByExit) return 'BLOCKED_EXIT_ZONE';
  return blockedByTerrain ? 'BLOCKED_TERRAIN' : null;
}

export function assignHarvesterCrystalPath(
  sim: Simulation,
  u: SimUnitState,
  tx: number,
  tz: number,
  setMoveGoal: boolean
): void {
  u.targetCrystal = { tx, tz };
  u.harvestAnchor = { tx, tz };
  const w = sim.map.tileToWorld(tx, tz);
  if (setMoveGoal) {
    u.moveGoal = { x: w.x, z: w.z };
  }
  u.path = sim.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, {
    teamAlliance: sim._getAlliance(u.team),
    teamId: u.team,
  });
}

export function forEachAoeBuilding(
  sim: Simulation,
  wx: number,
  wz: number,
  searchR: number,
  excludeId: number | string | null | undefined,
  visitor: (b: SimBuildingState) => void
): void {
  const matchedBuildings = sim._acquireAoeBuildingsBuf();
  try {
    sim._querySpatialBuildings(wx, wz, searchR, matchedBuildings);
    for (let i = 0; i < matchedBuildings.length; i++) {
      const b = matchedBuildings[i];
      if (!b || b.hp <= 0 || b.id === excludeId) continue;
      visitor(b);
    }
  } finally {
    sim._releaseAoeBuildingsBuf(matchedBuildings);
  }
}

export function applyRadiusFalloff(dx: number, dz: number, effR: number, falloffWeight = 0.5): number | null {
  if (dx * dx + dz * dz > effR * effR) return null;
  const d = Math.hypot(dx, dz);
  return 1.0 - falloffWeight * clamp(d / effR, 0, 1);
}

export function getYardDeployBaseTile(
  wx: number,
  wz: number
): { yw: number; yh: number; baseTx: number; baseTz: number } {
  const yardDef = BUILDINGS.yard || { w: 4, h: 4 };
  const yw = yardDef.w || 4;
  const yh = yardDef.h || 4;
  return {
    yw,
    yh,
    baseTx: Math.round(wx / TILE_SIZE - yw * 0.5),
    baseTz: Math.round(wz / TILE_SIZE - yh * 0.5),
  };
}
