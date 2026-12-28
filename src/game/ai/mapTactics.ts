/**
 * Cognitive AI 2.0 — Map, Hazard, Disaster & Drop-Target Tactics.
 *
 * Pure command-dispatch helpers (zero direct simulation state mutation, strict FoW compliance):
 *  - Orbital Crash evacuation (wx/wz + legacy x/z fallback) and clearing a gravity vortex's path
 *  - Doomsday incoming strike Lockdown + unit scatter
 *  - Ion Storm & Acid Seep Surge faction-aware adaptations
 *  - Garrison eligibility filter (strictly droid/rocket) + low-HP / flamer / crisis ungarrison
 *  - Interactive map plays: Street Transformer EMP ambush, Maglev Train derailment,
 *    armed Voltaic Decoy flee, GeoVent eruption dodge, and Stealth Bio-Park / unseen-damage sweep
 *  - Offensive Sky-Drop Pod & Ironbloom Drop-Bunker target selection
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { POWERS, UNITS } from '../config.js';
import { BIOME } from '../mapGen.js';
import { HOLE_NOVA } from '../sim/blackHole.js';
import { fieldProgress, vortex, type FieldEvent } from '../sim/fieldDisasters.js';
import type { AIInfluenceMap } from './influenceMap.js';
import type {
  AIBuildingState,
  AIFogLike,
  AIPerceptionSnapshot,
  AISimulationLike,
  AIUnitState,
  KnownEnemyBuilding,
  KnownEnemyUnit,
  KnownGeoVent,
} from './perception.js';

export type CrisisStageLike = 'none' | 'alert' | 'mobilize' | 'desperation' | string;

export interface CrisisStateLike {
  stage?: CrisisStageLike;
  kind?: string | null;
  timeLeft?: number;
  targetPos?: { x: number; z: number } | null;
  targetBuildingId?: number | null;
}

export interface IncomingThreatStrike {
  id: number;
  team: number;
  x: number;
  z: number;
  delayRemaining: number;
  radius?: number;
}

export interface MapTacticsPerceptionLike extends Partial<AIPerceptionSnapshot> {
  ionStormActive?: boolean;
  acidSurgeActive?: boolean;
  knownGeoVents?: Array<KnownGeoVent & { eruptionTimer?: number }>;
}

export interface MapTacticsSimLike extends Omit<AISimulationLike, 'disasters' | 'hazards'> {
  map?:
    | (NonNullable<AISimulationLike['map']> & {
        heights?: Float32Array;
        seepBaseHeight?: number;
        getHeightAtWorld?: (wx: number, wz: number) => number;
      })
    | null;
  disasters?: {
    activeDisaster?: {
      type?: string;
      phase?: string;
      wx?: number;
      wz?: number;
      x?: number;
      z?: number;
      radius?: number;
    } | null;
    ionStormActive?: boolean;
    acidSurgeActive?: boolean;
    acidLevelOffset?: number;
    crashedHulks?: Array<{ id: number; x: number; z: number; scrapped?: boolean }>;
  } | null;
  hazards?:
    | (Omit<NonNullable<AISimulationLike['hazards']>, 'geoVents'> & {
        geoVents?: Array<{
          id?: number | string;
          x?: number;
          z?: number;
          eruptionTimer?: number;
          suppressed?: boolean;
          tappedByTeam?: number;
        }>;
      })
    | null;
  pickDestructibleProp?: (
    wx: number,
    wz: number,
    maxDist?: number
  ) => { propId: number; x?: number; z?: number } | null;
  issueAttackProp?: (unitIds: number[], propId: number | string) => boolean;
}

export interface OrbitalEvacuationResult {
  evacuatedCount: number;
  evacuatedIds: number[];
}

export interface DoomsdayStrikeDefenseResult {
  lockedDownBuildingIds: number[];
  scatteredUnitIds: number[];
}

export interface DisasterAdaptationResult {
  suppressAirDive: boolean;
  chitinSurgeBoost: boolean;
  recalledAirIds: number[];
  evacuatedAcidUnitIds: number[];
}

export interface GarrisonEjectResult {
  eligibleInfantry: AIUnitState[];
  ejectedGarrisonIds: Array<number | string>;
  unsafeGarrisonIds: Set<number | string>;
}

export interface StealthSweepTarget {
  x: number;
  z: number;
  reason: 'unseen_damage' | 'stealth_park';
}

export interface InteractiveMapPlaysResult {
  transformerAmbushIds: Array<number | string>;
  maglevAttackUnitIds: number[];
  decoyFleeUnitIds: number[];
  geoVentDodgeUnitIds: number[];
  stealthSweepTarget: StealthSweepTarget | null;
}

export interface OffensiveDropTarget {
  x: number;
  z: number;
  reason: 'base_defense' | 'crisis_breach' | 'contested_relic' | 'enemy_backline' | 'forward_staging';
}

const DEFAULT_ORBITAL_RADIUS = 18.0;
const ORBITAL_SAFE_MARGIN = 6.0;
const VORTEX_SAFE_MARGIN = 3.5;
const CATALYST_DEFAULT_RADIUS = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
const TRANSFORMER_EMP_TRIGGER_RADIUS = 9.0;
const TRANSFORMER_SHOOTER_MAX_RANGE = 22.0;
const MAGLEV_ENGAGE_RADIUS = 18.0;
const MAGLEV_MIN_SQUAD = 3;
const DECOY_FLEE_RADIUS = 8.5;
const DECOY_SAFE_DIST = 10.5;
const GEOVENT_DODGE_TIMER_SEC = 4.0;
const GEOVENT_DODGE_RADIUS = 6.0;
const GEOVENT_SAFE_DIST = 8.5;
const GARRISON_LOW_HP_FRAC = 0.25;
const GARRISON_CLEARER_RADIUS = 12.0;

const LOCKDOWN_BUILDING_PRIORITY: Record<string, number> = {
  yard: 100,
  wonder: 98,
  superweapon: 95,
  tech: 90,
  aegis_dome: 86,
  factory: 80,
  helipad: 76,
  refinery: 72,
  radar: 68,
  obelisk: 64,
  power: 55,
};

const BACKLINE_DROP_PRIORITY: Record<string, number> = {
  refinery: 100,
  power: 92,
  geotap: 88,
  extractor: 84,
  tech: 76,
  superweapon: 74,
};

function getWorldBound(sim: MapTacticsSimLike | null | undefined): number {
  const mapSize = sim?.map?.size;
  return typeof mapSize === 'number' && Number.isFinite(mapSize) && mapSize > 0 ? mapSize * TILE_SIZE : WORLD_SIZE;
}

function clampWorldCoord(val: number, worldSize: number, pad = 4): number {
  return clamp(val, pad, Math.max(pad, worldSize - pad));
}

function moveUnitRadiallyAway(
  sim: MapTacticsSimLike,
  u: AIUnitState,
  cx: number,
  cz: number,
  targetDist: number,
  fallbackAngle: number,
  worldSize: number
): void {
  const dx = u.x - cx;
  const dz = u.z - cz;
  const d = Math.hypot(dx, dz);
  const ang = d > 0.1 ? Math.atan2(dz, dx) : fallbackAngle;
  const tx = clampWorldCoord(cx + Math.cos(ang) * targetDist, worldSize);
  const tz = clampWorldCoord(cz + Math.sin(ang) * targetDist, worldSize);
  sim.issueMove?.([u.id], tx, tz, { attackMove: false });
}

function iterateCollection<T>(col: Map<number, T> | Iterable<T> | T[] | null | undefined): T[] {
  if (!col) return [];
  if (Array.isArray(col)) return col;
  if (col instanceof Map) return Array.from(col.values());
  return Array.from(col);
}

function isCombatUnit(u: AIUnitState): boolean {
  if (!u || u.hp <= 0 || u.garrisonedIn) return false;
  const t = u.type;
  if (t === 'harvester' || t === 'salvager' || t === 'engineer' || t === 'mcv' || t === 'towrig') return false;
  const def = UNITS[t];
  return def ? Boolean(def.weapon) : true;
}

function isRangedCombatUnit(u: AIUnitState): boolean {
  if (!isCombatUnit(u)) return false;
  const def = UNITS[u.type];
  const range = def?.weapon?.range ?? 9;
  return range >= 5.5;
}

export function resolveTeamHomePos(
  sim: Pick<AISimulationLike, 'map'> | null | undefined,
  teamId: number,
  perceptionSnap: Pick<Partial<AIPerceptionSnapshot>, 'myBuildings'> | null | undefined,
  worldSize: number
): { x: number; z: number } {
  const blds = perceptionSnap?.myBuildings || [];
  const yard = blds.find((b) => b && b.hp > 0 && b.type === 'yard') || blds.find((b) => b && b.hp > 0);
  if (yard) return { x: yard.x, z: yard.z };
  const sp = sim?.map?.spawns?.[teamId];
  if (sp) {
    const x = typeof sp.x === 'number' && Number.isFinite(sp.x) ? sp.x : ((sp.tx ?? 0) + 0.5) * TILE_SIZE;
    const z = typeof sp.z === 'number' && Number.isFinite(sp.z) ? sp.z : ((sp.tz ?? 0) + 0.5) * TILE_SIZE;
    return { x, z };
  }
  return { x: worldSize * 0.5, z: worldSize * 0.5 };
}

function isFogVisible(fog: AIFogLike | null | undefined, wx: number, wz: number): boolean {
  if (!fog) return true;
  if (typeof fog.isWorldVisible === 'function') return Boolean(fog.isWorldVisible(wx, wz));
  if (typeof fog.isVisible === 'function') {
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    return Boolean(fog.isVisible(tx, tz));
  }
  return true;
}

/**
 * Evacuates friendly units outside `radius + 6` of an Orbital Crash during `warning` or `impact`.
 * Reads `disaster.wx`/`disaster.wz` with fallback to legacy `disaster.x`/`disaster.z` (fixes NaN bug).
 */
export function handleOrbitalCrashEvacuation(
  sim: MapTacticsSimLike | null | undefined,
  myUnits: ReadonlyArray<AIUnitState>,
  influenceMap?: AIInfluenceMap | null
): OrbitalEvacuationResult {
  const evacuatedIds: number[] = [];
  const disaster = sim?.disasters?.activeDisaster;
  if (!sim || !disaster || disaster.type !== 'orbital_crash') {
    return { evacuatedCount: 0, evacuatedIds };
  }
  if (disaster.phase !== 'warning' && disaster.phase !== 'impact') {
    return { evacuatedCount: 0, evacuatedIds };
  }

  const cx = typeof disaster.wx === 'number' && Number.isFinite(disaster.wx) ? disaster.wx : disaster.x;
  const cz = typeof disaster.wz === 'number' && Number.isFinite(disaster.wz) ? disaster.wz : disaster.z;
  if (typeof cx !== 'number' || !Number.isFinite(cx) || typeof cz !== 'number' || !Number.isFinite(cz)) {
    return { evacuatedCount: 0, evacuatedIds };
  }

  const baseRadius =
    typeof disaster.radius === 'number' && Number.isFinite(disaster.radius) && disaster.radius > 0
      ? disaster.radius
      : DEFAULT_ORBITAL_RADIUS;
  return clearHazard(sim, myUnits, [{ x: cx, z: cz }], baseRadius + ORBITAL_SAFE_MARGIN, influenceMap);
}

/** Moves every unit inside the danger radius out of it, away from the nearest hazard point. */
function clearHazard(
  sim: MapTacticsSimLike,
  myUnits: ReadonlyArray<AIUnitState>,
  hazards: ReadonlyArray<{ x: number; z: number }>,
  dangerRadius: number,
  influenceMap?: AIInfluenceMap | null
): OrbitalEvacuationResult {
  const evacuatedIds: number[] = [];
  const escapeDist = dangerRadius + 4.0;
  const worldSize = getWorldBound(sim);

  for (let i = 0; i < myUnits.length; i++) {
    const u = myUnits[i];
    if (!u || u.hp <= 0 || u.garrisonedIn) continue;
    let { x: cx, z: cz } = hazards[0];
    let d = Infinity;
    for (const h of hazards) {
      const away = Math.hypot(u.x - h.x, u.z - h.z);
      if (away >= d) continue;
      d = away;
      cx = h.x;
      cz = h.z;
    }
    if (d >= dangerRadius) continue;

    // Prefer low-threat outward direction if influenceMap is supplied
    const baseAng = d > 0.1 ? Math.atan2(u.z - cz, u.x - cx) : i * 0.75;
    let bestAng = baseAng;
    if (influenceMap) {
      let bestThreat = Infinity;
      const offsets = [0, 0.55, -0.55, 1.1, -1.1];
      for (let oi = 0; oi < offsets.length; oi++) {
        const candAng = baseAng + offsets[oi];
        const px = clampWorldCoord(cx + Math.cos(candAng) * escapeDist, worldSize);
        const pz = clampWorldCoord(cz + Math.sin(candAng) * escapeDist, worldSize);
        const th = influenceMap.sample('threat', px, pz) + Math.abs(offsets[oi]) * 0.5;
        if (th < bestThreat) {
          bestThreat = th;
          bestAng = candAng;
        }
      }
    }

    const tx = clampWorldCoord(cx + Math.cos(bestAng) * escapeDist, worldSize);
    const tz = clampWorldCoord(cz + Math.sin(bestAng) * escapeDist, worldSize);
    sim.issueMove?.([u.id], tx, tz, { attackMove: false });
    evacuatedIds.push(u.id);
  }

  return { evacuatedCount: evacuatedIds.length, evacuatedIds };
}

/** Clears units off the path a gravity vortex takes over the next few seconds. */
function handleVortexEvacuation(
  sim: MapTacticsSimLike,
  hole: FieldEvent & { radius: number },
  myUnits: ReadonlyArray<AIUnitState>,
  influenceMap?: AIInfluenceMap | null
): OrbitalEvacuationResult {
  const now = fieldProgress(hole);
  if (now >= HOLE_NOVA) return { evacuatedCount: 0, evacuatedIds: [] };
  // Half-second points keep the way out close to square with the path.
  const ahead = Array.from({ length: 13 }, (_, i) => vortex(hole, Math.min(1, now + (i * 0.5) / hole.duration)));
  return clearHazard(sim, myUnits, ahead, hole.radius + VORTEX_SAFE_MARGIN, influenceMap);
}

/** Survival comes before every other order: leave the ground an active disaster is about to destroy. */
export function handleDisasterEvacuation(
  sim: MapTacticsSimLike | null | undefined,
  myUnits: ReadonlyArray<AIUnitState>,
  influenceMap?: AIInfluenceMap | null
): OrbitalEvacuationResult {
  const disaster = sim?.disasters?.activeDisaster;
  return sim && disaster?.type === 'gravity_vortex'
    ? handleVortexEvacuation(sim, disaster as FieldEvent & { radius: number }, myUnits, influenceMap)
    : handleOrbitalCrashEvacuation(sim, myUnits, influenceMap);
}

/**
 * Reacts to Doomsday `incomingThreatStrikes` during the 2.5s windup:
 * triggers `triggerLockdown` on targeted high-value structures and scatters friendly units outside blast radius.
 */
export function handleDoomsdayIncomingStrikes(
  sim: MapTacticsSimLike | null | undefined,
  teamId: number,
  myBuildings: ReadonlyArray<AIBuildingState>,
  myUnits: ReadonlyArray<AIUnitState>,
  incomingThreatStrikes: ReadonlyArray<IncomingThreatStrike> | null | undefined
): DoomsdayStrikeDefenseResult {
  const lockedDownBuildingIds: number[] = [];
  const scatteredUnitIds: number[] = [];
  if (!sim || !Array.isArray(incomingThreatStrikes) || incomingThreatStrikes.length === 0) {
    return { lockedDownBuildingIds, scatteredUnitIds };
  }

  const worldSize = getWorldBound(sim);
  const scatteredSet = new Set<number>();
  const lockedSet = new Set<number>();

  for (let si = 0; si < incomingThreatStrikes.length; si++) {
    const strike = incomingThreatStrikes[si];
    if (!strike || !Number.isFinite(strike.x) || !Number.isFinite(strike.z)) continue;
    if (typeof strike.delayRemaining === 'number' && strike.delayRemaining <= 0) continue;

    const blastR =
      typeof strike.radius === 'number' && Number.isFinite(strike.radius) && strike.radius > 0
        ? strike.radius
        : CATALYST_DEFAULT_RADIUS;

    // 1. Trigger Emergency Lockdown on highest-priority targeted friendly structures inside the reticle
    const threatenedBuildings: Array<{ b: AIBuildingState; prio: number }> = [];
    for (let bi = 0; bi < myBuildings.length; bi++) {
      const b = myBuildings[bi];
      if (!b || b.hp <= 0 || lockedSet.has(b.id)) continue;
      if ((b.buildProgress ?? 1.0) < 1.0) continue;
      if (sim.strategy?.isBuildingLockedDown?.(b as never)) continue;
      const prio = LOCKDOWN_BUILDING_PRIORITY[b.type] ?? 0;
      if (prio <= 0) continue;
      const halfFootprint = Math.max(b.w || 2, b.h || 2) * TILE_SIZE * 0.5;
      if (Math.hypot(b.x - strike.x, b.z - strike.z) <= blastR + halfFootprint + 1.5) {
        threatenedBuildings.push({ b, prio });
      }
    }
    threatenedBuildings.sort((a, b) => b.prio - a.prio);
    for (let i = 0; i < threatenedBuildings.length; i++) {
      const targetBld = threatenedBuildings[i].b;
      const ok = sim.executeNetCommand?.(teamId, 'triggerLockdown', { buildingId: targetBld.id });
      if (ok) {
        lockedSet.add(targetBld.id);
        lockedDownBuildingIds.push(targetBld.id);
      }
    }

    // 2. Scatter friendly combat & worker units outside the strike blast radius
    const dangerR = blastR + 3.0;
    const safeDist = blastR + 7.0;
    for (let ui = 0; ui < myUnits.length; ui++) {
      const u = myUnits[ui];
      if (!u || u.hp <= 0 || u.garrisonedIn || scatteredSet.has(u.id)) continue;
      if (Math.hypot(u.x - strike.x, u.z - strike.z) >= dangerR) continue;
      moveUnitRadiallyAway(sim, u, strike.x, strike.z, safeDist, ui * 0.85, worldSize);
      scatteredSet.add(u.id);
      scatteredUnitIds.push(u.id);
    }
  }

  return { lockedDownBuildingIds, scatteredUnitIds };
}

function isUnitOnAcidFloodTile(sim: MapTacticsSimLike, u: AIUnitState): boolean {
  if ((u as { takingAcidSurge?: boolean }).takingAcidSurge) return true;
  const map = sim.map;
  if (!map) return false;
  const mapSize = map.size || MAP_SIZE;
  const tx = clamp(Math.floor(u.x / TILE_SIZE), 0, mapSize - 1);
  const tz = clamp(Math.floor(u.z / TILE_SIZE), 0, mapSize - 1);
  const idx = tz * mapSize + tx;
  const biome = map.biomes ? map.biomes[idx] : BIOME.DIRT;
  if (biome === BIOME.SEEP || biome === BIOME.FORD) return true;
  if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
  if (biome === BIOME.MARSH) return true;

  const hasElev = typeof map.getHeightAtWorld === 'function' || Boolean(map.heights);
  if (!hasElev) return false;
  const elev =
    typeof map.getHeightAtWorld === 'function' ? map.getHeightAtWorld(u.x, u.z) : map.heights ? map.heights[idx] : 0;
  const seepBase =
    typeof map.seepBaseHeight === 'number' && Number.isFinite(map.seepBaseHeight) ? map.seepBaseHeight : -0.75;
  return Number.isFinite(elev) && elev < seepBase + 0.9;
}

/**
 * Adapts unit posture to active Ion Storms and Acid Seep Surges:
 *  - Ion Storm: suppresses deep air dives and pulls distant Gunships/Swarmers toward safe staging.
 *  - Acid Surge: moves idle/staging non-Chitin ground units off low flooded tiles onto high ground;
 *    flags `chitinSurgeBoost` for Chitin (+5% HP & Vitrix immunity).
 */
export function handleDisasterAdaptations(
  sim: MapTacticsSimLike | null | undefined,
  teamId: number,
  factionId: string,
  myUnits: ReadonlyArray<AIUnitState>,
  perceptionSnap: MapTacticsPerceptionLike | null | undefined,
  influenceMap?: AIInfluenceMap | null
): DisasterAdaptationResult {
  const ionStormActive = Boolean(perceptionSnap?.ionStormActive ?? sim?.disasters?.ionStormActive);
  const acidSurgeActive = Boolean(perceptionSnap?.acidSurgeActive ?? sim?.disasters?.acidSurgeActive);
  const recalledAirIds: number[] = [];
  const evacuatedAcidUnitIds: number[] = [];

  if (!sim) {
    return {
      suppressAirDive: ionStormActive,
      chitinSurgeBoost: acidSurgeActive && factionId === 'chitin',
      recalledAirIds,
      evacuatedAcidUnitIds,
    };
  }

  const worldSize = getWorldBound(sim);
  const home = resolveTeamHomePos(sim, teamId, perceptionSnap, worldSize);

  if (ionStormActive) {
    const safeStaging = influenceMap?.findSafestTile(home.x, home.z, 6, 22) ?? home;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0 || u.garrisonedIn || u.hasRelicId != null) continue;
      const isAirStormAffected = u.type === 'gunship' || u.type === 'swarmer' || Boolean(u.flying);
      if (!isAirStormAffected) continue;
      if (Math.hypot(u.x - home.x, u.z - home.z) > 26) {
        sim.issueMove?.([u.id], safeStaging.x, safeStaging.z, { attackMove: false });
        recalledAirIds.push(u.id);
      }
    }
  }

  const chitinSurgeBoost = acidSurgeActive && factionId === 'chitin';
  if (acidSurgeActive && !chitinSurgeBoost) {
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.hp <= 0 || u.garrisonedIn) continue;
      if (u.flying || u.hover || u.maglev || u.movementClass === 'hover') continue;
      if (u.type === 'harvester' || u.type === 'salvager') continue;
      const isIdleOrStaging = !u.state || u.state === 'IDLE' || u.state === 'GUARD';
      if (!isIdleOrStaging) continue;
      if (!isUnitOnAcidFloodTile(sim, u)) continue;

      const highSpot = influenceMap?.findHighGroundNear(u.x, u.z, 2, 34, 8.0) ?? null;
      const dest = highSpot ?? influenceMap?.findSafestTile(u.x, u.z, 6, 24) ?? home;
      sim.issueMove?.([u.id], dest.x, dest.z, { attackMove: false });
      evacuatedAcidUnitIds.push(u.id);
    }
  }

  return {
    suppressAirDive: ionStormActive,
    chitinSurgeBoost,
    recalledAirIds,
    evacuatedAcidUnitIds,
  };
}

/**
 * Strictly filters garrison-eligible infantry to `droid` and `rocket` (matching `worldMechanics.ts:1463`
 * and fixing the `purge` inclusion bug in `squadCommander.ts:3533`).
 */
export function isGarrisonEligibleInfantry(
  u: Pick<AIUnitState, 'type' | 'hp' | 'hasRelicId' | 'garrisonedIn'> | null | undefined
): boolean {
  if (!u) return false;
  if (u.hp !== undefined && u.hp <= 0) return false;
  if (u.hasRelicId != null || u.garrisonedIn) return false;
  return u.type === 'droid' || u.type === 'rocket';
}

/**
 * Filters eligible infantry and ejects friendly garrisons via `ungarrison` when:
 *  - Strongpoint HP drops below 25%
 *  - A visible enemy `flamer` or `purge` closes within 12u
 *  - `crisisStage` is `'mobilize'` or `'desperation'` and the garrison is not actively defending the Yard
 */
export function handleGarrisonEjectAndFilter(
  sim: MapTacticsSimLike | null | undefined,
  teamId: number,
  myUnits: ReadonlyArray<AIUnitState>,
  perceptionSnap: MapTacticsPerceptionLike | null | undefined,
  crisisStage: CrisisStageLike = 'none'
): GarrisonEjectResult {
  const eligibleInfantry = myUnits.filter((u) => isGarrisonEligibleInfantry(u));
  const ejectedGarrisonIds: Array<number | string> = [];
  const unsafeGarrisonIds = new Set<number | string>();
  if (!sim || !perceptionSnap) {
    return { eligibleInfantry, ejectedGarrisonIds, unsafeGarrisonIds };
  }

  const garrisons = perceptionSnap.knownGarrisons || [];
  if (garrisons.length === 0) {
    return { eligibleInfantry, ejectedGarrisonIds, unsafeGarrisonIds };
  }

  const now = perceptionSnap.time ?? sim.time ?? 0;
  const knownEnemies = iterateCollection<KnownEnemyUnit>(perceptionSnap.knownEnemyUnits).filter(
    (e) => e && (now <= 0 || now - (e.lastSeen ?? now) <= 3.5)
  );
  const myYard = (perceptionSnap.myBuildings || []).find((b) => b && b.hp > 0 && b.type === 'yard') ?? null;
  const inCrisis = crisisStage === 'mobilize' || crisisStage === 'desperation';

  for (let i = 0; i < garrisons.length; i++) {
    const g = garrisons[i];
    if (!g || g.destroyed) continue;

    const hpFrac = g.maxHp > 0 ? g.hp / g.maxHp : 1;
    const lowHp = hpFrac < GARRISON_LOW_HP_FRAC;

    let clearerNearby = false;
    for (let ei = 0; ei < knownEnemies.length; ei++) {
      const e = knownEnemies[ei];
      if (e.type !== 'flamer' && e.type !== 'purge') continue;
      if (Math.hypot(e.x - g.x, e.z - g.z) <= GARRISON_CLEARER_RADIUS) {
        clearerNearby = true;
        break;
      }
    }

    // The same hazard must also prevent immediate re-entry after evacuation,
    // including when the last occupant leaving turns the strongpoint neutral.
    if (lowHp || clearerNearby) unsafeGarrisonIds.add(g.id);
    if (g.owner !== teamId || g.occupantCount <= 0) continue;

    let crisisEject = false;
    if (inCrisis) {
      let activelyDefendingYard = false;
      if (myYard && Math.hypot(g.x - myYard.x, g.z - myYard.z) <= 24) {
        for (let ei = 0; ei < knownEnemies.length; ei++) {
          if (Math.hypot(knownEnemies[ei].x - myYard.x, knownEnemies[ei].z - myYard.z) <= 22) {
            activelyDefendingYard = true;
            break;
          }
        }
      }
      crisisEject = !activelyDefendingYard;
    }

    if (lowHp || clearerNearby || crisisEject) {
      // Pass both strongpointId (canonical netCommands.ts key) and garrisonId for full compatibility
      const ok = sim.executeNetCommand?.(teamId, 'ungarrison', {
        strongpointId: g.id,
        garrisonId: g.id,
      });
      if (ok !== false) {
        ejectedGarrisonIds.push(g.id);
      }
    }
  }

  return { eligibleInfantry, ejectedGarrisonIds, unsafeGarrisonIds };
}

/**
 * Executes interactive map plays strictly from FoW-gated perception:
 *  1. Street Transformer EMP ambush (2+ visible enemies within 9.0u -> ranged units within 22u shoot it)
 *  2. Maglev Train derailment (enemy owns >= 1 Waystation & live-visible train within 18u of >= 3 combat units)
 *  3. Armed Voltaic Decoy flee (friendly units within 8.5u move outside 6.5u blast)
 *  4. Untapped GeoVent eruption dodge (idle units within 6.0u when eruptionTimer <= 4.0s)
 *  5. Stealth Bio-Park / unseen-damage detector sweep target selection
 */
export function handleInteractiveMapPlays(
  sim: MapTacticsSimLike | null | undefined,
  teamId: number,
  myUnits: ReadonlyArray<AIUnitState>,
  perceptionSnap: MapTacticsPerceptionLike | null | undefined,
  home: { x: number; z: number },
  isEnemyFn: (otherTeam: number) => boolean
): InteractiveMapPlaysResult {
  const transformerAmbushIds: Array<number | string> = [];
  const maglevAttackUnitIds: number[] = [];
  const decoyFleeUnitIds: number[] = [];
  const geoVentDodgeUnitIds: number[] = [];
  let stealthSweepTarget: StealthSweepTarget | null = null;

  if (!sim || !perceptionSnap) {
    return {
      transformerAmbushIds,
      maglevAttackUnitIds,
      decoyFleeUnitIds,
      geoVentDodgeUnitIds,
      stealthSweepTarget,
    };
  }

  const worldSize = getWorldBound(sim);
  const now = perceptionSnap.time ?? sim.time ?? 0;
  const fog = perceptionSnap.fog ?? null;
  const visibleEnemies = iterateCollection<KnownEnemyUnit>(perceptionSnap.knownEnemyUnits).filter(
    (e) => e && isEnemyFn(e.team) && (now <= 0 || now - (e.lastSeen ?? now) <= 3.0)
  );
  const knownEnemyBuildings = iterateCollection<KnownEnemyBuilding>(perceptionSnap.knownEnemyBuildings).filter(
    (b) => b && isEnemyFn(b.team)
  );
  const busyUnitIds = new Set<number>();

  // 1. Street Transformer EMP ambush
  const transformers = perceptionSnap.knownTransformers || [];
  for (let ti = 0; ti < transformers.length; ti++) {
    const tr = transformers[ti];
    if (!tr || tr.destroyed || tr.hp <= 0) continue;
    const empR =
      tr.empRadius > 0 ? Math.min(tr.empRadius, TRANSFORMER_EMP_TRIGGER_RADIUS) : TRANSFORMER_EMP_TRIGGER_RADIUS;

    let enemiesInArc = 0;
    let closestEnemyInArc: KnownEnemyUnit | null = null;
    let closestEnemyDist = Infinity;
    for (let ei = 0; ei < visibleEnemies.length; ei++) {
      const e = visibleEnemies[ei];
      const d = Math.hypot(e.x - tr.x, e.z - tr.z);
      if (d <= empR) {
        enemiesInArc++;
        if (d < closestEnemyDist) {
          closestEnemyDist = d;
          closestEnemyInArc = e;
        }
      }
    }
    if (enemiesInArc < 2) continue;

    const shooters: number[] = [];
    for (let ui = 0; ui < myUnits.length; ui++) {
      const u = myUnits[ui];
      if (busyUnitIds.has(u.id) || !isRangedCombatUnit(u)) continue;
      if (Math.hypot(u.x - tr.x, u.z - tr.z) <= TRANSFORMER_SHOOTER_MAX_RANGE) {
        shooters.push(u.id);
        if (shooters.length >= 4) break;
      }
    }
    if (shooters.length === 0) continue;

    const pickedProp = sim.pickDestructibleProp?.(tr.x, tr.z, 3.0) ?? null;
    const propTargetId: number | string = pickedProp ? pickedProp.propId : tr.id;
    let ordered = false;
    if (typeof sim.issueAttackProp === 'function') {
      ordered = Boolean(sim.issueAttackProp(shooters, propTargetId));
    }
    if (!ordered && typeof propTargetId === 'number') {
      ordered = Boolean(sim.executeNetCommand?.(teamId, 'attackProp', { unitIds: shooters, propId: propTargetId }));
    }
    if (!ordered && closestEnemyInArc) {
      // Fallback: focus fire on enemy right beside transformer so splash/weapons fire arcs it
      sim.issueAttack?.(shooters, closestEnemyInArc.id);
      ordered = true;
    }
    if (ordered) {
      for (let si = 0; si < shooters.length; si++) busyUnitIds.add(shooters[si]);
      transformerAmbushIds.push(tr.id);
    }
  }

  // 2. Maglev Train derailment when enemy owns >= 1 known Waystation
  const waystations = perceptionSnap.knownWaystations || [];
  const enemyOwnsWaystation = waystations.some((ws) => ws && ws.owner >= 0 && isEnemyFn(ws.owner));
  const maglev = sim.worldMechanics?.maglev as
    | { active?: boolean; train?: { x: number; z: number; hp: number; state?: string } | null }
    | null
    | undefined;
  const train = maglev?.active !== false ? maglev?.train : null;
  const trainVisible =
    enemyOwnsWaystation && train && isFogVisible(fog, train.x, train.z) && train.hp > 0 && train.state !== 'derailed';
  if (train) {
    const candidates: number[] = [];
    const release: number[] = [];
    let engaged = 0;
    for (const u of myUnits) {
      if (u.team !== teamId || busyUnitIds.has(u.id)) continue;
      const distance = trainVisible ? Math.hypot(u.x - train.x, u.z - train.z) : Infinity;
      if (u.attackTargetId === 'maglev:train') {
        // Do not pursue a passing train across the map, or refresh an order
        // already in progress on every tactical update.
        if (distance > MAGLEV_ENGAGE_RADIUS) release.push(u.id);
        else {
          engaged++;
          busyUnitIds.add(u.id);
        }
        continue;
      }
      if (
        distance > MAGLEV_ENGAGE_RADIUS ||
        u.state !== 'IDLE' ||
        u.hasRelicId != null ||
        u.isDecoy ||
        u.boardTargetId != null ||
        !isCombatUnit(u)
      )
        continue;
      const weapon = u.weapon ?? UNITS[u.type]?.weapon;
      if (weapon && !weapon.airOnly && distance <= weapon.range + 2) candidates.push(u.id);
    }
    if (release.length) sim.executeNetCommand?.(teamId, 'stop', { unitIds: release });
    const ids = candidates.slice(0, Math.max(0, MAGLEV_MIN_SQUAD - engaged));
    if (ids.length && engaged + ids.length >= MAGLEV_MIN_SQUAD) {
      const ordered =
        Boolean(sim.executeNetCommand?.(teamId, 'attackTarget', { unitIds: ids, targetId: 'maglev:train' })) ||
        (typeof sim.issueAttack === 'function' ? (sim.issueAttack(ids, 'maglev:train'), true) : false);
      if (ordered) {
        for (const id of ids) {
          busyUnitIds.add(id);
          maglevAttackUnitIds.push(id);
        }
      }
    }
  }

  // 3. Armed Voltaic Decoy flee (1.5s fuse, 6.5u blast -> flee if within 8.5u)
  const caches = perceptionSnap.knownCaches || [];
  for (let ci = 0; ci < caches.length; ci++) {
    const c = caches[ci];
    if (!c || c.collected || !c.armed) continue;
    for (let ui = 0; ui < myUnits.length; ui++) {
      const u = myUnits[ui];
      if (!u || u.hp <= 0 || u.garrisonedIn || busyUnitIds.has(u.id)) continue;
      if (Math.hypot(u.x - c.x, u.z - c.z) <= DECOY_FLEE_RADIUS) {
        moveUnitRadiallyAway(sim, u, c.x, c.z, DECOY_SAFE_DIST, ui * 0.9, worldSize);
        busyUnitIds.add(u.id);
        decoyFleeUnitIds.push(u.id);
      }
    }
  }

  // 4. GeoVent eruption dodge (untapped vent with eruptionTimer <= 4.0s -> move idle units within 6.0u)
  const vents = perceptionSnap.knownGeoVents || [];
  const liveVents = sim.hazards?.geoVents || [];
  for (let vi = 0; vi < vents.length; vi++) {
    const v = vents[vi];
    if (!v || v.suppressed || (v.tappedByTeam ?? -1) >= 0) continue;
    let timer = v.eruptionTimer;
    if (timer === undefined && isFogVisible(fog, v.x, v.z)) {
      const live = liveVents.find((lv) => lv && lv.id === v.id);
      if (live && typeof live.eruptionTimer === 'number') {
        timer = live.eruptionTimer;
      }
    }
    if (typeof timer !== 'number' || !Number.isFinite(timer) || timer > GEOVENT_DODGE_TIMER_SEC) continue;

    for (let ui = 0; ui < myUnits.length; ui++) {
      const u = myUnits[ui];
      if (!u || u.hp <= 0 || u.garrisonedIn || u.flying || busyUnitIds.has(u.id)) continue;
      if (u.state && u.state !== 'IDLE') continue;
      if (Math.hypot(u.x - v.x, u.z - v.z) <= GEOVENT_DODGE_RADIUS) {
        moveUnitRadiallyAway(sim, u, v.x, v.z, GEOVENT_SAFE_DIST, ui * 1.1, worldSize);
        busyUnitIds.add(u.id);
        geoVentDodgeUnitIds.push(u.id);
      }
    }
  }

  // 5. Stealth Bio-Park / unseen-damage detector sweep target
  const dmgEvents = perceptionSnap.recentDamageEvents || [];
  let bestDmgScore = -Infinity;
  for (let di = 0; di < dmgEvents.length; di++) {
    const ev = dmgEvents[di];
    if (!ev || !Number.isFinite(ev.x) || !Number.isFinite(ev.z)) continue;
    const age = Math.max(0, now - (ev.time ?? now));
    if (age > 4.5) continue;
    const hasVisibleAttacker =
      visibleEnemies.some((e) => Math.hypot(e.x - ev.x, e.z - ev.z) <= 14.0) ||
      knownEnemyBuildings.some((b) => Math.hypot(b.x - ev.x, b.z - ev.z) <= 16.0);
    if (hasVisibleAttacker) continue;
    const score = (ev.severity || 1.5) * 4 - age;
    if (score > bestDmgScore) {
      bestDmgScore = score;
      stealthSweepTarget = { x: ev.x, z: ev.z, reason: 'unseen_damage' };
    }
  }

  if (!stealthSweepTarget) {
    const parks = perceptionSnap.knownStealthParks || [];
    const detectors = myUnits.filter(
      (u) => u && u.hp > 0 && !u.garrisonedIn && (u.type === 'scout' || u.type === 'empwalker')
    );
    let bestParkDist = Infinity;
    for (let pi = 0; pi < parks.length; pi++) {
      const p = parks[pi];
      if (!p) continue;
      const alreadyCovered = detectors.some((d) => Math.hypot(d.x - p.x, d.z - p.z) <= Math.max(4.5, p.radius));
      if (alreadyCovered) continue;
      const dHome = Math.hypot(p.x - home.x, p.z - home.z);
      if (dHome < bestParkDist) {
        bestParkDist = dHome;
        stealthSweepTarget = { x: p.x, z: p.z, reason: 'stealth_park' };
      }
    }
  }

  return {
    transformerAmbushIds,
    maglevAttackUnitIds,
    decoyFleeUnitIds,
    geoVentDodgeUnitIds,
    stealthSweepTarget,
  };
}

/**
 * Picks the optimal drop coordinates for Sky-Drop Pod (`triggerDropPod`) and Ironbloom `triggerDropBunker`:
 *  1. Base defense if `baseThreatPos` is set
 *  2. Crisis breach flank (or direct objective in `desperation`)
 *  3. Contested or uncarried Singularity Core
 *  4. Known enemy backline refinery / power / extractor
 *  5. Forward staging toward inferred enemy base/spawn
 */
export function pickOffensiveDropTarget(
  perceptionSnap: MapTacticsPerceptionLike | null | undefined,
  crisisState: CrisisStateLike | null | undefined,
  home: { x: number; z: number },
  baseThreatPos: { x: number; z: number } | null | undefined,
  isEnemyFn: (otherTeam: number) => boolean
): OffensiveDropTarget {
  if (baseThreatPos && Number.isFinite(baseThreatPos.x) && Number.isFinite(baseThreatPos.z)) {
    return { x: baseThreatPos.x, z: baseThreatPos.z, reason: 'base_defense' };
  }

  if (
    crisisState &&
    crisisState.stage &&
    crisisState.stage !== 'none' &&
    crisisState.targetPos &&
    Number.isFinite(crisisState.targetPos.x) &&
    Number.isFinite(crisisState.targetPos.z)
  ) {
    const tp = crisisState.targetPos;
    if (crisisState.stage === 'desperation') {
      return { x: clamp(tp.x, 6, WORLD_SIZE - 6), z: clamp(tp.z, 6, WORLD_SIZE - 6), reason: 'crisis_breach' };
    }
    const dx = home.x - tp.x;
    const dz = home.z - tp.z;
    const d = Math.hypot(dx, dz) || 1;
    const flankOff = Math.min(8.0, d * 0.25);
    return {
      x: clamp(tp.x + (dx / d) * flankOff, 6, WORLD_SIZE - 6),
      z: clamp(tp.z + (dz / d) * flankOff, 6, WORLD_SIZE - 6),
      reason: 'crisis_breach',
    };
  }

  // Contested / exposed / visible Singularity Core
  const relics = [...(perceptionSnap?.exposedRelics || []), ...(perceptionSnap?.visibleRelics || [])];
  let bestRelic: { x: number; z: number; score: number } | null = null;
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.z)) continue;
    const isEnemyCarrier = r.carrierId != null && r.carrierTeam >= 0 && isEnemyFn(r.carrierTeam);
    const isFree = r.carrierId == null && r.socketBuildingId == null;
    if (!isEnemyCarrier && !isFree) continue;
    const score = (isEnemyCarrier ? 120 : 100) - Math.hypot(r.x - home.x, r.z - home.z) * 0.25;
    if (!bestRelic || score > bestRelic.score) {
      bestRelic = { x: r.x, z: r.z, score };
    }
  }
  if (bestRelic) {
    return { x: bestRelic.x, z: bestRelic.z, reason: 'contested_relic' };
  }

  // Known enemy backline refinery / power / extractor
  const enemyBuildings = iterateCollection<KnownEnemyBuilding>(perceptionSnap?.knownEnemyBuildings).filter(
    (b) => b && isEnemyFn(b.team)
  );
  let bestBackline: { x: number; z: number; score: number } | null = null;
  for (let i = 0; i < enemyBuildings.length; i++) {
    const b = enemyBuildings[i];
    const basePrio = BACKLINE_DROP_PRIORITY[b.type] ?? 0;
    if (basePrio <= 0) continue;
    let nearbyDefs = 0;
    for (let j = 0; j < enemyBuildings.length; j++) {
      if (enemyBuildings[j].isDefense && Math.hypot(enemyBuildings[j].x - b.x, enemyBuildings[j].z - b.z) <= 14) {
        nearbyDefs++;
      }
    }
    const score = basePrio - nearbyDefs * 18;
    if (!bestBackline || score > bestBackline.score) {
      bestBackline = { x: b.x, z: b.z, score };
    }
  }
  if (bestBackline) {
    return { x: bestBackline.x, z: bestBackline.z, reason: 'enemy_backline' };
  }

  const enemyAnchor = perceptionSnap?.inferredEnemyBases?.[0] ||
    perceptionSnap?.inferredEnemySpawns?.[0] || { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  return {
    x: clamp(home.x + (enemyAnchor.x - home.x) * 0.35, 8, WORLD_SIZE - 8),
    z: clamp(home.z + (enemyAnchor.z - home.z) * 0.35, 8, WORLD_SIZE - 8),
    reason: 'forward_staging',
  };
}
