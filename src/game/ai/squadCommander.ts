/**
 * Layer 5: Coordinated Squad Commander & Tactical Micro (AISquadCommander)
 *
 * Non-cheating tactical unit manager for MALFUTURE Cognitive AI 2.0:
 *  - Coordinated assaults after grace and cooldown. Armored columns weigh their
 *    strength against the defenders last seen around a known base.
 *  - Non-aggressive Scouting ({ attackMove: false }) capped at 1-2 active scouts.
 *  - Salvage Relay 2-unit escort+capture pairs & contested rotation.
 *  - Base defense, Hard/Brutal repair retreat micro (<32% -> >70% HP), Tow-Rig salvage towing,
 *    and Sapper repair / Tech Landmark capture / Bridge hack / Factory sabotage.
 *  - Focus-fire target prioritization and long-range kiting micro on >=4-unit squads.
 *  - Relic pickup/escort/global carrier intercept, guarded Vault/Cache raiding (>=3 units),
 *    Hover Skimmer & Gunship water/flank-corridor routing, Stealth Bio-Park ambush,
 *    Sleeper spring triggers, Compound Lockdowns, Commander Powers, and Leviathan aura escorts.
 */

import { RoleSet, RoleMap, type UnitRoles } from './unitRoles.js';
import { isSupportVehicle } from '../sim/supportOrders.js';
import { WORLD_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import { UNITS, POWERS } from '../config.js';
import { CACHE_TYPES, isNewSceneRuleItem } from '../expansionConfig.js';
import { BIOME } from '../mapGen.js';
import { pointToSegmentDist } from '../map/worldGraph.js';
import { AEGIS_SHIELD_MAX_HP, AEGIS_SHIELD_RADIUS, TOWRIG_HARPOON_RANGE } from '../strategySystem.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';
import type { WeaponDef } from '../types.js';
import { countsTowardCombatLimit, isAllyTeamFor, isEnemyTeamFor, openingCombatLimit } from './aiHelpers.js';
import { followColumns } from './supportColumns.js';
import { directAirWing } from './airWing.js';
import {
  atOutpost,
  bypassOutpost,
  insideYard,
  marchingToObjective,
  passageObjective,
  passingRival,
  pursuingWonder,
  quietGuard,
  type Passage,
} from './countdownPassage.js';
import { canFocusObjective, clearApproach, planTimedAssault } from './timedAssault.js';
import { openingAt } from './battleOpenings.js';
import {
  defendObjectives,
  friendlyCountdown,
  friendlyObjectives,
  guardWonder,
  ownWonderSite,
} from './objectiveDefense.js';
import { sendWonderSapper } from './wonderCapture.js';
import { chooseSacredSite, occupySacredSite, sacredLeader } from './sacredSites.js';
import {
  canCompleteSet,
  chooseCoreRun,
  CoreRunHistory,
  deliverCore,
  finalCoreBeacon,
  finalCoreVault,
  returnFinalCommandCore,
  type RelicAssignment,
} from './coreMissions.js';
import { assaultPower, chooseBaseAssault, hasAssaultForce, minimumColumnSize, rampedWaveSize } from './baseAssault.js';
import {
  COVER_FIELD_CAPACITY,
  COVER_RESERVE_REACH,
  COVER_SEATED_FRACTION,
  pickAttackCoverField,
  pickStagingCoverField,
  type CoverSpot,
} from './coverTactics.js';
import type { AIInfluenceMap } from './influenceMap.js';
import {
  computeCrisisWavePolicy,
  createIdleCrisisState,
  evaluateCrisisState,
  findCoreHeistTarget,
  getCrisisTargetPriorityBonus,
  type AICrisisState,
} from './crisisResponse.js';
import {
  canCastFactionEmp,
  pickFactionCatalystTarget,
  pickFactionEmpTarget,
  pickFactionReconTarget,
} from './factionPowers.js';
import { createFactionTacticsState, executeFactionTactics, type FactionTacticsState } from './factionTactics.js';
import {
  handleDisasterAdaptations,
  handleDoomsdayIncomingStrikes,
  handleGarrisonEjectAndFilter,
  handleInteractiveMapPlays,
  handleOrbitalCrashEvacuation,
  pickOffensiveDropTarget,
} from './mapTactics.js';
import { getSiegeProtocolDirective, runTacticalGauntletAllyStep } from './modeAdapters.js';
import {
  computeUnitThreatValue,
  getMonolithSiegeContext,
  type AIBuildingState,
  type AIDifficultyConfig,
  type AIFogLike,
  type AIPerceptionSnapshot,
  type AISimulationLike,
  type AITeamState,
  type AIUnitState,
  type DoomsdayPerceptionIntel,
  type KnownBridge,
  type KnownChoke,
  type KnownCryoLeak,
  type KnownEnemyBuilding,
  type KnownLandmark,
  type KnownSacredSite,
  type MonolithSiegeContext,
} from './perception.js';
import type { AIBrainState } from './utilityBrain.js';

export interface ExploreLandmark {
  x: number;
  z: number;
  kind: string;
}

export interface ScoutTarget {
  x: number;
  z: number;
  assignedAt: number;
}

export type { RelicAssignment } from './coreMissions.js';

export interface VaultRaidAssignment {
  vaultId?: number;
  cacheId?: number;
  x: number;
  z: number;
  assignedAt: number;
}

export interface FlankAssignment {
  targetX: number;
  targetZ: number;
  waypointX: number;
  waypointZ: number;
  assignedAt: number;
}

export interface VisibleEnemyLike {
  id: number;
  type: string;
  team?: number;
  x: number;
  z: number;
  flying?: boolean;
  anchored?: boolean;
  isAir?: boolean;
  category?: string;
  inCover?: boolean;
  hp?: number;
  maxHp?: number;
  weapon?: WeaponDef | null;
  isDecoy?: boolean;
  harpoonedTimer?: number;
}

// A public timer may supply a location without revealing the structure.
// Direct orders still require an actual building in this commander's sight.
function visibleCountdownTarget(
  visible: readonly VisibleEnemyLike[],
  crisis: AICrisisState | null | undefined,
  snap: Partial<AIPerceptionSnapshot> | null | undefined
): VisibleEnemyLike | undefined {
  if (!crisis || !Number.isFinite(crisis.timeLeft) || crisis.targetBuildingId == null) return;
  const target = visible.find((b) => b.id === crisis.targetBuildingId && b.team === crisis.enemyTeam);
  if (!target) return;
  if (crisis.kind === 'wonder' && target.type === 'wonder') return target;
  if (crisis.kind === 'relic' && (snap?.exposedRelics ?? []).some((r) => r.socketBuildingId === target.id))
    return target;
}

export interface ChokeAssignment {
  kind: 'bridge' | 'choke';
  id: number | string;
  action: 'clear' | 'destroy';
  assignedAt: number;
}

export interface DoomsdayStrikePlan {
  x: number;
  z: number;
  salvoCount: number;
  kind: 'exposed_power' | 'exposed_target' | 'weakened_shield' | 'saturation_strike';
  score: number;
  strikesNeeded: number;
  shielded: boolean;
  targetTypes: string[];
}

function scoreDoomsdayBuildingValue(b: KnownEnemyBuilding, enemyHasShieldsOrSilo: boolean): number {
  if (b.type === 'wonder') {
    const stage = b.wonderStage ?? 1;
    return 68 + (stage >= 3 ? 35 : stage >= 2 ? 12 : 0);
  }
  if (b.type === 'superweapon') return 60;
  if (b.type === 'power' || b.type === 'geotap') return enemyHasShieldsOrSilo ? 54 : 24;
  if (b.type === 'tech') return 38;
  if (b.type === 'launchpad') return 34;
  if (b.type === 'aegis_dome') return 32;
  if (b.type === 'yard') return 30;
  if (b.type === 'factory' || b.type === 'helipad' || b.type === 'repairbay') return 26;
  if (b.type === 'artillery') return 22;
  if (b.type === 'obelisk' || b.type === 'emptower' || b.type === 'sam' || b.type === 'hive') return 18;
  return 12;
}

/**
 * Evaluates strictly FoW-known enemy buildings for Doomsday Catalyst Strike targeting:
 *  - Never fires into unscouted Fog of War.
 *  - Never wastes single strikes on active full-HP `aegis_dome` bubbles.
 *  - Prioritizes exposed `power`/`geotap` plants to brown out domes, or unshielded `superweapon`/`wonder` targets.
 *  - Synchronizes `2+` charged Catalyst Cannons for a saturation strike when shielded clusters can be overloaded.
 */
export function evaluateDoomsdayCatalystStrike(
  knownBuildings: KnownEnemyBuilding[],
  readyCannons: number,
  doomsdayIntel: DoomsdayPerceptionIntel | null | undefined,
  home: { x: number; z: number },
  isAllyFn: (teamA: number, teamB: number) => boolean,
  pendingStrikes: ReadonlyArray<{ team: number; x: number; z: number }> = [],
  team = 1
): DoomsdayStrikePlan | null {
  if (readyCannons <= 0 || knownBuildings.length === 0) return null;

  const strikeRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
  const baseDmg = POWERS.catalyst_strike?.damage ?? 800;
  const domeRadius = AEGIS_SHIELD_RADIUS;
  const domeRadiusSq = domeRadius * domeRadius;

  const enemyLowPowerByTeam = new Map<number, boolean>();
  if (doomsdayIntel?.globalTelemetry && Array.isArray(doomsdayIntel.enemies)) {
    for (let i = 0; i < doomsdayIntel.enemies.length; i++) {
      const e = doomsdayIntel.enemies[i];
      enemyLowPowerByTeam.set(e.team, Boolean(e.lowPower));
    }
  }

  const activeDomes: KnownEnemyBuilding[] = [];
  const enemyHasShieldsOrSilo = new Set<number>();
  for (let i = 0; i < knownBuildings.length; i++) {
    const b = knownBuildings[i];
    if (!b) continue;
    if (b.type === 'aegis_dome' || b.type === 'superweapon' || b.type === 'wonder') {
      enemyHasShieldsOrSilo.add(b.team);
    }
    if (b.type !== 'aegis_dome') continue;
    if (b.poweredOff || b.empDisabled || enemyLowPowerByTeam.get(b.team)) continue;
    const shieldHp = b.shieldHpEst ?? b.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
    if (shieldHp > 0) activeDomes.push(b);
  }

  // Generate candidate aim points: every known building center + pairwise midpoints for saturation splash
  const candidates: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < knownBuildings.length; i++) {
    const a = knownBuildings[i];
    candidates.push({ x: a.x, z: a.z });
    for (let j = i + 1; j < knownBuildings.length; j++) {
      const b = knownBuildings[j];
      if (!isAllyFn(a.team, b.team)) continue;
      if (dist2D(a.x, a.z, b.x, b.z) <= 16.0) {
        candidates.push({ x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 });
      }
    }
  }

  const domeById = new Map<number, KnownEnemyBuilding>();
  for (let i = 0; i < activeDomes.length; i++) {
    domeById.set(activeDomes[i].id, activeDomes[i]);
  }

  let bestPlan: DoomsdayStrikePlan | null = null;
  const domeDrainPerStrike = new Map<number, number>();

  for (let ci = 0; ci < candidates.length; ci++) {
    const cx = candidates[ci].x;
    const cz = candidates[ci].z;

    let alreadyInbound = false;
    for (let pi = 0; pi < pendingStrikes.length; pi++) {
      const ps = pendingStrikes[pi];
      if (ps && ps.team === team && dist2D(ps.x, ps.z, cx, cz) <= strikeRadius) {
        alreadyInbound = true;
        break;
      }
    }
    if (alreadyInbound) continue;

    domeDrainPerStrike.clear();
    let unshieldedValue = 0;
    let shieldedValue = 0;
    let hasExposedPower = false;
    let maxExposedPowerHp = 0;
    const targetTypes: string[] = [];

    for (let bi = 0; bi < knownBuildings.length; bi++) {
      const b = knownBuildings[bi];
      const bRadius = Math.max(b.w || 2, b.h || 2) * 0.8;
      const lim = strikeRadius + bRadius;
      const d = dist2D(b.x, b.z, cx, cz);
      if (d > lim) continue;

      targetTypes.push(b.type);
      const dmg = baseDmg * (1.0 - 0.35 * clamp(d / lim, 0, 1));
      const val = scoreDoomsdayBuildingValue(b, enemyHasShieldsOrSilo.has(b.team));

      // Mirror absorbDomeDamage: pick covering active dome with highest shield pool
      let bestDome: KnownEnemyBuilding | null = null;
      let bestPool = 0;
      for (let di = 0; di < activeDomes.length; di++) {
        const dome = activeDomes[di];
        if (!isAllyFn(dome.team, b.team)) continue;
        const dSq = b.id === dome.id ? 0 : distSq2D(b.x, b.z, dome.x, dome.z);
        if (dSq > domeRadiusSq) continue;
        const pool = dome.shieldHpEst ?? dome.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
        if (pool > bestPool) {
          bestPool = pool;
          bestDome = dome;
        }
      }

      if (bestDome) {
        domeDrainPerStrike.set(bestDome.id, (domeDrainPerStrike.get(bestDome.id) || 0) + dmg);
        shieldedValue += val * (dmg / baseDmg);
      } else {
        unshieldedValue += val * (dmg / baseDmg);
        if (b.type === 'power' || b.type === 'geotap') {
          hasExposedPower = true;
          if (b.hpEst > maxExposedPowerHp) maxExposedPowerHp = b.hpEst;
        }
      }
    }

    if (targetTypes.length === 0) continue;

    const distPenalty = dist2D(cx, cz, home.x, home.z) * 0.03;

    if (unshieldedValue >= 18) {
      const hasStrategicPowerTarget =
        hasExposedPower &&
        knownBuildings.some((b) => (b.type === 'power' || b.type === 'geotap') && enemyHasShieldsOrSilo.has(b.team));
      const kind: DoomsdayStrikePlan['kind'] = hasStrategicPowerTarget ? 'exposed_power' : 'exposed_target';
      const salvoCount =
        kind === 'exposed_power' &&
        readyCannons >= 2 &&
        maxExposedPowerHp > baseDmg * 0.95 &&
        maxExposedPowerHp <= baseDmg * 2.15
          ? 2
          : 1;
      const score = unshieldedValue + (kind === 'exposed_power' ? 20 : 0) - distPenalty;
      if (!bestPlan || score > bestPlan.score) {
        bestPlan = {
          x: cx,
          z: cz,
          salvoCount,
          kind,
          score,
          strikesNeeded: salvoCount,
          shielded: false,
          targetTypes,
        };
      }
      continue;
    }

    if (shieldedValue > 0 && domeDrainPerStrike.size > 0) {
      let strikesNeeded = 1;
      for (const [domeId, drain] of domeDrainPerStrike.entries()) {
        const dome = domeById.get(domeId);
        const pool = dome?.shieldHpEst ?? dome?.maxShieldHp ?? AEGIS_SHIELD_MAX_HP;
        const needed = Math.ceil((pool + 40) / Math.max(1, drain));
        if (needed > strikesNeeded) strikesNeeded = needed;
      }

      // Never waste single strikes (or undersized salvos) against active full-HP Aegis Domes
      if (strikesNeeded > readyCannons) continue;
      if (strikesNeeded >= 2 && readyCannons < 2) continue;

      const kind: DoomsdayStrikePlan['kind'] = strikesNeeded <= 1 ? 'weakened_shield' : 'saturation_strike';
      const score =
        shieldedValue * (kind === 'saturation_strike' ? 0.92 : 0.96) - (strikesNeeded - 1) * 4 - distPenalty;
      if (!bestPlan || score > bestPlan.score) {
        bestPlan = {
          x: cx,
          z: cz,
          salvoCount: strikesNeeded,
          kind,
          score,
          strikesNeeded,
          shielded: true,
          targetTypes,
        };
      }
    }
  }

  return bestPlan;
}

export interface ReserveCheckOptions {
  allowDefending?: boolean;
  allowSally?: boolean;
  allowScouting?: boolean;
  allowRelay?: boolean;
  allowSacred?: boolean;
  allowWaystation?: boolean;
  allowLandmark?: boolean;
  allowGarrison?: boolean;
  allowChoke?: boolean;
  allowRelic?: boolean;
  allowVault?: boolean;
  allowFlank?: boolean;
  allowEscort?: boolean;
  allowMcvEscort?: boolean;
  allowMcvIntercept?: boolean;
}

const CRITICAL_LOCKDOWN_TYPES = new Set([
  'yard',
  'tech',
  'factory',
  'superweapon',
  'wonder',
  'refinery',
  'repairbay',
  'launchpad',
]);

const DEFENDER_BREACH_LOCKDOWN_TYPES = new Set([
  'aegis_dome',
  'obelisk',
  'artillery',
  'emptower',
  'turret',
  'sam',
  'hive',
  'wallgate',
  'extractor',
]);

const CITADEL_CAPTURE_TARGETS = new Set([
  'repairbay',
  'yard',
  'tech',
  'factory',
  'obelisk',
  'artillery',
  'aegis_dome',
  'emptower',
  'launchpad',
  'refinery',
  'power',
  'extractor',
]);

const SABOTAGE_TARGETS = new Set(['factory', 'droidbay', 'helipad', 'superweapon', 'tech', 'launchpad']);

const KITER_TYPES = new Set(['railgun', 'skimmer', 'rocket', 'siege']);
const FLANK_HUNTER_TYPES = new Set(['gunship', 'skimmer', 'scout']);
const COUNTER_BATTERY_TARGETS = new Set(['siege', 'railgun', 'artillery']);
const GLASSBONE_VOLLEY_TYPES = new Set(['tank', 'skimmer']);
const RUSTBORN_HARPOON_PRIORITIES: Readonly<Record<string, number>> = {
  leviathan: 4,
  railgun: 3,
  skimmer: 2,
  tank: 1,
};
const HEAVY_CRYO_VEHICLES = new Set(['tank', 'siege', 'harvester', 'mcv', 'towrig', 'leviathan']);

const FOCUS_PRIORITY: Record<string, number> = {
  siege: 100,
  railgun: 98,
  logistics: 99,
  leviathan: 84,
  artillery: 94,
  aegis_dome: 93,
  obelisk: 92,
  superweapon: 90,
  wonder: 88,
  turret: 82,
  wallturret: 78,
  sleeper: 77,
  sam: 76,
  hive: 75,
  emptower: 74,
  repairbay: 72,
  launchpad: 70,
  empwalker: 68,
  swarmer: 65,
  gunship: 64,
  skimmer: 62,
  tank: 55,
  flamer: 50,
  rocket: 46,
  purge: 44,
  yard: 60,
  factory: 54,
  droidbay: 51,
  helipad: 51,
  tech: 47,
  droid: 38,
  wall: 10,
  wallgate: 14,
  scout: 32,
  harvester: 30,
  salvager: 28,
};

function dist2D(
  ax: number | undefined,
  az: number | undefined,
  bx: number | undefined,
  bz: number | undefined
): number {
  return Math.hypot((ax || 0) - (bx || 0), (az || 0) - (bz || 0));
}

function distSq2D(
  ax: number | undefined,
  az: number | undefined,
  bx: number | undefined,
  bz: number | undefined
): number {
  const dx = (ax || 0) - (bx || 0);
  const dz = (az || 0) - (bz || 0);
  return dx * dx + dz * dz;
}

const distToSegment2D = pointToSegmentDist;

function toArray<T>(
  collection: readonly T[] | Map<unknown, T> | { values?: () => IterableIterator<T> } | null | undefined
): T[] {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection as T[];
  if (typeof (collection as { values?: () => IterableIterator<T> }).values === 'function') {
    return Array.from((collection as { values: () => IterableIterator<T> }).values());
  }
  return [];
}

interface ObjectiveContext {
  teamState: AITeamState;
  myUnits: AIUnitState[];
  visibleUnits: VisibleEnemyLike[];
  perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined;
  influenceMap: AIInfluenceMap | null | undefined;
  home: { x: number; z: number };
}

function isNonCombatUtilityUnit(u: AIUnitState): boolean {
  return Boolean(
    isSupportVehicle(u.type) ||
    u.type === 'dropship' ||
    u.boardTargetId != null ||
    u.type === 'harvester' ||
    u.type === 'salvager' ||
    UNITS[u.type]?.isSalvager ||
    u.type === 'mcv' ||
    u.isMcv ||
    u.type === 'towrig' ||
    UNITS[u.type]?.isTowRig
  );
}

function isCombatUnit(u: AIUnitState | null | undefined): boolean {
  return Boolean(
    u &&
    u.hp > 0 &&
    !u.garrisonedIn &&
    !u.isDecoy &&
    !u.morphing &&
    !((u.morphProgress ?? 0) > 0) &&
    !isNonCombatUtilityUnit(u) &&
    !u.weapon?.airOnly &&
    !u.isEngineer &&
    u.type !== 'engineer' &&
    u.weapon
  );
}

function isHighValueRetreatCandidate(u: AIUnitState | null | undefined): boolean {
  if (!u || u.hp <= 0 || u.garrisonedIn) return false;
  if (u.hasRelicId != null) return false;
  if (isNonCombatUtilityUnit(u)) return false;
  return u.category === 'vehicle' || u.type === 'skimmer' || u.type === 'gunship';
}

export class AISquadCommander {
  sim: AISimulationLike;
  team: number;
  diffConfig: AIDifficultyConfig;
  difficulty: string;
  scoutInterval: number;
  waveCooldownSec: number;
  garrisonReserve: number;
  maxRelays: number;
  capturesRelays: boolean;
  usesRetreatMicro: boolean;
  usesPowers: boolean;
  harvRaidChance: number;
  waveTimer: number;
  scoutTimer: number;
  relayRetryCooldown: number;
  vaultCooldown: number;
  flankCooldown: number;
  sapperCooldown: number;
  doomsdayRaidCooldown: number;
  morphCooldown: number;
  stagingTicks: number;
  readonly unitRoleById: UnitRoles = new Map();
  lastWaveIds: Set<number>;
  scoutingUnitIds: RoleSet;
  scoutTargets: Map<number, ScoutTarget>;
  activeDefendingIds: RoleSet;
  sallyUnitIds: RoleSet;
  retreatingUnitIds: RoleSet;
  relayCaptureAssignments: RoleMap<number>;
  sacredCaptureAssignments: RoleMap<number | string>;
  private readonly _sacredRetryAt = new Map<number | string, number>();
  waystationCaptureAssignments: RoleMap<number | string>;
  landmarkCaptureAssignments: RoleMap<number | string>;
  garrisonAssignments: RoleMap<number | string>;
  chokeAssignments: RoleMap<ChokeAssignment>;
  relicAssignments: RoleMap<RelicAssignment>;
  private readonly _coreRuns = new CoreRunHistory();
  vaultRaidAssignments: RoleMap<VaultRaidAssignment>;
  flankAssignments: RoleMap<FlankAssignment>;
  ambushUnitIds: Set<number>;
  coverUnitIds: Set<number>;
  leviathanEscortIds: RoleMap<number>;
  mcvEscortIds: RoleSet;
  mcvInterceptIds: RoleSet;
  kitingCooldowns: Map<number, number>;
  scrapRouteCooldowns: Map<number, number>;
  relayAvoidUntil: Map<number, number>;
  _exploreLandmarks: ExploreLandmark[] | null;
  _visitedSectors: Map<string, number>;
  _reconSweepHistory: Map<string, number>;
  _liveUnitsMap: Map<number, AIUnitState>;
  _myBuildingsBuf: AIBuildingState[];
  _myUnitsBuf: AIUnitState[];
  _visibleUnitsBuf: VisibleEnemyLike[];
  _visibleBuildingsBuf: VisibleEnemyLike[];
  _depotsBuf: AIBuildingState[];
  _towRigsBuf: AIUnitState[];
  _factionTacticsState: FactionTacticsState;
  _activeCrisisState: AICrisisState | null;
  _stealthSweepTarget: { x: number; z: number } | null;

  constructor(sim: AISimulationLike, teamId = 1, diffConfig: AIDifficultyConfig = {}) {
    this.sim = sim;
    this.team = teamId;
    this.diffConfig = diffConfig && typeof diffConfig === 'object' ? diffConfig : {};

    const diffId = this.diffConfig.id || 'normal';
    this.difficulty = diffId;

    this.scoutInterval = this.diffConfig.scoutInterval ?? 30;
    this.waveCooldownSec = this.diffConfig.waveCooldownSec ?? 75;
    this.garrisonReserve = this.diffConfig.garrisonReserve ?? 3;
    this.maxRelays = this.diffConfig.maxRelays ?? 2;
    this.capturesRelays = this.diffConfig.capturesRelays !== false;
    this.usesRetreatMicro = Boolean(this.diffConfig.usesRetreatMicro);
    this.usesPowers = this.diffConfig.usesPowers !== false;
    this.harvRaidChance = this.diffConfig.harvRaidChance ?? 0.2;

    this.waveTimer = 0;
    this.scoutTimer = this.scoutInterval;
    this.relayRetryCooldown = 0;
    this.vaultCooldown = 0;
    this.flankCooldown = 0;
    this.sapperCooldown = 0;
    this.doomsdayRaidCooldown = 0;
    this.morphCooldown = 0;
    this.stagingTicks = 0;
    this.lastWaveIds = new Set();

    this.scoutingUnitIds = new RoleSet(this.unitRoleById, 'allowScouting');
    this.scoutTargets = new Map();
    this.activeDefendingIds = new RoleSet(this.unitRoleById, 'allowDefending');
    this.sallyUnitIds = new RoleSet(this.unitRoleById, 'allowSally');
    this.retreatingUnitIds = new RoleSet(this.unitRoleById, 'retreat');
    this.relayCaptureAssignments = new RoleMap(this.unitRoleById, 'allowRelay');
    this.sacredCaptureAssignments = new RoleMap(this.unitRoleById, 'allowSacred');
    this.waystationCaptureAssignments = new RoleMap(this.unitRoleById, 'allowWaystation');
    this.landmarkCaptureAssignments = new RoleMap(this.unitRoleById, 'allowLandmark');
    this.garrisonAssignments = new RoleMap(this.unitRoleById, 'allowGarrison');
    this.chokeAssignments = new RoleMap(this.unitRoleById, 'allowChoke');
    this.relicAssignments = new RoleMap(this.unitRoleById, 'allowRelic');
    this.vaultRaidAssignments = new RoleMap(this.unitRoleById, 'allowVault');
    this.flankAssignments = new RoleMap(this.unitRoleById, 'allowFlank');
    this.ambushUnitIds = new Set();
    this.coverUnitIds = new Set();
    this.leviathanEscortIds = new RoleMap(this.unitRoleById, 'allowEscort');
    this.mcvEscortIds = new RoleSet(this.unitRoleById, 'allowMcvEscort');
    this.mcvInterceptIds = new RoleSet(this.unitRoleById, 'allowMcvIntercept');
    this.kitingCooldowns = new Map();
    this.scrapRouteCooldowns = new Map();
    this.relayAvoidUntil = new Map();

    this._exploreLandmarks = null;
    this._visitedSectors = new Map();
    this._reconSweepHistory = new Map();
    this._liveUnitsMap = new Map();
    this._myBuildingsBuf = [];
    this._myUnitsBuf = [];
    this._visibleUnitsBuf = [];
    this._visibleBuildingsBuf = [];
    this._depotsBuf = [];
    this._towRigsBuf = [];
    this._factionTacticsState = createFactionTacticsState();
    this._activeCrisisState = null;
    this._stealthSweepTarget = null;
  }

  _isEnemy(otherTeam: number | null | undefined): boolean {
    return isEnemyTeamFor(this.sim, this.team, otherTeam);
  }

  _isAlly(otherTeam: number | null | undefined): boolean {
    return isAllyTeamFor(this.sim, this.team, otherTeam);
  }

  _getMinDiffWaveSize(): number {
    if (this.diffConfig.minWaveSize !== undefined && Number.isFinite(this.diffConfig.minWaveSize)) {
      return Math.max(6, this.diffConfig.minWaveSize);
    }
    if (this.difficulty === 'easy') return 6;
    if (this.difficulty === 'hard') return 10;
    if (this.difficulty === 'brutal' || this.difficulty === 'unfair') return 12;
    return 8;
  }

  _applyGraceModifiers(base: number, teamState: AITeamState | null | undefined, siegeAttackerCap: number): number {
    const faction = teamState?.faction || teamState?.factionId || 'ironbloom';
    const eff = faction === 'chitin' ? Math.max(41, Math.round(base * 0.95)) : base;
    const role = teamState?.siegeRole || getMonolithSiegeContext(this.sim, this.team)?.role;
    if (this.sim?.gameMode === 'monolith_siege' && role === 'attacker') {
      return Math.min(eff, siegeAttackerCap);
    }
    return eff;
  }

  _getScoutGraceSec(teamState: AITeamState | null | undefined): number {
    const base =
      this.diffConfig.scoutGraceSec ??
      (this.difficulty === 'easy' ? 120 : this.difficulty === 'normal' ? 55 : this.difficulty === 'hard' ? 42 : 41);
    const eff = this._applyGraceModifiers(base, teamState, this.difficulty === 'easy' ? 60 : 24);
    if (this.sim?.gameMode === 'superweapon_race') {
      return Math.min(eff, this.difficulty === 'easy' ? 75 : 25);
    }
    return eff;
  }

  _getAttackGraceSec(teamState: AITeamState | null | undefined): number {
    const base =
      this.diffConfig.attackGraceSec ??
      (this.difficulty === 'easy' ? 240 : this.difficulty === 'normal' ? 160 : this.difficulty === 'hard' ? 110 : 85);
    const siegeCap =
      this.difficulty === 'easy' ? 140 : this.difficulty === 'normal' ? 105 : this.difficulty === 'hard' ? 80 : 65;
    return this._applyGraceModifiers(base, teamState, siegeCap);
  }

  _getLandmarkUrgency(
    teamState: AITeamState,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined
  ): { sceneRulesOn: boolean; lowPowerUrgency: boolean; needsRecon: boolean } {
    return {
      sceneRulesOn: this.sim.mutators?.sceneRules !== false,
      lowPowerUrgency:
        Boolean(teamState.lowPower) || (teamState.powerProduced ?? 0) < (teamState.powerConsumed ?? 0) + 35,
      needsRecon:
        (perceptionSnap?.inferredEnemySpawns?.length || 0) > 0 ||
        ((perceptionSnap?.knownEnemyBuildings?.size || 0) === 0 && (perceptionSnap?.knownEnemyUnits?.size || 0) === 0),
    };
  }

  _pickEngineerCaptureTarget(
    sapper: AIUnitState,
    candidates: KnownEnemyBuilding[],
    myUnits: AIUnitState[],
    influenceMap: AIInfluenceMap | null | undefined,
    prio: (type: string) => number,
    allyRadius: number,
    maxThreat: number
  ): KnownEnemyBuilding | undefined {
    candidates.sort(
      (a, b) =>
        dist2D(sapper.x, sapper.z, a.x, a.z) - prio(a.type) - (dist2D(sapper.x, sapper.z, b.x, b.z) - prio(b.type))
    );
    return candidates.find((tb) => {
      const nearAlly = myUnits.some((u) => isCombatUnit(u) && dist2D(u.x, u.z, tb.x, tb.z) < allyRadius);
      const threat = influenceMap?.sample?.('threat', tb.x, tb.z) || 0;
      return nearAlly || threat < maxThreat;
    });
  }

  _getSectorVisitKey(x: number, z: number, step = 8): string {
    return `${Math.round(x / step) * step},${Math.round(z / step) * step}`;
  }

  _findUnexploredInferredPoint(
    inferred: ReadonlyArray<{ x: number; z: number } | null | undefined>,
    home: { x: number; z: number },
    fog: AIFogLike | null,
    isBlocked: (x: number, z: number) => boolean
  ): { x: number; z: number } | null {
    for (let i = 0; i < inferred.length; i++) {
      const sp = inferred[i];
      if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.z)) continue;
      if (dist2D(sp.x, sp.z, home.x, home.z) < 32) continue;
      if (isBlocked(sp.x, sp.z)) continue;
      if (!fog || typeof fog.isWorldExplored !== 'function' || !fog.isWorldExplored(sp.x, sp.z)) {
        return { x: sp.x, z: sp.z };
      }
    }
    return null;
  }

  _reconcileCaptureSquad<TId>(
    assignments: RoleMap<TId>,
    target: { id: TId; x: number; z: number },
    unitPool: AIUnitState[],
    desiredCount: number,
    buildIdlePool?: () => AIUnitState[]
  ): AIUnitState[] {
    const assigned: AIUnitState[] = [];
    for (const [uid, tid] of assignments.entries()) {
      if (tid !== target.id) continue;
      const u = unitPool.find((item) => item.id === uid);
      if (u && !this.activeDefendingIds.has(u.id) && !this.retreatingUnitIds.has(u.id)) {
        assigned.push(u);
      } else {
        assignments.delete(uid);
      }
    }

    if (assigned.length < desiredCount) {
      const pool = buildIdlePool
        ? buildIdlePool()
        : unitPool
            .filter((u) => u.state === 'IDLE' && !this._isUnitReserved(u.id))
            .sort((a, b) => dist2D(a.x, a.z, target.x, target.z) - dist2D(b.x, b.z, target.x, target.z));
      for (let i = 0; i < pool.length && assigned.length < desiredCount; i++) {
        const u = pool[i];
        assignments.set(u.id, target.id);
        assigned.push(u);
      }
    }
    return assigned;
  }

  _dispatchCaptureSquad(
    assigned: AIUnitState[],
    target: { x: number; z: number },
    visibleUnits: VisibleEnemyLike[],
    arrivalRadius: number,
    getAttackMove: (movingCount: number) => boolean = () => false
  ): void {
    const nearbyEnemy = visibleUnits.find((e) => dist2D(e.x, e.z, target.x, target.z) <= 12);
    if (nearbyEnemy) {
      const attackers = assigned.filter(
        (u) => (!nearbyEnemy.flying || u.weapon?.canHitAir) && u.attackTargetId !== nearbyEnemy.id
      );
      if (attackers.length > 0) {
        this.sim.issueAttack?.(
          attackers.map((u) => u.id),
          nearbyEnemy.id
        );
      }
      return;
    }

    const needMove = assigned.filter((u) => dist2D(u.x, u.z, target.x, target.z) > arrivalRadius && u.state === 'IDLE');
    if (needMove.length > 0) {
      this.sim.issueMove?.(
        needMove.map((u) => u.id),
        target.x,
        target.z,
        { attackMove: getAttackMove(needMove.length) }
      );
    }
  }

  _dispatchFlankRaid(
    units: AIUnitState[],
    target: { x: number; z: number; id?: number },
    waypoint: { x: number; z: number } | null,
    minWaypointDist: number,
    directAttackId?: number
  ): void {
    const ids = units.map((u) => u.id);
    const now = this.sim.time || 0;
    for (let i = 0; i < units.length; i++) {
      this.flankAssignments.set(units[i].id, {
        targetX: target.x,
        targetZ: target.z,
        waypointX: waypoint?.x ?? target.x,
        waypointZ: waypoint?.z ?? target.z,
        assignedAt: now,
      });
    }
    const useWaypoint = Boolean(
      waypoint && (minWaypointDist <= 0 || dist2D(units[0].x, units[0].z, target.x, target.z) > minWaypointDist)
    );
    if (useWaypoint && waypoint) {
      this.sim.issueMove?.(ids, waypoint.x, waypoint.z, { attackMove: false });
      this.sim.issueMove?.(ids, target.x, target.z, { attackMove: true, queue: true });
    } else if (
      directAttackId !== undefined &&
      (this._visibleUnitsBuf.some((u) => u.id === directAttackId) ||
        this._visibleBuildingsBuf.some((b) => b.id === directAttackId))
    ) {
      this.sim.issueAttack?.(ids, directAttackId);
    } else {
      this.sim.issueMove?.(ids, target.x, target.z, { attackMove: true });
    }
  }

  _getHomeAnchor(myBuildings: AIBuildingState[]): { x: number; z: number } {
    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (anchor) return { x: anchor.x, z: anchor.z };
    const sp = this.sim?.map?.spawns?.[this.team];
    if (sp && typeof this.sim?.map?.tileToWorld === 'function') {
      return this.sim.map.tileToWorld(sp.tx, sp.tz);
    }
    return { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
  }

  _getFog(perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined): AIFogLike | null {
    if (perceptionSnap?.fog) return perceptionSnap.fog;
    if (typeof this.sim?.updateTeamFog === 'function') {
      return this.sim.updateTeamFog(this.team);
    }
    return this.sim?.teamFogs?.[this.team] || this.sim?.fog || null;
  }

  _isVisibleEnemyUnit(u: AIUnitState | null | undefined, fog: AIFogLike | null): boolean {
    if (!u || u.hp <= 0 || u.garrisonedIn || !this._isEnemy(u.team)) return false;
    if (fog && typeof fog.isWorldVisible === 'function' && !fog.isWorldVisible(u.x, u.z)) return false;
    if (this.sim?.hazards?.isUnitConcealed?.(u as never, this.team)) return false;
    if (u.stealthed && !u.relicExposed) return false;
    return true;
  }

  _isVisibleEnemyBuilding(b: AIBuildingState | null | undefined, fog: AIFogLike | null): boolean {
    if (!b || b.hp <= 0 || !this._isEnemy(b.team)) return false;
    if (fog && typeof fog.isWorldVisible === 'function' && !fog.isWorldVisible(b.x, b.z)) return false;
    if (b.type === 'sleeper') {
      if (this.sim?.sleepers?.isVisibleToTeam) {
        if (!this.sim.sleepers.isVisibleToTeam(b as never, this.team)) return false;
      } else if (b.stealthed) {
        return false;
      }
    }
    return true;
  }

  _collectVisibleEnemies(
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined
  ): { units: VisibleEnemyLike[]; buildings: VisibleEnemyLike[] } {
    const units = this._visibleUnitsBuf;
    const buildings = this._visibleBuildingsBuf;
    units.length = 0;
    buildings.length = 0;
    const simUnits = this.sim?.units || [];
    for (let i = 0; i < simUnits.length; i++) {
      const u = simUnits[i];
      if (this._isVisibleEnemyUnit(u, fog)) {
        units.push(u);
      }
    }
    const simBuildings = this.sim?.buildings || [];
    for (let i = 0; i < simBuildings.length; i++) {
      const b = simBuildings[i];
      if (this._isVisibleEnemyBuilding(b, fog)) {
        buildings.push(b);
      }
    }
    // Only use a recent, visible sighting when the simulation has no live
    // list at all. A present but empty list can mean the contact was lost.
    if (!this.sim.units && perceptionSnap?.knownEnemyUnits) {
      const now = this.sim?.time || 0;
      const src = perceptionSnap.knownEnemyUnits;
      const iter = Array.isArray(src) ? src : src instanceof Map ? src.values() : (src as Iterable<VisibleEnemyLike>);
      for (const rec of iter) {
        if (!rec || now - (rec.lastSeen ?? now) > 1.5) continue;
        if (fog && typeof fog.isWorldVisible === 'function' && !fog.isWorldVisible(rec.x, rec.z)) continue;
        units.push(rec);
      }
    }
    return { units, buildings };
  }

  _availableForCombatOrder(u: AIUnitState): boolean {
    return u.state === 'IDLE' || (!u._engagedTargetId && !!this.sim.strategy?.ugvPatrol?.isOnPatrol(u.id));
  }

  _isUnitReserved(unitId: number, options: ReserveCheckOptions = {}): boolean {
    const roles = this.unitRoleById.get(unitId);
    if (!roles) return false;
    for (const role of roles.keys()) if (role === 'retreat' || !options[role]) return true;
    return false;
  }

  _releaseUnitFromNonCriticalRoles(unitId: number): void {
    this.scoutingUnitIds.delete(unitId);
    this.scoutTargets.delete(unitId);
    this.relayCaptureAssignments.delete(unitId);
    this.sacredCaptureAssignments.delete(unitId);
    this.waystationCaptureAssignments.delete(unitId);
    this.landmarkCaptureAssignments.delete(unitId);
    this.garrisonAssignments.delete(unitId);
    this.chokeAssignments.delete(unitId);
    this.vaultRaidAssignments.delete(unitId);
    this.flankAssignments.delete(unitId);
    this.ambushUnitIds.delete(unitId);
    this.coverUnitIds.delete(unitId);
    this.leviathanEscortIds.delete(unitId);
    this.mcvInterceptIds.delete(unitId);
  }

  _pruneState(
    myUnits: AIUnitState[],
    _myBuildings: AIBuildingState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): void {
    const now = this.sim?.time || 0;
    const liveUnits = this._liveUnitsMap;
    liveUnits.clear();
    for (let i = 0; i < myUnits.length; i++) {
      liveUnits.set(myUnits[i].id, myUnits[i]);
    }

    for (const id of this.scoutingUnitIds) {
      const u = liveUnits.get(id);
      const tgt = this.scoutTargets.get(id);
      if (!u || u.hasRelicId != null) {
        this.scoutingUnitIds.delete(id);
        this.scoutTargets.delete(id);
        continue;
      }
      const reached = tgt && distSq2D(u.x, u.z, tgt.x, tgt.z) < 6.5 * 6.5;
      const expired = tgt && now - tgt.assignedAt > 30;
      if (reached || expired || u.state === 'IDLE') {
        if (tgt) {
          const key = `${Math.round(tgt.x / 8) * 8},${Math.round(tgt.z / 8) * 8}`;
          this._visitedSectors.set(key, now);
        }
        this.scoutingUnitIds.delete(id);
        this.scoutTargets.delete(id);
      }
    }

    for (const id of this.activeDefendingIds) {
      if (!liveUnits.has(id)) this.activeDefendingIds.delete(id);
    }

    for (const id of this.sallyUnitIds) {
      const u = liveUnits.get(id);
      if (!u || this.retreatingUnitIds.has(id) || u.state === 'IDLE') {
        this.sallyUnitIds.delete(id);
      }
    }

    for (const id of this.retreatingUnitIds) {
      const u = liveUnits.get(id);
      if (!u || u.hp / Math.max(1, u.maxHp) > 0.7) {
        this.retreatingUnitIds.delete(id);
      }
    }

    const nodes = perceptionSnap?.knownRelays || [];
    for (const [uid, nid] of this.relayCaptureAssignments.entries()) {
      const node = nodes.find((n) => n && n.id === nid);
      if (!liveUnits.has(uid)) {
        this.relayCaptureAssignments.delete(uid);
        this.relayRetryCooldown = Math.max(this.relayRetryCooldown, 24);
        this.relayAvoidUntil.set(nid, now + 95);
      } else if (!node || this._isAlly(node.owner) || this.retreatingUnitIds.has(uid)) {
        this.relayCaptureAssignments.delete(uid);
      }
    }

    for (const [uid, sid] of this.sacredCaptureAssignments) {
      const u = liveUnits.get(uid);
      if (!u || u.hasRelicId != null || this.retreatingUnitIds.has(uid) || this.relicAssignments.has(uid)) {
        this.sacredCaptureAssignments.delete(uid);
      } else if (u.pathBlocked && u.state === 'MOVING') {
        // Let another site take priority if no one can get through. Never
        // query the live bridge grid for an out-of-sight crossing.
        this.sacredCaptureAssignments.delete(uid);
        this._sacredRetryAt.set(sid, now + 15);
      }
    }

    const knownWaystations = perceptionSnap?.knownWaystations || [];
    for (const [uid, wid] of this.waystationCaptureAssignments.entries()) {
      const ws = knownWaystations.find((w) => w && w.id === wid);
      if (!liveUnits.has(uid) || this.retreatingUnitIds.has(uid) || !ws || this._isAlly(ws.owner)) {
        this.waystationCaptureAssignments.delete(uid);
      }
    }

    const knownLandmarks = perceptionSnap?.knownLandmarks || [];
    for (const [uid, lid] of this.landmarkCaptureAssignments.entries()) {
      const lm = knownLandmarks.find((item) => item && item.id === lid);
      if (!liveUnits.has(uid) || this.retreatingUnitIds.has(uid) || !lm || lm.owner === this.team) {
        this.landmarkCaptureAssignments.delete(uid);
      }
    }

    const knownGarrisons = perceptionSnap?.knownGarrisons || [];
    for (const [uid, gid] of this.garrisonAssignments.entries()) {
      const g = knownGarrisons.find((item) => item && item.id === gid);
      const isEnemyOwned = g && g.owner >= 0 && this._isEnemy(g.owner);
      if (
        !liveUnits.has(uid) ||
        this.retreatingUnitIds.has(uid) ||
        !g ||
        g.destroyed ||
        isEnemyOwned ||
        g.occupantCount >= g.maxOccupants
      ) {
        this.garrisonAssignments.delete(uid);
      }
    }

    const knownBridges = perceptionSnap?.knownBridges || [];
    const knownChokes = perceptionSnap?.knownChokes || [];
    for (const [uid, assign] of this.chokeAssignments.entries()) {
      const u = liveUnits.get(uid);
      if (!u || this.retreatingUnitIds.has(uid) || now - assign.assignedAt > 35) {
        this.chokeAssignments.delete(uid);
        continue;
      }
      if (assign.kind === 'bridge') {
        const br = knownBridges.find((item) => item && item.id === assign.id);
        if (!br || (assign.action === 'destroy' && br.state === 'destroyed')) {
          this.chokeAssignments.delete(uid);
        }
      } else {
        const ch = knownChokes.find((item) => item && item.id === assign.id);
        if (
          !ch ||
          (assign.action === 'clear' && ch.state !== 'collapsed') ||
          (assign.action === 'destroy' && ch.state !== 'intact')
        ) {
          this.chokeAssignments.delete(uid);
        }
      }
    }

    const relics = perceptionSnap?.knownRelics || perceptionSnap?.exposedRelics || [];
    for (const [uid, assign] of this.relicAssignments.entries()) {
      const u = liveUnits.get(uid);
      const r = relics.find((item) => item && item.id === assign.relicId);
      if (assign.role === 'interceptor') {
        // Only release this commander's still-active intercept. A new order,
        // including a home defense assignment, must survive the cleanup.
        if (u && u.attackTargetId === assign.carrierId) {
          const carrier = visibleUnits.find((e) => e.id === assign.carrierId);
          if (carrier && r?.carrierId === carrier.id && distSq2D(u.x, u.z, carrier.x, carrier.z) <= 40 * 40) continue;
          this.sim.executeNetCommand?.(this.team, 'stop', { unitIds: [uid] });
        }
        this.relicAssignments.delete(uid);
        continue;
      }
      if (assign.role === 'collector') {
        if (u && r && r.carrierId == null && r.socketBuildingId == null && this._coreRuns.active(u, r, assign, now))
          continue;
        this._releaseCoreRun(uid, u, assign);
      } else if (assign.role === 'return') {
        if (!u || u.hasRelicId !== assign.relicId) this.relicAssignments.delete(uid);
      } else if (!u || !r || r.socketBuildingId != null) {
        this.relicAssignments.delete(uid);
      } else if (assign.role === 'escort') {
        const carrier = liveUnits.get(assign.carrierId);
        if (!carrier || carrier.hasRelicId !== assign.relicId || distSq2D(u.x, u.z, carrier.x, carrier.z) > 36 * 36) {
          this.relicAssignments.delete(uid);
        }
      }
    }

    const caches = perceptionSnap?.knownCaches || [];
    const vaults = perceptionSnap?.knownVaults || [];
    const guards = toArray(perceptionSnap?.knownNeutralGuards);
    for (const [uid, assign] of this.vaultRaidAssignments.entries()) {
      const u = liveUnits.get(uid);
      const c = assign.cacheId != null ? caches.find((item) => item && item.id === assign.cacheId) : null;
      const v = assign.vaultId != null ? vaults.find((item) => item && item.id === assign.vaultId) : null;
      const guardAlive =
        guards.some((g) => g && g.hp > 0 && dist2D(g.x, g.z, assign.x, assign.z) < 18) ||
        Boolean(v && !v.cracked && v.guardCount > 0);
      const done = assign.vaultId != null ? (!v || v.cracked) && !guardAlive : (!c || c.collected) && !guardAlive;
      if (!u || now - assign.assignedAt > 45 || done) {
        this.vaultRaidAssignments.delete(uid);
      }
    }

    for (const [uid, assign] of this.flankAssignments.entries()) {
      const u = liveUnits.get(uid);
      if (
        !u ||
        now - assign.assignedAt > 28 ||
        (u.state === 'IDLE' && dist2D(u.x, u.z, assign.targetX, assign.targetZ) < 8)
      ) {
        this.flankAssignments.delete(uid);
      }
    }

    for (const id of this.ambushUnitIds) {
      const u = liveUnits.get(id);
      if (!u || u.state === 'ATTACKING' || u.state === 'ATTACK_MOVE') {
        this.ambushUnitIds.delete(id);
      }
    }

    for (const id of this.coverUnitIds) {
      const u = liveUnits.get(id);
      if (!u || u.state === 'ATTACK_MOVE') {
        this.coverUnitIds.delete(id);
      }
    }

    for (const [uid, levId] of this.leviathanEscortIds.entries()) {
      if (!liveUnits.has(uid) || !liveUnits.has(levId)) {
        this.leviathanEscortIds.delete(uid);
      }
    }

    for (const id of this.mcvEscortIds) {
      const u = liveUnits.get(id);
      if (!u || this.retreatingUnitIds.has(id) || u.hasRelicId != null) {
        this.mcvEscortIds.delete(id);
      }
    }

    for (const id of this.mcvInterceptIds) {
      const u = liveUnits.get(id);
      if (!u || this.retreatingUnitIds.has(id) || u.state === 'IDLE') {
        this.mcvInterceptIds.delete(id);
      }
    }

    for (const id of this.lastWaveIds) {
      const u = liveUnits.get(id);
      if (!u || u.state === 'IDLE') this.lastWaveIds.delete(id);
    }

    for (const [uid, cd] of this.kitingCooldowns.entries()) {
      if (!liveUnits.has(uid) || cd <= now) {
        this.kitingCooldowns.delete(uid);
      }
    }

    for (const [uid, cd] of this.scrapRouteCooldowns.entries()) {
      if (!liveUnits.has(uid) || cd <= now) {
        this.scrapRouteCooldowns.delete(uid);
      }
    }
  }

  /**
   * Main tactical micro & squad update.
   */
  update(
    dt: number,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null
  ): void {
    const prepareSquads = this._prepareSquads(dt, perceptionSnap, influenceMap, brainState);

    if (!prepareSquads) return;

    const protectObjectives = this._protectObjectives(prepareSquads);

    this._defendAndRepair(protectObjectives);

    const {
      teamState,
      myBuildings,
      myUnits,
      fog,
      home,
      visible,
      support,
      winning,
      crisisState,
      crisisMobilizing,
      siegeProto,
      crash,
      strikes,
      disasterRes,
    } = protectObjectives;
    // Individual objectives each want a few units. With six players their
    // combined demand can consume every reinforcement before a wave forms.
    // Keep scouts, current assignments and the first relay active while a
    // known base is in reach. A victory countdown releases the reserve.
    const assembling =
      (!this.sim.gameMode || this.sim.gameMode === 'skirmish') &&
      !brainState?.allInPush &&
      !crisisMobilizing &&
      (this.sim.time || 0) >= this._getAttackGraceSec(teamState) &&
      ((this.sim.teams?.length ?? 0) > 2 ||
        myBuildings.some((b) => b.type === 'factory' && (b.buildProgress ?? 1) >= 1) ||
        myUnits.some((u) => u.type === 'tank' || u.type === 'siege')) &&
      this.waveTimer >= this.waveCooldownSec * 0.5 &&
      (perceptionSnap?.knownEnemyBuildings?.size ?? 0) > 0;
    const available = assembling
      ? myUnits.filter(
          (u) => u.type === 'scout' || u.state !== 'IDLE' || !isCombatUnit(u) || this._isUnitReserved(u.id)
        )
      : myUnits;
    const objectiveCtx: ObjectiveContext = {
      teamState,
      myUnits: available,
      visibleUnits: visible.units,
      perceptionSnap,
      influenceMap,
      home,
    };

    // 8. Cores and home defense have first call. A rival with two
    // resonators can still draw a fighting squad while a wave assembles.
    if (!winning && (!crisisMobilizing || crisisState.kind === 'sacred')) {
      this._handleSacredSites(
        teamState,
        myUnits,
        visible.units,
        perceptionSnap,
        influenceMap,
        brainState,
        home,
        assembling
      );
    }

    // 9. Keep a small close guard with command, separate from the advancing column.
    if (!crisisMobilizing && support.length) this._handleLeviathanEscorts(myUnits, support);

    // 10. Urgent Substation capture when short of power, and Fortified Ruin garrisoning/ungarrisoning
    const lowPowerForSub =
      Boolean(teamState.lowPower) || (teamState.powerProduced ?? 0) < (teamState.powerConsumed ?? 0) + 35;
    if (!crisisMobilizing && lowPowerForSub) {
      this._handleLandmarkCapture(objectiveCtx);
    }
    if (!crisisMobilizing)
      this._handleGarrisons(available, perceptionSnap, influenceMap, home, brainState, crisisState.stage);

    // 10b. Salvage Relay 2-unit capture & contesting pairs
    if (!crisisMobilizing) {
      const hasRelay = perceptionSnap?.knownRelays?.some((node) => node.owner === this.team);
      this._handleRelayCapture(
        teamState,
        hasRelay ? available : myUnits,
        visible.units,
        influenceMap,
        home,
        perceptionSnap
      );
    }

    // Maglev Waystations / Cargo Drops
    if (!crisisMobilizing) {
      this._handleMaglevObjectives(objectiveCtx);
    }

    // 10c. Known Tech Landmark capture (watch posts, substations, landmarks from surplus units)
    if (!crisisMobilizing && !lowPowerForSub) {
      this._handleLandmarkCapture(objectiveCtx);
    }

    // 10d. Clear collapsed chokes/tunnels & destroy/collapse enemy-occupied tactical crossings
    this._handleTacticalChokes(available, visible.units, perceptionSnap, influenceMap, home);

    // 11. Non-aggressive recon scouting ({ attackMove: false }, max 1-2 scouts; suppressed for Siege Protocol defenders)
    if (!siegeProto.suppressEnemySpawnScouting) {
      this._handleScouting(teamState, available, fog, perceptionSnap, home, brainState);
    }

    // 12. Cache & Guarded Vault raiding (>= 3 units for guarded vaults)
    if (!crisisMobilizing) {
      this._handleCachesAndVaults(teamState, available, fog, perceptionSnap, home);
    }

    // 13. Stealth Bio-Park ambush positioning
    if (!crisisMobilizing) {
      this._handleStealthBioParkAmbush(available, fog, perceptionSnap, home);
    }

    // 13b. Idle infantry stand in an explored cover field within reach of home (FoW- & sceneRules-gated)
    if (!crisisMobilizing) {
      this._handleCoverPositioning(available, fog, perceptionSnap, home);
    }

    // 14. Hover Skimmer & Gunship water/flank-corridor raids (+ Doomsday power-sniping & EMP dome-breaker raids)
    if (!winning && !crisisMobilizing && !siegeProto.suppressOffensiveWaves) {
      this._handleDoomsdayRaids(teamState, myUnits, perceptionSnap, influenceMap, home);
      this._handleFlankingRaids(
        teamState,
        available,
        perceptionSnap,
        influenceMap,
        home,
        brainState,
        disasterRes.suppressAirDive
      );
    }

    // 15. Coordinated offensive attack waves & time-scaled crisis assaults
    if (!siegeProto.suppressOffensiveWaves) {
      this._handleAttackWaves(teamState, myUnits, fog, perceptionSnap, influenceMap, brainState, home, crisisState);
    }

    // 16. Focus-fire & kiting micro for active combat squads (>= 2 on Hard+, >= 4 on Easy/Normal)
    this._handleFocusFireAndKiting(myUnits, visible, influenceMap, home, perceptionSnap);

    if (support.length) {
      const availableSupport = support.filter(
        (u) =>
          !crash.evacuatedIds.includes(u.id) &&
          !strikes.scatteredUnitIds.includes(u.id) &&
          !disasterRes.evacuatedAcidUnitIds.includes(u.id) &&
          !returnFinalCommandCore(this.sim, u, myBuildings, perceptionSnap)
      );
      const column = this._myUnitsBuf.filter(
        (u) => !this.leviathanEscortIds.has(u.id) && !this.relicAssignments.has(u.id)
      );
      followColumns(this.sim, availableSupport, column, myBuildings, home, this.lastWaveIds, this.retreatingUnitIds);
    }

    // Dedicated air patrols never consume ground assault slots or receive ground focus-fire orders.
    if (!disasterRes.suppressAirDive && myUnits.some((u) => u.type === 'interceptor' || u.type === 'dropship')) {
      directAirWing({
        sim: this.sim,
        team: this.team,
        units: myUnits,
        visible,
        home,
        fog,
        isReserved: (id) => this._isUnitReserved(id),
      });
    }
  }

  private _prepareSquads(
    dt: number,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null,
    influenceMap: AIInfluenceMap | null = null,
    brainState: AIBrainState | null = null
  ) {
    if (!this.sim || this.sim.gameOver || !Number.isFinite(dt) || dt <= 0) return;
    const teamState = this.sim.teams?.[this.team];
    if (!teamState || teamState.defeated) return;

    this.waveTimer += dt;
    this.scoutTimer += dt;
    this.relayRetryCooldown = Math.max(0, this.relayRetryCooldown - dt);
    this.vaultCooldown = Math.max(0, this.vaultCooldown - dt);
    this.flankCooldown = Math.max(0, this.flankCooldown - dt);
    this.sapperCooldown = Math.max(0, this.sapperCooldown - dt);
    this.doomsdayRaidCooldown = Math.max(0, this.doomsdayRaidCooldown - dt);
    this.morphCooldown = Math.max(0, this.morphCooldown - dt);

    const myBuildings = this._myBuildingsBuf;
    myBuildings.length = 0;
    const rawBlds = Array.isArray(perceptionSnap?.myBuildings) ? perceptionSnap.myBuildings : this.sim.buildings || [];
    for (let i = 0; i < rawBlds.length; i++) {
      const b = rawBlds[i];
      if (b && b.hp > 0 && b.team === this.team) myBuildings.push(b);
    }

    let myUnits = this._myUnitsBuf;
    myUnits.length = 0;
    const rawUnits = Array.isArray(perceptionSnap?.myUnits) ? perceptionSnap.myUnits : this.sim.units || [];
    for (let i = 0; i < rawUnits.length; i++) {
      const u = rawUnits[i];
      if (u && u.hp > 0 && u.team === this.team && !u.garrisonedIn) myUnits.push(u);
    }

    if (myBuildings.length === 0 && myUnits.length === 0) return;

    const fog = this._getFog(perceptionSnap);
    const home = this._getHomeAnchor(myBuildings);
    const visible = this._collectVisibleEnemies(fog, perceptionSnap);

    this._pruneState(myUnits, myBuildings, visible.units, perceptionSnap);

    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);

    // Separate the support line before assigning jobs. In particular, an
    // installed Core must never trigger collection or return-to-vault orders.
    const support = myUnits.filter((u) => isSupportVehicle(u.type) && !u.isDecoy);
    if (support.length) myUnits = myUnits.filter((u) => !isSupportVehicle(u.type));

    // 0. Tactical Gauntlet co-op AI ally mode adapter (zero-base RTT objectives)
    if (this.sim?.gameMode === 'tactical_gauntlet' || perceptionSnap?.gauntletIntel?.active) {
      runTacticalGauntletAllyStep(this.sim, this.team, myUnits, perceptionSnap);
      followColumns(this.sim, support, myUnits, myBuildings, home, this.lastWaveIds, this.retreatingUnitIds);
      return;
    }

    const factionId = teamState.faction || teamState.factionId || 'ironbloom';
    const winning = friendlyCountdown(this.sim, this.team);
    const crisisState = winning
      ? createIdleCrisisState()
      : (brainState?.crisisState ??
        evaluateCrisisState(this.sim, this.team, perceptionSnap, (ot) => this._isEnemy(ot), this.difficulty));
    this._activeCrisisState = crisisState;
    const passage = passageObjective(this.sim, this.team, crisisState);
    // Field maneuvers and powers follow the same rules as automatic fire.
    const advancing = passage && myUnits.some((u) => marchingToObjective(u, passage));
    const fieldContacts = advancing
      ? this._columnContacts(visible, passage)
      : passage
        ? { units: this._postContacts(visible.units, myBuildings, passage), buildings: visible.buildings }
        : visible;

    const crisisMobilizing = Number.isFinite(crisisState.timeLeft);
    const siegeProto = getSiegeProtocolDirective(this.sim, this.team, perceptionSnap);
    return {
      perceptionSnap,
      influenceMap,
      brainState,
      teamState,
      myBuildings,
      myUnits,
      fog,
      home,
      visible,
      siegeCtx,
      support,
      factionId,
      winning,
      crisisState,
      fieldContacts,
      crisisMobilizing,
      siegeProto,
    };
  }

  private _protectObjectives(input: Extract<ReturnType<AISquadCommander['_prepareSquads']>, object>) {
    let {
      perceptionSnap,
      influenceMap,
      brainState,
      teamState,
      myBuildings,
      myUnits,
      home,
      visible,
      siegeCtx,
      support,
      factionId,
      winning,
      crisisState,
      crisisMobilizing,
    } = input;

    // A carrier can be a scout, an engineer, or a soldier in a moving column.
    // Keep the small retrieval party out of every other order pool, including
    // faction maneuvers, patrols, hazard dodges, and crisis recalls.
    this._handleRelicReturnAndIntercept(myBuildings, myUnits, visible.units, perceptionSnap);
    this._handleRelicPickup(myUnits, myBuildings, perceptionSnap, home, crisisMobilizing || !!winning);
    if (this.relicAssignments.size) {
      myUnits = myUnits.filter((u) => u.hasRelicId == null && !this.relicAssignments.has(u.id));
    }

    // 1. Immediate survival: Orbital crash evacuation (wx/wz), Doomsday strike Lockdown/scatter, Ion Storm / Acid Surge
    const mobile = support.length ? myUnits.concat(support) : myUnits;
    const crash = handleOrbitalCrashEvacuation(this.sim, mobile, influenceMap);
    const strikes = handleDoomsdayIncomingStrikes(
      this.sim,
      this.team,
      myBuildings,
      mobile,
      perceptionSnap?.doomsdayIntel?.incomingThreatStrikes
    );
    const disasterRes = handleDisasterAdaptations(this.sim, this.team, factionId, mobile, perceptionSnap, influenceMap);

    // 1b. Crisis mobilization recall (runs BEFORE defense, cover, flanking, and garrisons so side tasks never starve the assault)
    if (crisisMobilizing) {
      this.relayCaptureAssignments.clear();
      this.waystationCaptureAssignments.clear();
      this.landmarkCaptureAssignments.clear();
      this.vaultRaidAssignments.clear();
      this.flankAssignments.clear();
      this.ambushUnitIds.clear();
      this.coverUnitIds.clear();
      if (crisisState.kind !== 'sacred') this.sacredCaptureAssignments.clear();
      if (crisisState.stage === 'desperation') {
        this.activeDefendingIds.clear();
        this.retreatingUnitIds.clear();
      }
      handleGarrisonEjectAndFilter(this.sim, this.team, myUnits, perceptionSnap, crisisState.stage);
    }

    // 3. Repair retreat micro on Hard/Brutal/Unfair (suppressed during urgent countdown crisis)
    if (crisisState.suppressRetreatMicro) {
      this.retreatingUnitIds.clear();
    } else {
      this._handleRetreatMicro(myBuildings, myUnits, siegeCtx);
    }

    // 3b. Nomadic Protocol: MCV Escort (combat + towrig), Sudden Death MCV recall/defense, and enemy MCV interception
    this._handleNomadicMcvProtectionAndEscort(myBuildings, myUnits, visible.units, perceptionSnap, brainState);

    // First cover the objective that will end the match. Units already
    // evacuating a blast or returning a core keep their orders.
    let protection: ReturnType<typeof defendObjectives> | undefined;
    const worksite = !winning && !crisisMobilizing ? ownWonderSite(this.sim, this.team, myBuildings, null) : undefined;
    if (winning || crisisMobilizing || worksite) {
      const evacuating = new Set([
        ...crash.evacuatedIds,
        ...strikes.scatteredUnitIds,
        ...disasterRes.evacuatedAcidUnitIds,
        ...disasterRes.recalledAirIds,
      ]);
      if (evacuating.size) myUnits = myUnits.filter((u) => !evacuating.has(u.id));
    }
    if (worksite && !finalCoreVault(this.sim, this.team, perceptionSnap)) {
      const worker = guardWonder(this.sim, this.team, worksite, myUnits);
      if (worker) {
        this._releaseUnitFromNonCriticalRoles(worker.id);
        myUnits = myUnits.filter((u) => u !== worker);
      }
    }
    if (winning) {
      if (winning.kind === 'sacred') {
        // Keep the ground sentries inside each circle. The mobile force
        // handles attacks on the approaches without vacating the sites.
        this._handleSacredSites(teamState, myUnits, visible.units, perceptionSnap, influenceMap, null, home);
      }
      const sites = friendlyObjectives(this.sim, this.team, winning, perceptionSnap, myBuildings);
      const guards = myUnits.filter(
        (u) =>
          u.hasRelicId == null &&
          u.boardTargetId == null &&
          !u.isDecoy &&
          !u.morphing &&
          (isCombatUnit(u) || u.type === 'engineer' || u.type === 'interceptor') &&
          !this.mcvEscortIds.has(u.id) &&
          !this.retreatingUnitIds.has(u.id) &&
          (winning.kind !== 'sacred' || !this.sacredCaptureAssignments.has(u.id))
      );
      protection = defendObjectives(this.sim, this.team, winning, sites, guards, visible.units, perceptionSnap);
      for (const id of protection.guards) {
        this._releaseUnitFromNonCriticalRoles(id);
        this.activeDefendingIds.delete(id);
        this.lastWaveIds.delete(id);
        this.sallyUnitIds.delete(id);
      }
      const reserved = protection.guards;
      myUnits = myUnits.filter(
        (u) => !reserved.has(u.id) && (winning.kind !== 'sacred' || !this.sacredCaptureAssignments.has(u.id))
      );
    }

    return { ...input, crash, strikes, disasterRes, protection, myUnits };
  }

  private _defendAndRepair(input: Extract<ReturnType<AISquadCommander['_protectObjectives']>, object>) {
    const {
      perceptionSnap,
      influenceMap,
      brainState,
      teamState,
      myBuildings,
      myUnits,
      fog,
      home,
      visible,
      siegeCtx,
      crisisState,
      fieldContacts,
      siegeProto,
      protection,
    } = input;
    // 4. Base defense, harvester protection & Monolith Defender / Siege Protocol staging
    this._handleDefense(
      myBuildings,
      myUnits,
      visible.units,
      perceptionSnap,
      influenceMap,
      home,
      siegeCtx,
      crisisState,
      siegeProto.active ? siegeProto.defenseAnchors : null
    );
    if (protection) for (const id of protection.guards) this.activeDefendingIds.add(id);

    // 4b. Nomadic Protocol: intercept spotted enemy MCVs in transit (strictly FoW-gated)
    this._handleNomadicMcvIntercept(myUnits, visible.units, perceptionSnap, brainState);

    // 4c. Interactive map plays (Street Transformer EMP ambush, Maglev derail, Decoy flee, GeoVent dodge, Stealth sweep)
    const mapPlays = handleInteractiveMapPlays(this.sim, this.team, myUnits, perceptionSnap, home, (ot) =>
      this._isEnemy(ot)
    );
    this._stealthSweepTarget = mapPlays.stealthSweepTarget;

    // 5. Sleeper spring, Compound Lockdown & Faction-Aware Commander Powers (all 15 variants)
    this._handleTacticalAbilitiesAndPowers(
      teamState,
      myBuildings,
      fieldContacts.units,
      fog,
      perceptionSnap,
      home,
      visible.buildings,
      protection ? this._myUnitsBuf : myUnits,
      crisisState,
      protection?.rally
    );

    // 5b. Faction-specific tactical micro across all 5 factions (Ironbloom, Glassbone, Chitin, Aurelia, Rustborn)
    this._handleFactionTactics(
      teamState,
      myBuildings,
      myUnits,
      fieldContacts,
      fog,
      perceptionSnap,
      influenceMap,
      home,
      brainState
    );

    // 6. Tow-Rigs: tow nearby wrecks / stunned vehicles / hulks back to Refinery (+ Rustborn live harpoon)
    this._handleTowRigs(myBuildings, myUnits, fog, influenceMap, perceptionSnap, teamState, visible.units);

    // 7. Sappers: repair critical buildings, Core Heist, hack bridges, seal cryo leaks, capture landmarks, sabotage factories
    this._handleSappers(teamState, myBuildings, myUnits, perceptionSnap, influenceMap, home, crisisState);
  }

  _handleOrbitalEvacuation(myUnits: AIUnitState[]): void {
    handleOrbitalCrashEvacuation(this.sim, myUnits);
  }

  secureCarriers(): void {
    const index = this.sim.unitById;
    if (!index) return;
    for (const core of this.sim.relics?.relics ?? []) {
      if (core.carrierTeam !== this.team || core.carrierId == null) continue;
      const unit = index.get(core.carrierId);
      if (
        !unit ||
        unit.hp <= 0 ||
        unit.team !== this.team ||
        unit.hasRelicId !== core.id ||
        isSupportVehicle(unit.type)
      )
        continue;
      const mission = this.relicAssignments.get(unit.id);
      // Every new move replaces moveGoal. Let the chosen route run without
      // rebuilding a path each tick, but undo a competing move or queued order.
      if (
        mission?.role === 'return' &&
        mission.relicId === core.id &&
        unit.state === 'MOVING' &&
        unit.moveGoal === mission.goal &&
        !unit.waypoints?.length
      )
        continue;
      this._returnCore(unit, this.sim.buildings ?? []);
    }
  }

  private _returnCore(unit: AIUnitState, buildings: AIBuildingState[]): void {
    const prior = this.relicAssignments.get(unit.id);
    if (prior?.role !== 'return' || prior.relicId !== unit.hasRelicId) {
      this._releaseUnitFromNonCriticalRoles(unit.id);
      this.activeDefendingIds.delete(unit.id);
      this.retreatingUnitIds.delete(unit.id);
      this.sallyUnitIds.delete(unit.id);
      this.lastWaveIds.delete(unit.id);
      this.mcvEscortIds.delete(unit.id);
    }
    this.relicAssignments.set(unit.id, deliverCore(this.sim, unit, buildings, prior));
  }

  private _canSwitchToCoreDuty(unit: AIUnitState, nearby: boolean): boolean {
    if (unit.team !== this.team || unit.hasRelicId != null) return false;
    return !this._isUnitReserved(unit.id, {
      allowScouting: true,
      allowRelay: nearby,
      allowWaystation: nearby,
      allowLandmark: nearby,
      allowVault: nearby,
      allowSacred: nearby && this._activeCrisisState?.kind !== 'sacred',
    });
  }

  _handleRelicReturnAndIntercept(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): void {
    for (const carrier of myUnits) {
      if (carrier.team !== this.team || carrier.hasRelicId == null || carrier.hp <= 0 || isSupportVehicle(carrier.type))
        continue;
      this._returnCore(carrier, myBuildings);
      const threat = visibleUnits.find(
        (e) => !e.isDecoy && (e.weapon || UNITS[e.type]?.weapon) && distSq2D(e.x, e.z, carrier.x, carrier.z) < 15 * 15
      );
      const escorts: AIUnitState[] = [];
      for (const u of myUnits) {
        const role = this.relicAssignments.get(u.id);
        if (role?.role === 'escort' && role.carrierId === carrier.id) escorts.push(u);
      }
      const limit = threat && this.difficulty !== 'easy' ? 2 : 1;
      if (escorts.length < limit) {
        const support = myUnits.filter(
          (u) =>
            isCombatUnit(u) &&
            !u.anchored &&
            !u.anchorTarget &&
            (!threat?.flying || u.weapon?.canHitAir) &&
            distSq2D(u.x, u.z, carrier.x, carrier.z) < 24 * 24 &&
            this._canSwitchToCoreDuty(u, true)
        );
        support.sort((a, b) => distSq2D(a.x, a.z, carrier.x, carrier.z) - distSq2D(b.x, b.z, carrier.x, carrier.z));
        for (const u of support.slice(0, limit - escorts.length)) {
          this._releaseUnitFromNonCriticalRoles(u.id);
          this.lastWaveIds.delete(u.id);
          this.relicAssignments.set(u.id, { role: 'escort', carrierId: carrier.id, relicId: carrier.hasRelicId });
          escorts.push(u);
        }
      }
      for (const u of escorts) {
        if (threat && (!threat.flying || u.weapon?.canHitAir) && distSq2D(u.x, u.z, threat.x, threat.z) <= 22 * 22) {
          if (u.attackTargetId !== threat.id) this.sim.issueAttack?.([u.id], threat.id);
        } else if (
          u.state !== 'MOVING' ||
          !u.moveGoal ||
          distSq2D(u.moveGoal.x, u.moveGoal.z, carrier.x, carrier.z) > 7 * 7
        ) {
          if (u.state !== 'IDLE' || distSq2D(u.x, u.z, carrier.x, carrier.z) > 6 * 6) {
            this.sim.issueMove?.([u.id], carrier.x, carrier.z, { attackMove: false });
          }
        }
      }
    }

    // Scout the last vault from its public signal. Its team and location
    // are public, but the building and its defenses still need live vision.
    const last =
      this.difficulty !== 'easy' && !Number.isFinite(this._activeCrisisState?.timeLeft)
        ? finalCoreBeacon(this.sim, this.team, perceptionSnap)
        : null;
    if (
      last?.exposed &&
      last.socketBuildingId != null &&
      !perceptionSnap?.knownEnemyBuildings?.has(last.socketBuildingId)
    ) {
      this._scoutCoreSignal(myUnits, last);
    }
    // A global relic beacon is a scouting lead. Only nearby units can catch
    // a moving carrier and a direct attack requires current line of sight.
    for (const r of perceptionSnap?.exposedRelics ?? []) {
      if (r.carrierId == null || !this._isEnemy(r.carrierTeam)) continue;
      const carrier = visibleUnits.find((u) => u.id === r.carrierId);
      if (!carrier) {
        this._scoutCoreSignal(myUnits, r);
        continue;
      }

      let assigned = 0;
      for (const role of this.relicAssignments.values()) {
        if (role.role === 'interceptor' && role.carrierId === carrier.id) assigned++;
      }
      if (assigned >= 3) continue;
      const candidates = myUnits.filter((u) => {
        if (!isCombatUnit(u) || !this._canSwitchToCoreDuty(u, true) || (carrier.flying && !u.weapon?.canHitAir))
          return false;
        const reach = Math.min(32, (u.weapon?.range ?? 10) + (u.speed ?? UNITS[u.type]?.speed ?? 4) * 2);
        return distSq2D(u.x, u.z, carrier.x, carrier.z) <= reach * reach;
      });
      if (!candidates.length) continue;
      candidates.sort((a, b) => distSq2D(a.x, a.z, carrier.x, carrier.z) - distSq2D(b.x, b.z, carrier.x, carrier.z));
      const ids = candidates.slice(0, 4 - assigned).map((u) => u.id);
      for (const id of ids) {
        this._releaseUnitFromNonCriticalRoles(id);
        this.lastWaveIds.delete(id);
        this.relicAssignments.set(id, { role: 'interceptor', relicId: r.id, carrierId: carrier.id });
      }
      this.sim.issueAttack?.(ids, carrier.id);
    }
  }

  private _scoutCoreSignal(myUnits: AIUnitState[], target: { x: number; z: number }): void {
    if (this.scoutTimer < this.scoutInterval || this.scoutingUnitIds.size >= (this.difficulty === 'easy' ? 1 : 2))
      return;
    if ((this.sim.time ?? 0) < this._getScoutGraceSec(this.sim.teams?.[this.team])) return;
    for (const goal of this.scoutTargets.values()) {
      if (distSq2D(goal.x, goal.z, target.x, target.z) < 12 ** 2) return;
    }
    const scout = myUnits.find(
      (u) =>
        u.team === this.team &&
        u.type === 'scout' &&
        u.state === 'IDLE' &&
        !u.isDecoy &&
        u.hasRelicId == null &&
        !this._isUnitReserved(u.id)
    );
    if (scout) this._dispatchScout(scout, target);
  }

  _handleNomadicMcvProtectionAndEscort(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    brainState: AIBrainState | null | undefined
  ): void {
    const nom = perceptionSnap?.nomadicIntel;
    const nomadicActive = Boolean(nom?.active || this.sim?.gameMode === 'nomadic_mcv');
    if (!nomadicActive) {
      this.mcvEscortIds.clear();
      return;
    }

    const mcvUnits = myUnits.filter((u) => u.type === 'mcv' || u.isMcv || UNITS[u.type]?.isMcv);
    const packingYards = myBuildings.filter((b) => b.type === 'yard' && b.packing);
    const deployingYards = myBuildings.filter((b) => b.type === 'yard' && (b.buildProgress ?? 1.0) < 1.0);
    const anchors: Array<{ id: number; x: number; z: number; state?: string }> = [
      ...mcvUnits,
      ...packingYards,
      ...(brainState?.migrationPhase === 'deploying' || brainState?.mcvEmergency ? deployingYards : []),
    ];

    if (anchors.length === 0) {
      this.mcvEscortIds.clear();
      return;
    }

    const emergencyRecall = Boolean(nom?.suddenDeathMcv && (nom?.ownMcvThreatened || brainState?.mcvEmergency));
    const phase = brainState?.migrationPhase;
    const isMigrating =
      packingYards.length > 0 ||
      phase === 'preparing' ||
      phase === 'packing' ||
      phase === 'transit' ||
      phase === 'deploying' ||
      (mcvUnits.length > 0 &&
        (!nom?.hasYard || mcvUnits.some((m) => m.state === 'MOVING')) &&
        (this.sim.time || 0) > 4.0);

    if (!emergencyRecall && !isMigrating) {
      this.mcvEscortIds.clear();
      return;
    }

    const anchor = mcvUnits[0] || packingYards[0] || anchors[0];
    const hasDeployedYard = Boolean(nom?.hasYard && packingYards.length === 0);

    // 1. Recruit & keep Tow-Rigs tightly paired to the MCV for field repair
    const towRigs = myUnits.filter(
      (u) =>
        (u.type === 'towrig' || UNITS[u.type]?.isTowRig) && !this.retreatingUnitIds.has(u.id) && u.hasRelicId == null
    );
    const maxRigs = hasDeployedYard ? 1 : towRigs.length;
    const escortRigs: AIUnitState[] = [];
    for (let i = 0; i < towRigs.length && escortRigs.length < maxRigs; i++) {
      const rig = towRigs[i];
      this.mcvEscortIds.add(rig.id);
      this._releaseUnitFromNonCriticalRoles(rig.id);
      escortRigs.push(rig);
    }

    // 2. Recruit Combat Escorts (all non-scout combat units under Sudden Death sole-MCV transit or emergency)
    const combatUnits = myUnits.filter(
      (u) => isCombatUnit(u) && !this.retreatingUnitIds.has(u.id) && u.hasRelicId == null
    );
    const desiredEscorts = emergencyRecall
      ? combatUnits.length
      : !hasDeployedYard
        ? Math.max(0, combatUnits.length)
        : Math.min(6, Math.max(2, Math.floor(combatUnits.length * 0.5)));

    const escorts: AIUnitState[] = [];
    for (let i = 0; i < combatUnits.length; i++) {
      const u = combatUnits[i];
      if (this.mcvEscortIds.has(u.id)) {
        if (emergencyRecall) {
          this._releaseUnitFromNonCriticalRoles(u.id);
          this.lastWaveIds.delete(u.id);
        }
        escorts.push(u);
      }
    }

    if (escorts.length < desiredEscorts) {
      const candidates = combatUnits
        .filter((u) => {
          if (this.mcvEscortIds.has(u.id)) return false;
          if (!emergencyRecall && this.scoutingUnitIds.has(u.id) && u.type === 'scout') return false;
          if (emergencyRecall) return true;
          return (
            u.state === 'IDLE' ||
            !this._isUnitReserved(u.id, { allowMcvEscort: true, allowDefending: !hasDeployedYard })
          );
        })
        .sort((a, b) => dist2D(a.x, a.z, anchor.x, anchor.z) - dist2D(b.x, b.z, anchor.x, anchor.z));

      for (let i = 0; i < candidates.length && escorts.length < desiredEscorts; i++) {
        const u = candidates[i];
        this._releaseUnitFromNonCriticalRoles(u.id);
        this.lastWaveIds.delete(u.id);
        if (!hasDeployedYard || emergencyRecall) this.activeDefendingIds.delete(u.id);
        this.mcvEscortIds.add(u.id);
        escorts.push(u);
      }
    }

    // 3. Keep Tow-Rigs within towRange (6.5u) for continuous MCV field-repair
    const anchorMoving = anchor.state === 'MOVING' || anchor.state === 'ATTACK_MOVE';
    const rigMoveIds: number[] = [];
    for (let i = 0; i < escortRigs.length; i++) {
      const rig = escortRigs[i];
      const d = dist2D(rig.x, rig.z, anchor.x, anchor.z);
      if (d > 5.5 && (rig.state === 'IDLE' || anchorMoving || d > 9.5)) {
        rigMoveIds.push(rig.id);
      }
    }
    if (rigMoveIds.length > 0) {
      this.sim.issueMove?.(rigMoveIds, anchor.x, anchor.z, { attackMove: false });
    }

    if (escorts.length === 0) return;

    // 4. Defend MCV against nearby visible threats or maintain tight escort formation
    const threatRadius = emergencyRecall ? 28 : 17;
    let nearestThreat: VisibleEnemyLike | null = null;
    let bestThreatScore = Infinity;
    for (let i = 0; i < visibleUnits.length; i++) {
      const e = visibleUnits[i];
      const d = dist2D(e.x, e.z, anchor.x, anchor.z);
      if (d <= threatRadius && d < bestThreatScore) {
        bestThreatScore = d;
        nearestThreat = e;
      }
    }

    if (nearestThreat) {
      const attackers: number[] = [];
      const fallbackIds: number[] = [];
      for (let i = 0; i < escorts.length; i++) {
        const u = escorts[i];
        if (emergencyRecall && dist2D(u.x, u.z, anchor.x, anchor.z) > 26) {
          fallbackIds.push(u.id);
          continue;
        }
        if ((!nearestThreat.flying || u.weapon?.canHitAir) && u.attackTargetId !== nearestThreat.id) {
          attackers.push(u.id);
        }
      }
      if (fallbackIds.length > 0) {
        this.sim.issueMove?.(fallbackIds, anchor.x, anchor.z, { attackMove: false });
      }
      if (attackers.length > 0) {
        this.sim.issueAttack?.(attackers, nearestThreat.id);
      }
      return;
    }

    if (emergencyRecall && nom?.ownMcvThreatPos) {
      const recallMove: number[] = [];
      const rallyAttack: number[] = [];
      for (let i = 0; i < escorts.length; i++) {
        const u = escorts[i];
        const d = dist2D(u.x, u.z, anchor.x, anchor.z);
        if (d > 14) recallMove.push(u.id);
        else if (u.state === 'IDLE') rallyAttack.push(u.id);
      }
      if (recallMove.length > 0) {
        this.sim.issueMove?.(recallMove, anchor.x, anchor.z, { attackMove: false });
      }
      if (rallyAttack.length > 0) {
        this.sim.issueMove?.(rallyAttack, nom.ownMcvThreatPos.x, nom.ownMcvThreatPos.z, { attackMove: true });
      }
      return;
    }

    // Normal escorted transit: keep combat ring tight around MCV
    const tightDist = 9.5;
    const recallIds: number[] = [];
    const shadowIds: number[] = [];
    for (let i = 0; i < escorts.length; i++) {
      const u = escorts[i];
      const d = dist2D(u.x, u.z, anchor.x, anchor.z);
      if (d > 15 && (u.state === 'IDLE' || anchorMoving || d > 20)) {
        recallIds.push(u.id);
      } else if (d > tightDist && (u.state === 'IDLE' || anchorMoving)) {
        shadowIds.push(u.id);
      }
    }
    if (recallIds.length > 0) {
      this.sim.issueMove?.(recallIds, anchor.x, anchor.z, { attackMove: false });
    }
    if (shadowIds.length > 0) {
      this.sim.issueMove?.(shadowIds, anchor.x, anchor.z, { attackMove: true });
    }
  }

  _handleNomadicMcvIntercept(
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    brainState: AIBrainState | null | undefined
  ): void {
    const nom = perceptionSnap?.nomadicIntel;
    if (!nom?.active || !nom.hasYard || brainState?.mcvEmergency || nom.ownMcvThreatened) return;
    const spottedMcvs = nom.spottedEnemyMcvs;
    if (!Array.isArray(spottedMcvs) || spottedMcvs.length === 0) return;

    const myBlds =
      Array.isArray(perceptionSnap?.myBuildings) && perceptionSnap.myBuildings.length > 0
        ? perceptionSnap.myBuildings
        : this._myBuildingsBuf;
    const myYards = myBlds.filter((b) => b.type === 'yard');
    const refX = myYards[0]?.x ?? WORLD_SIZE * 0.5;
    const refZ = myYards[0]?.z ?? WORLD_SIZE * 0.5;
    const sorted = [...spottedMcvs].sort((a, b) => dist2D(a.x, a.z, refX, refZ) - dist2D(b.x, b.z, refX, refZ));
    const targetMcv = sorted[0];
    if (!targetMcv) return;

    const visMcv = visibleUnits.find((e) => e.id === targetMcv.id);

    // Keep garrison reserve at home unless the spotted enemy MCV is already near our base
    const nearHome = dist2D(targetMcv.x, targetMcv.z, refX, refZ) <= 45;
    const available = myUnits.filter(
      (u) =>
        isCombatUnit(u) &&
        !this.retreatingUnitIds.has(u.id) &&
        !this.mcvEscortIds.has(u.id) &&
        !this.activeDefendingIds.has(u.id) &&
        u.hasRelicId == null &&
        (u.state === 'IDLE' || this.mcvInterceptIds.has(u.id)) &&
        !this._isUnitReserved(u.id, { allowMcvIntercept: true })
    );
    const keepHome = nearHome ? 0 : Math.min(this.garrisonReserve, Math.max(0, available.length - 3));
    const pool = available
      .sort((a, b) => {
        const fastA =
          a.type === 'skimmer' || a.type === 'gunship' || a.type === 'scout' ? -25 : a.type === 'tank' ? -10 : 0;
        const fastB =
          b.type === 'skimmer' || b.type === 'gunship' || b.type === 'scout' ? -25 : b.type === 'tank' ? -10 : 0;
        return (
          fastA + dist2D(a.x, a.z, targetMcv.x, targetMcv.z) - (fastB + dist2D(b.x, b.z, targetMcv.x, targetMcv.z))
        );
      })
      .slice(0, Math.max(0, Math.min(6, available.length - keepHome)));

    if (pool.length < 2) return;

    for (let i = 0; i < pool.length; i++) {
      this._releaseUnitFromNonCriticalRoles(pool[i].id);
      this.mcvInterceptIds.add(pool[i].id);
    }

    if (visMcv) {
      const needAtk = pool.filter((u) => u.attackTargetId !== visMcv.id).map((u) => u.id);
      if (needAtk.length > 0) this.sim.issueAttack?.(needAtk, visMcv.id);
    } else {
      const needMove = pool
        .filter((u) => u.state === 'IDLE' && dist2D(u.x, u.z, targetMcv.x, targetMcv.z) > 6.0)
        .map((u) => u.id);
      if (needMove.length > 0) {
        this.sim.issueMove?.(needMove, targetMcv.x, targetMcv.z, { attackMove: true });
      }
    }
  }

  _handleRetreatMicro(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    siegeCtx?: MonolithSiegeContext | null
  ): void {
    const enableDefenderRetreat = siegeCtx?.role === 'defender' && this.difficulty !== 'easy';
    if (!this.usesRetreatMicro && !enableDefenderRetreat) return;
    const depots = this._depotsBuf;
    depots.length = 0;
    const isAurelia = (this.sim?.teams?.[this.team]?.faction || this.sim?.teams?.[this.team]?.factionId) === 'aurelia';
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if ((b.buildProgress ?? 1.0) < 1.0 || b.poweredOff) continue;
      if (b.type === 'repairbay' || (isAurelia && b.type === 'aegis_dome')) depots.push(b);
    }
    const towRigs = this._towRigsBuf;
    towRigs.length = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type === 'towrig' || UNITS[u.type]?.isTowRig) towRigs.push(u);
    }
    if (depots.length === 0 && towRigs.length === 0) {
      this.retreatingUnitIds.clear();
      return;
    }

    const pickRepairSpot = (u: AIUnitState): { x: number; z: number } | null => {
      let best: { x: number; z: number } | null = null;
      let bestD = Infinity;
      for (let i = 0; i < depots.length; i++) {
        const d = dist2D(u.x, u.z, depots[i].x, depots[i].z);
        if (d < bestD) {
          bestD = d;
          best = depots[i];
        }
      }
      if (best) return best;
      for (let i = 0; i < towRigs.length; i++) {
        if (towRigs[i].id === u.id) continue;
        const d = dist2D(u.x, u.z, towRigs[i].x, towRigs[i].z);
        if (d < bestD) {
          bestD = d;
          best = towRigs[i];
        }
      }
      return best;
    };

    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!isHighValueRetreatCandidate(u)) continue;
      const hpFrac = u.hp / Math.max(1, u.maxHp);
      if (this.retreatingUnitIds.has(u.id)) {
        if (hpFrac > 0.7) {
          this.retreatingUnitIds.delete(u.id);
        } else {
          const spot = pickRepairSpot(u);
          if (spot && u.state === 'IDLE' && dist2D(u.x, u.z, spot.x, spot.z) > 6.5) {
            this.sim.issueMove?.([u.id], spot.x, spot.z, { attackMove: false });
          }
        }
      } else if (hpFrac < 0.32) {
        const spot = pickRepairSpot(u);
        if (!spot) continue;
        if (u.type === 'siege' && (u.anchored || u.anchorTarget === true)) {
          if (!this.sim.executeNetCommand?.(this.team, 'toggleAnchor', { unitIds: [u.id] })) {
            this.sim.toggleSiegeAnchor?.(this.team, [u.id]);
          }
        }
        this.retreatingUnitIds.add(u.id);
        this.activeDefendingIds.delete(u.id);
        this._releaseUnitFromNonCriticalRoles(u.id);
        this.sim.issueMove?.([u.id], spot.x, spot.z, { attackMove: false });
      }
    }
  }

  _handleDefenderCounterSally(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    home: { x: number; z: number }
  ): void {
    if (visibleUnits.length === 0 || myBuildings.length === 0) {
      this.sallyUnitIds.clear();
      return;
    }

    const sallyWeights: Record<string, number> = {
      siege: 100,
      empwalker: 90,
      engineer: 88,
      railgun: 82,
      logistics: 96,
      leviathan: 75,
      flamer: 65,
      swarmer: 60,
      gunship: 55,
      skimmer: 52,
    };

    let bestTarget: VisibleEnemyLike | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < visibleUnits.length; i++) {
      const e = visibleUnits[i];
      const basePri = sallyWeights[e.type];
      if (!basePri) continue;
      const dHome = dist2D(e.x, e.z, home.x, home.z);
      if (dHome > 52) continue;

      let escortCount = 0;
      for (let j = 0; j < visibleUnits.length; j++) {
        if (i !== j && dist2D(e.x, e.z, visibleUnits[j].x, visibleUnits[j].z) <= 12) escortCount++;
      }
      // Snipe unsieged/exposed artillery & sappers, or any artillery already shelling within 36u
      if (dHome > 36 && escortCount > 5) continue;

      const score = basePri - dHome * 0.7 - escortCount * 7;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = e;
      }
    }

    if (!bestTarget) {
      this.sallyUnitIds.clear();
      return;
    }

    const combatUnits = myUnits.filter(
      (u) => isCombatUnit(u) && !this.retreatingUnitIds.has(u.id) && u.hasRelicId == null
    );
    const keepInside = Math.max(3, Math.floor(combatUnits.length * 0.4));
    if (combatUnits.length <= keepInside) return;

    const sallyPool = combatUnits
      .filter(
        (u) =>
          (!bestTarget!.flying || u.weapon?.canHitAir) &&
          (this._availableForCombatOrder(u) || this.sallyUnitIds.has(u.id)) &&
          !this._isUnitReserved(u.id, { allowSally: true })
      )
      .sort((a, b) => {
        const fastA =
          a.type === 'gunship' || a.type === 'skimmer' || a.type === 'scout'
            ? -22
            : a.type === 'railgun' || a.type === 'tank'
              ? -10
              : 0;
        const fastB =
          b.type === 'gunship' || b.type === 'skimmer' || b.type === 'scout'
            ? -22
            : b.type === 'railgun' || b.type === 'tank'
              ? -10
              : 0;
        return (
          fastA +
          dist2D(a.x, a.z, bestTarget!.x, bestTarget!.z) -
          (fastB + dist2D(b.x, b.z, bestTarget!.x, bestTarget!.z))
        );
      });

    const maxSend = Math.min(6, Math.max(0, combatUnits.length - keepInside));
    const squad = sallyPool.slice(0, maxSend);
    if (squad.length < 3) return;

    const needOrder = squad.filter((u) => u.attackTargetId !== bestTarget!.id);
    for (let i = 0; i < squad.length; i++) {
      this.sallyUnitIds.add(squad[i].id);
    }
    if (needOrder.length > 0) {
      this.sim.issueAttack?.(
        needOrder.map((u) => u.id),
        bestTarget.id
      );
    }
  }

  _isProtectingCountdown(): boolean {
    return friendlyCountdown(this.sim, this.team) !== null;
  }

  private _columnContacts(visible: { units: VisibleEnemyLike[]; buildings: VisibleEnemyLike[] }, goal: Passage) {
    const posts: VisibleEnemyLike[] = [];
    const buildings: VisibleEnemyLike[] = [];
    for (const b of visible.buildings) {
      (bypassOutpost(this.sim, this.team, goal, b) ? posts : buildings).push(b);
    }
    const units = visible.units.filter(
      (u) =>
        !passingRival(this.sim, this.team, goal, u, visible.units) &&
        !(quietGuard(u) && posts.some((b) => b.team === u.team && atOutpost(u, b)))
    );
    return { units, buildings };
  }

  private _postContacts(contacts: VisibleEnemyLike[], buildings: AIBuildingState[], goal: Passage) {
    const committed = pursuingWonder(this.sim, this.team, goal);
    return contacts.filter((u) => {
      if (!passingRival(this.sim, this.team, goal, u, contacts, true)) return true;
      let nearby = committed;
      for (const b of buildings) {
        if (b.team !== this.team || b.hp <= 0) continue;
        if (insideYard(u, b)) return true;
        if (atOutpost(u, b)) nearby = true;
      }
      return !nearby;
    });
  }

  _handleDefense(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    siegeCtx?: MonolithSiegeContext | null,
    crisisState?: AICrisisState | null,
    portalDefenseAnchors?: ReadonlyArray<{ x: number; z: number }> | null
  ): void {
    const assessThreat = this._assessThreat(
      myBuildings,
      myUnits,
      visibleUnits,
      perceptionSnap,
      influenceMap,
      home,
      siegeCtx,
      crisisState,
      portalDefenseAnchors
    );

    if (!assessThreat) return;

    const { crisisMobilizing, skirmish, battery, threat, attackerPower, canStrikeBattery, defenders } = assessThreat;
    // During crisis mobilization, cap home screening to maxDefenseFraction (nearest units) so the main assault is never starved
    let selectedDefenders = defenders;
    if (skirmish) {
      // A scout at an outpost or a worker taking fire only needs a local response.
      // A large armored breach can draw in the entire reserve and nearby reinforcements.
      const { x, z } = threat;
      defenders.sort((a, b) => distSq2D(a.x, a.z, x, z) - distSq2D(b.x, b.z, x, z));
      const budget = Math.max(threat.id == null ? 5 : 2, attackerPower * 1.4);
      let power = 0;
      let strikers = 0;
      selectedDefenders = [];
      for (const unit of defenders) {
        const canStrike = canStrikeBattery(unit);
        if (selectedDefenders.length >= 2 && power >= budget) {
          if (!battery || strikers >= 2) break;
          if (!canStrike) continue;
        }
        selectedDefenders.push(unit);
        if (canStrike) strikers++;
        power += computeUnitThreatValue(unit, UNITS[unit.type]);
        this._releaseUnitFromNonCriticalRoles(unit.id);
        this.lastWaveIds.delete(unit.id);
      }
    } else if (crisisMobilizing && crisisState) {
      const totalCombat = myUnits.filter((u) => isCombatUnit(u) && u.hasRelicId == null).length;
      const cap = Math.max(0, Math.floor(totalCombat * crisisState.maxDefenseFraction));
      if (cap <= 0) {
        this.activeDefendingIds.clear();
        return;
      }
      if (defenders.length > cap) {
        defenders.sort((a, b) => dist2D(a.x, a.z, threat!.x, threat!.z) - dist2D(b.x, b.z, threat!.x, threat!.z));
        selectedDefenders = defenders.slice(0, cap);
      }
      this.activeDefendingIds.clear();
    }
    for (let i = 0; i < selectedDefenders.length; i++) {
      this.activeDefendingIds.add(selectedDefenders[i].id);
      this.ambushUnitIds.delete(selectedDefenders[i].id);
    }

    // Approach the location of distant raids. A direct order follows a moving
    // unit around every corner, even after it has left the threatened area.
    const attack: number[] = [];
    const strike: number[] = [];
    const approach: number[] = [];
    for (const u of selectedDefenders) {
      // Let the ground screen engage the front rank. Only commit local
      // gunships to an exposed battery inside the normal pursuit leash.
      if (battery && canStrikeBattery(u)) {
        if (u.attackTargetId !== battery.id) strike.push(u.id);
      } else if (threat.id != null && (!skirmish || distSq2D(u.x, u.z, threat.x, threat.z) <= 35 * 35)) {
        if (u.attackTargetId !== threat.id) attack.push(u.id);
      } else if (
        u.state === 'IDLE' ||
        !u.moveGoal ||
        distSq2D(u.moveGoal.x, u.moveGoal.z, threat.x, threat.z) > 8 * 8
      ) {
        approach.push(u.id);
      }
    }
    if (attack.length && threat.id != null) this.sim.issueAttack?.(attack, threat.id);
    if (strike.length && battery) this.sim.issueAttack?.(strike, battery.id);
    if (approach.length) this.sim.issueMove?.(approach, threat.x, threat.z, { attackMove: approach.length >= 4 });
  }

  private _assessThreat(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    siegeCtx?: MonolithSiegeContext | null,
    crisisState?: AICrisisState | null,
    portalDefenseAnchors?: ReadonlyArray<{ x: number; z: number }> | null
  ) {
    const crisisMobilizing = crisisState?.stage === 'mobilize' || crisisState?.stage === 'desperation';
    if (crisisState?.stage === 'desperation' || (crisisState && crisisState.maxDefenseFraction <= 0)) {
      this.activeDefendingIds.clear();
      return;
    }
    const passage = passageObjective(this.sim, this.team, crisisState);
    let ignoredColumn = false;
    if (passage && visibleUnits.length) {
      const contacts = this._postContacts(visibleUnits, myBuildings, passage);
      ignoredColumn = contacts.length !== visibleUnits.length;
      if (ignoredColumn && this.activeDefendingIds.size) {
        // End only our tracked defensive chases when the target is now
        // visibly transiting. Human and unrelated attack orders stay intact.
        const release: number[] = [];
        for (const id of this.activeDefendingIds) {
          const target = this._liveUnitsMap.get(id)?.attackTargetId;
          if (target != null && visibleUnits.some((u) => u.id === target && !contacts.includes(u))) {
            release.push(id);
            this.activeDefendingIds.delete(id);
          }
        }
        if (release.length) this.sim.executeNetCommand?.(this.team, 'stop', { unitIds: release });
      }
      visibleUnits = contacts;
    }
    const isDefender = siegeCtx?.role === 'defender';
    if (isDefender) {
      // Never feed Citadel defenders/sally squads into outer Attacker staging bases
      const recallIds: number[] = [];
      for (let i = 0; i < myUnits.length; i++) {
        const u = myUnits[i];
        if (!isCombatUnit(u) || this.retreatingUnitIds.has(u.id) || u.hasRelicId != null) continue;
        const dHome = dist2D(u.x, u.z, home.x, home.z);
        if (dHome > 58) {
          const enemyNearUnit = visibleUnits.some((e) => dist2D(e.x, e.z, u.x, u.z) <= 16);
          if (!enemyNearUnit) {
            this.sallyUnitIds.delete(u.id);
            this.activeDefendingIds.delete(u.id);
            recallIds.push(u.id);
          }
        }
      }
      if (recallIds.length > 0) {
        this.sim.issueMove?.(recallIds, home.x, home.z, { attackMove: false });
      }
    }

    const skirmish = !siegeCtx && !crisisMobilizing && (!this.sim.gameMode || this.sim.gameMode === 'skirmish');
    const watchForSiege =
      skirmish && (this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair');
    let battery: VisibleEnemyLike | null = null;
    let closestBattery = Infinity;
    let threat: { id: number | null; x: number; z: number; flying?: boolean } | null = null;
    let bestScore = Infinity;
    let attackerPower = 0;

    for (const enemy of visibleUnits) {
      const weapon = enemy.weapon ?? UNITS[enemy.type]?.weapon;
      if (skirmish && (enemy.isDecoy || !weapon || weapon.airOnly)) continue;
      // Deployed Striders with optics can fire from beyond the normal
      // alarm radius. Allow for their reach and a building's footprint,
      // using the visible stance without reading the opponent's research.
      const deployed = watchForSiege && enemy.type === 'siege' && enemy.anchored;
      let nearBase = false;
      for (const b of myBuildings) {
        if (crisisMobilizing && b.type !== 'yard' && b.type !== 'factory') continue;
        const d2 = distSq2D(enemy.x, enemy.z, b.x, b.z);
        const radius = deployed ? 40 : b.type === 'repairbay' || b.type === 'yard' || b.type === 'tech' ? 30 : 26;
        if (d2 >= radius * radius) continue;
        nearBase = true;
        if (deployed && d2 < closestBattery) {
          closestBattery = d2;
          battery = enemy;
        }
        if (d2 < bestScore) {
          bestScore = d2;
          threat = enemy;
        }
      }
      if (nearBase) attackerPower += perceptionSnap?.knownEnemyUnits?.get(enemy.id)?.threatValue ?? 1;
    }

    if (!threat && !crisisMobilizing) {
      for (const worker of myUnits) {
        if (worker.type !== 'harvester' && worker.type !== 'salvager') continue;
        for (const enemy of visibleUnits) {
          const weapon = enemy.weapon ?? UNITS[enemy.type]?.weapon;
          if (skirmish && (enemy.isDecoy || !weapon || weapon.airOnly)) continue;
          const d2 = distSq2D(enemy.x, enemy.z, worker.x, worker.z);
          if (d2 < 18 * 18 && d2 < bestScore) {
            bestScore = d2;
            threat = enemy;
          }
        }
      }
    }

    // Drop direct chase orders when a raider escapes the defending group.
    if (skirmish && this.activeDefendingIds.size) {
      const escaped: number[] = [];
      for (const id of this.activeDefendingIds) {
        const defender = this._liveUnitsMap.get(id);
        const target = defender?.attackTargetId;
        if (!defender || typeof target !== 'number' || perceptionSnap?.knownEnemyBuildings?.has(target)) continue;
        const contact = visibleUnits.find((u) => u.id === target);
        if (!contact || distSq2D(contact.x, contact.z, defender.x, defender.z) > 42 * 42) escaped.push(id);
      }
      if (escaped.length) this.sim.executeNetCommand?.(this.team, 'stop', { unitIds: escaped });
    }
    if (!threat && isDefender) {
      // Run surgical counter-sally whenever exposed siege/ranged units are outside close building aggro,
      // even if recent shellfire flagged underAttack/baseThreatPos.
      this._handleDefenderCounterSally(myBuildings, myUnits, visibleUnits, home);
    }

    if (
      !threat &&
      !crisisMobilizing &&
      perceptionSnap?.underAttack &&
      perceptionSnap.baseThreatPos &&
      (!ignoredColumn || perceptionSnap.recentDamageEvents?.some((event) => (this.sim.time ?? 0) - event.time < 4.5))
    ) {
      const hotspot = influenceMap?.getHomeDefenseHotspot?.(home.x, home.z) || perceptionSnap.baseThreatPos;
      if (hotspot && Number.isFinite(hotspot.x) && Number.isFinite(hotspot.z)) {
        threat = { id: null, x: hotspot.x, z: hotspot.z, flying: false };
      }
    }

    if (!threat) {
      this.activeDefendingIds.clear();
      if (portalDefenseAnchors && portalDefenseAnchors.length > 0) {
        const anchor = portalDefenseAnchors[0];
        const stageIds: number[] = [];
        for (let i = 0; i < myUnits.length; i++) {
          const u = myUnits[i];
          if (!isCombatUnit(u) || u.state !== 'IDLE' || u.hasRelicId != null) continue;
          if (this.retreatingUnitIds.has(u.id) || this._isUnitReserved(u.id)) continue;
          if (dist2D(u.x, u.z, anchor.x, anchor.z) > 16) stageIds.push(u.id);
        }
        if (stageIds.length > 0) {
          this.sim.issueMove?.(stageIds, anchor.x, anchor.z, { attackMove: true });
        }
      } else if (isDefender) {
        // Keep idle, non-sally Citadel defenders stationed inside the Citadel perimeter
        const rallyIds: number[] = [];
        for (let i = 0; i < myUnits.length; i++) {
          const u = myUnits[i];
          if (!isCombatUnit(u) || u.state !== 'IDLE' || u.hasRelicId != null) continue;
          if (this.retreatingUnitIds.has(u.id) || this.sallyUnitIds.has(u.id) || this._isUnitReserved(u.id)) continue;
          if (dist2D(u.x, u.z, home.x, home.z) > 34) {
            rallyIds.push(u.id);
          }
        }
        if (rallyIds.length > 0) {
          this.sim.issueMove?.(rallyIds, home.x, home.z, { attackMove: false });
        }
      }
      return;
    }

    const canStrikeBattery = (u: AIUnitState) =>
      battery && u.type === 'gunship' && distSq2D(u.x, u.z, battery.x, battery.z) <= 42 * 42;
    const defenders: AIUnitState[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!isCombatUnit(u)) continue;
      if (this.retreatingUnitIds.has(u.id) || this.sallyUnitIds.has(u.id) || u.hasRelicId != null) continue;
      if (threat.flying && !u.weapon?.canHitAir && !canStrikeBattery(u)) continue;
      // A remote skirmish should not drag the army back across the whole map.
      if (
        skirmish &&
        distSq2D(u.x, u.z, threat.x, threat.z) > 70 * 70 &&
        (attackerPower < 8 || distSq2D(threat.x, threat.z, home.x, home.z) > 32 * 32)
      )
        continue;
      const nearBreach =
        skirmish &&
        attackerPower >= 8 &&
        distSq2D(u.x, u.z, threat.x, threat.z) <= 40 * 40 &&
        (!this.lastWaveIds.has(u.id) || distSq2D(threat.x, threat.z, home.x, home.z) < 32 * 32);
      if (
        this._availableForCombatOrder(u) ||
        this.activeDefendingIds.has(u.id) ||
        this.ambushUnitIds.has(u.id) ||
        (nearBreach && (u.state === 'ATTACK_MOVE' || u.state === 'MOVING'))
      ) {
        defenders.push(u);
      }
    }

    if (skirmish) this.activeDefendingIds.clear();
    if (defenders.length === 0) return;

    return {
      myUnits,
      crisisState,
      crisisMobilizing,
      skirmish,
      battery,
      threat,
      attackerPower,
      canStrikeBattery,
      defenders,
    };
  }

  _handleTacticalAbilitiesAndPowers(
    teamState: AITeamState,
    myBuildings: AIBuildingState[],
    visibleUnits: VisibleEnemyLike[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number },
    visibleBuildings: VisibleEnemyLike[] = this._visibleBuildingsBuf,
    myUnits: AIUnitState[] = this._myUnitsBuf,
    crisisState?: AICrisisState | null,
    defensiveDrop?: { x: number; z: number } | null
  ): void {
    const localAbilities = this._localAbilities(
      teamState,
      myBuildings,
      visibleUnits,
      fog,
      perceptionSnap,
      home,
      visibleBuildings,
      myUnits,
      crisisState,
      defensiveDrop
    );

    if (!localAbilities) return;

    if (!this.usesPowers || !teamState.powerCooldowns) return;

    const hasCompleted = (type: string): boolean =>
      myBuildings.some((b) => b.type === type && (b.buildProgress ?? 1.0) >= 1.0 && !b.poweredOff);
    const dd = perceptionSnap?.doomsdayIntel;
    const doomsdayActive = Boolean(dd?.active || this.sim?.gameMode === 'superweapon_race');

    const factionId = teamState.faction || teamState.factionId || 'ironbloom';
    const knownBlds = toArray(perceptionSnap?.knownEnemyBuildings);

    // 3. Faction-aware Recon Sweep (Thermal Mark, Orbital Mirror, Prey Scent, Regulatory Freeze, Bounty Mark + Stealth Sweep)
    if (hasCompleted('radar') && (teamState.powerCooldowns.recon_sweep || 0) <= 0 && (this.sim.time || 0) >= 18) {
      const fallbackRecon = (): { x: number; z: number } | null =>
        this._stealthSweepTarget ||
        (doomsdayActive
          ? this._pickDoomsdayReconTarget(fog, perceptionSnap, home)
          : this._pickReconTarget(fog, perceptionSnap, home, true));
      const clock = Number.isFinite(crisisState?.timeLeft) ? crisisState?.targetPos : null;
      const tgt =
        clock ||
        pickFactionReconTarget({
          factionId,
          team: this.team,
          myUnits,
          myBuildings,
          visibleUnits,
          visibleBuildings,
          knownEnemyBuildings: knownBlds,
          perceptionSnap,
          fog,
          home,
          crisisTarget: crisisState?.targetPos ?? null,
          isAttacking:
            this.lastWaveIds.size >= 4 || crisisState?.stage === 'mobilize' || crisisState?.stage === 'desperation',
          fallbackReconFn: fallbackRecon,
        }) ||
        fallbackRecon();
      if (tgt) {
        if (this.sim.castPower?.(this.team, 'recon_sweep', tgt.x, tgt.z)) {
          const key = `${Math.round(tgt.x / 10) * 10},${Math.round(tgt.z / 10) * 10}`;
          this._reconSweepHistory.set(key, this.sim.time || 0);
        }
      }
    }

    const objective = !doomsdayActive && visibleCountdownTarget(visibleBuildings, crisisState, perceptionSnap);
    const cannon = !teamState.lowPower && hasCompleted('superweapon');
    // A charged dome can absorb an entire Catalyst volley. Disable its
    // visible source immediately before the strike or as the column arrives.
    const dome =
      objective &&
      visibleBuildings.find(
        (b) =>
          b.type === 'aegis_dome' &&
          isAllyTeamFor(this.sim, crisisState!.enemyTeam, b.team) &&
          !perceptionSnap?.knownEnemyBuildings?.get(b.id)?.poweredOff &&
          dist2D(b.x, b.z, objective.x, objective.z) <= AEGIS_SHIELD_RADIUS
      );
    const stripShield =
      objective &&
      (factionId === 'aurelia' || factionId === 'rustborn') &&
      (perceptionSnap?.knownEnemyBuildings?.get(objective.id)?.shieldHpEst ?? 0) > 0;
    const screened = dome || stripShield;
    const strikeDelay = teamState.powerCooldowns.catalyst_strike || 0;
    const empDelay = teamState.powerCooldowns.emp_shockwave || 0;
    const strikeSoon = cannon && strikeDelay <= 10;
    const window = (crisisState?.timeLeft ?? 0) - 3;
    const holdEmp = screened && strikeSoon && strikeDelay > 0 && strikeDelay < window;
    const holdStrike =
      screened &&
      empDelay > 0 &&
      empDelay <= 10 &&
      empDelay < window &&
      canCastFactionEmp(factionId, hasCompleted) &&
      !(dome && perceptionSnap?.knownEnemyBuildings?.get(dome.id)?.empDisabled);
    // 4. Faction-aware EMP Shockwave (Aurelia casts globally in live FoW with online Radar alone!)
    if (!holdEmp && canCastFactionEmp(factionId, hasCompleted, teamState)) {
      const covering =
        screened &&
        objective &&
        (strikeSoon ||
          myUnits.some(
            (unit) => this.lastWaveIds.has(unit.id) && dist2D(unit.x, unit.z, objective.x, objective.z) < 33
          ));
      // The midpoint is inside EMP range of both the shield source and
      // the structure. Aurelia and Rustborn can strip its personal shield too.
      const empTarget =
        covering && objective
          ? dome
            ? { x: (dome.x + objective.x) / 2, z: (dome.z + objective.z) / 2 }
            : objective
          : pickFactionEmpTarget({
              factionId,
              team: this.team,
              myUnits,
              myBuildings,
              visibleUnits,
              visibleBuildings,
              perceptionSnap,
              fog,
              home,
            });
      if (empTarget) {
        this.sim.castPower?.(this.team, 'emp_shockwave', empTarget.x, empTarget.z);
      }
    }

    // 5. Unified Faction-Aware Catalyst Strike (Skirmish + Doomsday: Aegis avoidance/saturation, splash clustering, core vaults)
    if (cannon && !holdStrike) {
      const ownTel = doomsdayActive
        ? this.sim.doomsday?.getState?.(this.team)?.teams?.find((t) => t.team === this.team)
        : undefined;
      const readyCannons = doomsdayActive
        ? (ownTel?.readyCannonCount ?? dd?.ownReadyCannonCount ?? 0)
        : (teamState.powerCooldowns.catalyst_strike || 0) <= 0
          ? 1
          : 0;
      const timeReady = doomsdayActive || (this.sim.time || 0) >= 75;
      if (readyCannons > 0 && (teamState.powerCooldowns.catalyst_strike || 0) <= 0 && timeReady) {
        const isAllyFn = (a: number, b: number): boolean => {
          if (a === b) return true;
          if (typeof this.sim?.isAllyTeam === 'function') return Boolean(this.sim.isAllyTeam(a, b));
          const ta = this.sim?.teams?.[a]?.allianceTeam;
          const tb = this.sim?.teams?.[b]?.allianceTeam;
          return ta !== undefined && tb !== undefined && ta === tb;
        };
        // In skirmish a running victory clock outranks unrelated clusters
        // of buildings. Doomsday retains its own shield and salvo planning.
        const plan = objective
          ? { x: objective.x, z: objective.z, salvoCount: 1 }
          : pickFactionCatalystTarget({
              factionId,
              team: this.team,
              knownEnemyBuildings: knownBlds,
              visibleUnits,
              myUnits,
              readyCannons,
              doomsdayIntel: dd ?? null,
              perceptionSnap,
              home,
              isAllyFn,
              pendingStrikes: this.sim.doomsday?.pendingStrikes || [],
            });
        if (plan) {
          for (let s = 0; s < plan.salvoCount; s++) {
            if (!this.sim.castPower?.(this.team, 'catalyst_strike', plan.x, plan.z)) break;
          }
        }
      }
    }

    // 6. Skydrop Pad / Apex Drop-Bunker support (defensive when under attack, offensive on cores/backline/crisis when safe)
    const dropChoice =
      defensiveDrop ??
      pickOffensiveDropTarget(
        perceptionSnap,
        crisisState ?? null,
        home,
        perceptionSnap?.underAttack ? perceptionSnap.baseThreatPos : null,
        (ot) => this._isEnemy(ot)
      );
    if (
      this.sim.worldMechanics?.hasSkydropPad?.(this.team) &&
      (this.sim.worldMechanics.skydropCooldowns?.[this.team] || 0) <= 0
    ) {
      const dropPos = dropChoice || home;
      this.sim.executeNetCommand?.(this.team, 'triggerDropPod', { x: dropPos.x, z: dropPos.z });
    }
    const relicBonuses = this.sim.relics?.getTeamBonuses?.(this.team);
    const canDropBunker =
      typeof this.sim.relics?.canUseDropBunker === 'function'
        ? this.sim.relics.canUseDropBunker(this.team)
        : Boolean(
            (relicBonuses?.apexProtocol || relicBonuses?.dropBunkerUnlocked) && relicBonuses?.faction === 'ironbloom'
          );
    if (canDropBunker && (this.sim.relics?.dropBunkerCooldowns?.[this.team] || 0) <= 0) {
      const dropPos = dropChoice || {
        x: clamp(home.x + (WORLD_SIZE * 0.5 - home.x) * 0.25, 8, WORLD_SIZE - 8),
        z: clamp(home.z + (WORLD_SIZE * 0.5 - home.z) * 0.25, 8, WORLD_SIZE - 8),
      };
      if (!this.sim.executeNetCommand?.(this.team, 'triggerDropBunker', { x: dropPos.x, z: dropPos.z })) {
        this.sim.relics?.triggerDropBunker?.(this.team, dropPos.x, dropPos.z);
      }
    }
  }

  private _localAbilities(
    teamState: AITeamState,
    myBuildings: AIBuildingState[],
    visibleUnits: VisibleEnemyLike[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number },
    visibleBuildings: VisibleEnemyLike[] = this._visibleBuildingsBuf,
    myUnits: AIUnitState[] = this._myUnitsBuf,
    crisisState?: AICrisisState | null,
    defensiveDrop?: { x: number; z: number } | null
  ) {
    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);
    const siegeRole = siegeCtx?.role ?? null;

    // 1. Compound Lockdown only during active combat / imminent assault / Citadel breach
    if (this.sim.strategy) {
      const now = this.sim.time || 0;
      const dmgEvents = perceptionSnap?.recentDamageEvents;
      const activeBreach = siegeRole === 'defender' && siegeCtx != null && siegeCtx.breachPhase !== 'intact';
      for (let i = 0; i < myBuildings.length; i++) {
        const b = myBuildings[i];
        const isLockable =
          CRITICAL_LOCKDOWN_TYPES.has(b.type) ||
          (siegeRole === 'defender' && DEFENDER_BREACH_LOCKDOWN_TYPES.has(b.type));
        if (!isLockable || (b.buildProgress ?? 1.0) < 1.0) continue;
        if (this.sim.strategy.isBuildingLockedDown?.(b.id as never)) continue;
        const enemyClose = visibleUnits.some((e) => dist2D(e.x, e.z, b.x, b.z) <= (activeBreach ? 16.0 : 13.5));
        const recentlyHit =
          (b.selfRepairCooldown || 0) > 2.5 ||
          (b.hitFlash || 0) > 0.15 ||
          Boolean(dmgEvents?.some((ev) => ev && ev.entityId === b.id && now - ev.time <= 4.0));
        if (enemyClose || (b.hp < b.maxHp * 0.92 && recentlyHit)) {
          this.sim.executeNetCommand?.(this.team, 'triggerLockdown', { buildingId: b.id });
        }
      }
    }

    // 2. Manual Sleeper spring when 2+ enemies or high-value armor sit inside blast radius
    const sleepers = this.sim.sleepers?.sleepers || [];
    for (let i = 0; i < sleepers.length; i++) {
      const s = sleepers[i];
      if (!s || s.team !== this.team || s.state !== 'armed') continue;
      const r = (s.blastRadius || 9.0) * 0.85;
      let count = 0;
      let highVal = false;
      for (let ui = 0; ui < visibleUnits.length; ui++) {
        const e = visibleUnits[ui];
        if (dist2D(e.x, e.z, s.x, s.z) <= r) {
          count++;
          if (
            e.type === 'tank' ||
            e.type === 'siege' ||
            e.type === 'railgun' ||
            isSupportVehicle(e.type) ||
            e.type === 'flamer'
          ) {
            highVal = true;
          }
        }
      }
      if (count >= 2 || (count >= 1 && highVal)) {
        this.sim.executeNetCommand?.(this.team, 'springSleeper', { sleeperId: s.id });
      }
    }

    return {
      teamState,
      myBuildings,
      visibleUnits,
      fog,
      perceptionSnap,
      home,
      visibleBuildings,
      myUnits,
      crisisState,
      defensiveDrop,
    };
  }

  _handleFactionTactics(
    teamState: AITeamState,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    visible: { units: VisibleEnemyLike[]; buildings: VisibleEnemyLike[] },
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    brainState?: AIBrainState | null
  ): void {
    const reserved = new Set<number>([
      ...this.activeDefendingIds,
      ...this.sallyUnitIds,
      ...this.scoutingUnitIds,
      ...this.mcvEscortIds,
    ]);
    executeFactionTactics({
      sim: this.sim,
      team: this.team,
      teamState,
      myBuildings,
      // Local strafing and pickup orders clear queued assault waypoints.
      myUnits: this.lastWaveIds.size
        ? myUnits.filter(
            (u) =>
              !this.lastWaveIds.has(u.id) ||
              (u.state !== 'MOVING' &&
                !(
                  u.type === 'siege' &&
                  Number.isFinite(this._activeCrisisState?.timeLeft) &&
                  (this._activeCrisisState?.kind === 'wonder' || this._activeCrisisState?.kind === 'relic')
                ))
          )
        : myUnits,
      visibleUnits: visible.units,
      visibleBuildings: visible.buildings,
      fog,
      perceptionSnap,
      influenceMap,
      home,
      retreatingUnitIds: this.retreatingUnitIds,
      reservedUnitIds: reserved,
      state: this._factionTacticsState,
      nomadicMigrating:
        brainState?.migrationPhase === 'preparing' ||
        brainState?.migrationPhase === 'packing' ||
        brainState?.migrationPhase === 'transit',
      nomadicMigrationTarget: brainState?.relocationTarget ?? null,
    });
  }

  _handleTowRigs(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    influenceMap: AIInfluenceMap | null | undefined,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null,
    teamState?: AITeamState | null,
    visibleUnits: VisibleEnemyLike[] = this._visibleUnitsBuf
  ): void {
    const rigs = myUnits.filter(
      (u) =>
        (u.type === 'towrig' || UNITS[u.type]?.isTowRig) &&
        !this.retreatingUnitIds.has(u.id) &&
        !this.mcvEscortIds.has(u.id) &&
        u.hasRelicId == null
    );
    if (rigs.length === 0) return;

    const ts = teamState || this.sim?.teams?.[this.team];
    const isRustborn = (ts?.faction || ts?.factionId) === 'rustborn';
    const highValueVehicles = isRustborn
      ? visibleUnits.filter(
          (e) =>
            !e.flying && !e.isDecoy && (e.harpoonedTimer || 0) <= 0 && (RUSTBORN_HARPOON_PRIORITIES[e.type] ?? 0) > 0
        )
      : [];

    const dropoff =
      myBuildings.find((b) => (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'refinery') ||
      myBuildings.find((b) => (b.buildProgress ?? 1.0) >= 1.0 && (b.type === 'yard' || b.type === 'extractor'));

    const towTargets: Array<{ id: number; x: number; z: number; prio: number }> = [];
    // Stunned enemy vehicles visible in FoW (respecting concealment & stealth)
    const simUnits = this.sim.units || [];
    for (let i = 0; i < simUnits.length; i++) {
      const u = simUnits[i];
      if (!u || (u.empTimer || 0) <= 0 || !this._isVisibleEnemyUnit(u, fog)) continue;
      towTargets.push({ id: u.id, x: u.x, z: u.z, prio: 0 });
    }
    // Vehicle wreckage in explored areas (via perceptionSnap)
    const wreckage = perceptionSnap?.knownWreckage || [];
    for (let i = 0; i < wreckage.length; i++) {
      const w = wreckage[i];
      if (!w) continue;
      towTargets.push({ id: w.id, x: w.x, z: w.z, prio: 2 });
    }
    // Crashed hulks in explored areas (via perceptionSnap)
    const hulks = perceptionSnap?.knownCrashedHulks || [];
    for (let i = 0; i < hulks.length; i++) {
      const h = hulks[i];
      if (!h || h.scrapped) continue;
      towTargets.push({ id: h.id, x: h.x, z: h.z, prio: 1 });
    }

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (rig.towingTargetId != null) {
        if (dropoff && getBuildingEdgeDist(rig.x, rig.z, dropoff) > 3.0 && rig.state === 'IDLE') {
          this.sim.issueMove?.([rig.id], dropoff.x, dropoff.z, { attackMove: false });
        }
        continue;
      }

      // Rustborn Tow-Rig: actively harpoon high-value enemy vehicles (tank, railgun, skimmer, leviathan)
      if (isRustborn && (rig.harpoonCooldown || 0) <= 0 && (rig.empTimer || 0) <= 0 && highValueVehicles.length > 0) {
        let bestTarget: VisibleEnemyLike | null = null;
        let bestScore = -Infinity;
        for (let hi = 0; hi < highValueVehicles.length; hi++) {
          const hv = highValueVehicles[hi];
          const d = dist2D(rig.x, rig.z, hv.x, hv.z);
          if (d > 15.5) continue;
          const prio = RUSTBORN_HARPOON_PRIORITIES[hv.type] ?? 1;
          const score = prio * 10 - d;
          if (score > bestScore) {
            bestScore = score;
            bestTarget = hv;
          }
        }
        if (bestTarget) {
          const d = dist2D(rig.x, rig.z, bestTarget.x, bestTarget.z);
          if (d <= TOWRIG_HARPOON_RANGE) {
            const fired =
              this.sim.executeNetCommand?.(this.team, 'harpoonTarget', {
                unitIds: [rig.id],
                targetId: bestTarget.id,
              }) || Boolean(this.sim.strategy?.harpoonTarget?.(rig, bestTarget.id));
            if (fired) continue;
          } else if (rig.state === 'IDLE') {
            const friendlySupport = myUnits.filter(
              (u) => isCombatUnit(u) && dist2D(u.x, u.z, bestTarget!.x, bestTarget!.z) <= 14.0
            ).length;
            if (friendlySupport >= 2) {
              this.sim.issueMove?.([rig.id], bestTarget.x, bestTarget.z, { attackMove: false });
              continue;
            }
          }
        }
      }

      let best: { id: number; x: number; z: number; prio: number } | null = null;
      let bestScore = Infinity;
      for (let ti = 0; ti < towTargets.length; ti++) {
        const tgt = towTargets[ti];
        const threat = influenceMap?.sample?.('threat', tgt.x, tgt.z) || 0;
        if (threat > 8.0) continue;
        const d = dist2D(rig.x, rig.z, tgt.x, tgt.z) + tgt.prio * 8 + threat * 3;
        if (d < bestScore) {
          bestScore = d;
          best = tgt;
        }
      }

      if (best) {
        const d = dist2D(rig.x, rig.z, best.x, best.z);
        if (d <= 6.2) {
          this.sim.executeNetCommand?.(this.team, 'towTarget', { unitIds: [rig.id], targetId: best.id });
          if (rig.towingTargetId != null && dropoff) {
            this.sim.issueMove?.([rig.id], dropoff.x, dropoff.z, { attackMove: false });
          }
        } else if (rig.state === 'IDLE' && d < 65) {
          this.sim.issueMove?.([rig.id], best.x, best.z, { attackMove: false });
        }
      } else if (rig.state === 'IDLE') {
        // Support nearest damaged friendly vehicle
        const hurt = myUnits.find((u) => u.id !== rig.id && u.category === 'vehicle' && u.hp < u.maxHp * 0.85);
        if (hurt && dist2D(rig.x, rig.z, hurt.x, hurt.z) > 6.5) {
          this.sim.issueMove?.([rig.id], hurt.x, hurt.z, { attackMove: false });
        }
      }
    }
  }

  _doesCryoLeakAffectRoute(
    leak: KnownCryoLeak,
    home: { x: number; z: number },
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined
  ): boolean {
    const reach = (leak.radius || 6.5) + 12.0;
    if (dist2D(leak.x, leak.z, home.x, home.z) <= 34) return true;
    for (let i = 0; i < myBuildings.length; i++) {
      if (dist2D(leak.x, leak.z, myBuildings[i].x, myBuildings[i].z) <= 28) return true;
    }
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if ((u.type === 'harvester' || u.type === 'salvager') && dist2D(leak.x, leak.z, u.x, u.z) <= 22) {
        return true;
      }
    }
    const relays = perceptionSnap?.knownRelays || [];
    for (let i = 0; i < relays.length; i++) {
      if (distToSegment2D(leak.x, leak.z, home.x, home.z, relays[i].x, relays[i].z) <= reach) return true;
    }
    const landmarks = perceptionSnap?.knownLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      if (distToSegment2D(leak.x, leak.z, home.x, home.z, landmarks[i].x, landmarks[i].z) <= reach) return true;
    }
    const enemyTargets = [
      ...(perceptionSnap?.inferredEnemyBases || []),
      ...(perceptionSnap?.inferredEnemySpawns || []),
    ];
    for (let i = 0; i < enemyTargets.length; i++) {
      if (distToSegment2D(leak.x, leak.z, home.x, home.z, enemyTargets[i].x, enemyTargets[i].z) <= reach + 4) {
        return true;
      }
    }
    // Which links are down comes from the crossings this team has seen (#62): a link is cut when a
    // crossing on it names a known destroyed span or collapsed choke. One not yet seen counts as intact.
    const knownDown = new Set<string>();
    for (const b of perceptionSnap?.knownBridges || []) if (b.state === 'destroyed') knownDown.add(String(b.id));
    for (const c of perceptionSnap?.knownChokes || []) if (c.state === 'collapsed') knownDown.add(String(c.id));
    const links = this.sim?.map?.worldGraph?.links;
    if (Array.isArray(links)) {
      for (let i = 0; i < links.length; i++) {
        const l = links[i];
        if (!l || !Array.isArray(l.path) || l.path.length < 2) continue;
        if (
          Array.isArray(l.crossings) &&
          l.crossings.some((cr) => cr?.bridgeId !== undefined && knownDown.has(String(cr.bridgeId)))
        ) {
          continue;
        }
        if (l.cls !== 'highway' && l.cls !== 'arterial' && l.cls !== 'track') continue;
        for (let s = 0; s < l.path.length - 1; s++) {
          const ax = (l.path[s][0] + 0.5) * TILE_SIZE;
          const az = (l.path[s][1] + 0.5) * TILE_SIZE;
          const bx = (l.path[s + 1][0] + 0.5) * TILE_SIZE;
          const bz = (l.path[s + 1][1] + 0.5) * TILE_SIZE;
          if (distToSegment2D(leak.x, leak.z, ax, az, bx, bz) <= (leak.radius || 6.5) + 7.5) {
            return true;
          }
        }
      }
    }
    return false;
  }

  _scoreLandmarkForAI(
    lm: KnownLandmark,
    refX: number,
    refZ: number,
    lowPowerUrgency: boolean,
    needsRecon: boolean
  ): number {
    let bonus = 0;
    if (lm.type === 'substation' || lm.type === 'geo_reactor') {
      bonus = lowPowerUrgency ? (lm.type === 'substation' ? 75 : 85) : 14;
    } else if (lm.type === 'watch_post' || lm.type === 'overwatch_spire') {
      bonus = needsRecon ? 45 : 14;
    } else if (lm.type === 'nano_gantry' || lm.type === 'skydrop_pad') {
      bonus = 18;
    }
    if (lm.owner >= 0 && this._isEnemy(lm.owner)) bonus += 8;
    return dist2D(refX, refZ, lm.x, lm.z) - bonus;
  }

  private _sendCoreSapper(
    sappers: AIUnitState[],
    allies: AIUnitState[],
    snap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    crisis?: AICrisisState | null
  ): { runner: AIUnitState; buildingId: number } | undefined {
    if (!snap || (Number.isFinite(crisis?.timeLeft) && crisis?.kind !== 'relic')) return;
    const target = findCoreHeistTarget(snap, (t) => this._isEnemy(t));
    if (!target) return;
    const active = crisis?.kind === 'relic' && crisis.stage !== 'none';
    const vault = snap.knownEnemyBuildings?.get(target.buildingId);
    if (vault && vault.team !== target.team) return;
    const supported = allies.some((u) => isCombatUnit(u) && distSq2D(u.x, u.z, target.x, target.z) < 24 ** 2);
    if (!active && target.coreCount < 2) {
      // Single-core vaults are common in free-for-all. Exploit a breach
      // during an assault or send a runner for the final missing core.
      if (
        this.difficulty === 'easy' ||
        this.sim.gameMode !== 'skirmish' ||
        !vault ||
        this.sim.mutators?.relicVictory === false
      )
        return;
      if (!supported && finalCoreVault(this.sim, this.team, snap)?.id !== vault.id) return;
    }
    if (
      !supported &&
      crisis?.stage !== 'desperation' &&
      (influenceMap?.sample?.('threat', target.x, target.z) ?? 0) >= 5
    )
      return;
    let runner: AIUnitState | undefined;
    let best = Infinity;
    for (const u of sappers) {
      if (u.state === 'ENGINEER_ACTION') {
        if (u.engineerTargetId === target.buildingId) return { runner: u, buildingId: target.buildingId };
        continue;
      }
      if (u.garrisonedIn || u.boardTargetId != null || u.isDecoy || u.morphing) continue;
      const d = distSq2D(u.x, u.z, target.x, target.z);
      if (d < best) {
        runner = u;
        best = d;
      }
    }
    if (!runner) return;
    this._releaseUnitFromNonCriticalRoles(runner.id);
    // One infiltration takes the first core and spills the rest for our
    // advancing units. Never spend every Sapper on the same socket.
    if (
      vault &&
      (snap.fog?.isWorldVisible?.(vault.x, vault.z) ?? (snap.time != null && vault.lastSeen === snap.time))
    ) {
      this.sim.issueEngineerAction?.([runner.id], vault.id);
    } else if (
      runner.state !== 'MOVING' ||
      !runner.moveGoal ||
      distSq2D(runner.moveGoal.x, runner.moveGoal.z, target.x, target.z) > 10 ** 2
    ) {
      this.sim.issueMove?.([runner.id], target.x, target.z, { attackMove: false });
    }
    return { runner, buildingId: target.buildingId };
  }

  _handleSappers(
    teamState: AITeamState,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    crisisState?: AICrisisState | null
  ): void {
    const sapperTargets = this._sapperTargets(
      teamState,
      myBuildings,
      myUnits,
      perceptionSnap,
      influenceMap,
      home,
      crisisState
    );

    if (!sapperTargets) return;

    const {
      sappers,
      lowPowerUrgency,
      needsRecon,
      isDefender,
      isAttacker,
      repairTargets,
      brokenBridges,
      unownedLandmarks,
      unsealedLeaks,
      stealing,
      capturing,
      knownEnemyBlds,
      enemyProdBuildings,
      captureCandidates,
    } = sapperTargets;
    for (let i = 0; i < sappers.length; i++) {
      const sapper = sappers[i];
      if (sapper === stealing?.runner || sapper === capturing || sapper.state === 'ENGINEER_ACTION') continue;

      // 1. Repair critical damaged friendly structures
      if (repairTargets.length > 0) {
        const b = repairTargets[0];
        this.sim.issueEngineerAction?.([sapper.id], b.id);
        continue;
      }

      if (sapper.state !== 'IDLE') continue;

      // 2. Urgent Substation / Geo-Reactor capture when low on power
      if (lowPowerUrgency && unownedLandmarks.length > 0) {
        const powerLandmarks = unownedLandmarks
          .filter(
            (lm) =>
              (lm.type === 'substation' || lm.type === 'geo_reactor') &&
              (influenceMap?.sample?.('threat', lm.x, lm.z) || 0) < 6.0
          )
          .sort(
            (a, b) =>
              this._scoreLandmarkForAI(a, sapper.x, sapper.z, true, needsRecon) -
              this._scoreLandmarkForAI(b, sapper.x, sapper.z, true, needsRecon)
          );
        if (powerLandmarks.length > 0) {
          this.sim.executeNetCommand?.(this.team, 'captureLandmark', {
            unitIds: [sapper.id],
            landmarkId: powerLandmarks[0].id,
          });
          continue;
        }
      }

      // 3. Hack destroyed bridges / causeways / viaducts (strictly FoW-known)
      if (brokenBridges.length > 0) {
        brokenBridges.sort(
          (a, b) =>
            dist2D(sapper.x, sapper.z, a.kioskX ?? a.x, a.kioskZ ?? a.z) -
            dist2D(sapper.x, sapper.z, b.kioskX ?? b.x, b.kioskZ ?? b.z)
        );
        const br = brokenBridges[0];
        const bx = br.kioskX ?? br.x;
        const bz = br.kioskZ ?? br.z;
        const threat = influenceMap?.sample?.('threat', bx, bz) || 0;
        if (dist2D(sapper.x, sapper.z, bx, bz) < 95 && threat < 6.0) {
          this.sim.executeNetCommand?.(this.team, 'hackBridge', { unitIds: [sapper.id], bridgeId: br.id });
          continue;
        }
      }

      // 4. Seal known unsealed cryo leaks blocking a base or lane route (sceneRules on)
      if (unsealedLeaks.length > 0) {
        const safeLeaks = unsealedLeaks
          .filter((c) => (influenceMap?.sample?.('threat', c.pumpX, c.pumpZ) || 0) < 6.0)
          .sort((a, b) => dist2D(sapper.x, sapper.z, a.pumpX, a.pumpZ) - dist2D(sapper.x, sapper.z, b.pumpX, b.pumpZ));
        if (safeLeaks.length > 0) {
          const leak = safeLeaks[0];
          if (dist2D(sapper.x, sapper.z, leak.pumpX, leak.pumpZ) <= 4.2) {
            this.sim.hazards?.sealCryoLeak?.(sapper, leak.id);
          } else {
            this.sim.issueMove?.([sapper.id], leak.pumpX, leak.pumpZ, { attackMove: false });
          }
          continue;
        }
      }

      // 5. Capture known unowned Tech Landmarks (strictly via knownLandmarks; Defender stays near Citadel)
      if (unownedLandmarks.length > 0) {
        unownedLandmarks.sort(
          (a, b) =>
            this._scoreLandmarkForAI(a, sapper.x, sapper.z, lowPowerUrgency, needsRecon) -
            this._scoreLandmarkForAI(b, sapper.x, sapper.z, lowPowerUrgency, needsRecon)
        );
        const lm = unownedLandmarks.find(
          (item) =>
            (!isDefender || dist2D(item.x, item.z, home.x, home.z) <= 44) &&
            (influenceMap?.sample?.('threat', item.x, item.z) || 0) < 6.0
        );
        if (lm) {
          this.sim.executeNetCommand?.(this.team, 'captureLandmark', { unitIds: [sapper.id], landmarkId: lm.id });
          continue;
        }
      }

      if (isDefender) continue;

      // 6. Attacker Sappers capture breached Citadel buildings; Doomsday Sappers infiltrate power/domes/silos
      const doomsdayActive = Boolean(
        perceptionSnap?.doomsdayIntel?.active || this.sim?.gameMode === 'superweapon_race'
      );
      if (isAttacker && captureCandidates.length > 0) {
        const capTarget = this._pickEngineerCaptureTarget(
          sapper,
          captureCandidates,
          myUnits,
          influenceMap,
          (t) =>
            t === 'repairbay'
              ? 40
              : t === 'yard'
                ? 36
                : t === 'tech' || t === 'factory'
                  ? 30
                  : t === 'aegis_dome' || t === 'obelisk' || t === 'artillery'
                    ? 28
                    : 16,
          16,
          3.5
        );
        if (capTarget) {
          this.sim.issueEngineerAction?.([sapper.id], capTarget.id);
          continue;
        }
      } else if (doomsdayActive && knownEnemyBlds.length > 0) {
        const doomsdayTargets = knownEnemyBlds.filter(
          (b) =>
            b.type === 'power' ||
            b.type === 'geotap' ||
            b.type === 'aegis_dome' ||
            b.type === 'superweapon' ||
            b.type === 'wonder'
        );
        if (doomsdayTargets.length > 0) {
          const hasEnemyShield = knownEnemyBlds.some((b) => b.type === 'aegis_dome');
          const capTarget = this._pickEngineerCaptureTarget(
            sapper,
            doomsdayTargets,
            myUnits,
            influenceMap,
            (t) =>
              t === 'power' || t === 'geotap'
                ? hasEnemyShield
                  ? 55
                  : 32
                : t === 'aegis_dome'
                  ? 48
                  : t === 'superweapon' || t === 'wonder'
                    ? 46
                    : 20,
            18,
            5.5
          );
          if (capTarget) {
            this.sim.issueEngineerAction?.([sapper.id], capTarget.id);
            continue;
          }
        }
      }

      // 7. Sabotage known enemy production facilities when safe or supported (strictly via knownEnemyBuildings)
      if (enemyProdBuildings.length > 0) {
        enemyProdBuildings.sort((a, b) => dist2D(sapper.x, sapper.z, a.x, a.z) - dist2D(sapper.x, sapper.z, b.x, b.z));
        const targetB = enemyProdBuildings[0];
        const nearAlly = myUnits.some((u) => isCombatUnit(u) && dist2D(u.x, u.z, targetB.x, targetB.z) < 16);
        const threat = influenceMap?.sample?.('threat', targetB.x, targetB.z) || 0;
        if (nearAlly || threat < 3.5) {
          if (getBuildingEdgeDist(sapper.x, sapper.z, targetB) <= 3.5) {
            this.sim.executeNetCommand?.(this.team, 'sabotageFactory', {
              unitIds: [sapper.id],
              buildingId: targetB.id,
            });
          } else {
            this.sim.issueMove?.([sapper.id], targetB.x, targetB.z, { attackMove: false });
          }
          continue;
        }
      }

      // 8. Standard Skirmish: capture exposed or friendly-supported high-value non-sabotage enemy buildings
      if (!isAttacker && !doomsdayActive && knownEnemyBlds.length > 0) {
        const skirmishCaptureTargets = knownEnemyBlds.filter(
          (b) => CITADEL_CAPTURE_TARGETS.has(b.type) && !SABOTAGE_TARGETS.has(b.type)
        );
        if (skirmishCaptureTargets.length > 0) {
          const capTarget = this._pickEngineerCaptureTarget(
            sapper,
            skirmishCaptureTargets,
            myUnits,
            influenceMap,
            (t) =>
              t === 'yard' || t === 'wonder'
                ? 44
                : t === 'artillery' || t === 'obelisk' || t === 'aegis_dome'
                  ? 34
                  : t === 'refinery' || t === 'repairbay'
                    ? 26
                    : 18,
            15,
            3.0
          );
          if (capTarget) {
            this.sim.issueEngineerAction?.([sapper.id], capTarget.id);
            continue;
          }
        }
      }
    }
  }

  private _sapperTargets(
    teamState: AITeamState,
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    crisisState?: AICrisisState | null
  ) {
    const sappers = myUnits.filter(
      (u) => (u.isEngineer || u.type === 'engineer') && u.hasRelicId == null && !this.retreatingUnitIds.has(u.id)
    );
    if (sappers.length === 0) return;

    const { sceneRulesOn, lowPowerUrgency, needsRecon } = this._getLandmarkUrgency(teamState, perceptionSnap);
    const bridgesOn = this.sim.mutators?.bridges !== false;

    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);
    const siegeRole = siegeCtx?.role ?? null;
    const isDefender = siegeRole === 'defender';
    const isAttacker = siegeRole === 'attacker';

    const repairTargets = myBuildings
      .filter(
        (b) =>
          b.type !== 'wonder' &&
          b.hp < b.maxHp * (isDefender ? 0.9 : 0.85) &&
          (b.buildProgress ?? 1.0) >= 1.0 &&
          (CRITICAL_LOCKDOWN_TYPES.has(b.type) || DEFENDER_BREACH_LOCKDOWN_TYPES.has(b.type))
      )
      .sort((a, b) => {
        const coreA = CRITICAL_LOCKDOWN_TYPES.has(a.type) ? 0 : 0.2;
        const coreB = CRITICAL_LOCKDOWN_TYPES.has(b.type) ? 0 : 0.2;
        return a.hp / a.maxHp + coreA - (b.hp / b.maxHp + coreB);
      });

    const brokenBridges: KnownBridge[] = bridgesOn
      ? (perceptionSnap?.knownBridges || []).filter((br) => br && br.state === 'destroyed')
      : [];
    const unownedLandmarks: KnownLandmark[] = (perceptionSnap?.knownLandmarks || []).filter(
      (lm) => lm && lm.owner !== this.team && (sceneRulesOn || !isNewSceneRuleItem('techLandmark', lm))
    );
    const unsealedLeaks: KnownCryoLeak[] = sceneRulesOn
      ? (perceptionSnap?.knownCryoLeaks || []).filter(
          (c) => c && !c.sealed && this._doesCryoLeakAffectRoute(c, home, myBuildings, myUnits, perceptionSnap)
        )
      : [];
    const stealing = this._sendCoreSapper(sappers, myUnits, perceptionSnap, influenceMap, crisisState);
    const capturing =
      this.difficulty === 'easy'
        ? undefined
        : sendWonderSapper(this.sim, this.team, teamState, sappers, myUnits, this._visibleBuildingsBuf, crisisState);
    if (capturing) this._releaseUnitFromNonCriticalRoles(capturing.id);
    const contacts = toArray(perceptionSnap?.knownEnemyBuildings);
    // Do not send the other Sappers to sabotage or capture the same vault.
    const knownEnemyBlds = stealing ? contacts.filter((b) => b.id !== stealing.buildingId) : contacts;
    const enemyProdBuildings = knownEnemyBlds.filter((b) => SABOTAGE_TARGETS.has(b.type));
    const captureCandidates = isAttacker ? knownEnemyBlds.filter((b) => CITADEL_CAPTURE_TARGETS.has(b.type)) : [];

    return {
      myUnits,
      perceptionSnap,
      influenceMap,
      home,
      sappers,
      lowPowerUrgency,
      needsRecon,
      isDefender,
      isAttacker,
      repairTargets,
      brokenBridges,
      unownedLandmarks,
      unsealedLeaks,
      stealing,
      capturing,
      knownEnemyBlds,
      enemyProdBuildings,
      captureCandidates,
    };
  }

  _ensureExploreLandmarks(homeX: number, homeZ: number): ExploreLandmark[] {
    if (this._exploreLandmarks) return this._exploreLandmarks;
    const list: ExploreLandmark[] = [];
    const seen = new Set<string>();
    const pushPoint = (wx: number, wz: number, kind: string): void => {
      const cx = clamp(wx, 12, WORLD_SIZE - 12);
      const cz = clamp(wz, 12, WORLD_SIZE - 12);
      const key = `${Math.round(cx / 8) * 8},${Math.round(cz / 8) * 8}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ x: cx, z: cz, kind });
    };

    const margin = 24;
    const mid = WORLD_SIZE * 0.5;
    pushPoint(mid, mid, 'center');

    const map = this.sim?.map;
    const tileToWorld = map?.tileToWorld;
    const addSpawnLandmark = (sp: { tx: number; tz: number } | null | undefined): void => {
      if (!sp || !map || typeof tileToWorld !== 'function') return;
      const w = tileToWorld.call(map, sp.tx, sp.tz);
      if (dist2D(w.x, w.z, homeX, homeZ) > 36) {
        pushPoint(w.x, w.z, 'spawn');
      }
    };

    if (this.sim?.gameMode === 'monolith_siege' && map && typeof tileToWorld === 'function') {
      const role = getMonolithSiegeContext(this.sim, this.team)?.role;
      const roleList = role === 'attacker' ? map.roleSpawns?.defender : map.roleSpawns?.attacker;
      if (Array.isArray(roleList)) {
        for (let i = 0; i < roleList.length; i++) {
          addSpawnLandmark(roleList[i]);
        }
      }
    }

    if (map && Array.isArray(map.spawns) && typeof tileToWorld === 'function') {
      for (let i = 0; i < map.spawns.length; i++) {
        if (this.sim.gameMode !== 'monolith_siege' && (i === this.team || this._isAlly(i))) continue;
        addSpawnLandmark(map.spawns[i]);
      }
    }

    const sectors = [
      [margin, margin],
      [WORLD_SIZE - margin, margin],
      [margin, WORLD_SIZE - margin],
      [WORLD_SIZE - margin, WORLD_SIZE - margin],
      [mid, margin + 10],
      [mid, WORLD_SIZE - margin - 10],
      [margin + 10, mid],
      [WORLD_SIZE - margin - 10, mid],
    ];
    for (let i = 0; i < sectors.length; i++) {
      const [sx, sz] = sectors[i];
      if (dist2D(sx, sz, homeX, homeZ) > 36) {
        pushPoint(sx, sz, 'sector');
      }
    }

    this._exploreLandmarks = list;
    return list;
  }

  _pickReconTarget(
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number },
    preferRelay = false
  ): ExploreLandmark | null {
    const knownGuards = toArray(perceptionSnap?.knownNeutralGuards);
    const nearKnownGuard = (pt: ExploreLandmark): boolean =>
      knownGuards.some((g) => g && dist2D(pt.x, pt.z, g.x, g.z) < 16);

    const landmarks = this._ensureExploreLandmarks(home.x, home.z);

    const now = this.sim.time || 0;
    const isRecentlyVisited = (x: number, z: number, cooldownSec: number): boolean => {
      const lastVisit = this._visitedSectors.get(this._getSectorVisitKey(x, z)) ?? -Infinity;
      return now - lastVisit <= cooldownSec;
    };

    // Nomadic Protocol: prioritize scouting unvisited global Oasis Bloom / Drop-Pod radar pings
    const nom = perceptionSnap?.nomadicIntel;
    if (nom?.active && Array.isArray(nom.knownOasisPings) && nom.knownOasisPings.length > 0) {
      const unvisitedPings = nom.knownOasisPings
        .filter((p) => {
          if (!p || p.explored) return false;
          if (fog && typeof fog.isWorldExplored === 'function' && fog.isWorldExplored(p.x, p.z)) return false;
          if (isRecentlyVisited(p.x, p.z, 35)) return false;
          return !nearKnownGuard({ x: p.x, z: p.z, kind: 'oasis' });
        })
        .sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z));
      if (unvisitedPings.length > 0) {
        return { x: unvisitedPings[0].x, z: unvisitedPings[0].z, kind: 'oasis' };
      }
    }
    const safeLandmarks = landmarks.filter((pt) => !nearKnownGuard(pt));
    const unexplored = safeLandmarks.filter(
      (pt) =>
        (!fog || typeof fog.isWorldExplored !== 'function' || !fog.isWorldExplored(pt.x, pt.z)) &&
        !isRecentlyVisited(pt.x, pt.z, 45)
    );
    unexplored.sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z));

    // First recon target should push straight toward the map center (where contested relays & scrap gather)
    const firstCenter = !preferRelay ? unexplored.find((pt) => pt.kind === 'center') : undefined;
    if (firstCenter) {
      return firstCenter;
    }

    const inferred = perceptionSnap?.inferredEnemyBases || perceptionSnap?.inferredEnemySpawns || [];
    const inferredTarget = this._findUnexploredInferredPoint(inferred, home, fog, (x, z) =>
      isRecentlyVisited(x, z, 45)
    );
    if (inferredTarget) {
      return { ...inferredTarget, kind: 'inferred' };
    }

    if (unexplored.length > 0) {
      if (preferRelay) {
        const relay = unexplored.find((c) => c.kind === 'relay');
        if (relay) return relay;
      }
      return unexplored[0];
    }

    // Re-scout stalest sector if everything was explored once
    let stalest: ExploreLandmark | null = null;
    let oldestTime = Infinity;
    for (let i = 0; i < safeLandmarks.length; i++) {
      const pt = safeLandmarks[i];
      const t = this._visitedSectors.get(this._getSectorVisitKey(pt.x, pt.z)) ?? -1000;
      if (t < oldestTime) {
        oldestTime = t;
        stalest = pt;
      }
    }
    return stalest;
  }

  _pickDoomsdayReconTarget(
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number }
  ): ExploreLandmark | null {
    const now = this.sim?.time || 0;
    const isRecentlyScanned = (x: number, z: number, cooldownSec = 24): boolean => {
      const key = this._getSectorVisitKey(x, z, 10);
      const last = this._reconSweepHistory.get(key) ?? -Infinity;
      return now - last < cooldownSec;
    };

    // 1. Unexplored enemy spawns / inferred bases first (strictly FoW-gated)
    const inferred = [...(perceptionSnap?.inferredEnemyBases || []), ...(perceptionSnap?.inferredEnemySpawns || [])];
    const spawnTarget = this._findUnexploredInferredPoint(inferred, home, fog, (x, z) => isRecentlyScanned(x, z, 26));
    if (spawnTarget) {
      return { ...spawnTarget, kind: 'doomsday_spawn' };
    }

    // 2. If enemy has unrevealed silos/wonders or we lack silo/power intel, sweep unexplored perimeter around inferred/known enemy bases
    const dd = perceptionSnap?.doomsdayIntel;
    const knownBlds = toArray(perceptionSnap?.knownEnemyBuildings);
    const needTargetIntel =
      Boolean(dd?.enemyHasUnrevealedSuperweapon) ||
      knownBlds.filter((b) => b.type === 'superweapon' || b.type === 'power' || b.type === 'wonder').length === 0;
    if (needTargetIntel) {
      const anchors: Array<{ x: number; z: number }> = [];
      for (let i = 0; i < inferred.length; i++) {
        if (dist2D(inferred[i].x, inferred[i].z, home.x, home.z) >= 32) {
          anchors.push(inferred[i]);
        }
      }
      for (let i = 0; i < knownBlds.length; i++) {
        if (knownBlds[i].isYard || knownBlds[i].type === 'refinery') {
          anchors.push(knownBlds[i]);
          break;
        }
      }
      const offsets: Array<[number, number]> = [
        [20, 0],
        [-20, 0],
        [0, 20],
        [0, -20],
        [16, 16],
        [-16, -16],
        [16, -16],
        [-16, 16],
      ];
      for (let ai = 0; ai < anchors.length; ai++) {
        const anc = anchors[ai];
        for (let oi = 0; oi < offsets.length; oi++) {
          const sx = clamp(anc.x + offsets[oi][0], 14, WORLD_SIZE - 14);
          const sz = clamp(anc.z + offsets[oi][1], 14, WORLD_SIZE - 14);
          if (isRecentlyScanned(sx, sz, 24)) continue;
          if (!fog || typeof fog.isWorldExplored !== 'function' || !fog.isWorldExplored(sx, sz)) {
            return { x: sx, z: sz, kind: 'doomsday_perimeter' };
          }
        }
      }
    }

    // 3. Refresh stale vision on known enemy domes / superweapons / wonders / power to verify live shield & power state
    if (knownBlds.length > 0) {
      let stalest: KnownEnemyBuilding | null = null;
      let oldestSeen = Infinity;
      for (let i = 0; i < knownBlds.length; i++) {
        const b = knownBlds[i];
        if (
          b.type !== 'aegis_dome' &&
          b.type !== 'superweapon' &&
          b.type !== 'wonder' &&
          b.type !== 'power' &&
          b.type !== 'geotap'
        ) {
          continue;
        }
        if (isRecentlyScanned(b.x, b.z, 22)) continue;
        if (fog && typeof fog.isWorldVisible === 'function' && fog.isWorldVisible(b.x, b.z)) continue;
        if (b.lastSeen < oldestSeen) {
          oldestSeen = b.lastSeen;
          stalest = b;
        }
      }
      if (stalest && now - oldestSeen > 10) {
        return { x: stalest.x, z: stalest.z, kind: 'doomsday_refresh' };
      }
    }

    return this._pickReconTarget(fog, perceptionSnap, home, true);
  }

  _handleScouting(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number },
    brainState?: AIBrainState | null
  ): void {
    const nom = perceptionSnap?.nomadicIntel;
    const hasOasisPing = Boolean(nom?.active && nom.knownOasisPings.some((p) => p && !p.explored));
    const urgentBasinRecon = Boolean(nom?.active && brainState?.needsBasinRecon);
    const baseGrace = this._getScoutGraceSec(teamState);
    const effGrace = urgentBasinRecon || hasOasisPing ? 0 : baseGrace;
    if ((this.sim.time || 0) < effGrace) {
      this.scoutTimer = this.scoutInterval;
      return;
    }

    const maxScouts = this.difficulty === 'easy' ? 1 : 2;
    if (this.scoutingUnitIds.size >= maxScouts) return;
    if (!hasOasisPing && !urgentBasinRecon) {
      if (this.scoutTimer < this.scoutInterval && this.scoutingUnitIds.size > 0) return;
      if (this.scoutTimer < this.scoutInterval * 0.5) return;
    } else if (this.scoutTimer < 4.0 && this.scoutingUnitIds.size > 0) {
      return;
    }

    const combatCount = myUnits.filter((u) => isCombatUnit(u)).length;
    const findCandidate = (): AIUnitState | null => {
      const scoutUnit = myUnits.find(
        (u) => u.type === 'scout' && u.state === 'IDLE' && u.hasRelicId == null && !this._isUnitReserved(u.id)
      );
      if (scoutUnit) return scoutUnit;
      const hasLiveScout = myUnits.some((u) => u.type === 'scout' && u.hp > 0);
      if (
        urgentBasinRecon ||
        (hasOasisPing && combatCount >= 2) ||
        (this.difficulty !== 'easy' && (combatCount >= 5 || (!hasLiveScout && combatCount >= 3)))
      ) {
        return (
          myUnits.find(
            (u) =>
              (u.type === 'droid' || u.type === 'skimmer' || u.type === 'gunship') &&
              u.state === 'IDLE' &&
              u.hasRelicId == null &&
              !this._isUnitReserved(u.id)
          ) || null
        );
      }
      return null;
    };

    const candidate = findCandidate();
    if (!candidate) return;

    const preferFlankRecon =
      this.capturesRelays && (perceptionSnap?.knownRelays?.length ?? 0) === 0 && candidate.type !== 'scout';
    const pt = this._pickReconTarget(fog, perceptionSnap, home, preferFlankRecon);
    if (!pt) return;
    if (
      (teamState?.siegeRole || getMonolithSiegeContext(this.sim, this.team)?.role) === 'defender' &&
      dist2D(pt.x, pt.z, home.x, home.z) > 54
    ) {
      return;
    }

    this._dispatchScout(candidate, pt);
  }

  private _dispatchScout(candidate: AIUnitState, pt: { x: number; z: number }): void {
    this.scoutTimer = 0;
    this.scoutingUnitIds.add(candidate.id);
    this.scoutTargets.set(candidate.id, { x: pt.x, z: pt.z, assignedAt: this.sim.time || 0 });
    this.sim.issueMove?.([candidate.id], pt.x, pt.z, { attackMove: false });
  }

  _handleRelayCapture(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    perceptionSnap: Partial<AIPerceptionSnapshot> | null = null
  ): void {
    const knownRelays = perceptionSnap?.knownRelays || [];
    if (!this.capturesRelays || knownRelays.length === 0) return;
    if ((this.sim.time || 0) < this._getScoutGraceSec(teamState)) return;
    if (this.relayRetryCooldown > 0) return;

    const combatUnits = myUnits.filter((u) => isCombatUnit(u));
    if (combatUnits.length < 2) return;

    const now = this.sim.time || 0;
    const isDefender = getMonolithSiegeContext(this.sim, this.team)?.role === 'defender';
    const knownGuards = toArray(perceptionSnap?.knownNeutralGuards);
    let ownedRelays = 0;
    const targets: Array<{ id: number; x: number; z: number; owner: number }> = [];
    for (let i = 0; i < knownRelays.length; i++) {
      const n = knownRelays[i];
      if (!n) continue;
      const nx = n.x ?? (n.tx + 0.5) * TILE_SIZE;
      const nz = n.z ?? (n.tz + 0.5) * TILE_SIZE;
      if (isDefender && dist2D(nx, nz, home.x, home.z) > 45) continue;
      const owner = n.owner ?? -1;
      const nid = typeof n.id === 'number' ? n.id : i + 1;
      if (owner === this.team) {
        ownedRelays++;
      } else if (owner < 0 || (!this._isAlly(owner) && combatUnits.length >= 6 && this._isEnemy(owner))) {
        if ((this.relayAvoidUntil.get(nid) || 0) > now) continue;
        const guardedByVault = knownGuards.some((g) => g && dist2D(nx, nz, g.x, g.z) < 18);
        if (guardedByVault && combatUnits.length < 8) continue;
        targets.push({ id: nid, x: nx, z: nz, owner });
      }
    }
    if (ownedRelays >= this.maxRelays || targets.length === 0) return;

    const recentlyExposed = (node: (typeof targets)[number]) => {
      const gap = openingAt(perceptionSnap, node.owner, node);
      return !!gap && gap.remaining < 3 && dist2D(node.x, node.z, home.x, home.z) < 85;
    };
    targets.sort((a, b) => {
      const chance = Number(recentlyExposed(b)) - Number(recentlyExposed(a));
      if (chance) return chance;
      const aNeutral = a.owner < 0 ? 0 : 1;
      const bNeutral = b.owner < 0 ? 0 : 1;
      if (aNeutral !== bNeutral) return aNeutral - bNeutral;
      const aThreat = influenceMap?.sample?.('threat', a.x, a.z) || 0;
      const bThreat = influenceMap?.sample?.('threat', b.x, b.z) || 0;
      return dist2D(a.x, a.z, home.x, home.z) + aThreat * 8 - (dist2D(b.x, b.z, home.x, home.z) + bThreat * 8);
    });

    const node = targets[0];
    const desiredPair = this.difficulty === 'easy' && combatUnits.length < 4 ? 1 : 2;

    const assigned = this._reconcileCaptureSquad(this.relayCaptureAssignments, node, myUnits, desiredPair, () =>
      combatUnits
        .filter((u) => u.state === 'IDLE' && !u.flying && u.hasRelicId == null && !this._isUnitReserved(u.id))
        .sort((a, b) => {
          const prefA = a.type === 'scout' ? -25 : a.type === 'droid' || a.type === 'tank' ? -10 : 0;
          const prefB = b.type === 'scout' ? -25 : b.type === 'droid' || b.type === 'tank' ? -10 : 0;
          return prefA + dist2D(a.x, a.z, node.x, node.z) - (prefB + dist2D(b.x, b.z, node.x, node.z));
        })
    );
    if (assigned.length === 0) return;

    // Contest visible threats near the relay using direct issueAttack (no 1-2 unit attackMove trickles)
    this._dispatchCaptureSquad(assigned, node, visibleUnits, 5.2);
  }

  _handleSacredSites(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    brainState: AIBrainState | null | undefined,
    home: { x: number; z: number },
    assembling = false
  ): void {
    const assigned = this.sacredCaptureAssignments;
    const sites = perceptionSnap?.knownSacredSites ?? [];
    const crisis = brainState?.crisisState ?? this._activeCrisisState;
    const contest = brainState?.contestKind ?? crisis?.kind;
    const clock = this.sim.worldMechanics?.sacredVictory;
    const urgent = (clock?.active && this._isEnemy(clock.team)) || (brainState?.allInPush && contest === 'sacred');
    const now = this.sim.time ?? 0;
    const grace = now < this._getScoutGraceSec(teamState);
    if (
      !sites.length ||
      this.sim.mutators?.sacredVictory === false ||
      this.sim.gameMode === 'siege_protocol' ||
      this.sim.gameMode === 'monolith_siege' ||
      this.sim.gameMode === 'tactical_gauntlet' ||
      brainState?.mcvEmergency ||
      ((brainState?.allInPush || Number.isFinite(crisis?.timeLeft)) && contest !== 'sacred') ||
      (!clock?.active && !urgent && grace && !assigned.size)
    ) {
      assigned.clear();
      return;
    }

    const committed = new Set(assigned.values());
    const accessible = sites.filter((s) => committed.has(s.id) || (this._sacredRetryAt.get(s.id) ?? 0) <= now);
    const held = urgent ? [] : accessible.filter((s) => this._isAlly(s.owner));
    const leader = sacredLeader(this.sim, sites, (owner) => this._isEnemy(owner));
    const holdingClock = clock?.active && this._isAlly(clock.team);
    const threatened = held.find(
      (s) =>
        this._isEnemy(s.captureTeam) ||
        visibleUnits.some((e) => !e.flying && e.weapon && !e.isDecoy && distSq2D(e.x, e.z, s.x, s.z) <= 14 * 14)
    );
    const important = urgent || holdingClock || !!threatened || leader >= 0 || held.length >= 2;
    const targets = accessible.filter((s) => {
      if (urgent) return true;
      if (this._isAlly(s.owner) || holdingClock || grace) return false;
      if (s.owner >= 0 && (!this._isEnemy(s.owner) || now < this._getAttackGraceSec(teamState))) return false;
      return leader < 0 || isAllyTeamFor(this.sim, leader, s.owner);
    });
    const finalSite =
      !clock?.active &&
      held.length >= 2 &&
      held.length + 1 === sites.length &&
      targets.length === 1 &&
      (this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair')
        ? targets[0]
        : null;
    const target = threatened ?? chooseSacredSite(targets, perceptionSnap, home, committed);
    if (!target && !held.length) {
      assigned.clear();
      return;
    }
    const pool = myUnits.filter(
      (u) =>
        isCombatUnit(u) &&
        !u.flying &&
        !u.isAir &&
        !u.anchored &&
        !u.anchorTarget &&
        u.hasRelicId == null &&
        !this._isUnitReserved(u.id, { allowSacred: true }) &&
        (assigned.has(u.id) ||
          this._availableForCombatOrder(u) ||
          ((urgent || holdingClock) && (u.state === 'MOVING' || u.state === 'ATTACK_MOVE')))
    );
    let reserve = this.garrisonReserve;
    if (urgent || holdingClock) reserve = (clock?.timeLeft ?? 0) > 60 && pool.length > 3 ? 1 : 0;
    else if (finalSite && !perceptionSnap?.underAttack) reserve = Math.min(2, reserve);
    else if (important) reserve = Math.min(reserve, Math.ceil(pool.length / 3));
    const committedCount = pool.reduce((n, u) => n + Number(assigned.has(u.id)), 0);
    let budget = Math.max(committedCount, pool.length - reserve);
    const retained = new Set<number>();
    const post = (site: KnownSacredSite, count: number) => {
      if (!budget) return;
      const cost = (u: AIUnitState) =>
        dist2D(u.x, u.z, site.x, site.z) + (u.type === 'siege' ? 30 : 0) - (assigned.get(u.id) === site.id ? 400 : 0);
      pool.sort((a, b) => cost(a) - cost(b) || a.id - b.id);
      const squad = pool.splice(0, Math.min(budget, count));
      budget -= squad.length;
      for (const u of squad) {
        if (holdingClock) this.lastWaveIds.delete(u.id);
        this.coverUnitIds.delete(u.id);
        this.ambushUnitIds.delete(u.id);
        retained.add(u.id);
        assigned.set(u.id, site.id);
      }
      occupySacredSite(this.sim, site, squad, visibleUnits);
    };

    // Guard quiet sites without spending the last reinforcements before
    // reaching a threatened ring. Share a small force across all three.
    const quiet = held.filter((s) => s !== threatened && (s.owner === this.team || holdingClock));
    const guards =
      (holdingClock && !threatened && budget >= quiet.length * 2) || (finalSite && budget >= quiet.length * 2 + 6)
        ? 2
        : 1;
    for (const site of quiet) {
      if (budget <= (threatened ? 1 : 0)) break;
      post(site, guards);
    }
    if (target && (important || !perceptionSnap?.underAttack || committed.has(target.id))) {
      const contested =
        target.owner >= 0 ||
        this._isEnemy(target.captureTeam) ||
        (influenceMap?.sample?.('threat', target.x, target.z) ?? 0) > 2;
      // A routine fight over a single spire should leave a column ready
      // for the enemy base. A two-spire lead overrides that reservation.
      if (contested && !important && assembling && !committed.has(target.id)) {
        budget = Math.min(budget, Math.max(0, pool.length - minimumColumnSize(this.difficulty)));
      }
      let size = assembling ? 1 : 2;
      if (urgent) size = 12;
      else if (finalSite && !threatened) size = 12;
      else if (contested || important) {
        if (this.difficulty === 'easy') size = 2;
        else size = important && this.difficulty !== 'normal' ? 6 : 4;
      }
      // A core or Wonder warning still needs troops for its own response.
      if (!threatened && (contest === 'relic' || contest === 'wonder')) size = Math.min(3, size);
      if (urgent || threatened || !contested || committed.has(target.id) || budget >= Math.min(3, size)) {
        post(target, size);
      }
      // A single raider on an owned ring shouldn't recall the entire
      // contingent already crossing the map to close out a three-site hold.
      if (finalSite && threatened && (committed.has(finalSite.id) || budget >= 4)) {
        post(finalSite, contest === 'relic' || contest === 'wonder' ? 3 : 10);
      }
    }
    for (const id of assigned.keys()) if (!retained.has(id)) assigned.delete(id);
  }

  _handleMaglevObjectives(ctx: ObjectiveContext): void {
    const { teamState, myUnits, visibleUnits, perceptionSnap, influenceMap, home } = ctx;
    if (perceptionSnap?.underAttack) return;
    const isDefender = getMonolithSiegeContext(this.sim, this.team)?.role === 'defender';

    // 1. Collect FoW-known Maglev cargo alloy drops
    const cargoDrops = perceptionSnap?.knownCargoDrops || [];
    if (cargoDrops.length > 0) {
      const idleUnits = myUnits.filter(
        (u) => u.state === 'IDLE' && isCombatUnit(u) && u.hasRelicId == null && !this._isUnitReserved(u.id)
      );
      if (idleUnits.length > 0) {
        const drop = cargoDrops[0];
        if (!isDefender || dist2D(drop.x, drop.z, home.x, home.z) <= 45) {
          idleUnits.sort((a, b) => dist2D(a.x, a.z, drop.x, drop.z) - dist2D(b.x, b.z, drop.x, drop.z));
          const picker = idleUnits[0];
          if (dist2D(picker.x, picker.z, drop.x, drop.z) < 65) {
            this.sim.issueMove?.([picker.id], drop.x, drop.z, { attackMove: false });
          }
        }
      }
    }

    // 2. Capture FoW-known unowned/enemy Maglev Waystations
    const waystations = perceptionSnap?.knownWaystations || [];
    if (waystations.length === 0) return;
    if ((this.sim.time || 0) < this._getScoutGraceSec(teamState)) return;

    const candidates = waystations.filter((ws) => {
      if (!ws || this._isAlly(ws.owner)) return false;
      if (isDefender && dist2D(ws.x, ws.z, home.x, home.z) > 45) return false;
      const threat = influenceMap?.sample?.('threat', ws.x, ws.z) || 0;
      return threat < 6.5;
    });
    if (candidates.length === 0) return;

    candidates.sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z));
    const target = candidates[0];

    const combatGround = myUnits.filter((u) => isCombatUnit(u) && !u.flying && u.hasRelicId == null);
    if (combatGround.length <= this.garrisonReserve || combatGround.length < 2) return;

    const desiredCount = Math.min(2, Math.max(1, combatGround.length - this.garrisonReserve));
    const assigned = this._reconcileCaptureSquad(this.waystationCaptureAssignments, target, combatGround, desiredCount);
    if (assigned.length === 0) return;

    this._dispatchCaptureSquad(assigned, target, visibleUnits, 4.2);
  }

  _handleLandmarkCapture(ctx: ObjectiveContext): void {
    const { teamState, myUnits, visibleUnits, perceptionSnap, influenceMap, home } = ctx;
    const knownLandmarks = perceptionSnap?.knownLandmarks || [];
    if (knownLandmarks.length === 0) return;

    const { sceneRulesOn, lowPowerUrgency, needsRecon } = this._getLandmarkUrgency(teamState, perceptionSnap);

    const isDefender = getMonolithSiegeContext(this.sim, this.team)?.role === 'defender';
    const candidates = knownLandmarks.filter((lm) => {
      if (!lm || lm.owner === this.team) return false;
      if (lm.owner >= 0 && !this._isEnemy(lm.owner)) return false;
      if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) return false;
      const dHome = dist2D(lm.x, lm.z, home.x, home.z);
      if (dHome > WORLD_SIZE * 0.7) return false;
      const urgentPower = lowPowerUrgency && (lm.type === 'substation' || lm.type === 'geo_reactor');
      if (isDefender && dHome > (urgentPower ? 52 : 45)) return false;
      if (!urgentPower && (this.sim.time || 0) < this._getScoutGraceSec(teamState) && dHome > 48) return false;
      const threat = influenceMap?.sample?.('threat', lm.x, lm.z) || 0;
      if (threat >= 6.5) return false;
      return true;
    });
    if (candidates.length === 0) return;

    const priority = (site: KnownLandmark) => {
      const gap = openingAt(perceptionSnap, site.owner, site);
      const nearby = dist2D(home.x, home.z, site.x, site.z) <= 85;
      return (
        this._scoreLandmarkForAI(site, home.x, home.z, lowPowerUrgency, needsRecon) -
        (gap && nearby && gap.remaining < 3 ? 24 : 0)
      );
    };
    candidates.sort((a, b) => priority(a) - priority(b));

    const target = candidates[0];
    const targetDist = dist2D(target.x, target.z, home.x, home.z);
    const urgentPower = lowPowerUrgency && (target.type === 'substation' || target.type === 'geo_reactor');
    if (perceptionSnap?.underAttack && !urgentPower) return;

    const sappers = myUnits.filter(
      (u) => (u.isEngineer || u.type === 'engineer') && u.hasRelicId == null && !this.retreatingUnitIds.has(u.id)
    );
    const sapperCovering = sappers.some((s) => {
      const mg = s.moveGoal as { x?: number; z?: number } | null | undefined;
      return (
        dist2D(s.x, s.z, target.x, target.z) <= 18 ||
        (mg && typeof mg.x === 'number' && typeof mg.z === 'number' && dist2D(mg.x, mg.z, target.x, target.z) <= 6)
      );
    });
    if (sapperCovering && !urgentPower) return;

    const combatGround = myUnits.filter((u) => isCombatUnit(u) && !u.flying && u.hasRelicId == null);
    if (combatGround.length === 0) return;
    if (!urgentPower && targetDist > 48 && combatGround.length <= this.garrisonReserve) return;

    const desiredCount = urgentPower || combatGround.length < 3 ? 1 : 2;
    const assigned = this._reconcileCaptureSquad(
      this.landmarkCaptureAssignments,
      target,
      combatGround,
      desiredCount,
      () =>
        combatGround
          .filter((u) => u.state === 'IDLE' && !this._isUnitReserved(u.id))
          .sort((a, b) => {
            const prefA = a.type === 'scout' ? -20 : a.type === 'droid' || a.type === 'rocket' ? -12 : 0;
            const prefB = b.type === 'scout' ? -20 : b.type === 'droid' || b.type === 'rocket' ? -12 : 0;
            return prefA + dist2D(a.x, a.z, target.x, target.z) - (prefB + dist2D(b.x, b.z, target.x, target.z));
          })
    );
    if (assigned.length === 0) return;

    this._dispatchCaptureSquad(assigned, target, visibleUnits, 4.2);
  }

  _handleGarrisons(
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    brainState?: AIBrainState | null,
    crisisStage: 'none' | 'alert' | 'mobilize' | 'desperation' = 'none'
  ): void {
    const knownGarrisons = perceptionSnap?.knownGarrisons || [];
    if (knownGarrisons.length === 0) return;

    // Crisis recall already ejected non-essential garrisons before defense.
    if (crisisStage === 'mobilize' || crisisStage === 'desperation') return;
    const { unsafeGarrisonIds, eligibleInfantry } = handleGarrisonEjectAndFilter(
      this.sim,
      this.team,
      myUnits,
      perceptionSnap,
      crisisStage
    );
    for (const [id, strongpoint] of this.garrisonAssignments) {
      if (unsafeGarrisonIds.has(strongpoint)) this.garrisonAssignments.delete(id);
    }

    const isDefender =
      (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role === 'defender';
    const sceneRulesOn = this.sim.mutators?.sceneRules !== false;
    const totalCombat = myUnits.filter((u) => isCombatUnit(u)).length;
    const totalGarrisonedOwned = knownGarrisons.reduce(
      (sum, g) => sum + (g && !g.destroyed && g.owner === this.team ? g.occupantCount : 0),
      0
    );
    const openerBonus = brainState?.opener === 'fortress' ? 2 : 0;
    const maxTotalGarrisoned = isDefender ? 12 : (totalCombat >= 24 ? 7 : totalCombat >= 10 ? 5 : 3) + openerBonus;

    // Flush nearby enemy-occupied garrisons with Purge Troopers / Flamers (bonusVsGarrison specialists)
    if (!isDefender) {
      const enemyGarrisons = knownGarrisons.filter(
        (g) => g && !g.destroyed && g.owner >= 0 && this._isEnemy(g.owner) && g.occupantCount > 0
      );
      if (enemyGarrisons.length > 0) {
        const breachers = myUnits.filter(
          (u) =>
            (u.type === 'purge' || u.type === 'flamer') &&
            (u.state === 'IDLE' || u.state === 'ATTACK_MOVE') &&
            u.hasRelicId == null &&
            !this.retreatingUnitIds.has(u.id) &&
            !this._isUnitReserved(u.id)
        );
        for (let bi = 0; bi < breachers.length; bi++) {
          const u = breachers[bi];
          let nearestG = enemyGarrisons[0];
          let bestD = Infinity;
          for (let gi = 0; gi < enemyGarrisons.length; gi++) {
            const d = dist2D(u.x, u.z, enemyGarrisons[gi].x, enemyGarrisons[gi].z);
            if (d < bestD) {
              bestD = d;
              nearestG = enemyGarrisons[gi];
            }
          }
          if (bestD <= 24.0 && u.attackTargetId !== `garrison:${nearestG.id}`) {
            this.sim.issueAttack?.([u.id], `garrison:${nearestG.id}`);
          }
        }
      }
    }

    const openGarrisons = knownGarrisons.filter((g) => {
      if (!g || g.destroyed || unsafeGarrisonIds.has(g.id)) return false;
      if (!sceneRulesOn && isNewSceneRuleItem('garrison', g)) return false;
      if (g.owner >= 0 && this._isEnemy(g.owner)) return false;
      if (!isDefender && g.type !== 'fortified_ruin' && totalCombat < 8) return false;
      if (isDefender && totalCombat < 2) return false;
      const dHome = dist2D(g.x, g.z, home.x, home.z);
      if (dHome > (isDefender ? 44 : perceptionSnap?.underAttack ? 45 : WORLD_SIZE * 0.7)) return false;
      const pendingCount = Array.from(this.garrisonAssignments.values()).filter((id) => id === g.id).length;
      if (g.occupantCount + pendingCount >= g.maxOccupants) return false;
      if ((influenceMap?.sample?.('threat', g.x, g.z) || 0) >= 7.0) return false;
      return true;
    });
    if (openGarrisons.length === 0) return;

    const idleInfantry = eligibleInfantry.filter(
      (u) => u.state === 'IDLE' && !this.lastWaveIds.has(u.id) && !this._isUnitReserved(u.id)
    );
    if (idleInfantry.length === 0) return;

    // Prefer fortified_ruin and closer forward garrisons
    openGarrisons.sort((a, b) => {
      const aRuin = a.type === 'fortified_ruin' ? -15 : 0;
      const bRuin = b.type === 'fortified_ruin' ? -15 : 0;
      return aRuin + dist2D(a.x, a.z, home.x, home.z) - (bRuin + dist2D(b.x, b.z, home.x, home.z));
    });

    let sentTotal = 0;
    const sentUnitIds = new Set<number>();
    const mobileKeep = isDefender ? Math.min(2, totalCombat) : this.garrisonReserve;
    const surplusBudget = Math.max(0, totalCombat - mobileKeep);
    for (let gi = 0; gi < openGarrisons.length; gi++) {
      const g = openGarrisons[gi];
      const pendingCount = Array.from(this.garrisonAssignments.values()).filter((id) => id === g.id).length;
      const slotsLeft = Math.max(0, g.maxOccupants - g.occupantCount - pendingCount);
      if (slotsLeft <= 0) continue;

      const remaining = idleInfantry
        .filter((u) => !sentUnitIds.has(u.id))
        .sort((a, b) => dist2D(a.x, a.z, g.x, g.z) - dist2D(b.x, b.z, g.x, g.z));
      if (remaining.length === 0) break;

      // Allow immediate entry for infantry already right beside the ruin/bunker; otherwise draw strictly from surplus reserve
      const adjacentInfantry = remaining.filter((u) => dist2D(u.x, u.z, g.x, g.z) <= 8.0);
      let toSend: AIUnitState[] = [];
      if (adjacentInfantry.length > 0) {
        toSend = adjacentInfantry.slice(0, slotsLeft);
      } else if (
        surplusBudget > sentTotal &&
        totalGarrisonedOwned + this.garrisonAssignments.size < maxTotalGarrisoned
      ) {
        const allowCount = Math.min(slotsLeft, surplusBudget - sentTotal, 2);
        toSend = remaining.slice(0, allowCount);
      }

      for (let k = 0; k < toSend.length; k++) {
        const u = toSend[k];
        if (this.sim.executeNetCommand?.(this.team, 'garrison', { unitIds: [u.id], strongpointId: g.id })) {
          this.garrisonAssignments.set(u.id, g.id);
          sentUnitIds.add(u.id);
          sentTotal++;
        }
      }
    }
  }

  _handleTacticalChokes(
    myUnits: AIUnitState[],
    visibleUnits: VisibleEnemyLike[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number }
  ): void {
    const knownChokes: KnownChoke[] = perceptionSnap?.knownChokes || [];
    const knownBridges: KnownBridge[] = perceptionSnap?.knownBridges || [];
    if (knownChokes.length === 0 && knownBridges.length === 0) return;

    const sceneRulesOn = this.sim.mutators?.sceneRules !== false;
    const bridgesOn = this.sim.mutators?.bridges !== false;
    const now = this.sim.time || 0;
    const isDefender = getMonolithSiegeContext(this.sim, this.team)?.role === 'defender';
    const maxChokeRange = isDefender ? 48 : WORLD_SIZE * 0.65;
    const maxSpanRange = isDefender ? 48 : WORLD_SIZE * 0.55;

    // 1. Clear collapsed chokes / collapsed tunnel portals blocking routes we use
    const collapsedChokes = knownChokes.filter(
      (c) =>
        c &&
        c.state === 'collapsed' &&
        (sceneRulesOn || !isNewSceneRuleItem('choke', c)) &&
        dist2D(c.x, c.z, home.x, home.z) <= maxChokeRange &&
        (influenceMap?.sample?.('threat', c.x, c.z) || 0) < 7.5
    );
    if (collapsedChokes.length > 0 && !perceptionSnap?.underAttack) {
      collapsedChokes.sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z));
      const targetChoke = collapsedChokes[0];
      const clearers = myUnits
        .filter(
          (u) =>
            isCombatUnit(u) && !u.flying && u.state === 'IDLE' && u.hasRelicId == null && !this._isUnitReserved(u.id)
        )
        .sort((a, b) => dist2D(a.x, a.z, targetChoke.x, targetChoke.z) - dist2D(b.x, b.z, targetChoke.x, targetChoke.z))
        .slice(0, 3);
      if (clearers.length > 0) {
        for (let i = 0; i < clearers.length; i++) {
          this.chokeAssignments.set(clearers[i].id, {
            kind: 'choke',
            id: targetChoke.id,
            action: 'clear',
            assignedAt: now,
          });
        }
        this.sim.issueAttack?.(
          clearers.map((u) => u.id),
          `choke:${targetChoke.id}`
        );
        return;
      }
    }

    // 2. Defensively collapse intact tunnel portals or destroy crossings when enemies cross them and no allies are on span
    if (this.difficulty === 'easy' || visibleUnits.length === 0) return;

    const tacticalTargets: Array<{ kind: 'bridge' | 'choke'; id: number | string; x: number; z: number }> = [];
    if (bridgesOn) {
      for (let i = 0; i < knownBridges.length; i++) {
        const br = knownBridges[i];
        if (!br || br.state === 'destroyed') continue;
        const dHome = dist2D(br.x, br.z, home.x, home.z);
        if (dHome >= 16 && dHome <= maxSpanRange) {
          tacticalTargets.push({ kind: 'bridge', id: br.id, x: br.x, z: br.z });
        }
      }
    }
    for (let i = 0; i < knownChokes.length; i++) {
      const ch = knownChokes[i];
      if (!ch || ch.state !== 'intact') continue;
      if (!sceneRulesOn && isNewSceneRuleItem('choke', ch)) continue;
      const dHome = dist2D(ch.x, ch.z, home.x, home.z);
      if (dHome >= 16 && dHome <= maxSpanRange) {
        tacticalTargets.push({ kind: 'choke', id: ch.id, x: ch.x, z: ch.z });
      }
    }

    for (let ti = 0; ti < tacticalTargets.length; ti++) {
      const tgt = tacticalTargets[ti];
      const enemiesNear = visibleUnits.filter((e) => !e.flying && dist2D(e.x, e.z, tgt.x, tgt.z) <= 8.5);
      if (enemiesNear.length < 2) continue;
      const friendliesOnSpan = myUnits.some((u) => !u.flying && dist2D(u.x, u.z, tgt.x, tgt.z) <= 6.0);
      if (friendliesOnSpan) continue;

      const attackers = myUnits
        .filter(
          (u) =>
            isCombatUnit(u) &&
            !u.flying &&
            u.hasRelicId == null &&
            (u.state === 'IDLE' || this.activeDefendingIds.has(u.id)) &&
            !this._isUnitReserved(u.id, { allowDefending: true }) &&
            dist2D(u.x, u.z, tgt.x, tgt.z) <= 28
        )
        .slice(0, 4);
      if (attackers.length >= 2) {
        for (let i = 0; i < attackers.length; i++) {
          this.chokeAssignments.set(attackers[i].id, {
            kind: tgt.kind,
            id: tgt.id,
            action: 'destroy',
            assignedAt: now,
          });
        }
        this.sim.issueAttack?.(
          attackers.map((u) => u.id),
          `${tgt.kind}:${tgt.id}`
        );
        return;
      }
    }
  }

  private _releaseCoreRun(
    id: number,
    unit: AIUnitState | undefined,
    order: Extract<RelicAssignment, { role: 'collector' }>
  ): void {
    // Stop our stale move when someone else took the core. A replacement
    // order or a queued command belongs to another decision and must survive.
    if (
      unit &&
      unit.hasRelicId == null &&
      unit.state === 'MOVING' &&
      order.goal &&
      order.goal === unit.moveGoal &&
      !unit.waypoints?.length
    ) {
      this.sim.executeNetCommand?.(this.team, 'stop', { unitIds: [id] });
    }
    this.relicAssignments.delete(id);
  }

  private _handleRelicPickup(
    myUnits: AIUnitState[],
    myBuildings: AIBuildingState[],
    snap: Partial<AIPerceptionSnapshot> | null,
    home: { x: number; z: number },
    crisis: boolean
  ): void {
    if (!snap?.exposedRelics?.length && !snap?.visibleRelics?.length) return;
    const defender = (snap.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role === 'defender';
    // Nearby drops can always be recovered, including during another run.
    const claimed = new Set<number>();
    for (const [id, role] of this.relicAssignments) {
      if (role.role !== 'collector') continue;
      const runner = this._liveUnitsMap.get(id);
      const goal = runner?.moveGoal;
      if (crisis && runner && goal && distSq2D(goal.x, goal.z, runner.x, runner.z) > 26 * 26) {
        this._releaseCoreRun(id, runner, role);
      } else {
        claimed.add(role.relicId);
      }
    }
    const loose = [...(snap.exposedRelics ?? []), ...(snap.visibleRelics ?? []).filter((r) => !r.exposed)].filter(
      (r) =>
        r.carrierId == null &&
        r.socketBuildingId == null &&
        r.cooldown <= 1 &&
        !claimed.has(r.id) &&
        (!defender || distSq2D(home.x, home.z, r.x, r.z) <= 45 * 45)
    );
    if (loose.length === 0) return;
    const now = this.sim.time ?? 0;
    const grace = now < this._getScoutGraceSec(this.sim.teams?.[this.team]);
    const finish =
      !crisis &&
      !grace &&
      !defender &&
      this.difficulty !== 'easy' &&
      canCompleteSet(this.sim, this.team, snap) &&
      myUnits.filter(isCombatUnit).length >= 6;
    const localOnly = crisis || grace || claimed.size >= (finish ? 2 : 1) || (!!snap.underAttack && !finish);
    const task = chooseCoreRun(
      loose,
      myUnits,
      (u, nearby, core) => {
        if (!this._coreRuns.canTry(u, core, now)) return false;
        const divert = finish && !u._engagedTargetId && !this.lastWaveIds.has(u.id) && u.state === 'MOVING';
        return (
          (nearby || divert || this._availableForCombatOrder(u) || this.scoutingUnitIds.has(u.id)) &&
          this._canSwitchToCoreDuty(u, nearby || divert)
        );
      },
      localOnly
    );
    if (!task) return;
    const { collector, relic } = task;
    // A sapper already at a broken crossing can open it instantly. Do
    // this before planning the core route, without sending it on a detour.
    if (collector.type === 'engineer' && this.sim.mutators?.bridges !== false) {
      const bridge = snap.knownBridges?.find(
        (b) =>
          b.state === 'destroyed' && distSq2D(collector.x, collector.z, b.kioskX ?? b.x, b.kioskZ ?? b.z) <= 4.5 ** 2
      );
      if (bridge)
        this.sim.executeNetCommand?.(this.team, 'hackBridge', { unitIds: [collector.id], bridgeId: bridge.id });
    }
    if (!this.sim.executeNetCommand?.(this.team, 'pickupRelic', { unitIds: [collector.id], relicId: relic.id })) return;
    this._releaseUnitFromNonCriticalRoles(collector.id);
    this.lastWaveIds.delete(collector.id);
    if (collector.hasRelicId != null) {
      this._returnCore(collector, myBuildings);
    } else {
      this.relicAssignments.set(collector.id, {
        role: 'collector',
        relicId: relic.id,
        assignedAt: now,
        goal: collector.moveGoal,
      });
    }
  }

  _handleCachesAndVaults(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    _fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home?: { x: number; z: number }
  ): void {
    if (this.vaultCooldown > 0 || perceptionSnap?.underAttack) return;
    const isDefender =
      (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role === 'defender';
    const rawCaches = perceptionSnap?.knownCaches || [];
    const caches =
      isDefender && home ? rawCaches.filter((c) => c && dist2D(c.x, c.z, home.x, home.z) <= 36) : rawCaches;
    const vaults = isDefender ? [] : perceptionSnap?.knownVaults || [];
    if (caches.length === 0 && vaults.length === 0) return;

    const guards = toArray(perceptionSnap?.knownNeutralGuards);
    const idleCombat = myUnits.filter(
      (u) => u.state === 'IDLE' && isCombatUnit(u) && u.hasRelicId == null && !this._isUnitReserved(u.id)
    );
    if (idleCombat.length === 0) return;

    // 1. Check Guarded Corporate Vaults first (requires >= 3 combat units to clear guards and crack)
    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v || v.cracked) continue;

      const nearbyGuards = guards.filter((g) => g && g.hp > 0 && dist2D(g.x, g.z, v.x, v.z) < 18);
      if (nearbyGuards.length > 0 || v.guardCount > 0) {
        const armoredOrHeavy = idleCombat.filter((u) => u.type !== 'droid' && u.type !== 'scout').length;
        const needed = nearbyGuards.length >= 2 ? (armoredOrHeavy >= 2 ? 4 : 6) : 3;
        if (idleCombat.length < needed) continue;
        idleCombat.sort((a, b) => dist2D(a.x, a.z, v.x, v.z) - dist2D(b.x, b.z, v.x, v.z));
        const raiders = idleCombat.slice(0, Math.min(needed, idleCombat.length));
        const now = this.sim.time || 0;
        for (let ri = 0; ri < raiders.length; ri++) {
          this.vaultRaidAssignments.set(raiders[ri].id, { vaultId: v.id, x: v.x, z: v.z, assignedAt: now });
        }
        this.vaultCooldown = 16;
        if (nearbyGuards.length > 0) {
          this.sim.issueAttack?.(
            raiders.map((r) => r.id),
            `neutral:${nearbyGuards[0].id}`
          );
        } else {
          this.sim.issueMove?.(
            raiders.map((r) => r.id),
            v.x,
            v.z,
            { attackMove: true }
          );
        }
        return;
      }

      // Vault guards cleared — crack vault cleanly
      idleCombat.sort((a, b) => dist2D(a.x, a.z, v.x, v.z) - dist2D(b.x, b.z, v.x, v.z));
      const cracker = idleCombat[0];
      if (dist2D(cracker.x, cracker.z, v.x, v.z) < 75) {
        this.vaultRaidAssignments.set(cracker.id, { vaultId: v.id, x: v.x, z: v.z, assignedAt: this.sim.time || 0 });
        this.vaultCooldown = 12;
        this.sim.issueMove?.([cracker.id], v.x, v.z, { attackMove: false });
        return;
      }
    }

    // 2. Check Supply Caches (guarded or free drop pods)
    const openingLimit = openingCombatLimit(this.difficulty, this.sim.time ?? 0);
    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c || c.collected || c.armed) continue;
      // The exact reward rolls on pickup. Leave room for the largest possible
      // squad before sending a raider, including units already in production.
      if (c.kind === 'droid_squad' && Number.isFinite(openingLimit)) {
        let projected = CACHE_TYPES.droid_squad.countMax;
        for (const u of myUnits) if (u.hp > 0 && countsTowardCombatLimit(u.type)) projected++;
        for (const queue of [teamState.queues?.droid, teamState.queues?.vehicle]) {
          for (const order of queue ?? []) if (countsTowardCombatLimit(order.type)) projected++;
        }
        if (projected > openingLimit) continue;
      }

      const nearbyGuards = guards.filter((g) => g && g.hp > 0 && dist2D(g.x, g.z, c.x, c.z) < 18);
      if (nearbyGuards.length > 0) {
        if (idleCombat.length < 3) continue;
        idleCombat.sort((a, b) => dist2D(a.x, a.z, c.x, c.z) - dist2D(b.x, b.z, c.x, c.z));
        const raiders = idleCombat.slice(0, Math.min(4, idleCombat.length));
        const now = this.sim.time || 0;
        for (let ri = 0; ri < raiders.length; ri++) {
          this.vaultRaidAssignments.set(raiders[ri].id, { cacheId: c.id, x: c.x, z: c.z, assignedAt: now });
        }
        this.vaultCooldown = 16;
        this.sim.issueAttack?.(
          raiders.map((r) => r.id),
          `neutral:${nearbyGuards[0].id}`
        );
        return;
      }

      // Free unguarded cache
      idleCombat.sort((a, b) => dist2D(a.x, a.z, c.x, c.z) - dist2D(b.x, b.z, c.x, c.z));
      const picker = idleCombat[0];
      if (dist2D(picker.x, picker.z, c.x, c.z) < 65) {
        this.vaultRaidAssignments.set(picker.id, { cacheId: c.id, x: c.x, z: c.z, assignedAt: this.sim.time || 0 });
        this.vaultCooldown = 12;
        this.sim.issueMove?.([picker.id], c.x, c.z, { attackMove: false });
        return;
      }
    }
  }

  _handleLeviathanEscorts(myUnits: AIUnitState[], support: AIUnitState[] = myUnits): void {
    const leviathans = support.filter((u) => u.type === 'leviathan' || u.isLeviathan);
    if (leviathans.length === 0) return;

    const frontlineTypes = new Set(['tank', 'flamer', 'empwalker', 'purge', 'droid']);
    for (let i = 0; i < leviathans.length; i++) {
      const lev = leviathans[i];
      const currentEscorts: AIUnitState[] = [];
      for (const [uid, lid] of this.leviathanEscortIds.entries()) {
        if (lid === lev.id) {
          const u = myUnits.find((item) => item.id === uid);
          if (u && !this.retreatingUnitIds.has(u.id)) currentEscorts.push(u);
        }
      }

      if (currentEscorts.length < 4) {
        const candidates = myUnits
          .filter(
            (u) =>
              u.id !== lev.id &&
              frontlineTypes.has(u.type) &&
              u.state === 'IDLE' &&
              u.hasRelicId == null &&
              !this._isUnitReserved(u.id)
          )
          .sort((a, b) => dist2D(a.x, a.z, lev.x, lev.z) - dist2D(b.x, b.z, lev.x, lev.z));

        for (let ci = 0; ci < candidates.length && currentEscorts.length < 4; ci++) {
          this.leviathanEscortIds.set(candidates[ci].id, lev.id);
          currentEscorts.push(candidates[ci]);
        }
      }

      // Close guards stay within nine world units so flankers cannot isolate command.
      const catchUpIds: number[] = [];
      for (let ei = 0; ei < currentEscorts.length; ei++) {
        const esc = currentEscorts[ei];
        if (esc.state === 'ATTACKING') continue;
        if (
          dist2D(esc.x, esc.z, lev.x, lev.z) > 9.0 &&
          (esc.state === 'IDLE' || lev.state === 'MOVING' || lev.state === 'ATTACK_MOVE')
        ) {
          catchUpIds.push(esc.id);
        }
      }
      if (catchUpIds.length > 0) {
        this.sim.issueMove?.(catchUpIds, lev.x, lev.z, { attackMove: false });
      }
    }
  }

  _handleStealthBioParkAmbush(
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number }
  ): void {
    const parks = perceptionSnap?.knownStealthParks || [];
    if (!Array.isArray(parks) || parks.length === 0) return;

    const isDefender =
      (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role === 'defender';
    const forwardParks: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < parks.length; i++) {
      const p = parks[i];
      if (!p || p.x === undefined || p.z === undefined) continue;
      if (fog && typeof fog.isWorldExplored === 'function' && !fog.isWorldExplored(p.x, p.z)) continue;
      const dHome = dist2D(p.x, p.z, home.x, home.z);
      if (dHome >= 24 && dHome <= (isDefender ? 42 : 115)) {
        forwardParks.push({ x: p.x, z: p.z });
      }
    }
    if (forwardParks.length === 0) return;

    if (this.ambushUnitIds.size >= 3) return;

    const idleCombat = myUnits.filter(
      (u) =>
        u.state === 'IDLE' &&
        isCombatUnit(u) &&
        !u.flying &&
        u.hasRelicId == null &&
        !this.ambushUnitIds.has(u.id) &&
        !this._isUnitReserved(u.id)
    );
    if (idleCombat.length <= this.garrisonReserve + 2) return;

    forwardParks.sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z));
    const park = forwardParks[0];
    const ambusher =
      idleCombat.find(
        (u) => u.type === 'rocket' || u.type === 'purge' || u.type === 'flamer' || u.type === 'railgun'
      ) || idleCombat[0];
    if (!ambusher) return;

    this.ambushUnitIds.add(ambusher.id);
    this.sim.issueMove?.([ambusher.id], park.x, park.z, { attackMove: false });
  }

  _handleCoverPositioning(
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    home: { x: number; z: number }
  ): void {
    if (this.sim?.mutators?.sceneRules === false) {
      this.coverUnitIds.clear();
      return;
    }
    const knownCover = perceptionSnap?.knownCoverFields;
    if (!Array.isArray(knownCover) || knownCover.length === 0) return;

    const explored: CoverSpot[] = [];
    for (let i = 0; i < knownCover.length; i++) {
      const cf = knownCover[i];
      if (!cf || !Number.isFinite(cf.x) || !Number.isFinite(cf.z) || !(cf.radius > 0)) continue;
      if (fog && typeof fog.isWorldExplored === 'function' && !fog.isWorldExplored(cf.x, cf.z)) continue;
      explored.push({ id: cf.id, x: cf.x, z: cf.z, radius: cf.radius });
    }
    if (explored.length === 0) return;

    let enemyAnchor: { x: number; z: number } | null = null;
    let enemyD = Infinity;
    const knownBuildings = toArray(perceptionSnap?.knownEnemyBuildings);
    for (let i = 0; i < knownBuildings.length; i++) {
      const b = knownBuildings[i];
      const d = dist2D(b.x, b.z, home.x, home.z);
      if (d < enemyD) {
        enemyD = d;
        enemyAnchor = { x: b.x, z: b.z };
      }
    }
    const isDefender =
      (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role === 'defender';
    const field = pickStagingCoverField(explored, home, enemyAnchor, isDefender ? COVER_RESERVE_REACH : undefined);
    if (!field) return;
    const seated = field.radius * COVER_SEATED_FRACTION;

    const isInfantry = (u: AIUnitState): boolean =>
      (u.category === 'droid' || UNITS[u.type]?.category === 'droid') && !u.flying && !u.isAir;

    // Leave a forming wave alone: once enough idle units for a wave are ready, the wave handler
    // takes them (cover holders included), so nothing is recruited or walked back.
    let readyBeyondReserve = -Math.max(0, this.garrisonReserve);
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.state === 'IDLE' && isCombatUnit(u) && u.hasRelicId == null && !this._isUnitReserved(u.id)) {
        readyBeyondReserve++;
      }
    }
    if (readyBeyondReserve >= Math.max(6, this._getMinDiffWaveSize())) return;

    // Units already holding the field that went idle somewhere else walk back in, unless another
    // role has taken them since
    const moveIds: number[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!this.coverUnitIds.has(u.id)) continue;
      if (u.hasRelicId != null || this._isUnitReserved(u.id) || this.sim.strategy?.ugvPatrol?.isOnPatrol(u.id)) {
        this.coverUnitIds.delete(u.id);
        continue;
      }
      if (u.state === 'IDLE' && dist2D(u.x, u.z, field.x, field.z) > seated) moveIds.push(u.id);
    }

    // Recruit idle infantry, keeping the garrison reserve (the idle combat units nearest home) back
    // unless the field is close enough to home to defend it from there
    const room = COVER_FIELD_CAPACITY - this.coverUnitIds.size;
    const reserveKept = dist2D(field.x, field.z, home.x, home.z) <= COVER_RESERVE_REACH ? 0 : this.garrisonReserve;
    if (room > 0) {
      const idleCombat = myUnits.filter(
        (u) =>
          u.state === 'IDLE' &&
          isCombatUnit(u) &&
          !u.flying &&
          !u.isAir &&
          u.hasRelicId == null &&
          !this.coverUnitIds.has(u.id) &&
          !this.sim.strategy?.ugvPatrol?.isOnPatrol(u.id) &&
          !this._isUnitReserved(u.id)
      );
      idleCombat.sort((a, b) => dist2D(a.x, a.z, home.x, home.z) - dist2D(b.x, b.z, home.x, home.z) || a.id - b.id);
      const recruits = idleCombat
        .slice(Math.max(0, reserveKept))
        .filter(isInfantry)
        .sort((a, b) => dist2D(a.x, a.z, field.x, field.z) - dist2D(b.x, b.z, field.x, field.z) || a.id - b.id)
        .slice(0, room);
      for (let i = 0; i < recruits.length; i++) {
        const u = recruits[i];
        this.coverUnitIds.add(u.id);
        if (dist2D(u.x, u.z, field.x, field.z) > seated) moveIds.push(u.id);
      }
    }

    if (moveIds.length > 0) {
      this.sim.issueMove?.(moveIds, field.x, field.z, { attackMove: false });
    }
    const seatedHoldIds: number[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (this.coverUnitIds.has(u.id) && dist2D(u.x, u.z, field.x, field.z) <= seated && u.stance !== 'hold') {
        seatedHoldIds.push(u.id);
      }
    }
    if (seatedHoldIds.length > 0) {
      this.sim.executeNetCommand?.(this.team, 'setStance', { unitIds: seatedHoldIds, stance: 'hold' });
    }
  }

  _findWaterOrFlankWaypoint(
    home: { x: number; z: number },
    target: { x: number; z: number },
    influenceMap: AIInfluenceMap | null | undefined,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { x: number; z: number } | null {
    const severedCrossings: Array<{ x: number; z: number }> = [];
    const bridges = perceptionSnap?.knownBridges || [];
    for (let i = 0; i < bridges.length; i++) {
      if (bridges[i]?.state === 'destroyed') severedCrossings.push(bridges[i]);
    }
    const chokes = perceptionSnap?.knownChokes || [];
    for (let i = 0; i < chokes.length; i++) {
      if (chokes[i]?.state === 'collapsed') severedCrossings.push(chokes[i]);
    }

    if (typeof influenceMap?.findBestAttackEntry === 'function') {
      const entry = influenceMap.findBestAttackEntry(target.x, target.z, true);
      if (
        entry &&
        Number.isFinite(entry.x) &&
        Number.isFinite(entry.z) &&
        !severedCrossings.some((s) => dist2D(entry.x, entry.z, s.x, s.z) < 12)
      ) {
        return { x: entry.x, z: entry.z };
      }
    }
    const map = this.sim?.map;
    if (map?.biomes && map.size && typeof map.tileToWorld === 'function') {
      const midX = (home.x + target.x) * 0.5;
      const midZ = (home.z + target.z) * 0.5;
      const dx = target.x - home.x;
      const dz = target.z - home.z;
      const len = Math.hypot(dx, dz) || 1;
      const perpX = -dz / len;
      const perpZ = dx / len;
      let bestWater: { x: number; z: number } | null = null;
      let bestScore = -Infinity;
      for (let side = -1; side <= 1; side += 2) {
        for (let offset = 18; offset <= 48; offset += 10) {
          const wx = clamp(midX + perpX * side * offset, 8, WORLD_SIZE - 8);
          const wz = clamp(midZ + perpZ * side * offset, 8, WORLD_SIZE - 8);
          const tx = clamp(Math.floor(wx / TILE_SIZE), 0, map.size - 1);
          const tz = clamp(Math.floor(wz / TILE_SIZE), 0, map.size - 1);
          const b = map.biomes[tz * map.size + tx];
          const isWater = b === BIOME.WATER || b === BIOME.FORD;
          const threat = influenceMap?.sample?.('threat', wx, wz) || 0;
          const nearSevered = severedCrossings.some((s) => dist2D(wx, wz, s.x, s.z) < 14);
          const score = (isWater ? 25 : 0) - threat * 4 - (nearSevered ? 35 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestWater = { x: wx, z: wz };
          }
        }
      }
      if (bestWater) return bestWater;
    }
    return null;
  }

  _handleDoomsdayRaids(
    _teamState: AITeamState,
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number }
  ): void {
    const dd = perceptionSnap?.doomsdayIntel;
    const doomsdayActive = Boolean(dd?.active || this.sim?.gameMode === 'superweapon_race');
    if (!doomsdayActive || this.difficulty === 'easy' || this.doomsdayRaidCooldown > 0 || perceptionSnap?.underAttack) {
      return;
    }

    const knownBlds = toArray(perceptionSnap?.knownEnemyBuildings);
    if (knownBlds.length === 0) return;

    const enemyShieldDomes = knownBlds.filter((b) => b.type === 'aegis_dome');
    const enemyPower = knownBlds.filter((b) => b.type === 'power' || b.type === 'geotap');
    const enemyStrategic = knownBlds.filter((b) => b.type === 'superweapon' || b.type === 'wonder');
    if (enemyShieldDomes.length === 0 && enemyPower.length === 0 && enemyStrategic.length === 0) return;

    const isShieldedByActiveDome = (b: KnownEnemyBuilding): boolean =>
      enemyShieldDomes.some(
        (d) =>
          !d.poweredOff &&
          !d.empDisabled &&
          (d.shieldHpEst ?? d.maxShieldHp ?? AEGIS_SHIELD_MAX_HP) > 0 &&
          (d.id === b.id || dist2D(b.x, b.z, d.x, d.z) <= AEGIS_SHIELD_RADIUS)
      );

    // 1. Gunship Power-Sniping Wing (flies over walls/terrain to snipe exposed power plants or unshielded silos)
    const idleGunships = myUnits.filter(
      (u) => u.type === 'gunship' && u.state === 'IDLE' && u.hasRelicId == null && !this._isUnitReserved(u.id)
    );
    const powerOrSiloTargets = [...enemyPower, ...enemyStrategic].sort((a, b) => {
      const unshieldedA = isShieldedByActiveDome(a) ? 0 : -40;
      const unshieldedB = isShieldedByActiveDome(b) ? 0 : -40;
      const threatA = (influenceMap?.sample?.('threat', a.x, a.z) || 0) * 3;
      const threatB = (influenceMap?.sample?.('threat', b.x, b.z) || 0) * 3;
      return (
        unshieldedA +
        threatA +
        dist2D(home.x, home.z, a.x, a.z) * 0.25 -
        (unshieldedB + threatB + dist2D(home.x, home.z, b.x, b.z) * 0.25)
      );
    });

    if (idleGunships.length >= 2 && powerOrSiloTargets.length > 0) {
      const target = powerOrSiloTargets[0];
      const raidWing = idleGunships.slice(0, Math.min(4, idleGunships.length));
      const waypoint = this._findWaterOrFlankWaypoint(home, target, influenceMap, perceptionSnap);
      this.doomsdayRaidCooldown = 28;
      this._dispatchFlankRaid(raidWing, target, waypoint, 22, target.id);
      return;
    }

    // 2. EMP Disruptor + Escort Dome-Breaker Strike Team (disables active Aegis Domes or snipes power)
    const idleEmps = myUnits.filter(
      (u) => u.type === 'empwalker' && u.state === 'IDLE' && u.hasRelicId == null && !this._isUnitReserved(u.id)
    );
    if (idleEmps.length === 0) return;

    const activeDomeTarget = enemyShieldDomes.find((d) => !d.poweredOff && !d.empDisabled);
    const empTarget = activeDomeTarget || powerOrSiloTargets[0];
    if (!empTarget) return;

    const idleEscorts = myUnits.filter(
      (u) =>
        isCombatUnit(u) &&
        u.id !== idleEmps[0].id &&
        u.type !== 'scout' &&
        u.state === 'IDLE' &&
        u.hasRelicId == null &&
        !this._isUnitReserved(u.id)
    );
    if (idleEscorts.length < 2) return;

    const totalIdleCombat = myUnits.filter(
      (u) => isCombatUnit(u) && u.state === 'IDLE' && u.hasRelicId == null && !this._isUnitReserved(u.id)
    ).length;
    if (totalIdleCombat - 3 < Math.min(2, this.garrisonReserve)) return;

    idleEscorts.sort((a, b) => dist2D(a.x, a.z, empTarget.x, empTarget.z) - dist2D(b.x, b.z, empTarget.x, empTarget.z));
    const strikeTeam = [idleEmps[0], ...idleEscorts.slice(0, Math.min(4, idleEscorts.length))];
    const waypoint = this._findWaterOrFlankWaypoint(home, empTarget, influenceMap, perceptionSnap);
    this.doomsdayRaidCooldown = 30;
    this._dispatchFlankRaid(strikeTeam, empTarget, waypoint, 26);
  }

  _handleFlankingRaids(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    brainState?: AIBrainState | null,
    suppressAirDive = false
  ): void {
    const siegeRole = (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role ?? null;
    if (siegeRole === 'defender') return;
    if (this.flankCooldown > 0 || perceptionSnap?.underAttack) {
      return;
    }
    const extDiff = this.diffConfig as AIDifficultyConfig & { allowEarlyHarass?: boolean; earlyHarassSec?: number };
    const earlyHarassGate =
      extDiff.allowEarlyHarass && typeof extDiff.earlyHarassSec === 'number'
        ? Math.min(this._getAttackGraceSec(teamState), extDiff.earlyHarassSec)
        : this._getAttackGraceSec(teamState);
    if ((this.sim.time || 0) < earlyHarassGate) return;

    const factionId = teamState?.faction || teamState?.factionId || 'ironbloom';
    const opener = brainState?.opener || 'balanced';
    const highRaidTempo =
      Boolean(extDiff.allowEarlyHarass) ||
      opener === 'raider_tempo' ||
      opener === 'air_striker' ||
      factionId === 'rustborn' ||
      factionId === 'glassbone';

    const knownUnits = toArray(perceptionSnap?.knownEnemyUnits);
    const knownBlds = toArray(perceptionSnap?.knownEnemyBuildings);
    const knownCounterBattery: Array<{ id?: number; x: number; z: number; prio: number }> = [];
    for (let i = 0; i < knownBlds.length; i++) {
      const b = knownBlds[i];
      if (b && b.type === 'artillery') knownCounterBattery.push({ id: b.id, x: b.x, z: b.z, prio: 3 });
    }
    for (let i = 0; i < knownUnits.length; i++) {
      const u = knownUnits[i];
      if (u && (u.type === 'siege' || u.type === 'railgun')) {
        knownCounterBattery.push({ id: u.id, x: u.x, z: u.z, prio: u.type === 'siege' ? 2 : 1 });
      }
    }
    knownCounterBattery.sort(
      (a, b) =>
        b.prio * 18 - dist2D(home.x, home.z, b.x, b.z) * 0.25 - (a.prio * 18 - dist2D(home.x, home.z, a.x, a.z) * 0.25)
    );

    const hasCounterBatteryTarget = knownCounterBattery.length > 0;
    if (!hasCounterBatteryTarget && !highRaidTempo && this.harvRaidChance <= 0 && siegeRole !== 'attacker') return;

    const flankers = myUnits.filter(
      (u) =>
        (FLANK_HUNTER_TYPES.has(u.type) ||
          (factionId === 'rustborn' && u.type === 'flamer') ||
          (factionId === 'glassbone' && u.type === 'droid')) &&
        !(suppressAirDive && (u.flying || u.type === 'gunship')) &&
        u.state === 'IDLE' &&
        u.hasRelicId == null &&
        !this._isUnitReserved(u.id)
    );
    const minFlankers = siegeRole === 'attacker' ? 3 : 4;
    if (flankers.length < minFlankers) {
      // Surgical direct strike (no attackMove trickle): 2-3 idle gunships/skimmers diving live-visible siege/artillery
      const strikeTeam = flankers.filter((u) => u.type === 'gunship' || u.type === 'skimmer');
      if (hasCounterBatteryTarget && strikeTeam.length >= 2) {
        const liveTarget = knownCounterBattery.find(
          (t) =>
            t.id != null &&
            (this._visibleUnitsBuf.some((vu) => vu.id === t.id) ||
              this._visibleBuildingsBuf.some((vb) => vb.id === t.id))
        );
        if (liveTarget?.id != null) {
          this.flankCooldown = highRaidTempo ? 20 : 24;
          this.sim.issueAttack?.(
            strikeTeam.map((u) => u.id),
            liveTarget.id
          );
        }
      }
      return;
    }

    const knownHarvesters = knownUnits.filter((u) => u.type === 'harvester');
    const knownBackline = knownBlds.filter(
      (b) =>
        b.type === 'artillery' ||
        b.type === 'repairbay' ||
        b.type === 'refinery' ||
        b.type === 'extractor' ||
        b.type === 'geotap' ||
        b.type === 'tech' ||
        b.type === 'power'
    );
    const target: { id?: number; x: number; z: number } | undefined =
      knownCounterBattery[0] ||
      (siegeRole === 'attacker' ? knownBackline[0] || knownHarvesters[0] : knownHarvesters[0] || knownBackline[0]);
    if (!target) return;

    const waypoint = this._findWaterOrFlankWaypoint(home, target, influenceMap, perceptionSnap);
    this.flankCooldown = highRaidTempo ? 24 : hasCounterBatteryTarget ? 28 : 35;
    this._dispatchFlankRaid(flankers, target, waypoint, 0, knownCounterBattery[0]?.id);
  }

  _handleAttackWaves(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    brainState: AIBrainState | null | undefined,
    home: { x: number; z: number },
    crisisState?: AICrisisState | null
  ): void {
    const waveSchedule = this._waveSchedule(
      teamState,
      myUnits,
      fog,
      perceptionSnap,
      influenceMap,
      brainState,
      home,
      crisisState
    );

    if (!waveSchedule) return;

    const musterColumn = this._musterColumn(waveSchedule);

    if (!musterColumn) return;

    const assaultTarget = this._assaultTarget(musterColumn);

    if (!assaultTarget) return;

    const {
      siegeCtx,
      siegeRole,
      crisis,
      timedAssault,
      crisisMobilizing,
      allInPush,
      visibleSite,
      squad,
      cx,
      cz,
      objective,
      target,
      knownUnits,
      knownBuildings,
    } = assaultTarget;
    this.waveTimer = 0;
    const stanceResetIds: number[] = [];
    for (let i = 0; i < squad.length; i++) {
      this.ambushUnitIds.delete(squad[i].id);
      this.coverUnitIds.delete(squad[i].id);
      this.lastWaveIds.add(squad[i].id);
      if (squad[i].stance && squad[i].stance !== 'aggressive') stanceResetIds.push(squad[i].id);
    }
    if (stanceResetIds.length > 0) {
      this.sim.executeNetCommand?.(this.team, 'setStance', { unitIds: stanceResetIds, stance: 'aggressive' });
    }

    // Keep firing en route. Units that reach firing distance take a
    // direct order from the focus pass on this same decision.
    if (visibleSite && distSq2D(cx, cz, target.x, target.z) <= 50 * 50) {
      this.sim.issueMove?.(
        squad.map((u) => u.id),
        target.x,
        target.z,
        { attackMove: false }
      );
      return;
    }
    // Other modes retain their direct close-range mobilization orders.
    if (
      crisisMobilizing &&
      !timedAssault &&
      typeof target.id === 'number' &&
      dist2D(cx, cz, target.x, target.z) <= 24.0 &&
      this._visibleBuildingsBuf.some((vb) => vb.id === target!.id)
    ) {
      this.sim.issueAttack?.(
        squad.map((u) => u.id),
        target.id
      );
      return;
    }

    // A normal move lets the formation fire in passing without chasing
    // every scout or neutral guard along the route. Switch to attack-move
    // just outside the last known base so the entire column engages there.
    const crisisAssault = allInPush && !siegeCtx && (!this.sim.gameMode || this.sim.gameMode === 'skirmish');
    if ((objective || crisisAssault) && distSq2D(cx, cz, target.x, target.z) > 50 * 50) {
      const distance = dist2D(cx, cz, target.x, target.z);
      const detour =
        crisisAssault && crisis?.targetBuildingId != null && (crisis.kind === 'wonder' || crisis.kind === 'relic')
          ? influenceMap?.findCountdownApproach?.({ x: cx, z: cz }, target, crisis!.timeLeft)
          : null;
      const entry = detour ?? {
        x: target.x + ((cx - target.x) * 29) / distance,
        z: target.z + ((cz - target.z) * 29) / distance,
      };
      const ids = squad.map((u) => u.id);
      const bend = timedAssault && influenceMap?.findMarchDetour?.({ x: cx, z: cz }, entry, crisis!.timeLeft);
      if (bend) this.sim.issueMove?.(ids, bend.x, bend.z, { attackMove: false });
      this.sim.issueMove?.(ids, entry.x, entry.z, { attackMove: false, ...(bend && { queue: true }) });
      this.sim.issueMove?.(ids, target.x, target.z, { attackMove: !visibleSite, queue: true });
      return;
    }
    // Split fast flanker/air wing onto flank corridor if both wings are large enough (zero-trickle)
    const flankWing = squad.filter((u) => FLANK_HUNTER_TYPES.has(u.type));
    const mainWing = squad.filter((u) => !FLANK_HUNTER_TYPES.has(u.type));
    if (
      flankWing.length >= (siegeRole === 'attacker' ? 3 : 4) &&
      mainWing.length >= (siegeRole === 'attacker' ? 5 : 6)
    ) {
      const counterBatteryTarget =
        knownBuildings.find(
          (b) =>
            b.type === 'artillery' &&
            (!objective || distSq2D(b.x, b.z, objective.target.x, objective.target.z) < 46 * 46)
        ) ||
        knownUnits.find(
          (u) =>
            (u.type === 'siege' || u.type === 'railgun') &&
            (!objective || distSq2D(u.x, u.z, objective.target.x, objective.target.z) < 46 * 46)
        );
      const backlineTarget =
        counterBatteryTarget ||
        (siegeRole === 'attacker'
          ? knownBuildings.find(
              (b) =>
                b.type === 'repairbay' ||
                b.type === 'power' ||
                b.type === 'refinery' ||
                b.type === 'extractor' ||
                b.type === 'yard'
            ) || target
          : target);
      const flankPt = this._findWaterOrFlankWaypoint(home, backlineTarget, influenceMap, perceptionSnap);
      const flankIds = flankWing.map((u) => u.id);
      if (flankPt) {
        this.sim.issueMove?.(flankIds, flankPt.x, flankPt.z, { attackMove: false });
        this.sim.issueMove?.(flankIds, backlineTarget.x, backlineTarget.z, { attackMove: true, queue: true });
      } else {
        this.sim.issueMove?.(flankIds, backlineTarget.x, backlineTarget.z, { attackMove: true });
      }
      this.sim.issueMove?.(
        mainWing.map((u) => u.id),
        target.x,
        target.z,
        { attackMove: true }
      );
    } else {
      let infantryCount = 0;
      for (let i = 0; i < squad.length; i++) {
        const u = squad[i];
        if ((u.category === 'droid' || UNITS[u.type]?.category === 'droid') && !u.flying && !u.isAir) {
          infantryCount++;
        }
      }
      const preferCover = this.sim?.mutators?.sceneRules !== false && infantryCount >= squad.length * 0.5;
      // An infantry wave stages through a known field near the target when there is one
      const coverStage = preferCover
        ? pickAttackCoverField(toArray(perceptionSnap?.knownCoverFields), target, { x: cx, z: cz })
        : null;
      const entry = coverStage ?? influenceMap?.findBestAttackEntry?.(target.x, target.z, false, preferCover);
      const route = dist2D(cx, cz, target.x, target.z);
      const travel = entry ? dist2D(cx, cz, entry.x, entry.z) : 0;
      const approach = entry ? dist2D(entry.x, entry.z, target.x, target.z) : 0;
      if (entry && approach > 10 && travel > 14 && (!objective || travel + approach <= route * 1.1 + 4)) {
        const allIds = squad.map((u) => u.id);
        this.sim.issueMove?.(allIds, entry.x, entry.z, { attackMove: true });
        this.sim.issueMove?.(allIds, target.x, target.z, { attackMove: true, queue: true });
      } else {
        this.sim.issueMove?.(
          squad.map((u) => u.id),
          target.x,
          target.z,
          { attackMove: true }
        );
      }
    }
  }

  private _waveSchedule(
    teamState: AITeamState,
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    perceptionSnap: Partial<AIPerceptionSnapshot> | null | undefined,
    influenceMap: AIInfluenceMap | null | undefined,
    brainState: AIBrainState | null | undefined,
    home: { x: number; z: number },
    crisisState?: AICrisisState | null
  ) {
    if (this._isProtectingCountdown()) {
      this.waveTimer = 0;
      return;
    }
    const siegeCtx = perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team);
    const siegeRole = siegeCtx?.role ?? null;
    if (siegeRole === 'defender') {
      // Defender holds the Citadel & uses surgical counter-sallies rather than marching into Attacker bases
      this.waveTimer = 0;
      return;
    }
    const nom = perceptionSnap?.nomadicIntel;
    if (
      nom?.active &&
      (brainState?.mcvEmergency ||
        !nom.hasYard ||
        brainState?.migrationPhase === 'packing' ||
        brainState?.migrationPhase === 'transit')
    ) {
      this.waveTimer = 0;
      return;
    }

    const crisis = crisisState ?? brainState?.crisisState ?? this._activeCrisisState;
    const crisisStage = crisis?.stage ?? brainState?.crisisStage ?? 'none';
    const timedAssault =
      (!this.sim.gameMode || this.sim.gameMode === 'skirmish') &&
      this.difficulty !== 'easy' &&
      crisis?.targetPos &&
      Number.isFinite(crisis.timeLeft) &&
      (crisis.kind === 'wonder' || crisis.kind === 'relic');
    const crisisMobilizing = timedAssault || crisisStage === 'mobilize' || crisisStage === 'desperation';
    const allInPush = Boolean(brainState?.allInPush || crisisMobilizing || Number.isFinite(crisis?.timeLeft));
    const timerTarget = allInPush ? (crisis?.targetPos ?? brainState?.crisisTargetPos) : null;
    const attackGraceSec = this._getAttackGraceSec(teamState);
    if (!allInPush && (this.sim.time || 0) < attackGraceSec) {
      this.waveTimer = 0;
      return;
    }

    const faction = teamState?.faction || teamState?.factionId || 'ironbloom';
    const baseCooldown =
      faction === 'chitin' ? Math.max(20, Math.round(this.waveCooldownSec * 0.85)) : this.waveCooldownSec;
    let effectiveCooldown =
      siegeRole === 'attacker' && siegeCtx
        ? Math.max(22, Math.round(baseCooldown * (1 - 0.35 * siegeCtx.urgency)))
        : baseCooldown;

    const now = this.sim.time || 0;
    const minDiffWave = this._getMinDiffWaveSize();
    const isHighAggroDiff = this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair';
    const rampedDiffWave = rampedWaveSize(minDiffWave, this.difficulty, now);
    const skirmish =
      !siegeCtx &&
      !nom?.active &&
      !perceptionSnap?.doomsdayIntel?.active &&
      !allInPush &&
      (!this.sim.gameMode || this.sim.gameMode === 'skirmish');
    const brainWave =
      brainState?.targetWaveSize !== undefined && Number.isFinite(brainState.targetWaveSize)
        ? brainState.targetWaveSize
        : rampedDiffWave;
    const lateBonus = now > 600 && minDiffWave >= 10 && !isHighAggroDiff ? 2 : 0;
    const targetWaveSize = Math.max(rampedDiffWave, brainWave) + lateBonus;

    if (
      !allInPush &&
      !skirmish &&
      brainState &&
      brainState.shouldDefend &&
      !brainState.shouldAttackWave &&
      perceptionSnap?.underAttack
    ) {
      return;
    }

    const readyUnits: AIUnitState[] = [];
    const visibleSite = timedAssault && visibleCountdownTarget(this._visibleBuildingsBuf, crisis, perceptionSnap);
    let redirectWave = false;
    let activeWaveCount = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!isCombatUnit(u) || u.hasRelicId != null) continue;
      if (this.retreatingUnitIds.has(u.id)) continue;
      // The capture squad needs to stay on the ring until ownership flips.
      if (crisis?.kind === 'sacred' && this.sacredCaptureAssignments.has(u.id)) continue;
      if (!crisisMobilizing && this._isUnitReserved(u.id, { allowEscort: true })) continue;
      if (crisisMobilizing && this.activeDefendingIds.has(u.id)) continue;
      if (timedAssault && (u.boardTargetId != null || this.mcvEscortIds.has(u.id))) continue;
      if (timedAssault && u.type === 'siege' && faction === 'ironbloom') {
        // Resolve deployment once. The range bonus comes online after the
        // anchor transition, so evaluate the deployed range even in transit.
        if (visibleSite && canFocusObjective(this.sim, u, visibleSite, true)) {
          if (!u.anchored && !u.anchorTarget && !u.anchorProgress) {
            this.sim.executeNetCommand?.(this.team, 'toggleAnchor', { unitIds: [u.id] });
          }
          this.lastWaveIds.add(u.id);
          continue;
        }
        if (u.anchored || u.anchorTarget) {
          this.sim.executeNetCommand?.(this.team, 'toggleAnchor', { unitIds: [u.id] });
          continue;
        }
      }
      if (timerTarget && this.lastWaveIds.has(u.id) && u.state !== 'IDLE') {
        // Redirect a marching column when the leading countdown changes.
        // The last waypoint is the actual destination, beyond the approach
        // move. Reissuing it every think would keep restarting the route.
        const destination = u.waypoints?.at(-1) ?? u.moveGoal;
        if (
          (u.attackTargetId != null && u.attackTargetId === crisis?.targetBuildingId) ||
          (destination && distSq2D(destination.x, destination.z, timerTarget.x, timerTarget.z) <= 18 * 18)
        ) {
          activeWaveCount++;
          continue;
        }
        if (
          !u.anchored &&
          !u.anchorTarget &&
          (u.state === 'MOVING' || u.state === 'ATTACK_MOVE' || u.state === 'ATTACKING')
        ) {
          readyUnits.push(u);
          redirectWave = true;
          continue;
        }
      }
      // Reinforcements already traveling to a trainer's home rally point can join
      // the column. Do not reroute a wave that is already on its way.
      const rallying =
        skirmish &&
        u.state === 'ATTACK_MOVE' &&
        !this.lastWaveIds.has(u.id) &&
        !u._engagedTargetId &&
        u.moveGoal &&
        distSq2D(u.moveGoal.x, u.moveGoal.z, home.x, home.z) < 32 * 32;
      if ((this._availableForCombatOrder(u) || rallying) && !u.anchored && !u.anchorTarget) {
        readyUnits.push(u);
      } else if (
        crisisMobilizing &&
        (u.state === 'MOVING' || u.state === 'ATTACK_MOVE' || (timedAssault && u.state === 'ATTACKING')) &&
        !this.lastWaveIds.has(u.id)
      ) {
        // Recall units previously walking to cover/relays/flanks into the crisis assault force
        readyUnits.push(u);
      } else if (this.lastWaveIds.has(u.id)) {
        activeWaveCount++;
      }
    }

    return {
      teamState,
      fog,
      perceptionSnap,
      influenceMap,
      brainState,
      home,
      siegeCtx,
      siegeRole,
      crisis,
      crisisStage,
      timedAssault,
      crisisMobilizing,
      allInPush,
      timerTarget,
      effectiveCooldown,
      now,
      isHighAggroDiff,
      skirmish,
      targetWaveSize,
      readyUnits,
      visibleSite,
      redirectWave,
      activeWaveCount,
    };
  }

  private _musterColumn(input: Extract<ReturnType<AISquadCommander['_waveSchedule']>, object>) {
    let {
      teamState,
      perceptionSnap,
      home,
      siegeRole,
      crisis,
      timedAssault,
      crisisMobilizing,
      allInPush,
      timerTarget,
      effectiveCooldown,
      now,
      isHighAggroDiff,
      skirmish,
      targetWaveSize,
      readyUnits,
      redirectWave,
      activeWaveCount,
    } = input;
    const crisisPolicy = crisis
      ? computeCrisisWavePolicy(crisis, targetWaveSize, readyUnits.length, this.difficulty)
      : null;
    if (
      timedAssault &&
      crisis &&
      !planTimedAssault(
        this.sim,
        this.team,
        teamState,
        crisis,
        perceptionSnap,
        readyUnits,
        targetWaveSize,
        this.waveTimer,
        activeWaveCount,
        redirectWave
      )
    ) {
      if (redirectWave && crisis.timeLeft > 100) {
        // Stop a previous offensive at once. Meet the assembling reinforcements
        // on our side of the front, without resetting their orders every think.
        const ids: number[] = [];
        for (const unit of readyUnits) {
          if (this.lastWaveIds.delete(unit.id)) ids.push(unit.id);
        }
        const destination = crisis.targetPos!;
        const distance = Math.hypot(destination.x - home.x, destination.z - home.z);
        const offset = Math.min(0.45, 38 / Math.max(1, distance));
        if (ids.length)
          this.sim.issueMove?.(
            ids,
            home.x + offset * (destination.x - home.x),
            home.z + offset * (destination.z - home.z),
            { attackMove: false }
          );
      }
      return;
    }
    const effectiveWaveSize = timedAssault
      ? readyUnits.length
      : crisisPolicy && crisisPolicy.active
        ? crisisPolicy.minWaveSize
        : allInPush
          ? Math.min(Math.max(8, Math.round(targetWaveSize * 0.75)), targetWaveSize)
          : Math.max(6, targetWaveSize);
    // Count troops already screening the base. Smaller armored columns should
    // not have to leave half their strength at home to meet a fixed quota.
    const screening = this.activeDefendingIds.size;
    const reserve = Math.min(this.garrisonReserve, Math.max(2, Math.floor((readyUnits.length + screening) / 3)));
    const effectiveReserve = timedAssault
      ? 0
      : crisisPolicy && crisisPolicy.active && crisisPolicy.garrisonReserve !== null
        ? crisisPolicy.garrisonReserve
        : allInPush
          ? siegeRole === 'attacker'
            ? 0
            : Math.min(1, this.garrisonReserve)
          : siegeRole === 'attacker'
            ? Math.max(0, Math.min(2, this.garrisonReserve - 1))
            : skirmish
              ? Math.max(0, reserve - screening)
              : this.garrisonReserve;
    if (crisisPolicy && crisisPolicy.active) {
      effectiveCooldown = Math.min(effectiveCooldown, crisisPolicy.waveCooldownSec);
    }

    const bypassCooldown = timedAssault || redirectWave || Boolean(crisisPolicy?.launchImmediately);
    const waiting = !bypassCooldown && this.waveTimer < effectiveCooldown;
    const checkOpening = skirmish && !!perceptionSnap?.battleOpenings?.length;
    if (waiting && !checkOpening) return;
    const minForce = skirmish ? minimumColumnSize(this.difficulty) : effectiveWaveSize;
    if (readyUnits.length < effectiveReserve + minForce) return;

    // Keep closest generalist units as garrison reserve; always bring Siege Striders & EMPs in assault waves against fortified bases
    const knownEnemyBuildings = toArray(perceptionSnap?.knownEnemyBuildings);
    const enemyFortified = knownEnemyBuildings.some(
      (b) =>
        b &&
        (b.isDefense ||
          b.type === 'wall' ||
          b.type === 'wallturret' ||
          b.type === 'artillery' ||
          b.type === 'obelisk' ||
          b.type === 'turret')
    );
    const assaultOrderScore = (u: AIUnitState): number => {
      const distBonus = dist2D(u.x, u.z, home.x, home.z);
      if (u.type === 'siege') return distBonus + (enemyFortified || crisisMobilizing ? 80 : 45);
      if (u.type === 'empwalker' && (enemyFortified || crisisMobilizing)) return distBonus + 40;
      if (skirmish && (u.type === 'tank' || u.type === 'railgun' || u.type === 'swarmer')) return distBonus + 30;
      return distBonus;
    };
    readyUnits.sort((a, b) => assaultOrderScore(b) - assaultOrderScore(a));
    const squad = readyUnits.slice(0, readyUnits.length - effectiveReserve);

    const priorWave =
      !allInPush &&
      activeWaveCount > 0 &&
      squad.length < targetWaveSize + 2 &&
      this.waveTimer < effectiveCooldown * 1.25;

    // Let reinforcements join a repeat push instead of spending each new
    // tank as it arrives. A long lull still permits a smaller column.
    const regrouping =
      skirmish &&
      isHighAggroDiff &&
      now >= 360 &&
      this.waveTimer < effectiveCooldown * 2.5 &&
      squad.length < Math.ceil(targetWaveSize * 0.65);
    const delay = waiting || priorWave || regrouping;
    if (delay && !checkOpening) return;

    // Plan the route from the troops, so a surviving group can finish the
    // production buildings beside it after the yard falls.
    const groundAnchors = squad.filter((u) => u.type !== 'scout' && !u.flying);
    const pool = groundAnchors.length > 0 ? groundAnchors : squad;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < pool.length; i++) {
      cx += pool[i].x;
      cz += pool[i].z;
    }
    cx /= pool.length;
    cz /= pool.length;

    const power = skirmish ? assaultPower(squad) : 0;
    // After two missed opportunities a smaller mixed force can punish
    // an exposed base. It still needs a clear advantage and a full escort.
    const canRaid = skirmish && isHighAggroDiff && this.waveTimer >= effectiveCooldown * 2 && power >= 8;
    const regularForce = hasAssaultForce(squad.length, power, effectiveWaveSize, this.difficulty);
    const objective =
      skirmish && (regularForce || canRaid || (checkOpening && power >= 8))
        ? chooseBaseAssault(
            this.sim,
            this.team,
            perceptionSnap,
            { x: cx, z: cz },
            power,
            this.difficulty,
            crisis?.enemyTeam
          )
        : null;
    if (delay && !objective?.followUp) return;
    // Cut the head-count requirement only for a real strike force able to contest a known base.
    if (squad.length < effectiveWaveSize) {
      if (!objective?.canContest || (!regularForce && !objective.followUp && objective.opposition > power * 0.65))
        return;
    }

    // For a known base, the approach waypoint below doubles as the rally.
    // Waiting for every outlier to be idle again can strand the whole force.
    const preserveStaging = crisisPolicy?.active ? crisisPolicy.preserveStaging : !allInPush;
    if (!objective && !timerTarget && preserveStaging && this.stagingTicks < (crisisMobilizing ? 4 : 8)) {
      const limit = Math.min(22, 11.5 + Math.max(0, squad.length - 14) * 0.22);
      if (squad.some((u) => distSq2D(u.x, u.z, cx, cz) > limit * limit)) {
        this.stagingTicks++;
        this.sim.issueMove?.(
          squad.map((u) => u.id),
          cx,
          cz,
          { attackMove: true }
        );
        return;
      }
    }
    this.stagingTicks = 0;

    return { ...input, knownEnemyBuildings, squad, cx, cz, objective };
  }

  private _assaultTarget(input: Extract<ReturnType<AISquadCommander['_musterColumn']>, object>) {
    const {
      fog,
      perceptionSnap,
      brainState,
      home,
      siegeCtx,
      siegeRole,
      crisis,
      crisisStage,
      allInPush,
      timerTarget,
      knownEnemyBuildings,
      cx,
      cz,
      objective,
    } = input;
    // Select legitimate FoW-bounded target (prioritize active enemy countdown contest targets during crisis)
    let target: { id?: number | string; x: number; z: number } | null = null;
    const knownUnits = toArray(perceptionSnap?.knownEnemyUnits);
    const knownBuildings = knownEnemyBuildings;
    const knownHarvesters = knownUnits.filter((u) => u.type === 'harvester');

    // A pre-countdown warning raises the priority of the leader. An active
    // victory timer always takes precedence over a routine assault.
    if (timerTarget) {
      target = { ...timerTarget, id: crisis?.targetBuildingId ?? brainState?.crisisTargetBuildingId ?? undefined };
    } else if (objective) target = objective.target;
    if (!target && (allInPush || crisisStage === 'alert')) {
      const contestKind = brainState?.contestKind ?? (crisis?.kind !== 'siege_clock' ? crisis?.kind : null);
      if (crisis?.targetPos) {
        target = {
          id: crisis.targetBuildingId ?? undefined,
          x: crisis.targetPos.x,
          z: crisis.targetPos.z,
        };
      } else if (contestKind === 'wonder') {
        const wId = this.sim?.strategy?.wonderVictory?.buildingId;
        const wBld =
          (wId != null ? perceptionSnap?.knownEnemyBuildings?.get?.(wId) : undefined) ||
          knownBuildings.find((b) => b.type === 'wonder') ||
          knownBuildings.find((b) => b.team === this.sim?.strategy?.wonderVictory?.team);
        if (wBld) target = wBld;
        else if (perceptionSnap?.wonderPingTarget) target = perceptionSnap.wonderPingTarget;
      } else if (contestKind === 'sacred') {
        const enemySite = (perceptionSnap?.knownSacredSites || []).find((s) => s && !this._isAlly(s.owner));
        if (enemySite) target = enemySite;
      } else if (contestKind === 'relic') {
        const sockRelic = (perceptionSnap?.knownRelics || []).find(
          (r) => r && r.socketBuildingId != null && r.socketTeam >= 0 && this._isEnemy(r.socketTeam)
        );
        const sockBld =
          sockRelic?.socketBuildingId != null
            ? perceptionSnap?.knownEnemyBuildings?.get?.(sockRelic.socketBuildingId)
            : undefined;
        if (sockBld) target = sockBld;
        else if (sockRelic) target = sockRelic;
      }
    }

    if (!target) {
      if (
        siegeRole !== 'attacker' &&
        knownHarvesters.length > 0 &&
        !allInPush &&
        (this.sim.rng?.next?.() ?? 0.5) < this.harvRaidChance
      ) {
        knownHarvesters.sort((a, b) => dist2D(a.x, a.z, cx, cz) - dist2D(b.x, b.z, cx, cz));
        target = knownHarvesters[0];
      } else if (knownBuildings.length > 0) {
        const doomsdayActive = Boolean(
          perceptionSnap?.doomsdayIntel?.active || this.sim?.gameMode === 'superweapon_race'
        );
        if (doomsdayActive) {
          const hasEnemyShield = knownBuildings.some((b) => b.type === 'aegis_dome');
          const scoreDoomsdayWaveTarget = (b: (typeof knownBuildings)[number]): number => {
            const pri =
              b.type === 'wonder'
                ? 54
                : b.type === 'superweapon'
                  ? 50
                  : b.type === 'power' || b.type === 'geotap'
                    ? hasEnemyShield
                      ? 48
                      : 26
                    : b.type === 'aegis_dome'
                      ? 44
                      : b.type === 'tech'
                        ? 34
                        : b.type === 'yard'
                          ? 28
                          : 14;
            return pri - dist2D(b.x, b.z, cx, cz) * 0.45;
          };
          knownBuildings.sort((a, b) => scoreDoomsdayWaveTarget(b) - scoreDoomsdayWaveTarget(a));
          target = knownBuildings[0];
        } else if (siegeRole === 'attacker') {
          const innerPhase = siegeCtx?.breachPhase === 'inner_keep' || siegeCtx?.breachPhase === 'collapsed';
          const scoreBreachBuilding = (b: (typeof knownBuildings)[number]): number => {
            const pri = innerPhase
              ? b.type === 'repairbay'
                ? 44
                : b.type === 'aegis_dome'
                  ? 40
                  : b.type === 'obelisk' || b.type === 'artillery'
                    ? 36
                    : b.type === 'yard'
                      ? 34
                      : b.type === 'tech' || b.type === 'factory'
                        ? 28
                        : b.type === 'turret' || b.type === 'emptower' || b.type === 'sam'
                          ? 22
                          : 12
              : b.type === 'aegis_dome' || b.type === 'obelisk' || b.type === 'artillery'
                ? 36
                : b.type === 'repairbay'
                  ? 34
                  : b.type === 'turret' ||
                      b.type === 'wallturret' ||
                      b.type === 'emptower' ||
                      b.type === 'sam' ||
                      b.type === 'hive'
                    ? 28
                    : b.type === 'wallgate'
                      ? 22
                      : b.type === 'yard'
                        ? 20
                        : b.type === 'wall'
                          ? 8
                          : 14;
            return pri - dist2D(b.x, b.z, cx, cz) * 0.7;
          };
          knownBuildings.sort((a, b) => scoreBreachBuilding(b) - scoreBreachBuilding(a));
          target = knownBuildings[0];
        } else {
          knownBuildings.sort(
            (a, b) =>
              dist2D(a.x, a.z, cx, cz) -
              (a.type === 'artillery' ? 14 : 0) -
              (dist2D(b.x, b.z, cx, cz) - (b.type === 'artillery' ? 14 : 0))
          );
          target = knownBuildings[0];
        }
      } else if (knownUnits.length > 0) {
        knownUnits.sort((a, b) => dist2D(a.x, a.z, cx, cz) - dist2D(b.x, b.z, cx, cz));
        target = knownUnits[0];
      } else {
        target = this._pickReconTarget(fog, perceptionSnap, home, this.capturesRelays);
      }
    }

    if (!target) return;

    return { ...input, target, knownUnits, knownBuildings };
  }

  _scoreTargetPriority(
    entity: VisibleEnemyLike,
    refX: number,
    refZ: number,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): number {
    const isNomadic = Boolean(perceptionSnap?.nomadicIntel?.active || this.sim?.gameMode === 'nomadic_mcv');
    const isDoomsday = Boolean(perceptionSnap?.doomsdayIntel?.active || this.sim?.gameMode === 'superweapon_race');
    const powerSnipeBoost =
      isDoomsday &&
      (entity.type === 'power' || entity.type === 'geotap') &&
      (perceptionSnap?.doomsdayIntel?.knownEnemyShieldDomes?.length || 0) > 0;
    const rawBase =
      isNomadic && entity.type === 'mcv'
        ? perceptionSnap?.nomadicIntel?.suddenDeathMcv !== false
          ? 125
          : 105
        : powerSnipeBoost
          ? 94
          : (FOCUS_PRIORITY[entity.type] ?? 40);
    const base = entity.isDecoy ? rawBase * 0.2 : rawBase;
    const hpFrac = (entity.hp || 1) / Math.max(1, entity.maxHp || 1);
    const finishBonus = (1 - hpFrac) * 28;
    const distPen = dist2D(entity.x, entity.z, refX, refZ) * 0.6;
    let coverPenalty = 0;
    if (this.sim?.mutators?.sceneRules !== false) {
      const isInf =
        (entity.category === 'droid' || UNITS[entity.type]?.category === 'droid') && !entity.flying && !entity.isAir;
      if (isInf) {
        const knownRec = perceptionSnap?.knownEnemyUnits?.get?.(entity.id);
        let inCover = Boolean(entity.inCover || knownRec?.inCover);
        if (!inCover && Array.isArray(perceptionSnap?.knownCoverFields)) {
          const cfs = perceptionSnap.knownCoverFields;
          for (let i = 0; i < cfs.length; i++) {
            const cf = cfs[i];
            if (cf && dist2D(entity.x, entity.z, cf.x, cf.z) <= cf.radius) {
              inCover = true;
              break;
            }
          }
        }
        if (inCover) coverPenalty = 10;
      }
    }
    const crisisBonus = getCrisisTargetPriorityBonus(
      {
        id: entity.id,
        type: entity.type,
        team: entity.team ?? -1,
        x: entity.x,
        z: entity.z,
      },
      this._activeCrisisState,
      perceptionSnap
    );
    return base + crisisBonus + finishBonus - distPen - coverPenalty;
  }

  private _findClosestVisibleUnit(
    u: AIUnitState,
    visibleUnits: readonly VisibleEnemyLike[],
    maxDist: number,
    filterFn?: (e: VisibleEnemyLike, dist: number) => boolean
  ): { enemy: VisibleEnemyLike; dist: number } | null {
    let best: VisibleEnemyLike | null = null;
    let bestDist = maxDist;
    for (let j = 0; j < visibleUnits.length; j++) {
      const e = visibleUnits[j];
      if (e.isDecoy) continue;
      const d = dist2D(u.x, u.z, e.x, e.z);
      if (d < bestDist && (!filterFn || filterFn(e, d))) {
        bestDist = d;
        best = e;
      }
    }
    return best ? { enemy: best, dist: bestDist } : null;
  }

  private _computeKiteRetreatPoint(
    u: AIUnitState,
    threat: VisibleEnemyLike,
    stepDist: number,
    safeMinR: number,
    safeMaxR: number,
    fallbackDist: number,
    cryoSidestepDist: number,
    avoidCryo: boolean,
    home: { x: number; z: number },
    influenceMap: AIInfluenceMap | null | undefined,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): { x: number; z: number } {
    const dx = u.x - threat.x;
    const dz = u.z - threat.z;
    const len = Math.hypot(dx, dz) || 1;
    let kx = clamp(u.x + (dx / len) * stepDist, 4, WORLD_SIZE - 4);
    let kz = clamp(u.z + (dz / len) * stepDist, 4, WORLD_SIZE - 4);
    const moveClass = u.movementClass || (u.flying ? 'air' : u.maglev ? 'hover' : 'ground');
    if (
      this.sim.pathfinder?.isWorldWalkable &&
      !this.sim.pathfinder.isWorldWalkable(kx, kz, { movementClass: moveClass })
    ) {
      const safe = influenceMap?.findSafestTile?.(u.x, u.z, safeMinR, safeMaxR);
      if (safe) {
        kx = safe.x;
        kz = safe.z;
      } else {
        const hdx = home.x - u.x;
        const hdz = home.z - u.z;
        const hlen = Math.hypot(hdx, hdz) || 1;
        kx = clamp(u.x + (hdx / hlen) * fallbackDist, 4, WORLD_SIZE - 4);
        kz = clamp(u.z + (hdz / hlen) * fallbackDist, 4, WORLD_SIZE - 4);
      }
    }
    if (avoidCryo && Array.isArray(perceptionSnap?.knownCryoLeaks)) {
      const inCryo = perceptionSnap.knownCryoLeaks.some(
        (c) =>
          !c.sealed &&
          c.x !== undefined &&
          c.z !== undefined &&
          (c.steamTimer || 0) <= 0 &&
          dist2D(kx, kz, c.x, c.z) <= (c.radius || 4)
      );
      if (inCryo) {
        kx = clamp(u.x + (-dz / len) * cryoSidestepDist, 4, WORLD_SIZE - 4);
        kz = clamp(u.z + (dx / len) * cryoSidestepDist, 4, WORLD_SIZE - 4);
      }
    }
    return { x: kx, z: kz };
  }

  _handleFocusFireAndKiting(
    myUnits: AIUnitState[],
    visible: { units: VisibleEnemyLike[]; buildings: VisibleEnemyLike[] },
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): void {
    // Recheck after dispatch. A wave can start on this very decision.
    const goal = passageObjective(this.sim, this.team, this._activeCrisisState);
    let contacts = visible.units;
    if (goal && (visible.units.length || visible.buildings.length)) {
      const column: AIUnitState[] = [];
      const guards: AIUnitState[] = [];
      for (const u of myUnits) {
        (marchingToObjective(u, goal) ? column : guards).push(u);
      }
      if (column.length) {
        const targets = this._columnContacts(visible, goal);
        this._focusGroup(column, targets.units, targets.buildings, influenceMap, home, perceptionSnap);
      }
      myUnits = guards;
      if (guards.length)
        contacts = this._postContacts(visible.units, perceptionSnap?.myBuildings ?? this._myBuildingsBuf, goal);
    }
    if (myUnits.length) this._focusGroup(myUnits, contacts, visible.buildings, influenceMap, home, perceptionSnap);
  }

  private _focusGroup(
    myUnits: AIUnitState[],
    contacts: readonly VisibleEnemyLike[],
    buildings: readonly VisibleEnemyLike[],
    influenceMap: AIInfluenceMap | null | undefined,
    home: { x: number; z: number },
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): void {
    const allVisible = [...contacts, ...buildings];
    if (allVisible.length === 0) return;

    const mission = this._activeCrisisState;
    if (
      mission &&
      (mission.kind === 'wonder' || mission.kind === 'relic') &&
      Number.isFinite(mission.timeLeft) &&
      this.difficulty !== 'easy' &&
      this.sim.gameMode === 'skirmish'
    ) {
      myUnits = myUnits.filter(
        (unit) =>
          !this.lastWaveIds.has(unit.id) ||
          this.retreatingUnitIds.has(unit.id) ||
          this.activeDefendingIds.has(unit.id) ||
          !clearApproach(this.sim, mission, unit, buildings)
      );
    }

    // On the last approach, keep the column focused on the structure
    // ending the match. Local threat scoring would otherwise redirect the
    // entire force to pickets or turrets at the edge of the base.
    const objective = visibleCountdownTarget(buildings, this._activeCrisisState, perceptionSnap);
    if (objective) {
      const close = new Set<number>();
      const attack: number[] = [];
      for (const u of myUnits) {
        if (
          (!this.lastWaveIds.has(u.id) && this.sim.gameMode !== 'skirmish') ||
          !isCombatUnit(u) ||
          u.hasRelicId != null ||
          this.retreatingUnitIds.has(u.id) ||
          this.activeDefendingIds.has(u.id)
        )
          continue;
        if (!canFocusObjective(this.sim, u, objective)) continue;
        close.add(u.id);
        if (u.attackTargetId !== objective.id) attack.push(u.id);
      }
      if (attack.length) this.sim.issueAttack?.(attack, objective.id);
      if (close.size) myUnits = myUnits.filter((u) => !close.has(u.id));
    }

    const combatPool = myUnits.filter(
      (u) =>
        isCombatUnit(u) &&
        !this.retreatingUnitIds.has(u.id) &&
        !this.scoutingUnitIds.has(u.id) &&
        !(
          typeof u.attackTargetId === 'string' &&
          (u.attackTargetId.startsWith('choke:') ||
            u.attackTargetId.startsWith('bridge:') ||
            u.attackTargetId.startsWith('garrison:') ||
            u.attackTargetId.startsWith('maglev:'))
        ) &&
        u.hasRelicId == null &&
        (u.state === 'ATTACK_MOVE' || u.state === 'ATTACKING' || u.state === 'IDLE')
    );
    if (combatPool.length === 0) return;

    const kitingIds = new Set<number>();
    const now = this.sim.time || 0;

    // Dedicated Siege Strider blind-spot kiting (runs even for small groups; siege cannot fire inside its 5.5 minRange)
    if (this.difficulty !== 'easy' && contacts.length > 0) {
      for (let i = 0; i < combatPool.length; i++) {
        const u = combatPool[i];
        if (u.type !== 'siege') continue;
        const blindTrigger = (u.weapon?.minRange ?? 5.5) + 2.5;
        const found = this._findClosestVisibleUnit(u, contacts, blindTrigger);
        if (!found) continue;
        // Unanchor Ironbloom Siege Striders immediately if an enemy breaches their blind-spot safety buffer
        if (u.anchored || u.anchorTarget === true) {
          if (!this.sim.executeNetCommand?.(this.team, 'toggleAnchor', { unitIds: [u.id] })) {
            this.sim.toggleSiegeAnchor?.(this.team, [u.id]);
          }
          kitingIds.add(u.id);
          continue;
        }
        if ((this.kitingCooldowns.get(u.id) || 0) > now) {
          kitingIds.add(u.id);
          continue;
        }
        const pt = this._computeKiteRetreatPoint(
          u,
          found.enemy,
          6.5,
          4,
          8,
          6.0,
          5.5,
          true,
          home,
          influenceMap,
          perceptionSnap
        );
        kitingIds.add(u.id);
        this.kitingCooldowns.set(u.id, now + 0.85);
        this.sim.issueMove?.([u.id], pt.x, pt.z, { attackMove: false });
      }
    }

    const minFocusSquad =
      this.difficulty === 'hard' || this.difficulty === 'brutal' || this.difficulty === 'unfair' ? 2 : 4;
    if (combatPool.length < minFocusSquad) return;

    // Identify units in active engagement range (<= 22 tiles for long-range/air, <= 19 otherwise) of visible enemies
    const engaged: AIUnitState[] = [];
    for (let i = 0; i < combatPool.length; i++) {
      const u = combatPool[i];
      const engageRange = u.type === 'siege' || u.type === 'gunship' ? 23.5 : 19.0;
      for (let j = 0; j < allVisible.length; j++) {
        const e = allVisible[j];
        if (distSq2D(u.x, u.z, e.x, e.z) <= engageRange * engageRange) {
          engaged.push(u);
          break;
        }
      }
    }
    if (engaged.length < minFocusSquad) return;

    // Kiting micro for long-range railgun / skimmer / rocket / siege (+ Glassbone hit-and-run volley spacing on tank & skimmer)
    const teamFaction = this.sim?.teams?.[this.team]?.faction || this.sim?.teams?.[this.team]?.factionId || 'ironbloom';
    const isGlassbone = teamFaction === 'glassbone';
    if (this.usesRetreatMicro || isGlassbone) {
      for (let i = 0; i < engaged.length; i++) {
        const u = engaged[i];
        if (kitingIds.has(u.id) || u.anchored || u.anchorTarget === true) continue;
        const isGlassboneVolley = isGlassbone && GLASSBONE_VOLLEY_TYPES.has(u.type);
        if (!isGlassboneVolley && (!this.usesRetreatMicro || !KITER_TYPES.has(u.type))) continue;
        if ((this.kitingCooldowns.get(u.id) || 0) > now) continue;

        const uRange = u.weapon?.range || (u.type === 'skimmer' ? 12.5 : 11.5);
        const found = this._findClosestVisibleUnit(u, contacts, Infinity, (e, d) => {
          if (isSupportVehicle(e.type)) return false;
          const eRange = e.weapon?.range || 8;
          if (!isGlassboneVolley && eRange >= uRange - 2.0) return false;
          const triggerDist = isGlassboneVolley ? uRange * 0.85 : Math.min(7.5, eRange + 1.8);
          return d < triggerDist;
        });
        if (!found) continue;
        if (isGlassboneVolley) {
          if ((u.cooldown || 0) <= 0.35) continue;
        } else if ((u.cooldown || 0) <= 0.2 && found.dist > 5.2) {
          continue;
        }

        const pt = this._computeKiteRetreatPoint(
          u,
          found.enemy,
          5.2,
          3,
          7,
          4.5,
          4.5,
          HEAVY_CRYO_VEHICLES.has(u.type),
          home,
          influenceMap,
          perceptionSnap
        );

        kitingIds.add(u.id);
        this.kitingCooldowns.set(u.id, now + 0.9);
        this.sim.issueMove?.([u.id], pt.x, pt.z, { attackMove: false });
      }
    }

    // A single centroid can put two simultaneous fights on opposite sides
    // of the map under the same fire order. Keep focus fire local to each group.
    const groups: AIUnitState[][] = [];
    for (const u of engaged) {
      if (kitingIds.has(u.id)) continue;
      // Direct target orders clear queued waypoints. While crossing the map
      // the normal attack-move logic handles contacts and resumes the march.
      if (
        u.state === 'ATTACK_MOVE' &&
        this.lastWaveIds.has(u.id) &&
        !buildings.some((b) => b.type !== 'wall' && b.type !== 'wallgate' && distSq2D(u.x, u.z, b.x, b.z) < 26 * 26)
      )
        continue;
      const group = groups.find(([lead]) => distSq2D(u.x, u.z, lead.x, lead.z) <= 18 * 18);
      if (group) group.push(u);
      else groups.push([u]);
    }
    const siegeRole = (perceptionSnap?.siegeContext ?? getMonolithSiegeContext(this.sim, this.team))?.role ?? null;
    const isDefender = siegeRole === 'defender';
    const visibleCounterBattery = allVisible.filter((e) => !e.isDecoy && COUNTER_BATTERY_TARGETS.has(e.type));
    for (const group of groups) {
      if (group.length >= minFocusSquad) {
        this._focusLocalGroup(group, allVisible, visibleCounterBattery, home, isDefender, perceptionSnap);
      }
    }
  }

  private _focusLocalGroup(
    engaged: AIUnitState[],
    allVisible: VisibleEnemyLike[],
    visibleCounterBattery: VisibleEnemyLike[],
    home: { x: number; z: number },
    isDefender: boolean,
    perceptionSnap?: Partial<AIPerceptionSnapshot> | null
  ): void {
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < engaged.length; i++) {
      cx += engaged[i].x;
      cz += engaged[i].z;
    }
    cx /= engaged.length;
    cz /= engaged.length;

    // Pick highest-priority visible ground & air targets in range
    let bestGround: VisibleEnemyLike | null = null;
    let bestGroundScore = -Infinity;
    let bestAny: VisibleEnemyLike | null = null;
    let bestAnyScore = -Infinity;

    for (let i = 0; i < allVisible.length; i++) {
      const e = allVisible[i];
      if (distSq2D(e.x, e.z, cx, cz) > 26 * 26) continue;
      // Do not send the whole line through the enemy screen for a durable
      // flagship. Collapse exposed repairs first, then suppress nearby command.
      if (
        isSupportVehicle(e.type) &&
        !engaged.some((u) => distSq2D(u.x, u.z, e.x, e.z) <= ((u.weapon?.range ?? 10) + 2) ** 2)
      )
        continue;
      const score = this._scoreTargetPriority(e, cx, cz, perceptionSnap);
      if (score > bestAnyScore) {
        bestAnyScore = score;
        bestAny = e;
      }
      if (!e.flying && score > bestGroundScore) {
        bestGroundScore = score;
        bestGround = e;
      }
    }

    if (bestAny) {
      const aaIds: number[] = [];
      const groundIds: number[] = [];
      const targetOutsideWalls = dist2D(bestAny.x, bestAny.z, home.x, home.z) > 28;
      for (let i = 0; i < engaged.length; i++) {
        const u = engaged[i];
        // Citadel Defenders not part of a counter-sally must hold inside rather than chasing outer targets beyond weapon range
        if (
          isDefender &&
          targetOutsideWalls &&
          u.state === 'IDLE' &&
          !this.sallyUnitIds.has(u.id) &&
          !this.activeDefendingIds.has(u.id) &&
          dist2D(u.x, u.z, bestAny.x, bestAny.z) > (u.weapon?.range || 9)
        ) {
          continue;
        }
        // Combined-arms counter-battery hunt: gunship / skimmer / scout dive enemy siege, railgun, and artillery
        if (FLANK_HUNTER_TYPES.has(u.type) && visibleCounterBattery.length > 0) {
          let bestHunt: VisibleEnemyLike | null = null;
          let bestHuntScore = -Infinity;
          for (let j = 0; j < visibleCounterBattery.length; j++) {
            const e = visibleCounterBattery[j];
            const huntRange = u.type !== 'gunship' ? 22 : e.anchored && this.activeDefendingIds.has(u.id) ? 42 : 28;
            const d = dist2D(u.x, u.z, e.x, e.z);
            if (d > huntRange) continue;
            if (
              isDefender &&
              dist2D(e.x, e.z, home.x, home.z) > 36 &&
              !this.sallyUnitIds.has(u.id) &&
              !this.activeDefendingIds.has(u.id)
            ) {
              continue;
            }
            const roleBonus = u.type === 'gunship' ? 45 : 35;
            const sc = this._scoreTargetPriority(e, u.x, u.z, perceptionSnap) + roleBonus;
            if (sc > bestHuntScore) {
              bestHuntScore = sc;
              bestHunt = e;
            }
          }
          if (bestHunt) {
            if (u.attackTargetId !== bestHunt.id) {
              this.sim.issueAttack?.([u.id], bestHunt.id);
            }
            continue;
          }
        }
        if ((u.type === 'siege' || u.type === 'railgun') && (!bestAny.flying || u.weapon?.canHitAir)) {
          const uRange = (u.weapon?.range || (u.type === 'siege' ? 21.0 : 17.5)) + 0.8;
          const uMinRange = u.type === 'siege' ? (u.weapon?.minRange ?? 5.5) : 0;
          let bestStandoff: VisibleEnemyLike | null = null;
          let bestStandoffScore = -Infinity;
          for (let j = 0; j < allVisible.length; j++) {
            const e = allVisible[j];
            if (e.flying && !u.weapon?.canHitAir) continue;
            const d = dist2D(u.x, u.z, e.x, e.z);
            if (d > uRange || (uMinRange > 0 && d < uMinRange - 0.2)) continue;
            const fortifyBonus =
              u.type === 'siege' &&
              (e.type === 'artillery' ||
                e.type === 'obelisk' ||
                e.type === 'aegis_dome' ||
                e.type === 'turret' ||
                e.type === 'wallturret')
                ? 22
                : 0;
            const sc = this._scoreTargetPriority(e, u.x, u.z, perceptionSnap) + fortifyBonus;
            if (sc > bestStandoffScore) {
              bestStandoffScore = sc;
              bestStandoff = e;
            }
          }
          if (bestStandoff) {
            if (u.attackTargetId !== bestStandoff.id) {
              this.sim.issueAttack?.([u.id], bestStandoff.id);
            }
            continue;
          }
        }
        const target: VisibleEnemyLike | null = !bestAny.flying || u.weapon?.canHitAir ? bestAny : bestGround;
        if (!target || u.attackTargetId === target.id) continue;
        const reach = u.weapon?.range ?? 10;
        const range = u.state === 'IDLE' && !this.activeDefendingIds.has(u.id) ? reach + 2 : Math.max(reach, 20);
        if (distSq2D(u.x, u.z, target.x, target.z) > range * range) continue;
        if (target === bestAny) aaIds.push(u.id);
        else groundIds.push(u.id);
      }
      if (aaIds.length > 0) this.sim.issueAttack?.(aaIds, bestAny.id);
      if (groundIds.length > 0 && bestGround) this.sim.issueAttack?.(groundIds, bestGround.id);
    }
  }
}
