/**
 * Shared spatial, coordinate, sensor, and simulation-event helpers
 * used across world-system modules (cache/vault, hazard, relic, sleeper, strategy, worldMechanics, disaster).
 */

import { TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import type { CrossingRoster } from './map/bridgeNavigation.js';
import { TECH_LANDMARKS, isNewSceneRuleItem } from './expansionConfig.js';
import type { PopupText, SimTextDescriptor, SimTextParams } from './simTextKeys.js';
import type { BuildingState, SimulationLike, TeamState, UnitState } from './types.js';

export interface WorldPosInputLike {
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
}

export interface ReconZoneLike {
  life: number;
  team: number;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  radiusWorld?: number;
  radiusTiles?: number;
}

export interface WorldPathfinderLike {
  isTileWalkable?: (tx: number, tz: number, alliance?: number) => boolean;
  isWorldWalkable?: (wx: number, wz: number, alliance?: number) => boolean;
  findNearestWalkable?: (
    tx: number,
    tz: number,
    maxRadius?: number,
    px?: number,
    pz?: number,
    alliance?: number
  ) => { tx: number; tz: number } | null;
  invalidateReachabilityCache?: (crossings?: CrossingRoster) => void;
}

export interface WorldAudioAlertHooks {
  pushAudioEvent?: (kind: string, data?: Record<string, unknown>) => void;
  _emitAudioEvent?: (ev: Record<string, unknown>) => void;
  pushEffect?: (effect: Record<string, unknown>) => void;
  pushAlert?: (
    kind: string,
    message: string,
    x: number,
    z: number,
    team: number,
    desc?: SimTextDescriptor | null
  ) => void;
  pushAlertPing?: (
    kind: string,
    x: number,
    z: number,
    label: string,
    cue?: string | null,
    duration?: number,
    opts?: {
      voiced?: boolean;
      bypassDedup?: boolean;
      voiceForTeam?: number;
      team?: number;
      textKey?: string;
      textParams?: SimTextParams;
    }
  ) => unknown;
}

export interface WorldMapBaseLike {
  tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
  worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
  getHeightAtWorld?: (wx: number, wz: number) => number;
  spawns?: WorldPosInputLike[];
}

export interface WorldMapSimLike {
  map?: WorldMapBaseLike | null;
}

export interface WorldWalkableSimLike extends WorldMapSimLike {
  pathfinder?: WorldPathfinderLike | null;
}

export interface WorldTeamSimLike {
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
}

export interface WorldPopupSimLike extends WorldMapSimLike {
  popups?: Array<Record<string, unknown>>;
}

export interface WorldBaseSimLike
  extends WorldPopupSimLike, WorldTeamSimLike, Pick<WorldAudioAlertHooks, 'pushAudioEvent' | '_emitAudioEvent'> {}

export interface WorldUnitGridSimLike {
  tick?: number;
  units?: UnitState[];
  _unitGridBuiltTick?: number;
  _unitGridCells?: UnitState[][];
  _unitGridCellSize?: number;
  _unitGridDim?: number;
}

export interface WorldBuildingGridSimLike {
  buildings?: BuildingState[];
  _unitGridCellSize?: number;
  _unitGridDim?: number;
  _bldGridCells?: BuildingState[][];
  _bldSpatialBuiltVer?: number;
  _bldSpatialVer?: number;
  _bldSpatialBuiltLen?: number;
}

export interface WorldVictorySimLike {
  localTeam?: number;
  gameOver?: boolean;
  victoryReason?: string | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  winner?: number | null;
  teams?: TeamState[];
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
}

export interface WorldSensorSimLike extends WorldUnitGridSimLike, WorldBuildingGridSimLike {
  reconZones?: ReconZoneLike[];
  mutators?: { sceneRules?: boolean; [key: string]: unknown };
  strategy?: { getDirectiveBonuses?: (team: number) => unknown } | null;
  worldMechanics?: {
    techLandmarks?: SimulationLike['worldMechanics'] extends infer W
      ? W extends { techLandmarks?: infer T }
        ? T
        : never
      : never;
  } | null;
}

/** Resolve world coordinates from `{ wx, wz }`, `{ x, z }`, or `{ tx, tz }`, clamped within map bounds. */
export function resolveWorldPos(
  sim: WorldMapSimLike | null | undefined,
  pt: WorldPosInputLike | null | undefined
): { x: number; z: number } | null {
  if (!pt) return null;
  let x: number;
  let z: number;
  if (typeof pt.wx === 'number' && Number.isFinite(pt.wx) && typeof pt.wz === 'number' && Number.isFinite(pt.wz)) {
    x = pt.wx;
    z = pt.wz;
  } else if (
    typeof pt.x === 'number' &&
    Number.isFinite(pt.x) &&
    typeof pt.z === 'number' &&
    Number.isFinite(pt.z) &&
    pt.tx === undefined
  ) {
    x = pt.x;
    z = pt.z;
  } else if (
    typeof pt.tx === 'number' &&
    Number.isFinite(pt.tx) &&
    typeof pt.tz === 'number' &&
    Number.isFinite(pt.tz)
  ) {
    if (typeof sim?.map?.tileToWorld === 'function') {
      const w = sim.map.tileToWorld(pt.tx, pt.tz);
      x = w.x;
      z = w.z;
    } else {
      x = (pt.tx + 0.5) * TILE_SIZE;
      z = (pt.tz + 0.5) * TILE_SIZE;
    }
  } else {
    return null;
  }
  return {
    x: clamp(x, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    z: clamp(z, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
  };
}

/** Query finite ground height at `(x, z)`, defaulting to `0`. */
export function getGroundY(sim: WorldMapSimLike | null | undefined, x: number, z: number): number {
  if (typeof sim?.map?.getHeightAtWorld === 'function') {
    const y = sim.map.getHeightAtWorld(x, z);
    return Number.isFinite(y) ? y : 0;
  }
  return 0;
}

/** Convert world coordinates `(x, z)` to tile coordinates with a safe fallback when `map.worldToTile` is absent. */
export function worldToTileSafe(
  sim: WorldMapSimLike | null | undefined,
  x: number,
  z: number
): { tx: number; tz: number } {
  return (
    sim?.map?.worldToTile?.(x, z) || {
      tx: Math.floor(x / TILE_SIZE),
      tz: Math.floor(z / TILE_SIZE),
    }
  );
}

/** Clamp `(wx, wz)` into map bounds and snap to the nearest walkable tile if blocked. */
export function findSafeWalkableSpot(
  sim: WorldWalkableSimLike | null | undefined,
  wx: number,
  wz: number,
  maxRadius = 6
): { x: number; z: number } {
  const cx = clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
  const cz = clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
  if (!sim?.pathfinder || sim.pathfinder.isWorldWalkable?.(cx, cz, -1)) {
    return { x: cx, z: cz };
  }
  if (sim?.map?.worldToTile && sim?.pathfinder?.findNearestWalkable && sim?.map?.tileToWorld) {
    const t = sim.map.worldToTile(cx, cz);
    const safe = sim.pathfinder.findNearestWalkable(t.tx, t.tz, maxRadius, t.tx, t.tz, -1);
    if (safe) {
      const w = sim.map.tileToWorld(safe.tx, safe.tz);
      return { x: w.x, z: w.z };
    }
  }
  return { x: cx, z: cz };
}

/** Four symmetric cardinal positions around `(mid, mid)` at distance `off`. */
export function getCardinalOffsets(mid: number, off: number): Array<{ x: number; z: number }> {
  return [
    { x: mid - off, z: mid },
    { x: mid + off, z: mid },
    { x: mid, z: mid - off },
    { x: mid, z: mid + off },
  ];
}

/** Resolve all valid world spawn positions on `sim.map.spawns`. */
export function resolveMapSpawns(sim: WorldMapSimLike | null | undefined): Array<{ x: number; z: number }> {
  return (sim?.map?.spawns || [])
    .map((s) => resolveWorldPos(sim, s))
    .filter((p): p is { x: number; z: number } => Boolean(p));
}

function checkTeamRelation(
  sim: WorldTeamSimLike | null | undefined,
  teamA: number | undefined,
  teamB: number | undefined,
  sameTeamResult: boolean,
  method: 'isEnemyTeam' | 'isAllyTeam'
): boolean {
  if (teamA === undefined || teamB === undefined || teamA < 0 || teamB < 0) return false;
  if (teamA === teamB) return sameTeamResult;
  const fn = sim?.[method];
  if (typeof fn === 'function') return fn.call(sim, teamA, teamB);
  return !sameTeamResult;
}

export function isTeamEnemy(
  sim: WorldTeamSimLike | null | undefined,
  teamA: number | undefined,
  teamB: number | undefined
): boolean {
  return checkTeamRelation(sim, teamA, teamB, false, 'isEnemyTeam');
}

export function isTeamAlly(
  sim: WorldTeamSimLike | null | undefined,
  teamA: number | undefined,
  teamB: number | undefined
): boolean {
  return checkTeamRelation(sim, teamA, teamB, true, 'isAllyTeam');
}

/** Shared base class providing team-relation checks, popup/audio emission, and net-dirty tracking. */
export abstract class WorldSystemBase<TSim extends WorldBaseSimLike> {
  sim: TSim;
  _netVer: number;
  protected _defaultPopupColor: string;
  protected _emitLegacyAudio: boolean;

  constructor(sim: TSim, defaultPopupColor = '#3ef7ff', emitLegacyAudio = false) {
    this.sim = sim;
    this._netVer = 1;
    this._defaultPopupColor = defaultPopupColor;
    this._emitLegacyAudio = emitLegacyAudio;
  }

  markNetDirty(): void {
    this._netVer++;
  }

  _isEnemy(teamA: number | undefined, teamB: number | undefined): boolean {
    return isTeamEnemy(this.sim, teamA, teamB);
  }

  _isAlly(teamA: number | undefined, teamB: number | undefined): boolean {
    return isTeamAlly(this.sim, teamA, teamB);
  }

  _emitPopup(
    text: string | PopupText,
    x: number,
    z: number,
    team = 0,
    color = this._defaultPopupColor,
    opts?: { textKey?: string; textParams?: SimTextParams }
  ): void {
    emitWorldPopup(this.sim, text, x, z, team, color, opts);
  }

  _emitAudio(kind: string, data: Record<string, unknown> = {}): void {
    emitWorldAudio(this.sim, kind, data, this._emitLegacyAudio);
  }
}

export function emitWorldPopup(
  sim: WorldPopupSimLike | null | undefined,
  text: string | PopupText,
  x: number,
  z: number,
  team = 0,
  color = '#3ef7ff',
  opts: { yOffset?: number; life?: number; textKey?: string; textParams?: SimTextParams } = {}
): void {
  if (!Array.isArray(sim?.popups)) return;
  const life = opts.life ?? 1.8;
  sim.popups.push({
    ...(typeof text === 'string' ? { text } : text),
    ...(opts.textKey ? { textKey: opts.textKey } : {}),
    ...(opts.textParams ? { textParams: { ...opts.textParams } } : {}),
    x,
    y: getGroundY(sim, x, z) + (opts.yOffset ?? 2.8),
    z,
    team,
    color,
    life,
    maxLife: life,
  });
}

/** City defenses use a short prism beam outside the regular projectile system. */
export function emitWorldBeam(
  sim: WorldAudioAlertHooks & { beams?: Record<string, unknown>[]; _recordNetEvent?: (event: { k: string }) => void },
  source: { x: number; y: number; z: number; turretYaw: number },
  target: UnitState,
  team: number,
  height: number,
  life: number
): void {
  const { x, z } = source;
  const y = source.y + height;
  const beam = {
    kind: 'prism',
    team,
    x0: x,
    y0: y,
    z0: z,
    x1: target.x,
    y1: (target.y ?? 0) + 0.6,
    z1: target.z,
    life,
    maxLife: life,
  };
  sim.pushEffect?.({ type: 'muzzle', x, y, z, yaw: source.turretYaw, life: 0.12, maxLife: 0.12 });
  sim.beams?.push(beam);
  sim._recordNetEvent?.({ k: 'beam', ...beam });
  sim._emitAudioEvent?.({
    kind: 'weapon',
    weaponType: 'city_beam',
    team,
    victimTeam: target.team,
    wx: x,
    wz: z,
    tx: target.x,
    tz: target.z,
  });
}

export function emitWorldAudio(
  sim: WorldAudioAlertHooks | null | undefined,
  kind: string,
  data: Record<string, unknown> = {},
  emitLegacy = true
): void {
  if (typeof sim?.pushAudioEvent === 'function') {
    sim.pushAudioEvent(kind, data);
  }
  if (emitLegacy && typeof sim?._emitAudioEvent === 'function') {
    sim._emitAudioEvent({ ...data, kind });
  }
}

export function emitKineticImpactEffect(
  sim: (WorldMapSimLike & WorldAudioAlertHooks) | null | undefined,
  x: number,
  z: number,
  radius: number,
  shake: number,
  life: number
): void {
  sim?.pushEffect?.({
    type: 'explosion',
    blastProfile: 'kinetic',
    x,
    y: getGroundY(sim, x, z) + 0.5,
    z,
    radius,
    big: true,
    shake,
    life,
    maxLife: life,
  });
}

export function declareAllianceVictory(
  sim: WorldVictorySimLike,
  victoryReason: string,
  firstTeam: number,
  soleAlliance: number
): void {
  const lt = sim.localTeam ?? 0;
  sim.gameOver = true;
  sim.victoryReason = victoryReason;
  sim.winningTeam = firstTeam;
  sim.winningAlliance = soleAlliance;
  if (sim.isAllyTeam?.(lt, firstTeam)) {
    sim.winner = lt;
  } else if ((sim.teams?.length || 2) === 2) {
    sim.winner = firstTeam;
  } else {
    sim.winner = soleAlliance;
  }
}

export function applyUnitDamageFallback<TSource>(
  sim: {
    damageUnit?: (unit: UnitState, dmg: number, source: TSource, opts?: Record<string, unknown>) => void;
  },
  unit: UnitState,
  dmg: number,
  source: TSource,
  opts?: Record<string, unknown>
): void {
  if (typeof sim.damageUnit === 'function') {
    sim.damageUnit(unit, dmg, source, opts);
  } else {
    unit.hp = Math.max(0, unit.hp - dmg);
  }
}

/** Iterate all living (`hp > 0`) units on `sim.units`. */
export function forEachLivingUnit(
  sim: { units?: UnitState[] } | null | undefined,
  visitor: (unit: UnitState) => void
): void {
  const units = sim?.units;
  if (!Array.isArray(units)) return;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.hp > 0) visitor(u);
  }
}

function iterateSpatialGrid<T>(
  cells: T[][],
  cellSize: number | undefined,
  gridDim: number | undefined,
  x: number,
  z: number,
  radius: number,
  visitor: (item: T, cellIndex: number) => boolean | void
): boolean {
  const invCell = 1.0 / (cellSize || 10);
  const dim = gridDim || 29;
  const maxC = dim - 1;
  const minCx = clamp(Math.floor((x - radius) * invCell), 0, maxC);
  const maxCx = clamp(Math.floor((x + radius) * invCell), 0, maxC);
  const minCz = clamp(Math.floor((z - radius) * invCell), 0, maxC);
  const maxCz = clamp(Math.floor((z + radius) * invCell), 0, maxC);
  for (let cz = minCz; cz <= maxCz; cz++) {
    const rowOff = cz * dim;
    for (let cx = minCx; cx <= maxCx; cx++) {
      const cell = cells[rowOff + cx];
      for (let i = 0; i < cell.length; i++) {
        if (visitor(cell[i], i) === true) return true;
      }
    }
  }
  return false;
}

function hasValidUnitGrid(sim: WorldUnitGridSimLike | null | undefined): sim is WorldUnitGridSimLike & {
  _unitGridCells: UnitState[][];
} {
  return Boolean(sim && sim._unitGridBuiltTick === sim.tick && sim._unitGridCells);
}

function hasValidBuildingGrid(sim: WorldBuildingGridSimLike | null | undefined): sim is WorldBuildingGridSimLike & {
  _bldGridCells: BuildingState[][];
} {
  return Boolean(
    sim &&
    sim._bldGridCells &&
    sim._bldSpatialBuiltVer === (sim._bldSpatialVer || 0) &&
    sim._bldSpatialBuiltLen === (sim.buildings?.length ?? -1)
  );
}

/** Visit units within `radius` of `(x, z)` using the spatial grid when fresh. Return `true` to stop early. */
export function forEachUnitInRadius(
  sim: WorldUnitGridSimLike | null | undefined,
  x: number,
  z: number,
  radius: number,
  visitor: (unit: UnitState, idx: number, distSq: number) => boolean | void
): boolean {
  if (!sim) return false;
  const r2 = radius * radius;
  if (hasValidUnitGrid(sim)) {
    return iterateSpatialGrid(sim._unitGridCells, sim._unitGridCellSize, sim._unitGridDim, x, z, radius, (u, ui) => {
      if (!u) return false;
      const dx = u.x - x;
      const dz = u.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r2) {
        return visitor(u, u._simIdx ?? ui, d2);
      }
      return false;
    });
  }
  const units = sim.units;
  if (!Array.isArray(units)) return false;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u) continue;
    const dx = u.x - x;
    const dz = u.z - z;
    if (Math.hypot(dx, dz) <= radius) {
      if (visitor(u, u._simIdx ?? i, dx * dx + dz * dz) === true) return true;
    }
  }
  return false;
}

/** Check whether any unit within `maxRadius` satisfies `predicate(unit, distSq)`. */
export function hasUnitInRadius(
  sim: WorldUnitGridSimLike | null | undefined,
  x: number,
  z: number,
  maxRadius: number,
  predicate: (unit: UnitState, distSq: number) => boolean
): boolean {
  return forEachUnitInRadius(sim, x, z, maxRadius, (u, _idx, distSq) => predicate(u, distSq));
}

/** Check whether any building within `maxRadius` satisfies `predicate(building, distSq)`. */
export function hasBuildingInRadius(
  sim: WorldBuildingGridSimLike | null | undefined,
  x: number,
  z: number,
  maxRadius: number,
  predicate: (building: BuildingState, distSq: number) => boolean
): boolean {
  if (!sim) return false;
  const r2 = maxRadius * maxRadius;
  if (hasValidBuildingGrid(sim)) {
    return iterateSpatialGrid(sim._bldGridCells, sim._unitGridCellSize, sim._unitGridDim, x, z, maxRadius, (b) => {
      if (!b) return false;
      const dx = b.x - x;
      const dz = b.z - z;
      const d2 = dx * dx + dz * dz;
      return d2 <= r2 && predicate(b, d2);
    });
  }
  const buildings = sim.buildings;
  if (!Array.isArray(buildings)) return false;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b) continue;
    const dx = b.x - x;
    const dz = b.z - z;
    if (Math.hypot(dx, dz) <= maxRadius && predicate(b, dx * dx + dz * dz)) {
      return true;
    }
  }
  return false;
}

/** Deterministically pick the matching unit in `radius` with the lowest simulation index. */
export function findFirstUnitInRadius(
  sim: WorldUnitGridSimLike | null | undefined,
  x: number,
  z: number,
  radius: number,
  predicate: (unit: UnitState) => boolean
): UnitState | null {
  let best: UnitState | null = null;
  let bestIdx = Infinity;
  const useGrid = hasValidUnitGrid(sim);
  forEachUnitInRadius(sim, x, z, radius, (u, idx) => {
    if (!predicate(u)) return false;
    if (!useGrid) {
      best = u;
      return true;
    }
    if (idx < bestIdx) {
      bestIdx = idx;
      best = u;
    }
    return false;
  });
  return best;
}

/** Deterministically find the nearest matching unit within `range` (tie-breaking by lowest `_simIdx`). */
export function findNearestUnitInRange(
  sim: WorldUnitGridSimLike | null | undefined,
  x: number,
  z: number,
  range: number,
  predicate: (unit: UnitState) => boolean
): UnitState | null {
  let target: UnitState | null = null;
  let bestDist = range;
  let bestIdx = Infinity;
  forEachUnitInRadius(sim, x, z, range, (u, idx, distSq) => {
    if (!predicate(u)) return false;
    const d = Math.sqrt(distSq);
    if (d < bestDist || (d === bestDist && idx < bestIdx)) {
      bestDist = d;
      bestIdx = idx;
      target = u;
    }
    return false;
  });
  return target;
}

export interface SensorRevealOptions {
  baseRadius: number;
  unitMaxRadiusMult?: number;
  getUnitRadius?: (unit: UnitState, baseRadius: number, maxRadius: number) => number;
  buildingMaxRadius?: number;
  getBuildingRadius?: (building: BuildingState, baseRadius: number, maxRadius: number) => number;
  isAlly: (teamA: number | undefined, teamB: number | undefined) => boolean;
  isEnemy: (teamA: number | undefined, teamB: number | undefined) => boolean;
}

/** Check whether `(x, z)` owned by `subjectTeam` is revealed to `viewerTeam` (`-1` = any enemy) via recon, radar landmarks, or detectors. */
export function getBuildingEdgeDist(
  wx: number,
  wz: number,
  b: { x: number; z: number; w?: number; h?: number }
): number {
  const halfW = (b.w || 2) * TILE_SIZE * 0.5;
  const halfH = (b.h || 2) * TILE_SIZE * 0.5;
  const dx = Math.max(0, Math.abs(wx - b.x) - halfW);
  const dz = Math.max(0, Math.abs(wz - b.z) - halfH);
  return Math.hypot(dx, dz);
}

export function getLandmarkRadarRadiusTiles(lm: { type?: string; visionRadius?: number }): number {
  const lmCfg = TECH_LANDMARKS[lm.type as keyof typeof TECH_LANDMARKS];
  const cfgRadar =
    lmCfg && 'radarRadiusTiles' in lmCfg && typeof lmCfg.radarRadiusTiles === 'number' ? lmCfg.radarRadiusTiles : 0;
  return lm.visionRadius || cfgRadar;
}

export function isPositionRevealedBySensors(
  sim: WorldSensorSimLike | null | undefined,
  x: number,
  z: number,
  subjectTeam: number,
  viewerTeam: number,
  opts: SensorRevealOptions
): boolean {
  if (!sim) return false;
  const matchesViewer = (ownerTeam: number | undefined): boolean =>
    viewerTeam >= 0 ? opts.isAlly(viewerTeam, ownerTeam) : opts.isEnemy(subjectTeam, ownerTeam);

  const detectMult =
    (sim.strategy?.getDirectiveBonuses?.(subjectTeam) as { detectRadiusMult?: number } | null | undefined)
      ?.detectRadiusMult ?? 1.0;

  // 1. Recon Sweep zones
  const reconZones = sim.reconZones;
  if (Array.isArray(reconZones)) {
    for (let i = 0; i < reconZones.length; i++) {
      const rz = reconZones[i];
      if (!rz || rz.life <= 0 || !matchesViewer(rz.team)) continue;
      const rx = typeof rz.x === 'number' && Number.isFinite(rz.x) ? rz.x : ((rz.tx ?? 0) + 0.5) * TILE_SIZE;
      const rzPos = typeof rz.z === 'number' && Number.isFinite(rz.z) ? rz.z : ((rz.tz ?? 0) + 0.5) * TILE_SIZE;
      const radWorld =
        (typeof rz.radiusWorld === 'number' && Number.isFinite(rz.radiusWorld)
          ? rz.radiusWorld
          : (rz.radiusTiles || 10) * TILE_SIZE) * detectMult;
      if (Math.hypot(x - rx, z - rzPos) <= radWorld) return true;
    }
  }

  // 2. Overwatch Spire & Watch Post radar landmarks
  const landmarks = sim.worldMechanics?.techLandmarks;
  if (Array.isArray(landmarks)) {
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || (lm.owner ?? -1) < 0) continue;
      if (sim.mutators?.sceneRules === false && isNewSceneRuleItem('techLandmark', lm)) continue;
      const radarTiles = getLandmarkRadarRadiusTiles(lm);
      if (radarTiles <= 0 || !matchesViewer(lm.owner)) continue;
      if (Math.hypot(x - lm.x, z - lm.z) <= radarTiles * TILE_SIZE * detectMult) return true;
    }
  }

  // 3. Adjacent detector units & buildings
  const baseSensorR = opts.baseRadius * detectMult;
  const maxUnitR = baseSensorR * (opts.unitMaxRadiusMult ?? 1.0);
  if (
    hasUnitInRadius(sim, x, z, maxUnitR, (u, distSq) => {
      if (u.hp <= 0 || u.garrisonedIn || !matchesViewer(u.team)) return false;
      const r = opts.getUnitRadius ? opts.getUnitRadius(u, baseSensorR, maxUnitR) : baseSensorR;
      return distSq <= r * r;
    })
  ) {
    return true;
  }

  const maxBldR = (opts.buildingMaxRadius ?? opts.baseRadius) * detectMult;
  return hasBuildingInRadius(sim, x, z, maxBldR, (b, distSq) => {
    if (b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || !matchesViewer(b.team)) return false;
    const r = opts.getBuildingRadius ? opts.getBuildingRadius(b, baseSensorR, maxBldR) : baseSensorR;
    return distSq <= r * r;
  });
}

export function applyBuildingDamageFallback(
  sim:
    | { damageBuilding?: (b: any, dmg: number, source: unknown, meta?: Record<string, unknown>) => void }
    | null
    | undefined,
  b: { hp: number },
  dmg: number,
  source: unknown = null,
  meta?: Record<string, unknown>
): void {
  if (typeof sim?.damageBuilding === 'function') {
    sim.damageBuilding(b, dmg, source, meta);
  } else {
    b.hp = Math.max(0, b.hp - dmg);
  }
}

export interface RadialBlastDamageOptions {
  unitFalloffSlope: number;
  useEffRadiusForUnitFalloff?: boolean;
  buildingRadiusPad: (b: BuildingState) => number;
  buildingFalloffSlope: number;
  buildingDamageMult: number;
  unitMeta?: Record<string, unknown>;
  buildingMeta?: Record<string, unknown>;
}

export function applyRadialBlastDamage(
  sim: {
    units?: UnitState[];
    buildings?: BuildingState[];
    damageUnit?: (u: any, dmg: number, source: unknown, meta?: Record<string, unknown>) => void;
    damageBuilding?: (b: any, dmg: number, source: unknown, meta?: Record<string, unknown>) => void;
  },
  wx: number,
  wz: number,
  radius: number,
  baseDamage: number,
  opts: RadialBlastDamageOptions
): void {
  if (Array.isArray(sim.units)) {
    for (let i = sim.units.length - 1; i >= 0; i--) {
      const u = sim.units[i];
      if (!u || u.hp <= 0) continue;
      const effR = radius + (u.radius || 0.5);
      const dist = Math.hypot(u.x - wx, u.z - wz);
      if (dist <= effR) {
        const denom = opts.useEffRadiusForUnitFalloff ? effR : radius;
        const falloff = 1.0 - opts.unitFalloffSlope * clamp(dist / denom, 0, 1);
        applyUnitDamageFallback(sim as never, u, baseDamage * falloff, null, opts.unitMeta);
      }
    }
  }
  if (Array.isArray(sim.buildings)) {
    for (let i = sim.buildings.length - 1; i >= 0; i--) {
      const b = sim.buildings[i];
      if (!b || b.hp <= 0) continue;
      const effR = radius + opts.buildingRadiusPad(b);
      const dist = Math.hypot(b.x - wx, b.z - wz);
      if (dist <= effR) {
        const falloff = 1.0 - opts.buildingFalloffSlope * clamp(dist / effR, 0, 1);
        applyBuildingDamageFallback(sim, b, baseDamage * opts.buildingDamageMult * falloff, null, opts.buildingMeta);
      }
    }
  }
}

export function isTileInSpawnBounds(
  spawnBounds: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>,
  tx: number,
  tz: number
): boolean {
  for (let i = 0; i < spawnBounds.length; i++) {
    const b = spawnBounds[i];
    if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return true;
  }
  return false;
}

export interface ScoredTileCandidate {
  tx: number;
  tz: number;
  score: number;
  minYardDist: number;
}

export function pickScoredTileCandidate(
  candidates: ScoredTileCandidate[],
  fallbacks: ScoredTileCandidate[],
  poolCap: number,
  randInt: (min: number, max: number) => number,
  fallbackCenter: number
): { tx: number; tz: number } {
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    const poolSize = Math.min(poolCap, candidates.length);
    return candidates[randInt(0, poolSize - 1)];
  }
  if (fallbacks.length > 0) {
    fallbacks.sort((a, b) => b.minYardDist - a.minYardDist || b.score - a.score);
    return fallbacks[0];
  }
  return { tx: Math.floor(fallbackCenter), tz: Math.floor(fallbackCenter) };
}

export function forEachWorldRadiusTile(
  anchorX: number,
  anchorZ: number,
  worldRadius: number,
  mapSize: number,
  visit: (idx: number, tx: number, tz: number) => void
): void {
  const r2 = worldRadius * worldRadius;
  const rTiles = Math.ceil(worldRadius / TILE_SIZE);
  const centerTx = Math.floor(anchorX / TILE_SIZE);
  const centerTz = Math.floor(anchorZ / TILE_SIZE);
  const minTx = Math.max(0, centerTx - rTiles);
  const maxTx = Math.min(mapSize - 1, centerTx + rTiles);
  const minTz = Math.max(0, centerTz - rTiles);
  const maxTz = Math.min(mapSize - 1, centerTz + rTiles);
  for (let tz = minTz; tz <= maxTz; tz++) {
    const wz = (tz + 0.5) * TILE_SIZE;
    const row = tz * mapSize;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const wx = (tx + 0.5) * TILE_SIZE;
      if ((wx - anchorX) * (wx - anchorX) + (wz - anchorZ) * (wz - anchorZ) > r2) continue;
      visit(row + tx, tx, tz);
    }
  }
}

export function forEachActiveTechLandmark<T>(
  landmarks: readonly (T | null | undefined)[] | null | undefined,
  hideNewSceneRules: boolean,
  isNewSceneRule: (kind: 'techLandmark', item: { type?: string; kind?: string } | null | undefined) => boolean,
  visit: (lm: T, idx: number) => void
): void {
  if (!landmarks) return;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (!lm || (hideNewSceneRules && isNewSceneRule('techLandmark', lm as { type?: string; kind?: string }))) continue;
    visit(lm, i);
  }
}
