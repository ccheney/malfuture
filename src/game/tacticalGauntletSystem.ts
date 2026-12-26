/**
 * Tactical Gauntlet — Zero-DOM No-Base Commando RTT Mode System & Sector Encounter Director
 *
 * Manages:
 *  - Deterministic SeededRNG state
 *  - Zero-base enforcement helpers (suppresses Yard/building/training while allowing Sapper capture & Skydrop calldowns)
 *  - 3 Strike Loadouts (1P Solo & 2P Co-op split accounting)
 *  - Sector Encounter Director (replaces macro AIController for Gauntlet hostile teams):
 *      * Pre-placed sector garrisons, Sleeper Ambush Pods (`sleeperSystem.ts`), and patrolling squads (`patrolPoints`)
 *      * Strict sector aggro leashes & clean return-to-post when players kite out of range
 *      * Sector alarm countdown & reserve scramble reactivity
 *      * Linked `power` plant -> `obelisk` / `aegis_dome` / `emptower` blackout reactivity
 *  - Pending `skydrop_pad` & checkpoint reinforcement pod queue + `nano_kit` / `nano_gantry` recovery
 *  - Deterministic primary/secondary objective evaluation (`destroy`, `capture`, `reach`, `blackout`) & checkpoints
 *  - Victory (all primary objectives complete) & Defeat (all player combat/specialist units lost and no pending skydrops)
 *  - Deterministic Gold / Silver / Bronze medal scoring
 *  - Save/Restore, Replay v2 keyframes & Host-Authoritative NetSync (`_netVer`)
 */

import { SeededRNG, TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { isSupportVehicle } from './sim/supportOrders.js';
import {
  createModeRng,
  createNetSyncTracker,
  isPlainRecord,
  resetNetSyncTracker,
  resolveModeActiveFlag,
  restoreModeRngState,
  round2,
  updateNetSyncTracker,
  type NetSyncTracker,
} from './modeHelpers.js';
import {
  BUILDINGS,
  TACTICAL_GAUNTLET_CONFIG,
  UNITS,
  getGauntletLoadoutSpec,
  normalizeGauntletCheckpoint,
  normalizeGauntletConfig,
  normalizeGauntletObjective,
} from './config.js';
import type { SimBuildingState, SimUnitState, Simulation } from './simulation.js';
import type { CacheVaultSystem } from './cacheVaultSystem.js';
import type { SleeperEntry, SleeperInput, SleeperSystem } from './sleeperSystem.js';
import type { WorldMechanics } from './worldMechanics.js';
import type {
  GauntletAlarmState,
  GauntletCheckpoint,
  GauntletConfig,
  GauntletLoadoutId,
  GauntletMedal,
  GauntletMedalBreakdown,
  GauntletMedalThresholds,
  GauntletObjective,
  GauntletScript,
  GauntletSectorDef,
  GauntletSectorSummary,
  GauntletState,
  GauntletUnitRole,
} from './types.js';

export interface PendingSkydropEntry {
  id: number;
  team: number;
  x: number;
  z: number;
  remainingSec: number;
  squad: string[];
}

interface ObjectiveTargetMemo {
  buildings: number[];
  units: number[];
  landmarks: Array<number | string>;
  salvage: number[];
  transformers: Array<number | string>;
}

export interface GauntletPoint {
  x: number;
  z: number;
}

export interface GauntletSectorRuntime {
  id: string;
  sectorId: string;
  label: string;
  anchorX: number;
  anchorZ: number;
  radius: number;
  leashRadius: number;
  alarmDurationSec: number;
  alarmState: GauntletAlarmState;
  alarmTimer: number;
  contactHoldSec: number;
  alarmSpotterId: number | null;
  alarmTargetX: number | null;
  alarmTargetZ: number | null;
  reservesScrambled: boolean;
  blackedOut: boolean;
  powerBuildingIds: number[];
  defenseBuildingIds: number[];
}

export interface GauntletPowerLinkRuntime {
  id: string;
  sectorId: string;
  powerTag?: string;
  powerBuildingIds: number[];
  defenseBuildingIds: number[];
  blackedOut: boolean;
}

export interface GauntletUnitOrder {
  unitId: number;
  sectorId: string;
  role: GauntletUnitRole;
  anchorX: number;
  anchorZ: number;
  leashRadius: number;
  patrolPoints: GauntletPoint[];
  patrolIndex: number;
  returning: boolean;
  scrambled: boolean;
  lastHp: number;
}

export interface GauntletSectorSleeperLink {
  sleeperId: number;
  buildingId: number | null;
  sectorId: string;
  sprungNotified: boolean;
}

const r2 = round2;

interface RegisterSectorUnitOptions {
  role?: GauntletUnitRole;
  stance?: string;
  leashRadius?: number;
  anchorX?: number;
  anchorZ?: number;
  patrolPoints?: Array<{ x?: number; z?: number; tx?: number; tz?: number }>;
}

interface SpawnSectorUnitOptions extends RegisterSectorUnitOptions {
  team?: number;
  yaw?: number;
  exactPos?: boolean;
}

function collectTargetBuildingTypes(obj: GauntletObjective): Set<string> {
  const bldTypeSet = new Set<string>();
  if (obj.targetBuildingType) bldTypeSet.add(obj.targetBuildingType);
  if (Array.isArray(obj.targetBuildingTypes)) {
    for (const bt of obj.targetBuildingTypes) bldTypeSet.add(bt);
  }
  return bldTypeSet;
}

function parseTeamIdArray(raw: unknown[]): number[] {
  return raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
}

function parsePendingSkydrops(raw: unknown[]): PendingSkydropEntry[] {
  return raw
    .filter((p): p is PendingSkydropEntry => Boolean(p && typeof p === 'object'))
    .map((p) => ({
      id: Number(p.id) || 1,
      team: Number(p.team) || 0,
      x: Number(p.x) || 0,
      z: Number(p.z) || 0,
      remainingSec: Math.max(0, Number(p.remainingSec) || 0),
      squad: Array.isArray(p.squad) ? p.squad.map(String) : [],
    }));
}

function serializeSectorBase(s: GauntletSectorRuntime) {
  return {
    id: s.id,
    sectorId: s.sectorId || s.id,
    label: s.label,
    anchorX: r2(s.anchorX),
    anchorZ: r2(s.anchorZ),
    radius: r2(s.radius),
    leashRadius: r2(s.leashRadius),
    alarmDurationSec: r2(s.alarmDurationSec),
    alarmState: s.alarmState,
    alarmTimer: r2(s.alarmTimer),
    alarmTargetX: s.alarmTargetX !== null ? r2(s.alarmTargetX) : null,
    alarmTargetZ: s.alarmTargetZ !== null ? r2(s.alarmTargetZ) : null,
    reservesScrambled: s.reservesScrambled,
    blackedOut: s.blackedOut,
    powerBuildingIds: [...s.powerBuildingIds],
    defenseBuildingIds: [...s.defenseBuildingIds],
  };
}

const POWER_DEPENDENT_DEFENSE_TYPES = new Set([
  'obelisk',
  'aegis_dome',
  'emptower',
  'sam',
  'hive',
  'radar',
  'artillery',
]);

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

function distToPatrolLoop(px: number, pz: number, points: ReadonlyArray<GauntletPoint>): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return Math.hypot(px - points[0].x, pz - points[0].z);
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const d = distToSegment(px, pz, a.x, a.z, b.x, b.z);
    if (d < best) best = d;
  }
  return best;
}

function clampPointInsideRadius(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  maxRadius: number
): { x: number; z: number } {
  const dx = px - cx;
  const dz = pz - cz;
  const d = Math.hypot(dx, dz);
  let nx = px;
  let nz = pz;
  if (d > maxRadius && d > 1e-5) {
    const scale = maxRadius / d;
    nx = cx + dx * scale;
    nz = cz + dz * scale;
  }
  return {
    x: clamp(nx, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    z: clamp(nz, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
  };
}

export function resolveGauntletReinforcementSquad(cp: {
  reinforcementType?: string;
  reinforcementSquad?: string[];
}): string[] {
  if (Array.isArray(cp.reinforcementSquad) && cp.reinforcementSquad.length > 0) {
    return cp.reinforcementSquad.filter((t) => typeof t === 'string' && Boolean(UNITS[t]));
  }
  const raw = typeof cp.reinforcementType === 'string' ? cp.reinforcementType.trim().toLowerCase() : '';
  if (!raw || raw === 'none' || raw === 'nano_kit') return [];
  if (raw === 'combined_arms') return ['droid', 'droid', 'rocket', 'engineer'];
  if (raw === 'specops' || raw === 'stealth_specops' || raw === 'recon') return ['skimmer', 'rocket', 'engineer'];
  if (raw === 'heavy_breacher' || raw === 'heavy' || raw === 'armor') return ['tank', 'flamer'];
  if (raw === 'support' || raw === 'specialist') return ['engineer', 'droid', 'rocket'];
  if (raw === 'droid_squad' || raw === 'infantry' || raw === 'skydrop' || raw === 'default') {
    return ['droid', 'droid', 'rocket'];
  }
  if (UNITS[raw]) return [raw];
  return ['droid', 'droid', 'rocket'];
}

export function isGauntletCombatOrSpecialistUnit(
  unit: { type?: string; hp?: number; isSalvager?: boolean } | null | undefined
): boolean {
  if (!unit || (unit.hp ?? 0) <= 0) return false;
  const t = unit.type || '';
  if (t === 'harvester' || t === 'salvager' || unit.isSalvager) return false;
  if (t === 'mcv' || UNITS[t]?.isMcv) return false;
  return true;
}

/**
 * The units the ARMY dock button counts and F2 selects: fighters and their support, never harvesters, salvage
 * crawlers, tow rigs (crane-haulers) or MCVs. Tactical Gauntlet also counts its unarmed specialists.
 */
export function isArmyUnit(
  unit: { type?: string; hp?: number; isSalvager?: boolean; isTowRig?: boolean } | null | undefined,
  gameMode?: string | null
): boolean {
  if (!unit || (unit.hp ?? 0) <= 0) return false;
  if (gameMode === 'tactical_gauntlet') return isGauntletCombatOrSpecialistUnit(unit);
  const t = unit.type || '';
  if (
    t === 'harvester' ||
    t === 'salvager' ||
    unit.isSalvager ||
    t === 'towrig' ||
    unit.isTowRig ||
    UNITS[t]?.isTowRig
  ) {
    return false;
  }
  return isSupportVehicle(t) || Boolean(UNITS[t]?.weapon);
}

/**
 * The units the HARVESTER dock button counts and `I` cycles: Vitrix harvesters and Tow Rigs (Crane-Haulers).
 */
export function isHarvesterDockUnit(
  unit: { type?: string; hp?: number; dead?: boolean; isTowRig?: boolean } | null | undefined
): boolean {
  if (!unit || unit.dead || (unit.hp ?? 0) <= 0) return false;
  const t = unit.type || '';
  return t === 'harvester' || t === 'towrig' || Boolean(unit.isTowRig) || Boolean(UNITS[t]?.isTowRig);
}

/** The scrap collectors the SALVAGE dock button counts and Shift + the harvester key cycles. */
export function isSalvagerDockUnit(
  unit: { type?: string; hp?: number; dead?: boolean; isSalvager?: boolean } | null | undefined
): boolean {
  if (!unit || unit.dead || (unit.hp ?? 0) <= 0) return false;
  return unit.type === 'salvager' || Boolean(unit.isSalvager);
}

export function evaluateGauntletMedal(params: {
  completionTimeSec: number;
  squadAlive: number;
  squadInitial: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  thresholds?: Partial<GauntletMedalThresholds> | null;
}): GauntletMedalBreakdown {
  const def = TACTICAL_GAUNTLET_CONFIG.defaults.medalThresholds;
  const raw = params.thresholds;
  const goldMaxTimeSec =
    typeof raw?.goldMaxTimeSec === 'number' && Number.isFinite(raw.goldMaxTimeSec) && raw.goldMaxTimeSec > 0
      ? raw.goldMaxTimeSec
      : def.goldMaxTimeSec;
  const silverMaxTimeSec =
    typeof raw?.silverMaxTimeSec === 'number' &&
    Number.isFinite(raw.silverMaxTimeSec) &&
    raw.silverMaxTimeSec >= goldMaxTimeSec
      ? raw.silverMaxTimeSec
      : Math.max(goldMaxTimeSec, def.silverMaxTimeSec);
  const goldMinPreservationPct =
    typeof raw?.goldMinPreservationPct === 'number' && Number.isFinite(raw.goldMinPreservationPct)
      ? clamp(raw.goldMinPreservationPct, 0, 100)
      : def.goldMinPreservationPct;
  const silverMinPreservationPct =
    typeof raw?.silverMinPreservationPct === 'number' && Number.isFinite(raw.silverMinPreservationPct)
      ? clamp(raw.silverMinPreservationPct, 0, goldMinPreservationPct)
      : Math.min(goldMinPreservationPct, def.silverMinPreservationPct);
  const goldMinSecondaryPct =
    typeof raw?.goldMinSecondaryPct === 'number' && Number.isFinite(raw.goldMinSecondaryPct)
      ? clamp(raw.goldMinSecondaryPct, 0, 100)
      : def.goldMinSecondaryPct;
  const silverMinSecondaryPct =
    typeof raw?.silverMinSecondaryPct === 'number' && Number.isFinite(raw.silverMinSecondaryPct)
      ? clamp(raw.silverMinSecondaryPct, 0, goldMinSecondaryPct)
      : Math.min(goldMinSecondaryPct, def.silverMinSecondaryPct);

  const completionTimeSec = Math.max(0, r2(params.completionTimeSec));
  const squadInitial = Math.max(1, Math.round(params.squadInitial));
  const squadAlive = Math.max(0, Math.round(params.squadAlive));
  const squadPreservationPct = clamp(Math.round((squadAlive / squadInitial) * 100), 0, 100);
  const secondaryTotal = Math.max(0, Math.round(params.secondaryTotal));
  const secondaryCompleted = clamp(Math.round(params.secondaryCompleted), 0, secondaryTotal);
  const secondaryPct = secondaryTotal > 0 ? Math.round((secondaryCompleted / secondaryTotal) * 100) : 100;

  let medal: GauntletMedal = 'bronze';
  if (
    completionTimeSec <= goldMaxTimeSec &&
    squadPreservationPct >= goldMinPreservationPct &&
    secondaryPct >= goldMinSecondaryPct
  ) {
    medal = 'gold';
  } else if (
    completionTimeSec <= silverMaxTimeSec &&
    squadPreservationPct >= silverMinPreservationPct &&
    secondaryPct >= silverMinSecondaryPct
  ) {
    medal = 'silver';
  }

  const timeBonus = Math.max(0, silverMaxTimeSec - completionTimeSec);
  const score = Math.max(0, Math.round(squadPreservationPct * 10 + secondaryCompleted * 250 + timeBonus));

  return {
    medal,
    completionTimeSec,
    squadAlive,
    squadInitial,
    squadPreservationPct,
    secondaryCompleted,
    secondaryTotal,
    secondaryPct,
    score,
  };
}

export class TacticalGauntletSystem {
  sim: Simulation;
  rng: SeededRNG;
  active: boolean;
  config: GauntletConfig;
  elapsedSec: number;
  playerTeams: number[];
  hostileTeams: number[];
  initialSquadCount: number;
  nextSkydropId: number;
  pendingSkydrops: PendingSkydropEntry[];
  objectives: GauntletObjective[];
  checkpoints: GauntletCheckpoint[];
  seenTargets: Record<string, ObjectiveTargetMemo>;
  sectors: Map<string, GauntletSectorRuntime>;
  powerLinks: GauntletPowerLinkRuntime[];
  unitOrders: Map<number, GauntletUnitOrder>;
  sectorSleepers: GauntletSectorSleeperLink[];
  claimedSkydropPads: string[];
  outcome: 'ongoing' | 'victory' | 'defeat';
  finalMedalBreakdown: GauntletMedalBreakdown | null;
  bootstrapped = false;
  _netVer = 1;
  private _netSync: NetSyncTracker = createNetSyncTracker();

  constructor(sim: Simulation, options: { skipInit?: boolean } = {}) {
    this.sim = sim;
    this.rng = createModeRng(sim.seed, 0x7a6c1943);
    this.active = sim.gameMode === 'tactical_gauntlet';
    this.config = normalizeGauntletConfig(sim.gauntletConfig);
    this.elapsedSec = 0;
    this.playerTeams = [];
    this.hostileTeams = [];
    this.initialSquadCount = getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    this.nextSkydropId = 1;
    this.pendingSkydrops = [];
    this.objectives = this.config.objectives.map((o) => ({ ...o }));
    this.checkpoints = this.config.checkpoints.map((c) => ({ ...c }));
    this.seenTargets = {};
    this.sectors = new Map();
    this.powerLinks = [];
    this.unitOrders = new Map();
    this.sectorSleepers = [];
    this.claimedSkydropPads = [];
    this.outcome = 'ongoing';
    this.finalMedalBreakdown = null;
    this.bootstrapped = false;
    this._netVer = 1;

    this._syncTeamLists();
    if (this.active && !options.skipInit) {
      this.bootstrapGauntlet();
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  private _syncTeamLists(): void {
    const players: number[] = [];
    const hostiles: number[] = [];
    const teams = this.sim.teams || [];
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;
      if (ts.isHuman) players.push(t);
    }
    if (players.length === 0 && teams.length > 0) {
      const p0 = teams[0];
      if (p0 && !p0.isWaveDirector) {
        players.push(0);
        for (let t = 1; t < teams.length; t++) {
          const ts = teams[t];
          if (ts && !ts.isWaveDirector && ts.allianceTeam === p0.allianceTeam) {
            players.push(t);
          }
        }
      }
    }
    for (let t = 0; t < teams.length; t++) {
      const ts = teams[t];
      if (!ts || ts.isWaveDirector) continue;
      if (!players.includes(t)) hostiles.push(t);
    }
    this.playerTeams = players;
    this.hostileTeams = hostiles;
  }

  isPlayerTeam(team: number): boolean {
    return this.playerTeams.includes(team);
  }

  isHostileTeam(team: number): boolean {
    return this.hostileTeams.includes(team);
  }

  managesTeamPowerGrid(team: number): boolean {
    if (!this.active || !this.isHostileTeam(team)) return false;
    if (this.powerLinks.length > 0) return true;
    for (const sector of this.sectors.values()) {
      if (sector.powerBuildingIds.length > 0) return true;
    }
    return false;
  }

  private _resolveWorldCoord(
    spec: { x?: number; z?: number; tx?: number; tz?: number } | null | undefined,
    fallback: { x: number; z: number } = { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 }
  ): GauntletPoint {
    if (!spec) return { x: fallback.x, z: fallback.z };
    let wx = fallback.x;
    let wz = fallback.z;
    if (
      typeof spec.x === 'number' &&
      Number.isFinite(spec.x) &&
      typeof spec.z === 'number' &&
      Number.isFinite(spec.z)
    ) {
      wx = spec.x;
      wz = spec.z;
    } else if (
      typeof spec.tx === 'number' &&
      Number.isFinite(spec.tx) &&
      typeof spec.tz === 'number' &&
      Number.isFinite(spec.tz)
    ) {
      if (typeof this.sim.map?.tileToWorld === 'function') {
        const w = this.sim.map.tileToWorld(spec.tx, spec.tz);
        wx = w.x;
        wz = w.z;
      } else {
        wx = (spec.tx + 0.5) * TILE_SIZE;
        wz = (spec.tz + 0.5) * TILE_SIZE;
      }
    }
    return {
      x: clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
      z: clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE),
    };
  }

  private _findSafeWalkableNear(
    wx: number,
    wz: number,
    team: number,
    maxSteps = 6,
    moveCode = 0
  ): { x: number; z: number } {
    const cx = clamp(wx, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const cz = clamp(wz, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
    const pf = this.sim.pathfinder;
    if (!pf?.isWorldWalkableFast) return { x: cx, z: cz };
    const alliance = this.sim._getAlliance?.(team) ?? team;
    if (moveCode === 2 || pf.isWorldWalkableFast(cx, cz, alliance, moveCode, team)) {
      return { x: cx, z: cz };
    }
    for (let step = 1; step <= maxSteps; step++) {
      const dist = step * TILE_SIZE * 0.75;
      for (let dir = 0; dir < 8; dir++) {
        const ang = (dir / 8) * Math.PI * 2;
        const px = clamp(cx + Math.cos(ang) * dist, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
        const pz = clamp(cz + Math.sin(ang) * dist, TILE_SIZE, WORLD_SIZE - TILE_SIZE);
        if (pf.isWorldWalkableFast(px, pz, alliance, moveCode, team)) {
          return { x: px, z: pz };
        }
      }
    }
    return { x: cx, z: cz };
  }

  bootstrapGauntlet(): void {
    if (!this.active || this.bootstrapped) return;
    this.bootstrapped = true;
    this._syncTeamLists();

    // Zero-base mode: no passive Alloy yard tether trickle
    for (let t = 0; t < this.sim.teams.length; t++) {
      const ts = this.sim.teams[t];
      if (ts) ts.alloyIncome = 0;
    }

    const alive = this.countAlivePlayerSquadUnits();
    if (alive > 0) {
      this.initialSquadCount = alive;
    } else {
      this.initialSquadCount = getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    }

    const mapScript = this.sim.map?.gauntletScript;
    if (mapScript && typeof mapScript === 'object') {
      this.applyGauntletScript(mapScript);
    }

    this.evaluatePowerLinks();
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  defineSector(spec: GauntletSectorDef): GauntletSectorRuntime {
    const defaults = TACTICAL_GAUNTLET_CONFIG.encounterDefaults;
    const id = typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : `sector_${this.sectors.size + 1}`;
    const existing = this.sectors.get(id);
    const anchor = this._resolveWorldCoord(
      spec,
      existing ? { x: existing.anchorX, z: existing.anchorZ } : { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 }
    );
    const radius =
      typeof spec.radius === 'number' && Number.isFinite(spec.radius) && spec.radius > 0
        ? spec.radius
        : (existing?.radius ?? defaults.sectorRadius);
    const leashRadius =
      typeof spec.leashRadius === 'number' && Number.isFinite(spec.leashRadius) && spec.leashRadius > 0
        ? spec.leashRadius
        : (existing?.leashRadius ?? Math.max(radius + 8, defaults.leashRadius));
    const alarmDurationSec =
      typeof spec.alarmDurationSec === 'number' && Number.isFinite(spec.alarmDurationSec) && spec.alarmDurationSec > 0
        ? spec.alarmDurationSec
        : (existing?.alarmDurationSec ?? defaults.alarmDurationSec);

    const sector: GauntletSectorRuntime = existing ?? {
      id,
      sectorId: id,
      label: spec.label || id,
      anchorX: anchor.x,
      anchorZ: anchor.z,
      radius,
      leashRadius,
      alarmDurationSec,
      alarmState: 'calm',
      alarmTimer: 0,
      contactHoldSec: 0,
      alarmSpotterId: null,
      alarmTargetX: null,
      alarmTargetZ: null,
      reservesScrambled: false,
      blackedOut: false,
      powerBuildingIds: [],
      defenseBuildingIds: [],
    };
    sector.label = spec.label || sector.label || id;
    sector.anchorX = anchor.x;
    sector.anchorZ = anchor.z;
    sector.radius = radius;
    sector.leashRadius = leashRadius;
    sector.alarmDurationSec = alarmDurationSec;
    if (Array.isArray(spec.powerBuildingIds)) {
      for (const bid of spec.powerBuildingIds) {
        if (typeof bid === 'number' && !sector.powerBuildingIds.includes(bid)) {
          sector.powerBuildingIds.push(bid);
        }
      }
    }
    if (Array.isArray(spec.defenseBuildingIds)) {
      for (const bid of spec.defenseBuildingIds) {
        if (typeof bid === 'number' && !sector.defenseBuildingIds.includes(bid)) {
          sector.defenseBuildingIds.push(bid);
        }
      }
    }
    this.sectors.set(id, sector);
    this.markNetDirty();
    return sector;
  }

  private _ensureSector(sectorId: string, fallbackPos?: GauntletPoint): GauntletSectorRuntime {
    const existing = this.sectors.get(sectorId);
    if (existing) return existing;
    return this.defineSector({
      id: sectorId,
      x: fallbackPos?.x,
      z: fallbackPos?.z,
    });
  }

  linkPowerToDefenses(
    powerBuildingIds: number | number[],
    defenseBuildingIds: number | number[],
    opts: { sectorId?: string; id?: string; powerTag?: string } = {}
  ): GauntletPowerLinkRuntime {
    const pIds = (Array.isArray(powerBuildingIds) ? powerBuildingIds : [powerBuildingIds]).filter(
      (n) => typeof n === 'number' && Number.isFinite(n)
    );
    const dIds = (Array.isArray(defenseBuildingIds) ? defenseBuildingIds : [defenseBuildingIds]).filter(
      (n) => typeof n === 'number' && Number.isFinite(n)
    );
    const linkId = opts.id || `power_link_${this.powerLinks.length + 1}`;
    const existing = this.powerLinks.find((l) => l.id === linkId);
    if (existing) {
      for (const id of pIds) {
        if (!existing.powerBuildingIds.includes(id)) existing.powerBuildingIds.push(id);
      }
      for (const id of dIds) {
        if (!existing.defenseBuildingIds.includes(id)) existing.defenseBuildingIds.push(id);
      }
      if (opts.sectorId) existing.sectorId = opts.sectorId;
      this.evaluatePowerLinks();
      this.markNetDirty();
      return existing;
    }

    const link: GauntletPowerLinkRuntime = {
      id: linkId,
      sectorId: opts.sectorId || '',
      powerTag: opts.powerTag,
      powerBuildingIds: [...pIds],
      defenseBuildingIds: [...dIds],
      blackedOut: false,
    };
    this.powerLinks.push(link);
    if (opts.sectorId) {
      const sec = this._ensureSector(opts.sectorId);
      for (const id of pIds) {
        if (!sec.powerBuildingIds.includes(id)) sec.powerBuildingIds.push(id);
      }
      for (const id of dIds) {
        if (!sec.defenseBuildingIds.includes(id)) sec.defenseBuildingIds.push(id);
      }
    }
    this.evaluatePowerLinks();
    this.markNetDirty();
    return link;
  }

  private _sleepersSys(): SleeperSystem | null {
    return (this.sim.sleepers as unknown as SleeperSystem | undefined) ?? null;
  }

  private _cachesSys(): CacheVaultSystem | null {
    return (this.sim.caches as unknown as CacheVaultSystem | undefined) ?? null;
  }

  registerSectorSleeper(
    sleeperOrBuildingId: number,
    sectorId: string,
    opts: { graceTimer?: number } = {}
  ): GauntletSectorSleeperLink | null {
    const sleepersSys = this._sleepersSys();
    const sEntry: SleeperEntry | null = sleepersSys?.getSleeperState?.(sleeperOrBuildingId) ?? null;
    if (!sEntry) return null;
    this._ensureSector(sectorId, { x: sEntry.x, z: sEntry.z });
    if (opts.graceTimer !== undefined) {
      sEntry.graceTimer = Math.max(0, opts.graceTimer);
      if (sEntry.graceTimer <= 0 && sEntry.battery > 0 && sEntry.state === 'grace') {
        sEntry.state = 'armed';
        sEntry.stealthed = true;
      }
    }
    if (sEntry.buildingId !== null) {
      const b = this.sim.buildingById?.get(sEntry.buildingId);
      if (b) {
        b.stealthed = sEntry.stealthed && sEntry.exposedTimer <= 0;
        b.sleeperState = sEntry.state;
      }
    }
    const existing = this.sectorSleepers.find((sl) => sl.sleeperId === sEntry.id);
    if (existing) {
      existing.sectorId = sectorId;
      return existing;
    }
    const link: GauntletSectorSleeperLink = {
      sleeperId: sEntry.id,
      buildingId: sEntry.buildingId,
      sectorId,
      sprungNotified: sEntry.state === 'sprung',
    };
    this.sectorSleepers.push(link);
    this.markNetDirty();
    return link;
  }

  spawnSectorBuilding(
    sectorId: string,
    type: string,
    tx: number,
    tz: number,
    opts: {
      team?: number;
      yaw?: number;
      graceTimer?: number;
      powerTag?: string;
      linkedPowerTag?: string;
      linkedPowerIds?: number[];
    } = {}
  ): SimBuildingState | null {
    const team = opts.team ?? this.hostileTeams[0] ?? 1;
    const def = BUILDINGS[type];
    if (!def) return null;
    const cx = (tx + def.w * 0.5) * TILE_SIZE;
    const cz = (tz + def.h * 0.5) * TILE_SIZE;
    const sector = this._ensureSector(sectorId, { x: cx, z: cz });

    const b = this.sim.placeBuilding(team, type, tx, tz, { free: true, instant: true, ignoreInfluence: true });
    if (!b) return null;
    if (typeof opts.yaw === 'number' && Number.isFinite(opts.yaw)) {
      b.turretYaw = opts.yaw;
    }

    if (type === 'sleeper') {
      const sleepersSys = this._sleepersSys();
      const sEntry = sleepersSys?.registerSleeper?.(b) || sleepersSys?.getSleeperState?.(b.id) || null;
      if (sEntry) {
        const grace = opts.graceTimer ?? 0;
        sEntry.graceTimer = Math.max(0, grace);
        sEntry.battery = 100;
        if (sEntry.graceTimer <= 0) {
          sEntry.state = 'armed';
          sEntry.stealthed = true;
        }
        b.stealthed = sEntry.stealthed;
        b.sleeperState = sEntry.state;
        b.sleeperBattery = sEntry.battery;
        this.registerSectorSleeper(sEntry.id, sectorId, { graceTimer: grace });
      }
    } else if (type === 'power' || type === 'geotap') {
      if (!sector.powerBuildingIds.includes(b.id)) {
        sector.powerBuildingIds.push(b.id);
      }
      if (opts.powerTag) {
        const tagLink = this.powerLinks.find((l) => l.powerTag === opts.powerTag);
        if (tagLink) {
          if (!tagLink.powerBuildingIds.includes(b.id)) tagLink.powerBuildingIds.push(b.id);
        } else {
          this.powerLinks.push({
            id: `tag:${opts.powerTag}`,
            sectorId,
            powerTag: opts.powerTag,
            powerBuildingIds: [b.id],
            defenseBuildingIds: [],
            blackedOut: false,
          });
        }
      }
    } else if (POWER_DEPENDENT_DEFENSE_TYPES.has(type) || def.requiresPower) {
      if (!sector.defenseBuildingIds.includes(b.id)) {
        sector.defenseBuildingIds.push(b.id);
      }
      if (opts.linkedPowerTag) {
        const tagLink = this.powerLinks.find((l) => l.powerTag === opts.linkedPowerTag);
        if (tagLink) {
          if (!tagLink.defenseBuildingIds.includes(b.id)) tagLink.defenseBuildingIds.push(b.id);
        } else {
          this.powerLinks.push({
            id: `tag:${opts.linkedPowerTag}`,
            sectorId,
            powerTag: opts.linkedPowerTag,
            powerBuildingIds: [],
            defenseBuildingIds: [b.id],
            blackedOut: false,
          });
        }
      }
      if (Array.isArray(opts.linkedPowerIds) && opts.linkedPowerIds.length > 0) {
        this.linkPowerToDefenses(opts.linkedPowerIds, [b.id], { sectorId });
      }
    }

    this.evaluatePowerLinks();
    this.sim.recalculateEconomy?.();
    this.markNetDirty();
    return b;
  }

  spawnSectorUnit(
    sectorId: string,
    type: string,
    x: number,
    z: number,
    opts: SpawnSectorUnitOptions = {}
  ): SimUnitState | null {
    const def = UNITS[type];
    if (!def) return null;
    const team = opts.team ?? this.hostileTeams[0] ?? 1;
    this._ensureSector(sectorId, { x, z });
    const moveCode = def.flying ? 2 : def.movementClass === 'hover' || def.maglev ? 1 : 0;
    const pos = opts.exactPos ? { x, z } : this._findSafeWalkableNear(x, z, team, 6, moveCode);
    const u = this.sim.spawnUnit(team, type, pos.x, pos.z, opts.yaw ?? 0);
    if (!u) return null;
    this.registerSectorUnit(u.id, sectorId, opts);
    return u;
  }

  registerSectorUnit(unitId: number, sectorId: string, opts: RegisterSectorUnitOptions = {}): GauntletUnitOrder | null {
    const u = this.sim.unitById?.get(unitId) ?? this.sim.units?.find((item) => item.id === unitId);
    if (!u || u.hp <= 0) return null;
    const sector = this._ensureSector(sectorId, { x: u.x, z: u.z });

    const patrolPoints: GauntletPoint[] = Array.isArray(opts.patrolPoints)
      ? opts.patrolPoints.map((p) => this._resolveWorldCoord(p, { x: u.x, z: u.z }))
      : [];

    const role: GauntletUnitRole =
      opts.role || (patrolPoints.length >= 2 ? 'patrol' : u.type === 'leviathan' ? 'boss' : 'garrison');
    const anchorX = typeof opts.anchorX === 'number' && Number.isFinite(opts.anchorX) ? opts.anchorX : u.x;
    const anchorZ = typeof opts.anchorZ === 'number' && Number.isFinite(opts.anchorZ) ? opts.anchorZ : u.z;
    const leashRadius =
      typeof opts.leashRadius === 'number' && Number.isFinite(opts.leashRadius) && opts.leashRadius > 0
        ? opts.leashRadius
        : sector.leashRadius;

    let patrolIndex = 0;
    if (patrolPoints.length >= 2) {
      patrolIndex = Math.hypot(u.x - patrolPoints[0].x, u.z - patrolPoints[0].z) < 1.5 ? 1 % patrolPoints.length : 0;
      const goal = patrolPoints[patrolIndex];
      u.patrolPoints = patrolPoints.map((p) => ({ x: p.x, z: p.z }));
      u.patrolIndex = patrolIndex;
      u.stance = opts.stance || 'aggressive';
      u.guardAnchor = null;
      u.moveGoal = { x: goal.x, z: goal.z };
      u.attackMove = true;
      u.state = 'ATTACK_MOVE';
      u.path = this.sim._computePathForUnit(u, goal.x, goal.z);
    } else {
      u.patrolPoints = [];
      u.patrolIndex = 0;
      u.stance = opts.stance || 'guard';
      u.guardAnchor = { x: anchorX, z: anchorZ };
    }

    const order: GauntletUnitOrder = {
      unitId: u.id,
      sectorId,
      role,
      anchorX,
      anchorZ,
      leashRadius,
      patrolPoints,
      patrolIndex,
      returning: false,
      scrambled: false,
      lastHp: u.hp,
    };
    this.unitOrders.set(u.id, order);
    this.markNetDirty();
    return order;
  }

  assignPatrolRoute(
    unitIds: number | number[],
    patrolPoints: Array<{ x?: number; z?: number; tx?: number; tz?: number }>,
    opts: { sectorId?: string; leashRadius?: number; stance?: string } = {}
  ): void {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    if (patrolPoints.length < 2) return;
    for (const id of ids) {
      const existing = this.unitOrders.get(id);
      const u = this.sim.unitById?.get(id);
      const sectorId =
        opts.sectorId || existing?.sectorId || (u ? `sector_${Math.round(u.x)}_${Math.round(u.z)}` : 'sector_1');
      this.registerSectorUnit(id, sectorId, {
        role: existing?.role || 'patrol',
        leashRadius: opts.leashRadius ?? existing?.leashRadius,
        stance: opts.stance || 'aggressive',
        patrolPoints,
      });
    }
  }

  applyGauntletScript(script: GauntletScript | null | undefined): void {
    if (!script || typeof script !== 'object') return;

    if (typeof script.operationId === 'string' && script.operationId.trim() && this.config.operationId === 'custom') {
      this.config.operationId = script.operationId.trim();
    }
    if (script.medalThresholds && !this.sim.gauntletConfig?.medalThresholds) {
      this.config.medalThresholds = normalizeGauntletConfig({
        ...this.config,
        medalThresholds: { ...this.config.medalThresholds, ...script.medalThresholds },
      }).medalThresholds;
    }

    if (this.objectives.length === 0 && Array.isArray(script.objectives) && script.objectives.length > 0) {
      this.setObjectives(script.objectives);
    }
    if (this.checkpoints.length === 0 && Array.isArray(script.checkpoints) && script.checkpoints.length > 0) {
      this.setCheckpoints(script.checkpoints);
    }

    if (Array.isArray(script.blownBridgeIds) && this.sim.worldMechanics?.destroyBridge) {
      const wm = this.sim.worldMechanics as unknown as WorldMechanics;
      const fxLen = this.sim.effects?.length ?? 0;
      const popLen = this.sim.popups?.length ?? 0;
      const audLen = this.sim._audioEvents?.length ?? 0;
      const netLen = this.sim._netEvents?.length ?? 0;
      for (const bid of script.blownBridgeIds) {
        wm.destroyBridge(bid);
      }
      if (this.sim.effects) this.sim.effects.length = fxLen;
      if (this.sim.popups) this.sim.popups.length = popLen;
      if (this.sim._audioEvents) this.sim._audioEvents.length = audLen;
      if (this.sim._netEvents) this.sim._netEvents.length = netLen;
    }

    if (Array.isArray(script.sectors)) {
      for (const sec of script.sectors) {
        if (sec && sec.id) this.defineSector(sec);
      }
    }

    const routeMap = new Map<string, { sectorId: string; points: GauntletPoint[]; leashRadius?: number }>();
    if (Array.isArray(script.patrolRoutes)) {
      for (const r of script.patrolRoutes) {
        if (!r || !r.id || !Array.isArray(r.points) || r.points.length < 2) continue;
        const pts = r.points.map((p) => this._resolveWorldCoord(p));
        routeMap.set(r.id, {
          sectorId: r.sectorId || 'sector_1',
          points: pts,
          leashRadius: r.leashRadius,
        });
      }
    }

    if (Array.isArray(script.enemyPlacements)) {
      for (const pl of script.enemyPlacements) {
        if (!pl || !pl.type) continue;
        const sectorId = pl.sectorId || 'sector_1';
        const team = pl.team ?? this.hostileTeams[0] ?? 1;

        if (pl.kind === 'building' || pl.kind === 'sleeper') {
          if (typeof pl.tx === 'number' && typeof pl.tz === 'number') {
            this.spawnSectorBuilding(sectorId, pl.type, pl.tx, pl.tz, {
              team,
              yaw: pl.yaw,
              graceTimer: pl.graceTimer,
              powerTag: pl.powerTag,
              linkedPowerTag: pl.linkedPowerTag,
            });
          } else if (pl.kind === 'sleeper') {
            const pos = this._resolveWorldCoord(pl);
            this._ensureSector(sectorId, pos);
            const sleeperInput: SleeperInput = {
              team,
              x: pos.x,
              z: pos.z,
              graceTimer: pl.graceTimer ?? 0,
              battery: 100,
            };
            const sEntry = this._sleepersSys()?.registerSleeper?.(sleeperInput) ?? null;
            if (sEntry) {
              this.registerSectorSleeper(sEntry.id, sectorId, { graceTimer: pl.graceTimer ?? 0 });
            }
          }
          continue;
        }

        if (pl.kind === 'garrison_unit') {
          const pos = this._resolveWorldCoord(pl);
          const u = this.sim.spawnUnit(team, pl.type, pos.x, pos.z, pl.yaw ?? 0);
          if (u && this.sim.worldMechanics) {
            (this.sim.worldMechanics as unknown as WorldMechanics).enterGarrison(u, pl.garrisonId ?? null);
          }
          continue;
        }

        // Default: unit placement
        const pos = this._resolveWorldCoord(pl);
        const route = pl.patrolRouteId ? routeMap.get(pl.patrolRouteId) : undefined;
        const patrolPoints =
          Array.isArray(pl.patrolPoints) && pl.patrolPoints.length >= 2
            ? pl.patrolPoints.map((p) => this._resolveWorldCoord(p, pos))
            : route?.points;
        this.spawnSectorUnit(sectorId, pl.type, pos.x, pos.z, {
          team,
          yaw: pl.yaw,
          role: pl.role || (patrolPoints ? 'patrol' : pl.type === 'leviathan' ? 'boss' : 'garrison'),
          stance: pl.stance,
          leashRadius: pl.leashRadius ?? route?.leashRadius,
          patrolPoints,
        });
      }
    }

    if (Array.isArray(script.powerLinks)) {
      for (const link of script.powerLinks) {
        if (!link) continue;
        this.linkPowerToDefenses(link.powerBuildingIds || [], link.defenseBuildingIds || [], {
          id: link.id,
          sectorId: link.sectorId,
          powerTag: link.powerTag,
        });
      }
    }

    const cachesSys = this._cachesSys();
    if (Array.isArray(script.caches) && cachesSys?.spawnCache) {
      for (const c of script.caches) {
        if (!c || !c.kind) continue;
        const pos = this._resolveWorldCoord(c);
        cachesSys.spawnCache(c.kind, pos.x, pos.z, { isDropPod: false });
      }
    }

    this.evaluatePowerLinks();
  }

  private _isPowerNodeOnlineForHostiles(buildingId: number): boolean {
    const b =
      this.sim.buildingById?.get(buildingId) ?? this.sim.buildings?.find((item) => item && item.id === buildingId);
    if (!b || b.hp <= 0 || b._deadHandled) return false;
    if (!this.isHostileTeam(b.team)) return false;
    if (b.poweredOff) return false;
    if ((b.empTimer || 0) > 1.5) return false;
    if (this.sim.strategy?.isBuildingSabotaged?.(b)) return false;
    return true;
  }

  onPowerGridChanged(): void {
    if (!this.active) return;
    this.evaluatePowerLinks();
  }

  syncBuildingBlackoutFlags(): void {
    if (!this.active) return;
    this._applyBlackoutFlagsToBuildings(false);
  }

  evaluatePowerLinks(): void {
    if (!this.active) return;

    let changed = false;
    let newlyBlackedOutPos: GauntletPoint | null = null;

    // 1. Evaluate explicit powerLinks
    for (let i = 0; i < this.powerLinks.length; i++) {
      const link = this.powerLinks[i];
      if (!link || link.powerBuildingIds.length === 0) continue;
      const anyOnline = link.powerBuildingIds.some((id) => this._isPowerNodeOnlineForHostiles(id));
      const nextBlackout = !anyOnline;
      if (nextBlackout !== link.blackedOut) {
        link.blackedOut = nextBlackout;
        changed = true;
        if (nextBlackout && !newlyBlackedOutPos && link.defenseBuildingIds.length > 0) {
          const b = this.sim.buildingById?.get(link.defenseBuildingIds[0]);
          if (b) newlyBlackedOutPos = { x: b.x, z: b.z };
        }
      }
    }

    // 2. Evaluate sector-level powerBuildingIds
    for (const sector of this.sectors.values()) {
      let nextBlackout = false;
      if (sector.powerBuildingIds.length > 0) {
        const anyOnline = sector.powerBuildingIds.some((id) => this._isPowerNodeOnlineForHostiles(id));
        nextBlackout = !anyOnline;
      } else {
        const secLinks = this.powerLinks.filter((l) => l.sectorId === sector.id && l.powerBuildingIds.length > 0);
        if (secLinks.length > 0 && secLinks.every((l) => l.blackedOut)) {
          nextBlackout = true;
        }
      }
      if (nextBlackout !== sector.blackedOut) {
        sector.blackedOut = nextBlackout;
        changed = true;
        if (nextBlackout && !newlyBlackedOutPos) {
          newlyBlackedOutPos = { x: sector.anchorX, z: sector.anchorZ };
        }
      }
    }

    const flagsChanged = this._applyBlackoutFlagsToBuildings(true);
    if (changed || flagsChanged) {
      if (newlyBlackedOutPos) {
        const lt = this.sim.localTeam ?? 0;
        this.sim.popups?.push({
          text: 'SECTOR POWER BLACKOUT!',
          textKey: 'gauntlet.sectorBlackout',
          x: newlyBlackedOutPos.x,
          y: (this.sim.map?.getHeightAtWorld?.(newlyBlackedOutPos.x, newlyBlackedOutPos.z) ?? 0) + 3.4,
          z: newlyBlackedOutPos.z,
          team: lt >= 0 ? lt : 0,
          color: '#3ef7ff',
          life: 1.8,
          maxLife: 1.8,
        });
      }
      this.markNetDirty();
    }
  }

  private _applyBlackoutFlagsToBuildings(allowRestoreOnline: boolean): boolean {
    let anyChanged = false;
    const defensePowerState = new Map<number, boolean>();

    const recordDefense = (defId: number, isPowered: boolean) => {
      const prev = defensePowerState.get(defId);
      // If any link feeding a defense is still powered, it stays online; only black out when all feeding links are down
      defensePowerState.set(defId, prev === undefined ? isPowered : prev || isPowered);
    };

    for (let i = 0; i < this.powerLinks.length; i++) {
      const link = this.powerLinks[i];
      if (!link || link.powerBuildingIds.length === 0) continue;
      for (const defId of link.defenseBuildingIds) {
        recordDefense(defId, !link.blackedOut);
      }
    }

    for (const sector of this.sectors.values()) {
      if (sector.powerBuildingIds.length === 0) continue;
      for (const defId of sector.defenseBuildingIds) {
        // Only apply sector-level power if defense isn't already explicitly governed by an explicit powerLink
        const hasExplicitLink = this.powerLinks.some(
          (l) => l.powerBuildingIds.length > 0 && l.defenseBuildingIds.includes(defId)
        );
        if (!hasExplicitLink) {
          recordDefense(defId, !sector.blackedOut);
        }
      }
    }

    for (const [defId, isPowered] of defensePowerState.entries()) {
      const b = this.sim.buildingById?.get(defId) ?? this.sim.buildings?.find((item) => item && item.id === defId);
      if (!b || b.hp <= 0 || !this.isHostileTeam(b.team)) continue;
      const shouldBeOff = !isPowered;
      if (shouldBeOff) {
        if (!b.poweredOff || !b.lowPower) anyChanged = true;
        b.poweredOff = true;
        b.lowPower = true;
        b.charge = 0;
      } else if (allowRestoreOnline && (b.poweredOff || b.lowPower)) {
        b.poweredOff = false;
        b.lowPower = false;
        anyChanged = true;
      }
    }

    return anyChanged;
  }

  private _updateSectorSleepers(): void {
    const sleepers = this.sim.sleepers?.sleepers;
    if (!Array.isArray(sleepers) || sleepers.length === 0) return;

    // Keep pre-placed hostile Gauntlet sleepers from silently decaying to depleted before players arrive
    for (let i = 0; i < sleepers.length; i++) {
      const s = sleepers[i];
      if (!s || !this.isHostileTeam(s.team)) continue;
      if (s.state === 'armed') {
        s.battery = 100;
      }
    }

    for (let i = 0; i < this.sectorSleepers.length; i++) {
      const link = this.sectorSleepers[i];
      if (!link || link.sprungNotified) continue;
      const s = sleepers.find((item) => item && item.id === link.sleeperId);
      if (!s) continue;
      if (s.state === 'sprung') {
        link.sprungNotified = true;
        const sector = this.sectors.get(link.sectorId);
        if (sector) {
          const clamped = clampPointInsideRadius(s.x, s.z, sector.anchorX, sector.anchorZ, sector.leashRadius);
          sector.alarmTargetX = clamped.x;
          sector.alarmTargetZ = clamped.z;
          sector.contactHoldSec = Math.max(
            sector.contactHoldSec,
            TACTICAL_GAUNTLET_CONFIG.encounterDefaults.contactHoldSec
          );
          if (sector.alarmState === 'calm') {
            sector.alarmState = 'alerting';
            sector.alarmTimer = Math.max(sector.alarmTimer, 0);
          }
          this.markNetDirty();
        }
      }
    }
  }

  /** A linked building can report the same contact as a patrol. Use only
   * targets acquired by the normal simulation, including concealment checks. */
  onDefenseContact(building: SimBuildingState, target: SimUnitState): void {
    if (!this.active || !this.isHostileTeam(building.team) || !this.isPlayerTeam(target.team)) return;
    for (const sector of this.sectors.values()) {
      if (sector.alarmState === 'alarmed' || !sector.defenseBuildingIds.includes(building.id)) continue;
      if (Math.hypot(target.x - sector.anchorX, target.z - sector.anchorZ) > sector.leashRadius) continue;
      sector.alarmSpotterId = building.id;
      sector.alarmTargetX = target.x;
      sector.alarmTargetZ = target.z;
      sector.contactHoldSec = TACTICAL_GAUNTLET_CONFIG.encounterDefaults.contactHoldSec;
    }
  }

  private _updateSectorAlarms(dt: number): void {
    const units = this.sim.units || [];
    const contactHoldDefault = TACTICAL_GAUNTLET_CONFIG.encounterDefaults.contactHoldSec;

    // Prune dead unit orders
    for (const [unitId, order] of this.unitOrders.entries()) {
      const u = this.sim.unitById?.get(unitId);
      if (!u || u.hp <= 0) {
        this.unitOrders.delete(unitId);
        const sec = this.sectors.get(order.sectorId);
        if (sec && sec.alarmSpotterId === unitId) {
          sec.alarmSpotterId = null;
        }
      }
    }

    for (const sector of this.sectors.values()) {
      const sectorUnits: Array<{ u: SimUnitState; order: GauntletUnitOrder }> = [];
      for (const order of this.unitOrders.values()) {
        if (order.sectorId !== sector.id) continue;
        const u = this.sim.unitById?.get(order.unitId);
        if (u && u.hp > 0) sectorUnits.push({ u, order });
      }

      // Find visible player units within sector leash
      const playersInSector = this._findPlayerUnitsInSector(units, sector);

      let activeSpotter: SimUnitState | null = null;
      let spottedTarget: SimUnitState | null = null;
      let tookContactThisTick = false;

      for (let i = 0; i < sectorUnits.length; i++) {
        const { u, order } = sectorUnits[i];
        const damaged = u.hp < order.lastHp - 0.01;
        order.lastHp = u.hp;
        if (damaged) {
          tookContactThisTick = true;
          if (!activeSpotter) activeSpotter = u;
        }

        const sightWorld =
          order.role === 'reserve'
            ? u.weapon
              ? u.weapon.range + 2
              : 10
            : Math.max((u.sight || 8) * TILE_SIZE, u.weapon ? u.weapon.range + 4 : 16);
        for (let pi = 0; pi < playersInSector.length; pi++) {
          const pu = playersInSector[pi];
          if (this.sim.hazards?.isUnitConcealed?.(pu, u.team)) continue;
          if (Math.hypot(pu.x - u.x, pu.z - u.z) <= sightWorld) {
            spottedTarget = pu;
            activeSpotter = u;
            break;
          }
        }
      }

      // Losing power cuts a building's contact the same way losing a patrol does.
      const spotter = sector.alarmSpotterId;
      const prevSpotterAlive =
        spotter != null &&
        (sector.defenseBuildingIds.includes(spotter)
          ? this._isPowerNodeOnlineForHostiles(spotter) && !this.sim.buildingById.get(spotter)?.lowPower
          : (this.sim.unitById.get(spotter)?.hp ?? 0) > 0);

      if (spottedTarget) {
        const clamped = clampPointInsideRadius(
          spottedTarget.x,
          spottedTarget.z,
          sector.anchorX,
          sector.anchorZ,
          sector.leashRadius
        );
        sector.alarmTargetX = clamped.x;
        sector.alarmTargetZ = clamped.z;
        sector.contactHoldSec = contactHoldDefault;
        if (activeSpotter) sector.alarmSpotterId = activeSpotter.id;
      } else if (tookContactThisTick && activeSpotter) {
        let nearestPlayer: SimUnitState | null = null;
        let bestD = Infinity;
        for (let pi = 0; pi < playersInSector.length; pi++) {
          const pu = playersInSector[pi];
          const d = Math.hypot(pu.x - activeSpotter.x, pu.z - activeSpotter.z);
          if (d < bestD) {
            bestD = d;
            nearestPlayer = pu;
          }
        }
        const tx = nearestPlayer ? nearestPlayer.x : activeSpotter.x;
        const tz = nearestPlayer ? nearestPlayer.z : activeSpotter.z;
        const clamped = clampPointInsideRadius(tx, tz, sector.anchorX, sector.anchorZ, sector.leashRadius);
        sector.alarmTargetX = clamped.x;
        sector.alarmTargetZ = clamped.z;
        sector.contactHoldSec = contactHoldDefault;
        sector.alarmSpotterId = activeSpotter.id;
      } else {
        if (!prevSpotterAlive) {
          // Spotter was eliminated before completing alarm and no other unit has contact
          sector.alarmSpotterId = null;
          sector.contactHoldSec = 0;
        } else {
          sector.contactHoldSec = Math.max(0, sector.contactHoldSec - dt);
        }
      }

      const hasAliveContact = Boolean(
        spottedTarget || (tookContactThisTick && activeSpotter) || (prevSpotterAlive && sector.contactHoldSec > 0)
      );

      if (sector.alarmState === 'calm') {
        if (hasAliveContact) {
          sector.alarmState = 'alerting';
          sector.alarmTimer = dt;
          if (sector.alarmTimer >= sector.alarmDurationSec) {
            this._triggerSectorAlarm(sector);
          }
          this.markNetDirty();
        }
      } else if (sector.alarmState === 'alerting') {
        if (hasAliveContact) {
          sector.alarmTimer += dt;
          if (sector.alarmTimer >= sector.alarmDurationSec) {
            this._triggerSectorAlarm(sector);
          }
        } else {
          sector.alarmTimer = Math.max(0, sector.alarmTimer - dt * 2.0);
          if (sector.alarmTimer <= 0) {
            sector.alarmState = 'calm';
            sector.alarmSpotterId = null;
            this.markNetDirty();
          }
        }
      }
    }
  }

  private _triggerSectorAlarm(sector: GauntletSectorRuntime): void {
    sector.alarmState = 'alarmed';
    sector.alarmTimer = sector.alarmDurationSec;
    this._scrambleSectorReserves(sector);
    const tx = sector.alarmTargetX ?? sector.anchorX;
    const tz = sector.alarmTargetZ ?? sector.anchorZ;
    this.sim.pushAlertPing?.('alarm', tx, tz, `${sector.label.toUpperCase()} ALARM!`, undefined, 5.0, {
      textKey: 'gauntlet.sectorAlarmPing',
      textParams: { sector: sector.label.toUpperCase(), sectorId: sector.sectorId || sector.id },
    });
    this.sim.popups?.push({
      text: 'SECTOR ALARM!',
      textKey: 'gauntlet.sectorAlarm',
      textParams: { sectorId: sector.sectorId || sector.id },
      x: tx,
      y: (this.sim.map?.getHeightAtWorld?.(tx, tz) ?? 0) + 3.2,
      z: tz,
      team: this.sim.localTeam ?? 0,
      color: '#ff9c38',
      life: 1.8,
      maxLife: 1.8,
    });
    this.markNetDirty();
  }

  private _scrambleSectorReserves(sector: GauntletSectorRuntime): void {
    sector.reservesScrambled = true;
    const rawX = sector.alarmTargetX ?? sector.anchorX;
    const rawZ = sector.alarmTargetZ ?? sector.anchorZ;
    const targetPos = clampPointInsideRadius(rawX, rawZ, sector.anchorX, sector.anchorZ, sector.leashRadius);

    for (const order of this.unitOrders.values()) {
      if (order.sectorId !== sector.id) continue;
      if (order.role !== 'reserve' && order.role !== 'patrol') continue;
      const u = this.sim.unitById?.get(order.unitId);
      if (!u || u.hp <= 0) continue;
      order.scrambled = true;
      order.returning = false;
      u.stance = 'aggressive';
      u.attackMove = true;
      u.moveGoal = { x: targetPos.x, z: targetPos.z };
      u.state = 'ATTACK_MOVE';
      u.path = this.sim._computePathForUnit(u, targetPos.x, targetPos.z);
    }
  }

  private _updateUnitEncounters(): void {
    const units = this.sim.units || [];

    for (const [unitId, order] of this.unitOrders.entries()) {
      const u = this.sim.unitById?.get(unitId);
      const sector = this.sectors.get(order.sectorId);
      if (!u || u.hp <= 0 || !sector) {
        this.unitOrders.delete(unitId);
        continue;
      }

      const distToSector = Math.hypot(u.x - sector.anchorX, u.z - sector.anchorZ);
      const hasPatrol = order.patrolPoints.length >= 2;
      const distToAnchor = Math.hypot(u.x - order.anchorX, u.z - order.anchorZ);
      const distToLoop = hasPatrol ? distToPatrolLoop(u.x, u.z, order.patrolPoints) : distToAnchor;

      // Enforce strict target leash: drop targets outside sector/unit leash + weapon range
      if (u.attackTargetId != null) {
        const tgt = this.sim.findEntityById(u.attackTargetId);
        if (tgt && tgt.hp > 0) {
          const effRange = u.weapon ? this.sim._getEffectiveRange(u.team, u.weapon, u) : 0;
          const tgtDistSector = Math.hypot(tgt.x - sector.anchorX, tgt.z - sector.anchorZ);
          const tgtDistHome = hasPatrol
            ? distToPatrolLoop(tgt.x, tgt.z, order.patrolPoints)
            : Math.hypot(tgt.x - order.anchorX, tgt.z - order.anchorZ);
          if (
            tgtDistSector > sector.leashRadius + effRange ||
            (!order.scrambled && tgtDistHome > order.leashRadius + effRange)
          ) {
            u.attackTargetId = null;
          }
        }
      }

      const exceededLeash = order.scrambled
        ? distToSector > sector.leashRadius
        : distToSector > sector.leashRadius || distToLoop > order.leashRadius;

      const returnGoal: GauntletPoint = hasPatrol
        ? order.patrolPoints[order.patrolIndex % order.patrolPoints.length]
        : { x: order.anchorX, z: order.anchorZ };

      if (exceededLeash) {
        this._orderUnitReturnToGoal(u, order, returnGoal);
        continue;
      }

      if (order.returning) {
        const distToReturn = Math.hypot(u.x - returnGoal.x, u.z - returnGoal.z);
        if (distToReturn <= 2.5) {
          order.returning = false;
          if (hasPatrol) {
            u.patrolPoints = order.patrolPoints.map((p) => ({ x: p.x, z: p.z }));
            u.patrolIndex = order.patrolIndex % order.patrolPoints.length;
            this._orderPatrolAttackMove(u, u.patrolPoints[u.patrolIndex]);
          } else {
            u.state = 'IDLE';
            u.path = [];
            u.moveGoal = null;
            u.vx = 0;
            u.vz = 0;
          }
        } else {
          u.attackTargetId = null;
          u.attackMove = false;
          u.state = 'MOVING';
          u.moveGoal = { x: returnGoal.x, z: returnGoal.z };
          if (u.path.length === 0 || this.sim.tick % 12 === 0) {
            u.path = this.sim._computePathForUnit(u, returnGoal.x, returnGoal.z);
          }
        }
        continue;
      }

      if (order.scrambled && sector.alarmState === 'alarmed') {
        const playerInSector = this._findPlayerUnitsInSector(units, sector, true).length > 0;
        if (!playerInSector) {
          this._orderUnitReturnToGoal(u, order, returnGoal);
        } else if (u.state === 'IDLE' && sector.alarmTargetX != null && sector.alarmTargetZ != null) {
          const clamped = clampPointInsideRadius(
            sector.alarmTargetX,
            sector.alarmTargetZ,
            sector.anchorX,
            sector.anchorZ,
            sector.leashRadius
          );
          u.attackMove = true;
          u.moveGoal = { x: clamped.x, z: clamped.z };
          u.state = 'ATTACK_MOVE';
          u.path = this.sim._computePathForUnit(u, clamped.x, clamped.z);
        }
        continue;
      }

      // Patrol loop maintenance
      if (hasPatrol) {
        if (!Array.isArray(u.patrolPoints) || u.patrolPoints.length < 2) {
          u.patrolPoints = order.patrolPoints.map((p) => ({ x: p.x, z: p.z }));
        }
        order.patrolIndex = (u.patrolIndex || 0) % order.patrolPoints.length;
        if (u.state === 'IDLE') {
          this._orderPatrolAttackMove(u, order.patrolPoints[order.patrolIndex]);
        } else if (u.state === 'ATTACK_MOVE' && (u.stuckTimer || 0) > 2.5) {
          u.patrolIndex = (order.patrolIndex + 1) % order.patrolPoints.length;
          order.patrolIndex = u.patrolIndex;
          u.stuckTimer = 0;
          const goal = order.patrolPoints[order.patrolIndex];
          u.moveGoal = { x: goal.x, z: goal.z };
          u.path = this.sim._computePathForUnit(u, goal.x, goal.z);
        }
      }
    }
  }

  private _findPlayerUnitsInSector(
    units: SimUnitState[],
    sector: GauntletSectorRuntime,
    stopAtFirst = false
  ): SimUnitState[] {
    const found: SimUnitState[] = [];
    for (let i = 0; i < units.length; i++) {
      const pu = units[i];
      if (!pu || pu.hp <= 0 || !this.isPlayerTeam(pu.team)) continue;
      if (Math.hypot(pu.x - sector.anchorX, pu.z - sector.anchorZ) <= sector.leashRadius) {
        found.push(pu);
        if (stopAtFirst) break;
      }
    }
    return found;
  }

  private _orderUnitReturnToGoal(u: SimUnitState, order: GauntletUnitOrder, returnGoal: GauntletPoint): void {
    order.returning = true;
    order.scrambled = false;
    u.attackTargetId = null;
    u.attackMove = false;
    u.moveGoal = { x: returnGoal.x, z: returnGoal.z };
    u.state = 'MOVING';
    u.path = this.sim._computePathForUnit(u, returnGoal.x, returnGoal.z);
  }

  private _orderPatrolAttackMove(u: SimUnitState, goal: GauntletPoint): void {
    u.stance = 'aggressive';
    u.attackMove = true;
    u.moveGoal = { x: goal.x, z: goal.z };
    u.state = 'ATTACK_MOVE';
    u.path = this.sim._computePathForUnit(u, goal.x, goal.z);
  }

  private _applyNanoKitRecovery(wx: number, wz: number, radius: number, team: number): number {
    const units = this.sim.units || [];
    let buffed = 0;
    const effRadius = Math.max(radius, 8.0);
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || !this.sim.isAllyTeam?.(team, u.team)) continue;
      if (Math.hypot(u.x - wx, u.z - wz) <= effRadius) {
        u.hp = u.maxHp;
        u.overshield = Math.max((u.overshield as number) || 0, Math.round(u.maxHp * 0.35));
        u.overshieldTimer = Math.max((u.overshieldTimer as number) || 0, 15.0);
        buffed++;
      }
    }
    if (buffed > 0) {
      this.sim.popups?.push({
        text: buffed > 1 ? `NANO-KIT RECOVERY (${buffed})!` : 'NANO-KIT RECOVERY!',
        textKey: buffed > 1 ? 'gauntlet.nanoKitRecoveryCount' : 'gauntlet.nanoKitRecovery',
        ...(buffed > 1 ? { textParams: { count: buffed } } : {}),
        x: wx,
        y: (this.sim.map?.getHeightAtWorld?.(wx, wz) ?? 0) + 3.0,
        z: wz,
        team,
        color: '#3ef7ff',
        life: 1.6,
        maxLife: 1.6,
      });
    }
    return buffed;
  }

  private _getCuratedLandmarkSkydropSquad(): string[] {
    if (this.config.loadout === 'stealth_specops') return ['purge', 'rocket', 'engineer'];
    if (this.config.loadout === 'heavy_breacher') return ['droid', 'flamer', 'rocket'];
    return ['droid', 'droid', 'rocket'];
  }

  countAlivePlayerSquadUnits(): number {
    let count = 0;
    const units = this.sim.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || !this.isPlayerTeam(u.team)) continue;
      if (isGauntletCombatOrSpecialistUnit(u)) count++;
    }
    const garrisons = this.sim.worldMechanics?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const g = garrisons[i];
      if (!g || g.destroyed || !Array.isArray(g.occupants)) continue;
      for (let j = 0; j < g.occupants.length; j++) {
        const occ = g.occupants[j] as { team?: number; type?: string; hp?: number; isSalvager?: boolean } | null;
        if (!occ || typeof occ.team !== 'number' || !this.isPlayerTeam(occ.team)) continue;
        if (isGauntletCombatOrSpecialistUnit({ type: occ.type, hp: occ.hp ?? 1, isSalvager: occ.isSalvager })) {
          count++;
        }
      }
    }
    return count;
  }

  getPreservationPct(): number {
    const alive = this.countAlivePlayerSquadUnits();
    return clamp(Math.round((alive / Math.max(1, this.initialSquadCount)) * 100), 0, 100);
  }

  setObjectives(objectives: Array<Partial<GauntletObjective>>): void {
    const normalized: GauntletObjective[] = [];
    for (let i = 0; i < objectives.length; i++) {
      const obj = normalizeGauntletObjective(objectives[i], i);
      if (obj) normalized.push(obj);
    }
    this.objectives = normalized;
    this.config.objectives = normalized.map((o) => ({ ...o }));
    this.seenTargets = {};
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  addObjective(raw: Partial<GauntletObjective>): GauntletObjective | null {
    const obj = normalizeGauntletObjective(raw, this.objectives.length);
    if (!obj) return null;
    this.objectives.push(obj);
    this.config.objectives.push({ ...obj });
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
    return obj;
  }

  setCheckpoints(checkpoints: Array<Partial<GauntletCheckpoint>>): void {
    const normalized: GauntletCheckpoint[] = [];
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = normalizeGauntletCheckpoint(checkpoints[i], i);
      if (cp) normalized.push(cp);
    }
    this.checkpoints = normalized;
    this.config.checkpoints = normalized.map((c) => ({ ...c }));
    this.evaluateObjectivesAndCheckpoints();
    this.markNetDirty();
  }

  queueSkydrop(
    team: number,
    x: number,
    z: number,
    delaySec = 2.0,
    squad: readonly string[] = ['droid', 'droid', 'droid', 'rocket']
  ): PendingSkydropEntry | null {
    if (!this.active || !this.config.allowSkydrop) return null;
    if (!this.isPlayerTeam(team)) return null;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const cleanSquad = squad.filter((t) => typeof t === 'string' && Boolean(UNITS[t]));
    if (cleanSquad.length === 0) return null;
    const safeSpot = this._findSafeWalkableNear(x, z, team, 6, 0);
    const entry: PendingSkydropEntry = {
      id: this.nextSkydropId++,
      team,
      x: safeSpot.x,
      z: safeSpot.z,
      remainingSec: Math.max(0.05, Number.isFinite(delaySec) ? delaySec : 2.0),
      squad: cleanSquad,
    };
    this.pendingSkydrops.push(entry);
    this.markNetDirty();
    return entry;
  }

  getPendingSkydropCount(team?: number): number {
    let count = 0;
    for (let i = 0; i < this.pendingSkydrops.length; i++) {
      const p = this.pendingSkydrops[i];
      if (!p || p.remainingSec <= 0) continue;
      if (team !== undefined ? p.team === team : this.isPlayerTeam(p.team)) {
        count++;
      }
    }
    return count;
  }

  private _deliverPendingSkydrops(dt: number): void {
    if (this.pendingSkydrops.length === 0) return;
    const offsets: ReadonlyArray<readonly [number, number]> = [
      [-1.2, -1.0],
      [1.2, -1.0],
      [-1.2, 1.0],
      [1.2, 1.0],
      [0, -2.0],
      [0, 2.0],
    ];
    for (let i = this.pendingSkydrops.length - 1; i >= 0; i--) {
      const drop = this.pendingSkydrops[i];
      if (!drop) {
        this.pendingSkydrops.splice(i, 1);
        continue;
      }
      drop.remainingSec -= dt;
      if (drop.remainingSec > 0) continue;
      this.pendingSkydrops.splice(i, 1);
      for (let s = 0; s < drop.squad.length; s++) {
        const uType = drop.squad[s];
        const uDef = UNITS[uType];
        const moveCode = uDef?.flying ? 2 : uDef?.movementClass === 'hover' || uDef?.maglev ? 1 : 0;
        const off = offsets[s % offsets.length];
        const spot = this._findSafeWalkableNear(drop.x + off[0], drop.z + off[1], drop.team, 6, moveCode);
        this.sim.spawnUnit(drop.team, uType, spot.x, spot.z, 0);
      }
      this.sim.pushEffect?.({
        type: 'explosion',
        blastProfile: 'kinetic',
        x: drop.x,
        y: (this.sim.map?.getHeightAtWorld?.(drop.x, drop.z) ?? 0) + 0.5,
        z: drop.z,
        radius: 4.0,
        big: true,
        shake: 0.32,
        life: 0.55,
        maxLife: 0.55,
      });
      if (drop.team === (this.sim.localTeam ?? 0)) {
        this.sim.popups?.push({
          text: 'SKYDROP SQUAD!',
          textKey: 'gauntlet.skydropSquad',
          x: drop.x,
          y: (this.sim.map?.getHeightAtWorld?.(drop.x, drop.z) ?? 0) + 3.2,
          z: drop.z,
          team: drop.team,
          color: '#3ef7ff',
          life: 1.6,
          maxLife: 1.6,
        });
      }
      this.markNetDirty();
    }
  }

  private _getOrCreateMemo(objId: string): ObjectiveTargetMemo {
    let memo = this.seenTargets[objId];
    if (!memo) {
      memo = { buildings: [], units: [], landmarks: [], salvage: [], transformers: [] };
      this.seenTargets[objId] = memo;
    }
    return memo;
  }

  private _matchesCoord(x: number, z: number, obj: GauntletObjective, defaultRadius = 14): boolean {
    if (typeof obj.x !== 'number' || typeof obj.z !== 'number') return true;
    const rad = typeof obj.radius === 'number' && obj.radius > 0 ? obj.radius : defaultRadius;
    return Math.hypot(x - obj.x, z - obj.z) <= rad;
  }

  private _evaluateSingleObjective(obj: GauntletObjective): void {
    if (obj.completed) {
      const t = Math.max(1, obj.target ?? 1);
      obj.target = t;
      obj.current = t;
      obj.progress = 1;
      return;
    }

    const memo = this._getOrCreateMemo(obj.id);
    const units = this.sim.units || [];
    const buildings = this.sim.buildings || [];

    if (obj.kind === 'reach') {
      const ox = typeof obj.x === 'number' ? obj.x : typeof obj.tx === 'number' ? (obj.tx + 0.5) * TILE_SIZE : 0;
      const oz = typeof obj.z === 'number' ? obj.z : typeof obj.tz === 'number' ? (obj.tz + 0.5) * TILE_SIZE : 0;
      const radius = typeof obj.radius === 'number' && obj.radius > 0 ? obj.radius : 8;
      const typeFilter =
        Array.isArray(obj.targetUnitTypes) && obj.targetUnitTypes.length > 0 ? new Set(obj.targetUnitTypes) : null;

      let eligible = 0;
      let inside = 0;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u || !this.isPlayerTeam(u.team) || !isGauntletCombatOrSpecialistUnit(u)) continue;
        if (typeFilter && !typeFilter.has(u.type)) continue;
        eligible++;
        if (Math.hypot(u.x - ox, u.z - oz) <= radius) inside++;
      }

      if (obj.requireAll) {
        const target = Math.max(1, eligible);
        obj.target = target;
        obj.current = inside;
        obj.progress = clamp(inside / target, 0, 1);
        if (eligible > 0 && inside >= eligible) {
          obj.completed = true;
          obj.completedAtSec = r2(this.elapsedSec);
          obj.progress = 1;
        }
      } else {
        obj.target = 1;
        obj.current = inside > 0 ? 1 : 0;
        obj.progress = inside > 0 ? 1 : 0;
        if (inside > 0) {
          obj.completed = true;
          obj.completedAtSec = r2(this.elapsedSec);
        }
      }
      return;
    }

    if (obj.kind === 'destroy') {
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const hasExplicitUnits = Array.isArray(obj.targetUnitIds) && obj.targetUnitIds.length > 0;
      const bldTypeSet = collectTargetBuildingTypes(obj);
      const unitTypeSet =
        Array.isArray(obj.targetUnitTypes) && obj.targetUnitTypes.length > 0 ? new Set(obj.targetUnitTypes) : null;

      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      }
      if (hasExplicitUnits) {
        for (const id of obj.targetUnitIds!) {
          if (!memo.units.includes(id)) memo.units.push(id);
        }
      }
      if (!hasExplicitBlds && !hasExplicitUnits) {
        const matchAllByArea =
          bldTypeSet.size === 0 && !unitTypeSet && typeof obj.x === 'number' && typeof obj.z === 'number';
        if (bldTypeSet.size > 0 || matchAllByArea) {
          this._collectMatchingBuildingIds(buildings, obj, memo, bldTypeSet, true);
        }
        if (unitTypeSet || matchAllByArea) {
          for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (!u || u.hp <= 0 || this.isPlayerTeam(u.team)) continue;
            if (unitTypeSet && !unitTypeSet.has(u.type)) continue;
            if (!this._matchesCoord(u.x, u.z, obj)) continue;
            if (!memo.units.includes(u.id)) memo.units.push(u.id);
          }
        }
      }

      const total = memo.buildings.length + memo.units.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let destroyed = 0;
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        if (!b || b.hp <= 0) destroyed++;
      }
      for (let i = 0; i < memo.units.length; i++) {
        const u = this.sim.unitById?.get(memo.units[i]) ?? units.find((item) => item.id === memo.units[i]);
        if (!u || u.hp <= 0) destroyed++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, destroyed);
      obj.target = req;
      obj.progress = clamp(destroyed / req, 0, 1);
      if (destroyed >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
      return;
    }

    if (obj.kind === 'capture') {
      const landmarks = this.sim.worldMechanics?.techLandmarks || [];
      const salvageNodes = this.sim.salvageNodes || [];
      const hasExplicitLm = Array.isArray(obj.targetLandmarkIds) && obj.targetLandmarkIds.length > 0;
      const hasExplicitSalvage = Array.isArray(obj.targetSalvageIds) && obj.targetSalvageIds.length > 0;
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const bldTypeSet = collectTargetBuildingTypes(obj);

      if (hasExplicitLm) {
        for (const id of obj.targetLandmarkIds!) {
          if (!memo.landmarks.includes(id)) memo.landmarks.push(id);
        }
      } else if (obj.targetLandmarkType) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (!lm || lm.type !== obj.targetLandmarkType) continue;
          if (!this._matchesCoord(lm.x, lm.z, obj)) continue;
          if (!memo.landmarks.includes(lm.id)) memo.landmarks.push(lm.id);
        }
      }

      if (hasExplicitSalvage) {
        for (const id of obj.targetSalvageIds!) {
          if (!memo.salvage.includes(id)) memo.salvage.push(id);
        }
      }

      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      } else if (bldTypeSet.size > 0) {
        this._collectMatchingBuildingIds(buildings, obj, memo, bldTypeSet, false);
      }

      if (
        !hasExplicitLm &&
        !obj.targetLandmarkType &&
        !hasExplicitSalvage &&
        !hasExplicitBlds &&
        bldTypeSet.size === 0 &&
        typeof obj.x === 'number' &&
        typeof obj.z === 'number'
      ) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm && this._matchesCoord(lm.x, lm.z, obj) && !memo.landmarks.includes(lm.id)) {
            memo.landmarks.push(lm.id);
          }
        }
        for (let i = 0; i < salvageNodes.length; i++) {
          const sn = salvageNodes[i];
          if (sn && this._matchesCoord(sn.x, sn.z, obj) && !memo.salvage.includes(sn.id)) {
            memo.salvage.push(sn.id);
          }
        }
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b && b.hp > 0 && this._matchesCoord(b.x, b.z, obj) && !memo.buildings.includes(b.id)) {
            memo.buildings.push(b.id);
          }
        }
      }

      const total = memo.landmarks.length + memo.salvage.length + memo.buildings.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let captured = 0;
      for (let i = 0; i < memo.landmarks.length; i++) {
        const lm = landmarks.find((item) => item && item.id === memo.landmarks[i]);
        if (lm && lm.owner >= 0 && this.isPlayerTeam(lm.owner)) captured++;
      }
      for (let i = 0; i < memo.salvage.length; i++) {
        const sn = salvageNodes.find((item) => item && item.id === memo.salvage[i]);
        if (sn && sn.owner >= 0 && this.isPlayerTeam(sn.owner)) captured++;
      }
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        if (b && b.hp > 0 && this.isPlayerTeam(b.team)) captured++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, captured);
      obj.target = req;
      obj.progress = clamp(captured / req, 0, 1);
      if (captured >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
      return;
    }

    if (obj.kind === 'blackout') {
      const transformers = this.sim.hazards?.streetTransformers || [];
      const hasExplicitTf = Array.isArray(obj.targetTransformerIds) && obj.targetTransformerIds.length > 0;
      const hasExplicitBlds = Array.isArray(obj.targetBuildingIds) && obj.targetBuildingIds.length > 0;
      const bldTypeSet = collectTargetBuildingTypes(obj);

      if (hasExplicitTf) {
        for (const id of obj.targetTransformerIds!) {
          if (!memo.transformers.includes(id)) memo.transformers.push(id);
        }
      }
      if (hasExplicitBlds) {
        for (const id of obj.targetBuildingIds!) {
          if (!memo.buildings.includes(id)) memo.buildings.push(id);
        }
      }
      if (!hasExplicitTf && !hasExplicitBlds) {
        if (bldTypeSet.size > 0) {
          this._collectMatchingBuildingIds(buildings, obj, memo, bldTypeSet, true);
        } else {
          // Match hostile power/geotap structures and/or streetTransformers in scope
          this._collectMatchingBuildingIds(buildings, obj, memo, new Set(['power', 'geotap']), true);
          const hasCoordFilter = typeof obj.x === 'number' && typeof obj.z === 'number';
          if (hasCoordFilter || memo.buildings.length === 0) {
            for (let i = 0; i < transformers.length; i++) {
              const tf = transformers[i];
              if (!tf || !this._matchesCoord(tf.x, tf.z, obj)) continue;
              if (!memo.transformers.includes(tf.id)) memo.transformers.push(tf.id);
            }
          }
        }
      }

      const total = memo.transformers.length + memo.buildings.length;
      if (total === 0) {
        obj.current = 0;
        obj.target = obj.targetCount ?? 1;
        obj.progress = 0;
        return;
      }

      let disabled = 0;
      for (let i = 0; i < memo.transformers.length; i++) {
        const tf = transformers.find((item) => item && item.id === memo.transformers[i]);
        if (!tf || tf.destroyed || tf.hp <= 0) disabled++;
      }
      for (let i = 0; i < memo.buildings.length; i++) {
        const b =
          this.sim.buildingById?.get(memo.buildings[i]) ?? buildings.find((item) => item.id === memo.buildings[i]);
        const isOffline =
          !b ||
          b.hp <= 0 ||
          b.poweredOff ||
          (b.empTimer || 0) > 0 ||
          Boolean(this.sim.strategy?.isBuildingSabotaged?.(b)) ||
          this.isPlayerTeam(b.team);
        if (isOffline) disabled++;
      }

      const req = obj.targetCount ? Math.min(obj.targetCount, total) : obj.requireAll === false ? 1 : total;
      obj.current = Math.min(req, disabled);
      obj.target = req;
      obj.progress = clamp(disabled / req, 0, 1);
      if (disabled >= req) {
        obj.completed = true;
        obj.completedAtSec = r2(this.elapsedSec);
        obj.progress = 1;
      }
    }
  }

  evaluateObjectivesAndCheckpoints(): void {
    if (!this.active) return;

    for (let i = 0; i < this.objectives.length; i++) {
      this._evaluateSingleObjective(this.objectives[i]);
    }

    const units = this.sim.units || [];
    for (let i = 0; i < this.checkpoints.length; i++) {
      const cp = this.checkpoints[i];
      if (!cp || cp.reached) continue;
      for (let ui = 0; ui < units.length; ui++) {
        const u = units[ui];
        if (!u || !this.isPlayerTeam(u.team) || !isGauntletCombatOrSpecialistUnit(u)) continue;
        if (Math.hypot(u.x - cp.x, u.z - cp.z) <= cp.radius) {
          cp.reached = true;
          cp.reachedAtSec = r2(this.elapsedSec);
          cp.reachedByTeam = u.team;

          // Curated checkpoint reinforcements & nano_kit recovery
          const squad = resolveGauntletReinforcementSquad(cp);
          if (squad.length > 0 && this.config.allowSkydrop) {
            this.queueSkydrop(
              u.team,
              cp.x,
              cp.z,
              cp.skydropDelaySec ?? TACTICAL_GAUNTLET_CONFIG.encounterDefaults.skydropDelaySec,
              squad
            );
          }
          if (cp.grantNanoKit || cp.reinforcementType === 'nano_kit') {
            this._applyNanoKitRecovery(cp.x, cp.z, cp.radius, u.team);
          }

          if (u.team === (this.sim.localTeam ?? 0)) {
            this.sim.popups?.push({
              text: cp.label ? `CHECKPOINT: ${cp.label.toUpperCase()}` : 'CHECKPOINT REACHED',
              textKey: cp.label ? 'gauntlet.checkpointNamed' : 'gauntlet.checkpointReached',
              ...(cp.label
                ? { textParams: { label: cp.label.toUpperCase(), checkpointId: cp.checkpointId || cp.id } }
                : { textParams: { checkpointId: cp.checkpointId || cp.id } }),
              x: cp.x,
              y: (this.sim.map?.getHeightAtWorld?.(cp.x, cp.z) ?? 0) + 3.0,
              z: cp.z,
              team: u.team,
              color: '#3ef7ff',
              life: 1.5,
              maxLife: 1.5,
            });
          }
          this.markNetDirty();
          break;
        }
      }
    }

    // Claiming skydrop_pad landmarks triggers curated drop-pod reinforcement via queueSkydrop
    const landmarks = this.sim.worldMechanics?.techLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm || lm.type !== 'skydrop_pad' || lm.owner < 0 || !this.isPlayerTeam(lm.owner)) continue;
      const lmKey = String(lm.id);
      if (this.claimedSkydropPads.includes(lmKey)) continue;
      this.claimedSkydropPads.push(lmKey);
      if (this.config.allowSkydrop) {
        this.queueSkydrop(
          lm.owner,
          lm.x,
          lm.z,
          TACTICAL_GAUNTLET_CONFIG.encounterDefaults.skydropDelaySec,
          this._getCuratedLandmarkSkydropSquad()
        );
      }
      this.markNetDirty();
    }
  }

  getObjectiveSummary(): {
    primaryCompleted: number;
    primaryTotal: number;
    secondaryCompleted: number;
    secondaryTotal: number;
    allPrimaryComplete: boolean;
  } {
    let primaryCompleted = 0;
    let primaryTotal = 0;
    let secondaryCompleted = 0;
    let secondaryTotal = 0;
    for (let i = 0; i < this.objectives.length; i++) {
      const o = this.objectives[i];
      if (!o) continue;
      if (o.priority === 'secondary') {
        secondaryTotal++;
        if (o.completed) secondaryCompleted++;
      } else {
        primaryTotal++;
        if (o.completed) primaryCompleted++;
      }
    }
    return {
      primaryCompleted,
      primaryTotal,
      secondaryCompleted,
      secondaryTotal,
      allPrimaryComplete: primaryTotal > 0 && primaryCompleted >= primaryTotal,
    };
  }

  private _collectMatchingBuildingIds(
    buildings: SimBuildingState[],
    obj: GauntletObjective,
    memo: ObjectiveTargetMemo,
    bldTypeSet: Set<string>,
    hostileOnly: boolean
  ): void {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0) continue;
      if (hostileOnly && this.isPlayerTeam(b.team)) continue;
      if (bldTypeSet.size > 0 && !bldTypeSet.has(b.type)) continue;
      if (!this._matchesCoord(b.x, b.z, obj)) continue;
      if (!memo.buildings.includes(b.id)) memo.buildings.push(b.id);
    }
  }

  getSectorState(sectorId: string): GauntletSectorSummary | null {
    const s = this.sectors.get(sectorId);
    if (!s) return null;
    let activeUnitCount = 0;
    for (const order of this.unitOrders.values()) {
      if (order.sectorId !== s.id) continue;
      const u = this.sim.unitById?.get(order.unitId);
      if (u && u.hp > 0) activeUnitCount++;
    }
    return {
      ...serializeSectorBase(s),
      lowPower: s.blackedOut,
      activeUnitCount,
    };
  }

  getAllSectors(): GauntletSectorSummary[] {
    const out: GauntletSectorSummary[] = [];
    for (const id of this.sectors.keys()) {
      const s = this.getSectorState(id);
      if (s) out.push(s);
    }
    return out;
  }

  getUnitOrder(unitId: number): GauntletUnitOrder | null {
    const order = this.unitOrders.get(unitId);
    if (!order) return null;
    return {
      ...order,
      patrolPoints: order.patrolPoints.map((p) => ({ ...p })),
    };
  }

  getMedalBreakdown(): GauntletMedalBreakdown {
    if (this.finalMedalBreakdown) {
      return { ...this.finalMedalBreakdown };
    }
    const summary = this.getObjectiveSummary();
    return evaluateGauntletMedal({
      completionTimeSec: this.elapsedSec,
      squadAlive: this.countAlivePlayerSquadUnits(),
      squadInitial: this.initialSquadCount,
      secondaryCompleted: summary.secondaryCompleted,
      secondaryTotal: summary.secondaryTotal,
      thresholds: this.config.medalThresholds,
    });
  }

  lockVictoryOutcome(): GauntletMedalBreakdown {
    this.outcome = 'victory';
    this.finalMedalBreakdown = this.getMedalBreakdown();
    this.markNetDirty();
    return { ...this.finalMedalBreakdown };
  }

  lockDefeatOutcome(): void {
    this.outcome = 'defeat';
    this.finalMedalBreakdown = null;
    this.markNetDirty();
  }

  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsedSec += dt;

    this._deliverPendingSkydrops(dt);
    this.evaluatePowerLinks();
    this._updateSectorSleepers();
    this._updateSectorAlarms(dt);
    this._updateUnitEncounters();
    this.evaluateObjectivesAndCheckpoints();

    const timeStep = Math.round(this.elapsedSec * 10);
    const sig = this._buildNetSignature();
    if (updateNetSyncTracker(this._netSync, timeStep, sig)) {
      this._netVer++;
    }
  }

  private _buildNetSignature(): string {
    const objSig = this.objectives
      .map((o) => `${o.id}:${o.completed ? 1 : 0}:${o.current ?? 0}/${o.target ?? 1}`)
      .join(',');
    const cpSig = this.checkpoints.map((c) => `${c.id}:${c.reached ? 1 : 0}`).join(',');
    const secSig = Array.from(this.sectors.values())
      .map(
        (s) =>
          `${s.id}:${s.alarmState}:${Math.round(s.alarmTimer * 10)}:${s.reservesScrambled ? 1 : 0}:${s.blackedOut ? 1 : 0}`
      )
      .join(',');
    const pwrSig = this.powerLinks.map((l) => `${l.id}:${l.blackedOut ? 1 : 0}`).join(',');
    return `${this.outcome}|${this.countAlivePlayerSquadUnits()}|${this.pendingSkydrops.length}|${this.claimedSkydropPads.length}|${objSig}|${cpSig}|${secSig}|${pwrSig}`;
  }

  getState(): GauntletState {
    const summary = this.getObjectiveSummary();
    const aliveSquadCount = this.countAlivePlayerSquadUnits();
    const preservationPct = clamp(Math.round((aliveSquadCount / Math.max(1, this.initialSquadCount)) * 100), 0, 100);
    const medalBreakdown = this.outcome === 'victory' ? this.getMedalBreakdown() : null;
    return {
      active: this.active,
      config: {
        ...this.config,
        objectives: this.objectives.map((o) => ({ ...o })),
        checkpoints: this.checkpoints.map((c) => ({ ...c })),
        medalThresholds: { ...this.config.medalThresholds },
      },
      loadout: this.config.loadout as GauntletLoadoutId,
      elapsedSec: r2(this.elapsedSec),
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      aliveSquadCount,
      preservationPct,
      pendingSkydropCount: this.getPendingSkydropCount(),
      objectives: this.objectives.map((o) => ({ ...o })),
      checkpoints: this.checkpoints.map((c) => ({ ...c })),
      primaryCompleted: summary.primaryCompleted,
      primaryTotal: summary.primaryTotal,
      secondaryCompleted: summary.secondaryCompleted,
      secondaryTotal: summary.secondaryTotal,
      allPrimaryComplete: summary.allPrimaryComplete,
      medal: medalBreakdown ? medalBreakdown.medal : null,
      medalBreakdown,
      outcome: this.outcome,
    };
  }

  serialize(): Record<string, unknown> {
    return {
      active: this.active,
      rngState: this.rng.state,
      config: normalizeGauntletConfig(this.config),
      elapsedSec: this.elapsedSec,
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      nextSkydropId: this.nextSkydropId,
      pendingSkydrops: this.pendingSkydrops.map((p) => ({ ...p, squad: [...p.squad] })),
      objectives: this.objectives.map((o) => ({ ...o })),
      checkpoints: this.checkpoints.map((c) => ({ ...c })),
      seenTargets: JSON.parse(JSON.stringify(this.seenTargets)),
      sectors: Array.from(this.sectors.values()).map((s) => ({
        ...s,
        powerBuildingIds: [...s.powerBuildingIds],
        defenseBuildingIds: [...s.defenseBuildingIds],
      })),
      powerLinks: this.powerLinks.map((l) => ({
        ...l,
        powerBuildingIds: [...l.powerBuildingIds],
        defenseBuildingIds: [...l.defenseBuildingIds],
      })),
      unitOrders: Array.from(this.unitOrders.values()).map((o) => ({
        ...o,
        patrolPoints: o.patrolPoints.map((p) => ({ ...p })),
      })),
      sectorSleepers: this.sectorSleepers.map((sl) => ({ ...sl })),
      claimedSkydropPads: [...this.claimedSkydropPads],
      outcome: this.outcome,
      finalMedalBreakdown: this.finalMedalBreakdown ? { ...this.finalMedalBreakdown } : null,
      bootstrapped: this.bootstrapped,
    };
  }

  private _restoreEncounterCollections(data: Record<string, unknown>, isNet = false): void {
    if (Array.isArray(data.sectors)) {
      this.sectors = new Map();
      const defaults = TACTICAL_GAUNTLET_CONFIG.encounterDefaults;
      for (let i = 0; i < data.sectors.length; i++) {
        const raw = data.sectors[i] as Partial<GauntletSectorRuntime> | null;
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
        const alarmState: GauntletAlarmState =
          raw.alarmState === 'alerting' || raw.alarmState === 'alarmed' ? raw.alarmState : 'calm';
        this.sectors.set(raw.id, {
          id: raw.id,
          sectorId: typeof raw.sectorId === 'string' && raw.sectorId ? raw.sectorId : raw.id,
          label: typeof raw.label === 'string' && raw.label ? raw.label : raw.id,
          anchorX: Number(raw.anchorX) || 0,
          anchorZ: Number(raw.anchorZ) || 0,
          radius: typeof raw.radius === 'number' && raw.radius > 0 ? raw.radius : defaults.sectorRadius,
          leashRadius:
            typeof raw.leashRadius === 'number' && raw.leashRadius > 0 ? raw.leashRadius : defaults.leashRadius,
          alarmDurationSec:
            typeof raw.alarmDurationSec === 'number' && raw.alarmDurationSec > 0
              ? raw.alarmDurationSec
              : defaults.alarmDurationSec,
          alarmState,
          alarmTimer: Math.max(0, Number(raw.alarmTimer) || 0),
          contactHoldSec: Math.max(0, Number(raw.contactHoldSec) || 0),
          alarmSpotterId: typeof raw.alarmSpotterId === 'number' ? raw.alarmSpotterId : null,
          alarmTargetX: typeof raw.alarmTargetX === 'number' ? raw.alarmTargetX : null,
          alarmTargetZ: typeof raw.alarmTargetZ === 'number' ? raw.alarmTargetZ : null,
          reservesScrambled: Boolean(raw.reservesScrambled),
          blackedOut: Boolean(raw.blackedOut),
          powerBuildingIds: Array.isArray(raw.powerBuildingIds) ? raw.powerBuildingIds.map(Number) : [],
          defenseBuildingIds: Array.isArray(raw.defenseBuildingIds) ? raw.defenseBuildingIds.map(Number) : [],
        });
      }
    }
    if (Array.isArray(data.powerLinks)) {
      this.powerLinks = data.powerLinks
        .filter((l): l is GauntletPowerLinkRuntime => Boolean(l && typeof l === 'object'))
        .map((l, i) => ({
          id: typeof l.id === 'string' && l.id ? l.id : `power_link_${i + 1}`,
          sectorId: typeof l.sectorId === 'string' ? l.sectorId : '',
          powerTag: typeof l.powerTag === 'string' ? l.powerTag : undefined,
          powerBuildingIds: Array.isArray(l.powerBuildingIds) ? l.powerBuildingIds.map(Number) : [],
          defenseBuildingIds: Array.isArray(l.defenseBuildingIds) ? l.defenseBuildingIds.map(Number) : [],
          blackedOut: Boolean(l.blackedOut),
        }));
    }
    if (Array.isArray(data.unitOrders)) {
      this.unitOrders = new Map();
      for (let i = 0; i < data.unitOrders.length; i++) {
        const raw = data.unitOrders[i] as Partial<GauntletUnitOrder> | null;
        if (!raw || typeof raw !== 'object' || typeof raw.unitId !== 'number') continue;
        this.unitOrders.set(raw.unitId, {
          unitId: raw.unitId,
          sectorId: typeof raw.sectorId === 'string' ? raw.sectorId : 'sector_1',
          role: raw.role === 'patrol' || raw.role === 'reserve' || raw.role === 'boss' ? raw.role : 'garrison',
          anchorX: Number(raw.anchorX) || 0,
          anchorZ: Number(raw.anchorZ) || 0,
          leashRadius:
            typeof raw.leashRadius === 'number' && raw.leashRadius > 0
              ? raw.leashRadius
              : TACTICAL_GAUNTLET_CONFIG.encounterDefaults.leashRadius,
          patrolPoints: Array.isArray(raw.patrolPoints)
            ? raw.patrolPoints.map((p) => ({ x: Number(p.x) || 0, z: Number(p.z) || 0 }))
            : [],
          patrolIndex: Math.max(0, Math.round(Number(raw.patrolIndex) || 0)),
          returning: Boolean(raw.returning),
          scrambled: Boolean(raw.scrambled),
          lastHp: Number(raw.lastHp) || 0,
        });
      }
    }
    if (Array.isArray(data.sectorSleepers)) {
      this.sectorSleepers = data.sectorSleepers
        .filter((sl): sl is GauntletSectorSleeperLink => Boolean(sl && typeof sl === 'object'))
        .map((sl) => ({
          sleeperId: Number(sl.sleeperId) || 0,
          buildingId: typeof sl.buildingId === 'number' ? sl.buildingId : null,
          sectorId: typeof sl.sectorId === 'string' ? sl.sectorId : 'sector_1',
          sprungNotified: Boolean(sl.sprungNotified),
        }));
    }
    if (Array.isArray(data.claimedSkydropPads)) {
      this.claimedSkydropPads = data.claimedSkydropPads.map(String);
    }
    if (isNet) {
      this._applyBlackoutFlagsToBuildings(false);
    } else {
      this.syncBuildingBlackoutFlags();
    }
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'tactical_gauntlet';
    restoreModeRngState(this.rng, data.rngState);
    this.config = normalizeGauntletConfig((data.config as Partial<GauntletConfig>) || this.sim.gauntletConfig);
    this.elapsedSec =
      typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec) ? Math.max(0, data.elapsedSec) : 0;
    if (Array.isArray(data.playerTeams)) {
      this.playerTeams = parseTeamIdArray(data.playerTeams);
    } else {
      this._syncTeamLists();
    }
    if (Array.isArray(data.hostileTeams)) {
      this.hostileTeams = parseTeamIdArray(data.hostileTeams);
    }
    this.initialSquadCount =
      typeof data.initialSquadCount === 'number' && Number.isFinite(data.initialSquadCount)
        ? Math.max(1, Math.round(data.initialSquadCount))
        : getGauntletLoadoutSpec(this.config.loadout).totalUnits;
    this.nextSkydropId =
      typeof data.nextSkydropId === 'number' && Number.isFinite(data.nextSkydropId)
        ? Math.max(1, Math.round(data.nextSkydropId))
        : 1;
    this.pendingSkydrops = Array.isArray(data.pendingSkydrops) ? parsePendingSkydrops(data.pendingSkydrops) : [];
    this.objectives = Array.isArray(data.objectives)
      ? data.objectives
          .map((o, i) => normalizeGauntletObjective(o as Partial<GauntletObjective>, i))
          .filter((o): o is GauntletObjective => o !== null)
      : this.config.objectives.map((o) => ({ ...o }));
    this.checkpoints = Array.isArray(data.checkpoints)
      ? data.checkpoints
          .map((c, i) => normalizeGauntletCheckpoint(c as Partial<GauntletCheckpoint>, i))
          .filter((c): c is GauntletCheckpoint => c !== null)
      : this.config.checkpoints.map((c) => ({ ...c }));
    this.seenTargets =
      data.seenTargets && typeof data.seenTargets === 'object'
        ? (JSON.parse(JSON.stringify(data.seenTargets)) as Record<string, ObjectiveTargetMemo>)
        : {};
    this.outcome = data.outcome === 'victory' || data.outcome === 'defeat' ? data.outcome : 'ongoing';
    this.finalMedalBreakdown =
      data.finalMedalBreakdown && typeof data.finalMedalBreakdown === 'object'
        ? { ...(data.finalMedalBreakdown as GauntletMedalBreakdown) }
        : null;
    this.bootstrapped = data.bootstrapped !== undefined ? Boolean(data.bootstrapped) : true;
    this._restoreEncounterCollections(data, false);
    this._resetNetSyncAfterRestore();
    return true;
  }

  private _resetNetSyncAfterRestore(): void {
    resetNetSyncTracker(this._netSync, this.elapsedSec);
    this.markNetDirty();
  }

  packNet(): Record<string, unknown> | null {
    if (!this.active) return null;
    return {
      active: this.active,
      config: normalizeGauntletConfig(this.config),
      elapsedSec: r2(this.elapsedSec),
      playerTeams: [...this.playerTeams],
      hostileTeams: [...this.hostileTeams],
      initialSquadCount: this.initialSquadCount,
      pendingSkydrops: this.pendingSkydrops.map((p) => ({
        id: p.id,
        team: p.team,
        x: r2(p.x),
        z: r2(p.z),
        remainingSec: r2(p.remainingSec),
        squad: [...p.squad],
      })),
      objectives: this.objectives.map((o) => ({ ...o, objectiveId: o.objectiveId || o.id })),
      checkpoints: this.checkpoints.map((c) => ({ ...c, checkpointId: c.checkpointId || c.id })),
      sectors: Array.from(this.sectors.values()).map((s) => serializeSectorBase(s)),
      powerLinks: this.powerLinks.map((l) => ({
        id: l.id,
        sectorId: l.sectorId,
        powerBuildingIds: [...l.powerBuildingIds],
        defenseBuildingIds: [...l.defenseBuildingIds],
        blackedOut: l.blackedOut,
      })),
      unitOrders: Array.from(this.unitOrders.values()).map((o) => ({
        unitId: o.unitId,
        sectorId: o.sectorId,
        role: o.role,
        anchorX: r2(o.anchorX),
        anchorZ: r2(o.anchorZ),
        leashRadius: r2(o.leashRadius),
        patrolPoints: o.patrolPoints.map((p) => ({ x: r2(p.x), z: r2(p.z) })),
        patrolIndex: o.patrolIndex,
        returning: o.returning,
        scrambled: o.scrambled,
        lastHp: r2(o.lastHp),
      })),
      claimedSkydropPads: [...this.claimedSkydropPads],
      outcome: this.outcome,
      finalMedalBreakdown: this.finalMedalBreakdown ? { ...this.finalMedalBreakdown } : null,
    };
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!isPlainRecord(data)) return false;
    this.active = resolveModeActiveFlag(data, this.sim.gameMode, 'tactical_gauntlet');
    if (data.config && typeof data.config === 'object') {
      this.config = normalizeGauntletConfig(data.config as Partial<GauntletConfig>);
    }
    if (typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec)) {
      this.elapsedSec = Math.max(0, data.elapsedSec);
    }
    if (Array.isArray(data.playerTeams)) {
      this.playerTeams = parseTeamIdArray(data.playerTeams);
    }
    if (Array.isArray(data.hostileTeams)) {
      this.hostileTeams = parseTeamIdArray(data.hostileTeams);
    }
    if (typeof data.initialSquadCount === 'number' && Number.isFinite(data.initialSquadCount)) {
      this.initialSquadCount = Math.max(1, Math.round(data.initialSquadCount));
    }
    if (Array.isArray(data.pendingSkydrops)) {
      this.pendingSkydrops = parsePendingSkydrops(data.pendingSkydrops);
    }
    if (Array.isArray(data.objectives)) {
      this.objectives = data.objectives
        .map((o, i) => normalizeGauntletObjective(o as Partial<GauntletObjective>, i))
        .filter((o): o is GauntletObjective => o !== null);
    }
    if (Array.isArray(data.checkpoints)) {
      this.checkpoints = data.checkpoints
        .map((c, i) => normalizeGauntletCheckpoint(c as Partial<GauntletCheckpoint>, i))
        .filter((c): c is GauntletCheckpoint => c !== null);
    }
    if (data.outcome === 'victory' || data.outcome === 'defeat' || data.outcome === 'ongoing') {
      this.outcome = data.outcome;
    }
    if (data.finalMedalBreakdown !== undefined) {
      this.finalMedalBreakdown =
        data.finalMedalBreakdown && typeof data.finalMedalBreakdown === 'object'
          ? { ...(data.finalMedalBreakdown as GauntletMedalBreakdown) }
          : null;
    }
    this.bootstrapped = true;
    this._restoreEncounterCollections(data, true);
    this._resetNetSyncAfterRestore();
    return true;
  }
}
