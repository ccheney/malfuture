/**
 * Cognitive AI 2.0 — Layer 1: Strict Fog-of-War Perception & Belief Model.
 *
 * Fairness invariants:
 * - Live vision is computed strictly via `sim.updateTeamFog(team)` (or `sim.teamFogs[team]`).
 * - Zero direct reading of enemy units or buildings outside Fog of War.
 * - Respects Stealth Bio-Park / Cryo steam concealment (`sim.hazards.isUnitConcealed`)
 *   and Sleeper Ambush Pod stealth (`sim.sleepers.isVisibleToTeam`).
 * - Exposed Singularity Relics (`r.exposed || r.carrierId != null`) are global intel as designed.
 */

import { isSupportVehicle } from '../sim/supportOrders.js';
import { forEachWorldRadiusTile } from '../worldSystemHelpers.js';
import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
import type { SimUnitState } from '../simulation.js';
import { BUILDINGS, UNITS, REPAIR_CONFIG, SIM_DT, resolveBuildingDef, resolveUnitDef } from '../config.js';
import { isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import { normalizeNomadicCrystalAmount } from '../crystalSim.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import type {
  BuildingDef,
  BuildingState,
  CitadelBreachPhase,
  CoverField,
  CrossingKind,
  DoomsdayTelemetryState,
  EntityLossRecord,
  FindPathWorldFn,
  GauntletCheckpoint,
  GauntletObjective,
  MonolithSiegeState,
  SiegeRole,
  TeamState,
  UnitDef,
  UnitState,
} from '../types.js';
import { LOGISTICS } from '../sim/logisticsConfig.js';
import {
  AEGIS_SHIELD_MAX_HP,
  LEVIATHAN_AURA_RADIUS,
  LEVIATHAN_ARMOR_MULT,
  LEVIATHAN_DAMAGE_MULT,
} from '../strategySystem.js';
import { forEachMapTile, isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import type { WonderAttempt } from './wonderCapture.js';
import { countBuildingThreat, countUnitThreat, EnemyIntel, type CounterIntel } from './enemyIntel.js';
import { BattleMemory, type BattleOpening } from './battleOpenings.js';

export type { CounterIntel, RivalIntel } from './enemyIntel.js';

export const PERCEPTION_UPDATE_INTERVAL = 0.5;
export const UNIT_MEMORY_DECAY_SEC = 16.0;
export const DAMAGE_ALERT_DECAY_SEC = 8.0;

export interface AIDifficultyConfig {
  id?: string;
  label?: string;
  unfair?: boolean;
  incomeMult?: number;
  buildRateMult?: number;
  waveScale?: number;
  thinkInterval?: number;
  openingDelaySec?: number;
  unitProdCooldown?: number;
  maxCombatUnits?: number;
  minEarlyDefenders?: number;
  minWaveSize?: number;
  garrisonReserve?: number;
  scoutGraceSec?: number;
  attackGraceSec?: number;
  scoutInterval?: number;
  waveCooldownSec?: number;
  allowEarlyHarass?: boolean;
  harvRaidChance?: number;
  usesPowers?: boolean;
  maxRefineries?: number;
  maxExtractors?: number;
  targetHarvesters?: number;
  maxWalls?: number;
  maxWallTurrets?: number;
  maxTurrets?: number;
  allowFactoryAfterSec?: number;
  allowTech?: boolean;
  usesCounters?: boolean;
  usesRetreatMicro?: boolean;
  capturesRelays?: boolean;
  maxRelays?: number;
}

export interface AIFogLike {
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
  isVisible?: (tx: number, tz: number) => boolean;
  isExplored?: (tx: number, tz: number) => boolean;
}

export interface AITeamState extends Partial<TeamState> {
  /** The local commander's own note on capturing a hostile Wonder. Replay keyframes carry it. */
  _wonderAttempt?: WonderAttempt;
  factionId?: string;
  defeated?: boolean;
  credits?: number;
  alloy?: number;
  alloyIncome?: number;
  vtxRelayIncome?: number;
  storageCap?: number;
  alloyStorageCap?: number;
  powerProduced?: number;
  powerConsumed?: number;
  lowPower?: boolean;
  readyBuilding?: string | null;
}

export interface AIUnitState extends Partial<UnitState> {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  garrisonedIn?: number | string | null;
  attackTargetId?: number | string | null;
  waypoints?: ReadonlyArray<{ x: number; z: number }>;
  towingTargetId?: number | null;
  cooldown?: number;
  isMcv?: boolean;
  isLeviathan?: boolean;
  relicExposed?: boolean;
  hover?: boolean;
  selfRepairCooldown?: number;
  hitFlash?: number;
  anchorTarget?: boolean;
  morphing?: boolean;
}

export interface AIBuildingState extends Partial<BuildingState> {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  stealthed?: boolean;
  wonderStage?: number;
  rocketStage?: string;
  poweredOff?: boolean;
  empTimer?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  shieldMaxHp?: number;
  selfRepairCooldown?: number;
  hitFlash?: number;
}

export interface AISalvageNode {
  id?: number;
  tx: number;
  tz: number;
  x?: number;
  z?: number;
  owner?: number;
  captureTeam?: number;
  captureProgress?: number;
}

export interface AIScrapField {
  id?: number | string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  amount?: number;
  maxAmount?: number;
}

export interface AIRelicRecord {
  id: number;
  x: number;
  z: number;
  exposed?: boolean;
  carrierId?: number | null;
  carrierTeam?: number;
  socketBuildingId?: number | null;
  socketTeam?: number;
  cooldown?: number;
}

export interface AICacheRecord {
  id: number;
  kind?: string;
  x: number;
  z: number;
  isDropPod?: boolean;
  armed?: boolean;
  collected?: boolean;
}

export interface AIVaultRecord {
  id: number;
  x: number;
  z: number;
  unlocked?: boolean;
  cracked?: boolean;
  crackedByTeam?: number;
}

export interface AINeutralGuardRecord {
  id: number;
  type?: string;
  x: number;
  z: number;
  hp: number;
  maxHp?: number;
  vaultId?: number;
}

export interface AIHazardRecord {
  id?: number | string;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  radius?: number;
  suppressed?: boolean;
  tappedByTeam?: number;
  steamTimer?: number;
  sealed?: boolean;
  pumpX?: number;
  pumpZ?: number;
  hp?: number;
  maxHp?: number;
  destroyed?: boolean;
  empRadius?: number;
  eruptionTimer?: number;
  eruptionInterval?: number;
}

export interface AISleeperRecord {
  id: number;
  team: number;
  x: number;
  z: number;
  state?: string;
  buildingId?: number | null;
  blastRadius?: number;
}

export interface AILandmarkRecord {
  id: number | string;
  type?: string;
  x: number;
  z: number;
  owner?: number;
}

export interface AIBridgeRecord {
  id: number | string;
  kind?: CrossingKind;
  x: number;
  z: number;
  kioskX?: number;
  kioskZ?: number;
  state?: string;
  hp?: number;
  maxHp?: number;
  holoTeam?: number;
}

export interface AIGarrisonRecord {
  id: number | string;
  type?: string;
  x: number;
  z: number;
  owner?: number;
  hp?: number;
  maxHp?: number;
  maxOccupants?: number;
  occupants?: unknown[];
  occupantCount?: number;
  destroyed?: boolean;
}

export interface AIChokeRecord {
  id: number | string;
  kind?: CrossingKind;
  type?: string;
  x: number;
  z: number;
  state?: string;
  hp?: number;
  maxHp?: number;
  debrisHp?: number;
  debrisMaxHp?: number;
}

export interface AINomadicConfigLike {
  depletionRate?: string;
  suddenDeathMcv?: boolean;
  maxYardCount?: number;
  buildingCap?: number;
  packDurationSec?: number;
  salvageRefundMult?: number;
}

export interface AIGauntletSkydropLike {
  id: number;
  team: number;
  x: number;
  z: number;
  remainingSec: number;
  squad: string[];
}

export interface AIGauntletRawSnapshot {
  active?: boolean;
  objectives?: Array<Partial<GauntletObjective>>;
  checkpoints?: Array<Partial<GauntletCheckpoint>>;
  pendingSkydrops?: AIGauntletSkydropLike[];
  outcome?: string;
}

export interface AINomadicOasisLike {
  id?: number | string;
  x: number;
  z: number;
  exposed?: boolean;
  pinged?: boolean;
}

export interface AISimulationLike {
  legends?: { bound(id: number): boolean };
  aiControllers?: readonly unknown[];
  tick?: number;
  _recentLosses?: readonly EntityLossRecord[];
  seed?: number;
  time?: number;
  gameOver?: boolean;
  gameMode?: string;
  nomadicConfig?: AINomadicConfigLike | null;
  nomadic?: {
    active?: boolean;
    reserveScale?: number;
    config?: AINomadicConfigLike;
    activeOases?: AINomadicOasisLike[];
    oases?: AINomadicOasisLike[];
    isCreepingCataclysmEnabled?: () => boolean;
    getTeamCampSec?: (team: number) => number;
    yardCampAnchors?: Record<number, { x: number; z: number; campSec: number }>;
    getState?: () => {
      active?: boolean;
      reserveScale?: number;
      config?: AINomadicConfigLike;
      activeOases?: AINomadicOasisLike[];
    };
  } | null;
  siegeConfig?: {
    variant?: string;
    difficulty?: string;
  } | null;
  waveSurvival?: {
    active?: boolean;
    getSnapshot?: () => {
      active?: boolean;
      wave: number;
      targetWaves?: number | null;
      phase: string;
      variant?: string;
      threatClass?: string;
      isBossWave?: boolean;
      activePortals?: Array<{
        id: string;
        name?: string;
        tx?: number;
        tz?: number;
        x?: number;
        z?: number;
        sector?: string;
        laneTag?: string;
      }>;
      compositionPreview?: Array<{ unitType: string; count: number; veterancy?: number }> | null;
      timeToNextWave?: number;
      nextWaveSec?: number;
      remainingHostiles?: number;
      activeEvent?: string | null;
    };
  } | null;
  tacticalGauntlet?: {
    active?: boolean;
    pendingSkydrops?: AIGauntletSkydropLike[];
    getSnapshot?: () => AIGauntletRawSnapshot;
    getState?: () => AIGauntletRawSnapshot;
  } | null;
  ionStormActive?: boolean;
  acidSurgeActive?: boolean;
  alertPings?: Array<{
    id?: number | string;
    kind?: string;
    x?: number;
    z?: number;
    team?: number;
    label?: string;
    cue?: string | null;
    time?: number;
    life?: number;
  }>;
  _lastAlertPing?: {
    x?: number;
    z?: number;
    team?: number;
    kind?: string;
    label?: string;
    cue?: string | null;
    time?: number;
  } | null;
  alerts?: Array<{ type?: string; message?: string; x?: number; z?: number; team?: number; time?: number }>;
  monolithSiege?: {
    active?: boolean;
    clockRemainingSec?: number;
    siegeDurationSec?: number;
    getState?: () => MonolithSiegeState;
  } | null;
  superweaponConfig?: {
    economyPace?: string;
    catalystCap?: number | 'unlimited';
    catalystCooldownSec?: number;
    wonderCountdownSec?: number;
    globalTelemetry?: boolean;
  } | null;
  doomsday?: {
    active?: boolean;
    config?: {
      economyPace?: string;
      catalystCap?: number | 'unlimited';
      catalystCooldownSec?: number;
      wonderCountdownSec?: number;
      globalTelemetry?: boolean;
    };
    pendingStrikes?: Array<{ id: number; team: number; x: number; z: number; delayRemaining: number }>;
    getCatalystCapLimit?: () => number | null;
    getState?: (viewerTeam?: number) => DoomsdayTelemetryState;
  } | null;
  mutators?: {
    bridges?: boolean;
    sacredVictory?: boolean;
    sceneRules?: boolean;
    [key: string]: unknown;
  };
  teams?: AITeamState[];
  units?: AIUnitState[];
  unitById?: ReadonlyMap<number, AIUnitState>;
  buildings?: AIBuildingState[];
  salvageNodes?: AISalvageNode[];
  scrapFields?: AIScrapField[];
  scrapCrates?: Array<{ id: number; x: number; y?: number; z: number; amount?: number; life?: number }>;
  wreckage?: Array<{ id: number; x: number; z: number }>;
  orbitalSats?: Array<{
    passesRemaining?: number;
    launchingRockets?: Array<{ satsDeployed?: boolean }>;
  } | null>;
  stats?: Array<{ earned?: number; kills?: number; buildingsBuilt?: number; [key: string]: number | undefined }>;
  rng?: { next?: () => number };
  fog?: AIFogLike | null;
  teamFogs?: Array<AIFogLike | null>;
  updateTeamFog?: (team: number) => AIFogLike | null;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
  map?: {
    size?: number;
    seed?: number;
    biomes?: Uint8Array;
    walkGrid?: Uint8Array;
    initialCrystals?: Array<{ tx: number; tz: number; amount: number; variant?: number }>;
    spawns?: Array<{ tx: number; tz: number; x?: number; z?: number; [key: string]: unknown }>;
    roleSpawns?: {
      defender?: Array<{ tx: number; tz: number; x?: number; z?: number; [key: string]: unknown }>;
      attacker?: Array<{ tx: number; tz: number; x?: number; z?: number; [key: string]: unknown }>;
    };
    tileToWorld?: (tx: number, tz: number) => { x: number; z: number };
    geoVents?: AIHazardRecord[];
    stealthParks?: AIHazardRecord[];
    cryoLeaks?: AIHazardRecord[];
    streetTransformers?: AIHazardRecord[];
    coverFields?: CoverField[];
    worldGraph?: {
      links?: Array<{
        id?: number;
        cls?: string;
        state?: string;
        path?: Array<[number, number]>;
        crossings?: Array<{ bridgeId?: string }>;
      }>;
    };
  } | null;
  crystalSim?: {
    amount?: Uint16Array | Uint8Array;
    variant?: Uint8Array;
    activeCrystalTiles?: Int32Array;
    activeCrystalCount?: number;
  } | null;
  pathfinder?: {
    findPathWorld?: FindPathWorldFn;
    buildingGrid?: Uint8Array;
    hasLineOfSight?: (ax: number, az: number, bx: number, bz: number, options: { teamId: number }) => boolean;
    isWorldWalkable?: (wx: number, wz: number, opts?: { teamAlliance?: number; movementClass?: string }) => boolean;
  } | null;
  relics?: {
    relics?: AIRelicRecord[];
    dropBunkerCooldowns?: Record<number, number>;
    ascendance?: {
      active?: boolean;
      team?: number;
      alliance?: number;
      timeLeft?: number;
      duration?: number;
      totalCores?: number;
    } | null;
    getTeamBonuses?: (team: number) => {
      apexProtocol?: boolean;
      dropBunkerUnlocked?: boolean;
      dropBunkerReady?: boolean;
      faction?: string;
      [key: string]: unknown;
    } | null;
    canUseDropBunker?: (team: number) => boolean;
    triggerDropBunker?: (team: number, wx: number, wz: number) => boolean;
    getHudSummary?: () => { teamCounts?: Record<number, number> } | null;
  } | null;
  caches?: {
    caches?: AICacheRecord[];
    vaults?: AIVaultRecord[];
    neutralEntities?: AINeutralGuardRecord[];
  } | null;
  hazards?: {
    geoVents?: AIHazardRecord[];
    stealthParks?: AIHazardRecord[];
    cryoLeaks?: AIHazardRecord[];
    streetTransformers?: AIHazardRecord[];
    coverFields?: CoverField[];
    isUnitConcealed?: (unit: never, team: number) => boolean;
    sealCryoLeak?: (engineer: unknown, leakId?: number | string | null) => unknown;
  } | null;
  sleepers?: {
    sleepers?: AISleeperRecord[];
    isVisibleToTeam?: (target: never, team: number) => boolean;
  } | null;
  disasters?: {
    activeDisaster?: {
      type?: string;
      phase?: string;
      x: number;
      z: number;
      wx?: number;
      wz?: number;
      radius?: number;
    } | null;
    ionStormActive?: boolean;
    acidSurgeActive?: boolean;
    crashedHulks?: Array<{ id: number; x: number; z: number; scrapped?: boolean }>;
  } | null;
  worldMechanics?: {
    techLandmarks?: AILandmarkRecord[];
    bridges?: AIBridgeRecord[];
    garrisons?: AIGarrisonRecord[];
    collapsibleChokes?: AIChokeRecord[];
    sacredSites?: Array<
      | {
          id?: number | string;
          tx?: number;
          tz?: number;
          x?: number;
          z?: number;
          owner?: number;
          captureTeam?: number;
          captureProgress?: number;
        }
      | Record<string, unknown>
    >;
    sacredVictory?: {
      active?: boolean;
      team?: number;
      alliance?: number;
      timeLeft?: number;
      duration?: number;
    } | null;
    maglev?: {
      train?: unknown;
      active?: boolean;
      waystations?: Array<{
        id?: number | string;
        x: number;
        z: number;
        owner?: number;
        captureTeam?: number;
        captureProgress?: number;
        passCooldown?: number;
      }>;
      cargoDrops?: Array<{
        id?: number | string;
        x: number;
        z: number;
        alloy?: number;
        collected?: boolean;
      }>;
    } | null;
    waystations?: Array<{
      id?: number | string;
      x: number;
      z: number;
      owner?: number;
      captureTeam?: number;
      captureProgress?: number;
      passCooldown?: number;
    }>;
    hasSkydropPad?: (team: number) => boolean;
    skydropCooldowns?: Record<number, number>;
  } | null;
  strategy?: {
    marketPrice?: number;
    ugvPatrol?: { isOnPatrol: (unitId: number) => boolean };
    doctrines?: Record<number, unknown>;
    directives?: Record<number, { activeTimer: number; cooldownTimer: number } | undefined>;
    shieldDomes?: Map<number, { buildingId: number; team: number; shieldHp: number; maxShieldHp: number }>;
    wonderStages?: Record<number, number>;
    wonderVictory?: {
      active?: boolean;
      team: number;
      alliance?: number;
      buildingId?: number | null;
      timeLeft?: number;
      duration?: number;
    } | null;
    bounties?: Record<number, { contributors?: Record<number, number> } | undefined>;
    getDiplomacy?: (teamA: number, teamB: number) => string;
    isBuildingLockedDown?: (building: never) => boolean;
    getDirectiveBonuses?: (team: number) => { researchCostMult?: number } | null;
    isDirectiveUnlocked?: (team: number, edictId: string) => boolean;
    harpoonTarget?: (rig: unknown, targetId: number) => unknown;
  } | null;
  getEffectiveCost?: (team: number, baseCost: number, kind?: 'unit' | 'building' | 'other') => number;
  getInfluenceSources?: (
    team: number
  ) => Array<{ tx: number; tz: number; radiusTiles?: number; kind?: string; sourceType?: string }>;
  isInBuildInfluence?: (team: number, tx: number, tz: number, w?: number, h?: number) => boolean;
  getPopUsage?: (team: number) => { used?: number; queued?: number; cap?: number; maxCap?: number } | null;
  isMcvPopCapExempt?: (team: number, type: string) => boolean;
  hasPrereqs?: (team: number, prereq: string[]) => boolean;
  canPlaceBuilding?: (team: number, type: string, tx: number, tz: number) => boolean;
  placeBuilding?: (team: number, type: string, tx: number, tz: number) => AIBuildingState | null | false;
  canQueueProduction?: (team: number, category: string, type: string) => boolean;
  queueProduction?: (team: number, category: string, type: string) => boolean;
  cancelProduction?: (team: number, category: string, index?: number) => boolean;
  canQueueResearch?: (team: number, id: string) => boolean;
  queueResearch?: (team: number, id: string) => boolean;
  upgradeYard?: (team: number, buildingId: number) => boolean;
  upgradeSilo?: (team: number, buildingId: number) => boolean;
  upgradeFacility?: (team: number, buildingId: number) => boolean;
  startPackYard?: (team: number, buildingId: number) => boolean;
  sellBuilding?: (team: number, buildingId: number) => boolean;
  canDeployMcvAt?: (team: number, tx: number, tz: number, ignoreUnitId?: number | null) => boolean;
  deployMcv?: (team: number, unitId: number) => AIBuildingState | boolean | null;
  launchpadAction?: (
    team: number,
    buildingId: number | null | undefined,
    action: 'build_rocket' | 'build_sat' | 'launch'
  ) => boolean;
  repairBuilding?: (team: number, buildingId: number) => boolean;
  issueMove?: (unitIds: number[], wx: number, wz: number, opts?: { attackMove?: boolean; queue?: boolean }) => void;
  issueAttack?: (unitIds: number[], targetId: number | string) => void;
  _getEffectiveRange?(team: number, weapon: NonNullable<UnitState['weapon']>, attacker: SimUnitState): number;
  issueEngineerAction?: (unitIds: number[], buildingId: number) => void;
  castPower?: (team: number, powerId: string, wx: number, wz: number) => boolean;
  executeNetCommand?: (team: number, cmd: string, payload?: Record<string, unknown>) => boolean;
  toggleSiegeAnchor?: (team: number, unitIds: number | readonly number[]) => boolean;
  startChitinMorph?: (team: number, unitIds: number | readonly number[], morphType: string) => boolean;
}

export interface KnownEnemyBuilding {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  w: number;
  h: number;
  lastSeen: number;
  isDefense: boolean;
  isProduction: boolean;
  isYard: boolean;
  hpEst: number;
  maxHp: number;
  shieldHpEst?: number;
  maxShieldHp?: number;
  poweredOff?: boolean;
  empDisabled?: boolean;
  constructing?: boolean;
  wonderStage?: number;
}

export interface KnownEnemyUnit {
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  flying: boolean;
  movementClass: string;
  lastSeen: number;
  threatValue: number;
  hpEst: number;
  maxHp: number;
  isHarvester: boolean;
  isMcv?: boolean;
  isDecoy?: boolean;
  inCover?: boolean;
  coverDamageMult?: number;
}

export interface KnownNeutralGuard {
  id: number;
  type: string | undefined;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  lastSeen: number;
}

export interface ObservedThreats {
  air: number;
  swarm: number;
  heavy: number;
  walls: number;
  infantry: number;
  hover: number;
  sleepers: number;
  siege?: number;
}

export interface InferredSpawn {
  x: number;
  z: number;
  tx: number;
  tz: number;
  spawnIndex: number;
  likelihood: number;
  explored: boolean;
  confirmed: boolean;
  kind: string;
}

export interface InferredBase {
  x: number;
  z: number;
  tx: number;
  tz: number;
  team?: number;
  buildingCount?: number;
  hasYard?: boolean;
  spawnIndex?: number;
  likelihood: number;
  explored: boolean;
  confirmed: boolean;
  kind: string;
}

export interface DamageAlertEvent {
  x: number;
  z: number;
  severity: number;
  time: number;
  entityId: number;
}

export interface KnownRelic {
  id: number;
  x: number;
  z: number;
  carrierId: number | null;
  carrierTeam: number;
  socketBuildingId: number | null;
  socketTeam: number;
  exposed: boolean;
  visible: boolean;
  cooldown: number;
  lastSeen: number;
}

export interface KnownCache {
  id: number;
  kind?: string;
  x: number;
  z: number;
  isDropPod: boolean;
  armed: boolean;
  collected: boolean;
  unlocked: boolean;
  lastSeen: number;
}

export interface KnownVault {
  id: number;
  x: number;
  z: number;
  unlocked: boolean;
  cracked: boolean;
  crackedByTeam: number;
  guardCount: number;
  lastSeen: number;
}

export interface KnownGeoVent {
  id: number | string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  radius: number;
  suppressed: boolean;
  tappedByTeam: number;
  eruptionTimer?: number;
  lastSeen: number;
}

export interface KnownStealthPark {
  id: number | string;
  x: number;
  z: number;
  radius: number;
  lastSeen: number;
}

export interface KnownCryoLeak {
  id: number | string;
  x: number;
  z: number;
  radius: number;
  steamTimer: number;
  sealed: boolean;
  pumpX: number;
  pumpZ: number;
  lastSeen: number;
}

export interface KnownTransformer {
  id: number | string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  empRadius: number;
  lastSeen: number;
}

export interface KnownRelay {
  id: number | string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  lastSeen: number;
}

export interface KnownLandmark {
  id: number | string;
  type?: string;
  x: number;
  z: number;
  owner: number;
  lastSeen: number;
}

export interface KnownGarrison {
  id: number | string;
  type: string;
  x: number;
  z: number;
  owner: number;
  occupantCount: number;
  maxOccupants: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  lastSeen: number;
}

export interface KnownBridge {
  id: number | string;
  kind: CrossingKind;
  x: number;
  z: number;
  kioskX: number;
  kioskZ: number;
  state: string;
  hp: number;
  maxHp: number;
  holoTeam: number;
  lastSeen: number;
}

export interface KnownChoke {
  id: number | string;
  kind: CrossingKind;
  type: string;
  x: number;
  z: number;
  state: string;
  hp: number;
  maxHp: number;
  debrisHp: number;
  lastSeen: number;
}

export interface KnownCoverField {
  id: string;
  siteId: string;
  kitId: string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  radius: number;
  damageMult: number;
  lastSeen: number;
}

export interface KnownSacredSite {
  id: number | string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  lastSeen: number;
}

export interface KnownWaystation {
  id: number | string;
  x: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  passCooldown: number;
  lastSeen: number;
}

export interface KnownCargoDrop {
  id: number | string;
  x: number;
  z: number;
  alloy: number;
  lastSeen: number;
}

export interface KnownScrapField {
  id: number | string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  amount: number;
  lastSeen: number;
}

export interface KnownWreckage {
  id: number;
  x: number;
  z: number;
  lastSeen: number;
}

export interface KnownCrashedHulk {
  id: number;
  x: number;
  z: number;
  scrapped: boolean;
  lastSeen: number;
}

export interface MonolithSiegeContext {
  active: boolean;
  role: SiegeRole;
  clockRemainingSec: number;
  siegeDurationSec: number;
  clockPctRemaining: number;
  urgency: number;
  breachPhase: CitadelBreachPhase;
  outerBaileyPct: number;
  innerKeepPct: number;
}

/**
 * Read-only public Monolith Siege HUD/mode telemetry for a team.
 * Never exposes Citadel coordinates or any unscouted unit/building state.
 */
export function getMonolithSiegeContext(
  sim: AISimulationLike | null | undefined,
  teamId: number
): MonolithSiegeContext | null {
  if (!sim || sim.gameMode !== 'monolith_siege') return null;
  const role = sim.teams?.[teamId]?.siegeRole;
  if (role !== 'attacker' && role !== 'defender') return null;

  const ms = sim.monolithSiege;
  const state = typeof ms?.getState === 'function' ? ms.getState() : null;
  const duration = Math.max(
    1,
    state?.siegeDurationSec ?? (typeof ms?.siegeDurationSec === 'number' ? ms.siegeDurationSec : 1200)
  );
  const remaining = clamp(
    state?.clockRemainingSec ?? (typeof ms?.clockRemainingSec === 'number' ? ms.clockRemainingSec : duration),
    0,
    duration
  );
  const clockPctRemaining = clamp(remaining / duration, 0, 1);
  const integrity = state?.integrity;
  return {
    active: state?.active ?? ms?.active ?? true,
    role,
    clockRemainingSec: remaining,
    siegeDurationSec: duration,
    clockPctRemaining,
    urgency: clamp(1 - clockPctRemaining, 0, 1),
    breachPhase: integrity?.phase ?? 'intact',
    outerBaileyPct: integrity?.outerBaileyPct ?? 1,
    innerKeepPct: integrity?.innerKeepPct ?? 1,
  };
}

export interface NomadicLocalReserves {
  homeX: number;
  homeZ: number;
  vitrixRemaining: number;
  vitrixBaseline: number;
  vitrixPct: number;
  scrapRemaining: number;
  scrapBaseline: number;
  scrapPct: number;
  combinedPct: number;
  depleted: boolean;
}

export interface KnownOasisPing {
  id: string | number;
  x: number;
  z: number;
  kind: string;
  label: string;
  time: number;
  explored: boolean;
  exploredAt: number;
}

export interface NomadicPerceptionIntel {
  active: boolean;
  suddenDeathMcv: boolean;
  maxYardCount: number;
  buildingCap: number;
  salvageRefundMult: number;
  packDurationSec: number;
  hasYard: boolean;
  hasMcv: boolean;
  yardCount: number;
  mcvCount: number;
  nonWallBuildingCount: number;
  localReserves: NomadicLocalReserves | null;
  knownOasisPings: KnownOasisPing[];
  spottedEnemyMcvs: KnownEnemyUnit[];
  ownMcvThreatened: boolean;
  ownMcvThreatPos: { x: number; z: number } | null;
  stagnantCampSec: number;
}

export type NomadicIntelSnapshot = NomadicPerceptionIntel;

export type RelicLike = KnownRelic;

export interface WonderPingTarget {
  x: number;
  z: number;
  team: number;
  time: number;
}

export interface WaveSurvivalPortalIntel {
  id: string;
  name?: string;
  tx?: number;
  tz?: number;
  x: number;
  z: number;
  sector?: string;
  laneTag?: string;
}

export interface WaveSurvivalCompositionItem {
  unitType: string;
  count: number;
  veterancy?: number;
}

export interface WaveSurvivalPerceptionIntel {
  active: boolean;
  wave: number;
  targetWaves: number | null;
  phase: string;
  variant: string;
  threatClass: string;
  isBossWave: boolean;
  activePortals: WaveSurvivalPortalIntel[];
  compositionPreview: WaveSurvivalCompositionItem[] | null;
  nextWaveSec: number;
  remainingHostiles: number;
  activeEvent: string | null;
}

export interface GauntletObjectiveIntel {
  id: string;
  label: string;
  priority: string;
  kind: string;
  completed: boolean;
  failed?: boolean;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  radius?: number;
  sectorId?: string;
  targetBuildingType?: string;
  targetBuildingTypes?: string[];
  targetBuildingIds?: number[];
}

export interface GauntletCheckpointIntel {
  id: string;
  label?: string;
  x: number;
  z: number;
  radius: number;
  reached: boolean;
  grantNanoKit?: boolean;
}

export interface GauntletSkydropIntel {
  id: number;
  team: number;
  x: number;
  z: number;
  remainingSec: number;
  squad: string[];
}

export interface GauntletPerceptionIntel {
  active: boolean;
  objectives: GauntletObjectiveIntel[];
  checkpoints: GauntletCheckpointIntel[];
  pendingSkydrops: GauntletSkydropIntel[];
  outcome?: string;
}

export interface DoomsdayEnemySummary {
  team: number;
  cannonCount: number;
  totalCannonCount: number;
  constructingCannonCount: number;
  readyCannonCount: number;
  onlineCannonCount: number;
  lowPower: boolean;
  wonderStage: number;
  wonderCountdownRemaining: number | null;
  hasUnrevealedLauncher: boolean;
  hasUnrevealedWonder: boolean;
  revealedLaunchers: Array<{ buildingId: number; x: number; z: number; status: string }>;
  revealedWonders: Array<{ buildingId: number; x: number; z: number; stage: number }>;
}

export interface DoomsdayPerceptionIntel {
  active: boolean;
  economyPace: string;
  catalystCapLimit: number | null;
  catalystCooldownSec: number;
  wonderCountdownSec: number;
  globalTelemetry: boolean;
  ownCannonCount: number;
  ownReadyCannonCount: number;
  ownConstructingCannonCount: number;
  ownOnlineCannonCount: number;
  ownNextReadySec: number | null;
  ownAegisCount: number;
  ownWonderCount: number;
  ownWonderStage: number;
  incomingThreatStrikes: Array<{ id: number; team: number; x: number; z: number; delayRemaining: number }>;
  enemies: DoomsdayEnemySummary[];
  enemyHasUnrevealedSuperweapon: boolean;
  enemyHasActiveCountdown: boolean;
  knownEnemyShieldDomes: KnownEnemyBuilding[];
  knownEnemyPowerPlants: KnownEnemyBuilding[];
  knownEnemySuperweapons: KnownEnemyBuilding[];
  knownEnemyWonders: KnownEnemyBuilding[];
}

export interface AIPerceptionSnapshot {
  time: number;
  team: number;
  fog: AIFogLike | null;
  siegeContext?: MonolithSiegeContext | null;
  nomadicIntel?: NomadicPerceptionIntel | null;
  doomsdayIntel?: DoomsdayPerceptionIntel | null;
  waveSurvivalIntel?: WaveSurvivalPerceptionIntel | null;
  gauntletIntel?: GauntletPerceptionIntel | null;
  wonderPingTarget: WonderPingTarget | null;
  ionStormActive: boolean;
  acidSurgeActive: boolean;
  myBuildings: AIBuildingState[];
  myUnits: AIUnitState[];
  knownEnemyBuildings: Map<number, KnownEnemyBuilding>;
  knownEnemyUnits: Map<number, KnownEnemyUnit>;
  knownNeutralGuards: Map<number, KnownNeutralGuard>;
  observedThreats: ObservedThreats;
  counterIntel?: CounterIntel;
  battleOpenings?: readonly BattleOpening[];
  inferredEnemySpawns: InferredSpawn[];
  inferredEnemyBases: InferredBase[];
  exposedRelics: KnownRelic[];
  visibleRelics: KnownRelic[];
  knownRelics: KnownRelic[];
  knownRelays: KnownRelay[];
  knownGeoVents: KnownGeoVent[];
  knownStealthParks: KnownStealthPark[];
  knownCryoLeaks: KnownCryoLeak[];
  knownTransformers: KnownTransformer[];
  knownCaches: KnownCache[];
  knownVaults: KnownVault[];
  knownLandmarks: KnownLandmark[];
  knownGarrisons: KnownGarrison[];
  knownBridges: KnownBridge[];
  knownChokes: KnownChoke[];
  knownCoverFields: KnownCoverField[];
  knownSacredSites: KnownSacredSite[];
  knownWaystations: KnownWaystation[];
  knownCargoDrops: KnownCargoDrop[];
  knownScrapFields: KnownScrapField[];
  knownWreckage: KnownWreckage[];
  knownCrashedHulks: KnownCrashedHulk[];
  underAttack: boolean;
  baseThreatPos: { x: number; z: number } | null;
  recentDamageEvents: DamageAlertEvent[];
}

const DEFENSE_BUILDING_TYPES = new Set([
  'turret',
  'sam',
  'obelisk',
  'artillery',
  'emptower',
  'hive',
  'wallturret',
  'sleeper',
  'aegis_dome',
]);

const PRODUCTION_BUILDING_TYPES = new Set(['droidbay', 'factory', 'helipad']);

const UNIT_THREAT_WEIGHTS: Record<string, number> = {
  harvester: 0.5,
  salvager: 0.5,
  engineer: 0.5,
  mcv: 0.8,
  towrig: 1.2,
  droid: 1.0,
  scout: 1.5,
  rocket: 1.8,
  purge: 2.2,
  flamer: 2.8,
  tank: 3.4,
  skimmer: 3.7,
  empwalker: 3.4,
  swarmer: 4.3,
  gunship: 4.6,
  interceptor: 3.0,
  dropship: 2.0,
  siege: 5.5,
  railgun: 6.2,
  logistics: 0,
  leviathan: 0,
};

function isWorldVis(fog: AIFogLike | null, wx: number, wz: number): boolean {
  return Boolean(fog && typeof fog.isWorldVisible === 'function' && fog.isWorldVisible(wx, wz));
}

function isWorldExp(fog: AIFogLike | null, wx: number, wz: number): boolean {
  return Boolean(fog && typeof fog.isWorldExplored === 'function' && fog.isWorldExplored(wx, wz));
}

function resolveFeaturePos(
  sim: AISimulationLike | null,
  obj: AIHazardRecord | null | undefined
): { x: number; z: number } | null {
  if (!obj) return null;
  if (obj.wx !== undefined && obj.wz !== undefined && Number.isFinite(obj.wx) && Number.isFinite(obj.wz)) {
    return { x: obj.wx, z: obj.wz };
  }
  if (obj.x !== undefined && obj.z !== undefined && Number.isFinite(obj.x) && Number.isFinite(obj.z)) {
    return { x: obj.x, z: obj.z };
  }
  if (obj.tx !== undefined && obj.tz !== undefined && Number.isFinite(obj.tx) && Number.isFinite(obj.tz)) {
    if (typeof sim?.map?.tileToWorld === 'function') {
      return sim.map.tileToWorld(obj.tx, obj.tz);
    }
    return {
      x: (obj.tx + 0.5) * TILE_SIZE,
      z: (obj.tz + 0.5) * TILE_SIZE,
    };
  }
  return null;
}

function getMovementClass(u: AIUnitState, def: UnitDef | undefined): string {
  if (u.movementClass) return u.movementClass;
  if (u.flying || def?.flying) return 'air';
  if (def?.movementClass) return def.movementClass;
  if (u.hover || u.maglev || def?.maglev) return 'hover';
  return 'ground';
}

export function computeUnitThreatValue(u: AIUnitState, def: UnitDef | undefined): number {
  const base = UNIT_THREAT_WEIGHTS[u.type] ?? Math.max(0.6, ((def?.cost || 300) + (def?.alloyCost || 0) * 1.5) / 260);
  const maxHp = Math.max(1, u.maxHp || def?.hp || 100);
  const hpFrac = clamp((u.hp ?? maxHp) / maxHp, 0, 1);
  const shieldBonus = u.shieldHp && u.shieldHp > 0 ? 1 + 0.25 * clamp(u.shieldHp / maxHp, 0, 0.5) : 1.0;
  const scrapBonus = u.scrapTier && u.scrapTier > 0 ? 1 + Math.min(2, u.scrapTier) * 0.12 : 1.0;
  const decoyMult = u.isDecoy ? 0.2 : 1.0;
  return base * (0.55 + 0.45 * hpFrac) * shieldBonus * scrapBonus * decoyMult;
}

function isBuildingInLiveVision(
  fog: AIFogLike | null,
  b: { x?: number; z?: number; tx?: number; tz?: number; w?: number; h?: number } | null | undefined
): boolean {
  if (!fog || !b) return false;
  if (
    b.x !== undefined &&
    b.z !== undefined &&
    Number.isFinite(b.x) &&
    Number.isFinite(b.z) &&
    isWorldVis(fog, b.x, b.z)
  ) {
    return true;
  }
  if (
    b.tx !== undefined &&
    b.tz !== undefined &&
    Number.isFinite(b.tx) &&
    Number.isFinite(b.tz) &&
    typeof fog.isVisible === 'function'
  ) {
    const w = Math.max(1, Math.round(b.w || 1));
    const h = Math.max(1, Math.round(b.h || 1));
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        if (fog.isVisible(b.tx + dx, b.tz + dz)) return true;
      }
    }
  }
  return false;
}

export class AIPerception {
  private readonly _battles = new BattleMemory();
  private readonly _enemyIntel = new EnemyIntel();
  private _counterIntel?: CounterIntel;
  private _lastOwnLoss?: EntityLossRecord;
  private readonly _freshLosses: EntityLossRecord[] = [];
  private readonly _visiblePods: AISleeperRecord[] = [];
  sim: AISimulationLike;
  team: number;
  diffConfig: AIDifficultyConfig;
  updateInterval: number;
  timer: number;
  _lastPerceiveTime: number;
  _hasPerceived: boolean;
  _lastFog: AIFogLike | null;
  knownEnemyBuildings: Map<number, KnownEnemyBuilding>;
  knownEnemyUnits: Map<number, KnownEnemyUnit>;
  knownNeutralGuards: Map<number, KnownNeutralGuard>;
  observedThreats: ObservedThreats;
  inferredEnemySpawns: InferredSpawn[];
  inferredEnemyBases: InferredBase[];
  _relicMap: Map<number, KnownRelic>;
  _cacheMap: Map<number, KnownCache>;
  _vaultMap: Map<number, KnownVault>;
  _geoVentMap: Map<number | string, KnownGeoVent>;
  _stealthParkMap: Map<number | string, KnownStealthPark>;
  _cryoLeakMap: Map<number | string, KnownCryoLeak>;
  _transformerMap: Map<number | string, KnownTransformer>;
  _relayMap: Map<number | string, KnownRelay>;
  _landmarkMap: Map<number | string, KnownLandmark>;
  _garrisonMap: Map<number | string, KnownGarrison>;
  _bridgeMap: Map<number | string, KnownBridge>;
  _chokeMap: Map<number | string, KnownChoke>;
  _coverFieldMap: Map<string, KnownCoverField>;
  _sacredSiteMap: Map<number | string, KnownSacredSite>;
  _waystationMap: Map<number | string, KnownWaystation>;
  _cargoDropMap: Map<number | string, KnownCargoDrop>;
  _scrapFieldMap: Map<number | string, KnownScrapField>;
  _scrapBaselines: Map<number | string, { x: number; z: number; maxAmount: number }>;
  _oasisPingMap: Map<string | number, KnownOasisPing>;
  _exploredCrystalAmount: Int16Array;
  _exploredCrystalPeak: Uint16Array;
  _initialCrystalAmountByIdx: Uint16Array | null;
  _initialCrystalMapRef: AISimulationLike['map'] | null;
  _wreckageMap: Map<number, KnownWreckage>;
  _crashedHulkMap: Map<number, KnownCrashedHulk>;
  knownRelics: KnownRelic[] = [];
  exposedRelics: KnownRelic[] = [];
  visibleRelics: KnownRelic[] = [];
  knownCaches: KnownCache[] = [];
  knownVaults: KnownVault[] = [];
  knownGeoVents: KnownGeoVent[] = [];
  knownStealthParks: KnownStealthPark[] = [];
  knownCryoLeaks: KnownCryoLeak[] = [];
  knownTransformers: KnownTransformer[] = [];
  knownRelays: KnownRelay[] = [];
  knownLandmarks: KnownLandmark[] = [];
  knownGarrisons: KnownGarrison[] = [];
  knownBridges: KnownBridge[] = [];
  knownChokes: KnownChoke[] = [];
  knownCoverFields: KnownCoverField[] = [];
  knownSacredSites: KnownSacredSite[] = [];
  knownWaystations: KnownWaystation[] = [];
  knownCargoDrops: KnownCargoDrop[] = [];
  knownScrapFields: KnownScrapField[] = [];
  knownOasisPings: KnownOasisPing[] = [];
  nomadicIntel: NomadicPerceptionIntel | null = null;
  doomsdayIntel: DoomsdayPerceptionIntel | null = null;
  waveSurvivalIntel: WaveSurvivalPerceptionIntel | null = null;
  gauntletIntel: GauntletPerceptionIntel | null = null;
  wonderPingTarget: WonderPingTarget | null = null;
  ionStormActive = false;
  acidSurgeActive = false;
  _wonderVictoryWasActive = false;
  _nomadicCampAnchor: { x: number; z: number; campSec: number; lastTime: number } | null = null;
  knownWreckage: KnownWreckage[] = [];
  knownCrashedHulks: KnownCrashedHulk[] = [];
  _cachedSnapshot: AIPerceptionSnapshot | null = null;
  _myBuildings: AIBuildingState[];
  _myUnits: AIUnitState[];
  underAttack: boolean;
  baseThreatPos: { x: number; z: number } | null;
  recentDamageEvents: DamageAlertEvent[];
  _prevFriendlyHp: Map<number, number>;
  _nextFriendlyHp: Map<number, number>;
  _visibleBuildingIds: Set<number>;
  _neutralGuardById: Map<number, AINeutralGuardRecord>;

  constructor(sim: AISimulationLike, teamId: number, diffConfig: AIDifficultyConfig = {}) {
    this.sim = sim;
    this.team = teamId;
    this.diffConfig = diffConfig || {};

    this.updateInterval = PERCEPTION_UPDATE_INTERVAL;
    this.timer = PERCEPTION_UPDATE_INTERVAL;
    this._lastPerceiveTime = -Infinity;
    this._hasPerceived = false;
    this._lastFog = null;

    // Decaying belief maps
    this.knownEnemyBuildings = new Map();
    this.knownEnemyUnits = new Map();
    this.knownNeutralGuards = new Map();
    this.observedThreats = {
      air: 0,
      swarm: 0,
      heavy: 0,
      walls: 0,
      infantry: 0,
      hover: 0,
      sleepers: 0,
    };

    // Ranked unvisited spawns & combined enemy base estimates
    this.inferredEnemySpawns = [];
    this.inferredEnemyBases = [];

    // Explored / known map features (Map keyed by id for dedup, exported as arrays)
    this._relicMap = new Map();
    this._cacheMap = new Map();
    this._vaultMap = new Map();
    this._geoVentMap = new Map();
    this._stealthParkMap = new Map();
    this._cryoLeakMap = new Map();
    this._transformerMap = new Map();
    this._relayMap = new Map();
    this._landmarkMap = new Map();
    this._garrisonMap = new Map();
    this._bridgeMap = new Map();
    this._chokeMap = new Map();
    this._coverFieldMap = new Map();
    this._sacredSiteMap = new Map();
    this._waystationMap = new Map();
    this._cargoDropMap = new Map();
    this._scrapFieldMap = new Map();
    this._scrapBaselines = new Map();
    this._oasisPingMap = new Map();
    const mapN = (sim?.map?.size || MAP_SIZE) * (sim?.map?.size || MAP_SIZE);
    this._exploredCrystalAmount = new Int16Array(mapN).fill(-1);
    this._exploredCrystalPeak = new Uint16Array(mapN);
    this._initialCrystalAmountByIdx = null;
    this._initialCrystalMapRef = null;
    this._wreckageMap = new Map();
    this._crashedHulkMap = new Map();

    this._myBuildings = [];
    this._myUnits = [];

    // Threat & friendly damage telemetry
    this.underAttack = false;
    this.baseThreatPos = null;
    this.recentDamageEvents = [];
    this._prevFriendlyHp = new Map();
    this._nextFriendlyHp = new Map();
    this._visibleBuildingIds = new Set();
    this._neutralGuardById = new Map();
  }

  isEnemy(otherTeam: number | null | undefined): boolean {
    return isEnemyTeamFor(this.sim, this.team, otherTeam);
  }

  isAlly(otherTeam: number | null | undefined): boolean {
    return isAllyTeamFor(this.sim, this.team, otherTeam);
  }

  update(dt = 0): AIPerceptionSnapshot | null {
    if (!this.sim) return null;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.timer += step;
    if (this._hasPerceived && this.timer < this.updateInterval) {
      return null;
    }
    this.timer = 0;
    return this._runPerception();
  }

  perceive(force = false): AIPerceptionSnapshot | null {
    if (!this.sim) return null;
    const now = this.sim.time || 0;
    if (
      !force &&
      this._hasPerceived &&
      now >= this._lastPerceiveTime &&
      now - this._lastPerceiveTime < this.updateInterval * 0.9
    ) {
      return this.getSnapshot();
    }
    this.timer = 0;
    return this._runPerception();
  }

  _runPerception(): AIPerceptionSnapshot {
    const sim = this.sim;
    const now = sim.time !== undefined && Number.isFinite(sim.time) ? sim.time : 0;
    if (now < this._lastPerceiveTime) {
      this._lastOwnLoss = undefined;
      this.knownEnemyUnits.clear();
      this.knownEnemyBuildings.clear();
      this._prevFriendlyHp.clear();
      this.recentDamageEvents.length = 0;
    }
    this._lastPerceiveTime = now;
    this._hasPerceived = true;

    const fog =
      typeof sim.updateTeamFog === 'function'
        ? sim.updateTeamFog(this.team)
        : sim.teamFogs?.[this.team] || sim.fog || null;
    this._lastFog = fog;

    // 1. Collect own live forces
    const myBuildings = this._myBuildings;
    const myUnits = this._myUnits;
    myBuildings.length = 0;
    myUnits.length = 0;
    const buildings = sim.buildings || [];
    const units = sim.units || [];

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b && b.hp > 0 && b.team === this.team) {
        myBuildings.push(b);
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u && u.hp > 0 && u.team === this.team) {
        myUnits.push(u);
      }
    }

    // 2. Track recent friendly damage alerts (own telemetry only, zero FoW leaks)
    this._updateDamageEvents(myBuildings, myUnits, now);

    // 3. Perceive enemy buildings strictly inside live FoW & sleeper visibility
    this._perceiveEnemyBuildings(buildings, fog, now);

    // 4. Perceive enemy units & neutral Vault guards strictly inside live FoW & non-concealed
    this._perceiveEnemyUnits(units, fog, now);
    this._perceiveNeutralGuards(fog, now);

    // 5. Aggregate observed threat breakdown
    this._updateObservedThreats(fog);
    this._counterIntel = this._enemyIntel.update({
      now,
      home: this._getHomeCenter(myBuildings),
      buildings: myBuildings,
      workers: myUnits.filter((u) => u.type === 'harvester' || u.type === 'salvager' || u.type === 'mcv'),
      knownBuildings: this.knownEnemyBuildings,
      knownUnits: this.knownEnemyUnits,
      pods: this._visiblePods,
      unitMemory: UNIT_MEMORY_DECAY_SEC,
      damage: this.recentDamageEvents,
      losses: this._collectOwnLosses(now),
      factionOf: (team) => {
        const player = sim.teams?.[team];
        return !this.isEnemy(team) || player?.defeated ? null : player?.faction || player?.factionId || '';
      },
    });

    // 6. Infer likely unvisited enemy spawns & known base clusters
    this._updateInferredSpawns(myBuildings, fog);

    // 7. Update map feature memory (FoW-gated except exposed relics)
    this._updateFeatureMemory(fog, now);

    // 8. Evaluate base attack state from visible threats + own damage alerts
    this._updateUnderAttackState(myBuildings, myUnits, fog, now);

    // 9. Nomadic Protocol telemetry (FoW-gated local depletion, global Oasis pings, spotted MCVs)
    this._updateNomadicIntel(myBuildings, myUnits, fog, now);

    // 10. Doomsday Protocol telemetry (strictly FoW-gated enemy domes/power/silos + public telemetry)
    this._updateDoomsdayIntel(myBuildings);

    // 11. Global Wonder Ascendance alert pings (FoW-safe public HUD pings)
    this._updateWonderPingTarget(myBuildings, fog, now);

    // 12. Active global disaster flags (Ion Storm / Acid Surge)
    this._updateDisasterFlags();

    // 13. Co-op Siege Protocol & Tactical Gauntlet public mode telemetry
    this._updateWaveSurvivalIntel();
    this._updateGauntletIntel();

    this._cachedSnapshot = this._buildSnapshot();
    if (this.diffConfig.id !== 'easy')
      this._cachedSnapshot.battleOpenings = this._battles.observe(sim, this._cachedSnapshot);
    return this._cachedSnapshot;
  }

  // The loss feed includes every player. Retain only our own events, once
  // apiece, even if a loss arrives after our perception pass on the same tick.
  private _collectOwnLosses(now: number): readonly EntityLossRecord[] {
    const fresh = this._freshLosses;
    fresh.length = 0;
    const log = this.sim._recentLosses;
    if (!log?.length) return fresh;
    const tick = this.sim.tick ?? Math.round(now / SIM_DT);
    for (let i = log.length - 1; i >= 0; i--) {
      const loss = log[i];
      if (loss.team !== this.team) continue;
      if (loss === this._lastOwnLoss) break;
      if (loss.tick <= tick && loss.tick >= tick - 2 / SIM_DT) fresh.push(loss);
    }
    if (fresh.length) this._lastOwnLoss = fresh[0];
    return fresh;
  }

  _updateDamageEvents(myBuildings: AIBuildingState[], myUnits: AIUnitState[], now: number): void {
    const nextHp = this._nextFriendlyHp;
    nextHp.clear();
    const combatDelay = REPAIR_CONFIG?.combatDelay ?? 4.0;

    for (let i = 0; i < this.recentDamageEvents.length; i++) {
      if (now - this.recentDamageEvents[i].time > DAMAGE_ALERT_DECAY_SEC) {
        this.recentDamageEvents.splice(i, 1);
        i--;
      }
    }

    const prevMap = this._prevFriendlyHp;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      const key = b.id * 2;
      const prevHp = prevMap.get(key);
      nextHp.set(key, b.hp);
      const hpDropped = prevHp !== undefined && b.hp < prevHp - 0.5;
      const recentlyHit = (b.selfRepairCooldown || 0) > combatDelay - 1.2 || (b.hitFlash || 0) > 0.25;
      if (hpDropped || (prevHp === undefined && recentlyHit)) {
        this.recentDamageEvents.push({
          x: b.x,
          z: b.z,
          severity: b.type === 'yard' ? 3.0 : 2.0,
          time: now,
          entityId: b.id,
        });
      }
    }

    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type !== 'harvester' && u.type !== 'salvager' && u.type !== 'mcv') continue;
      const key = u.id * 2 + 1;
      const prevHp = prevMap.get(key);
      nextHp.set(key, u.hp);
      const hpDropped = prevHp !== undefined && u.hp < prevHp - 0.5;
      const recentlyHit = (u.selfRepairCooldown || 0) > combatDelay - 1.2 || (u.hitFlash || 0) > 0.25;
      if (hpDropped || (prevHp === undefined && recentlyHit)) {
        this.recentDamageEvents.push({
          x: u.x,
          z: u.z,
          severity: 1.5,
          time: now,
          entityId: u.id,
        });
      }
    }

    this._prevFriendlyHp = nextHp;
    this._nextFriendlyHp = prevMap;
  }

  _perceiveEnemyBuildings(buildings: AIBuildingState[], fog: AIFogLike | null, now: number): void {
    const visibleIds = this._visibleBuildingIds;
    visibleIds.clear();

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || !this.isEnemy(b.team)) continue;
      if (!isBuildingInLiveVision(fog, b)) continue;

      if (b.type === 'sleeper') {
        if (this.sim.sleepers && typeof this.sim.sleepers.isVisibleToTeam === 'function') {
          if (!this.sim.sleepers.isVisibleToTeam(b as never, this.team)) continue;
        } else if (b.stealthed) {
          continue;
        }
      }

      const enemyFaction = this.sim.teams?.[b.team]?.faction || this.sim.teams?.[b.team]?.factionId;
      const def: BuildingDef | undefined = resolveBuildingDef(b.type, enemyFaction) || BUILDINGS[b.type];
      visibleIds.add(b.id);
      const existing = this.knownEnemyBuildings.get(b.id);
      const w = b.w || def?.w || 1;
      const h = b.h || def?.h || 1;
      const isDefense = DEFENSE_BUILDING_TYPES.has(b.type) || def?.uiCategory === 'defenses' || Boolean(def?.weapon);
      const isProduction = PRODUCTION_BUILDING_TYPES.has(b.type) || Boolean(def?.trains);
      const isYard = b.type === 'yard';
      const maxHp = b.maxHp || def?.hp || b.hp;
      const domeRec = b.type === 'aegis_dome' ? this.sim.strategy?.shieldDomes?.get?.(b.id) : undefined;
      const maxShieldHp =
        b.type === 'aegis_dome'
          ? (domeRec?.maxShieldHp ?? b.maxShieldHp ?? b.shieldMaxHp ?? AEGIS_SHIELD_MAX_HP)
          : undefined;
      const shieldHpEst =
        b.type === 'aegis_dome'
          ? (b.buildProgress ?? 1.0) < 1.0
            ? 0
            : (domeRec?.shieldHp ?? b.shieldHp ?? maxShieldHp)
          : undefined;
      const poweredOff = Boolean(b.poweredOff);
      const empDisabled = (b.empTimer || 0) > 1.5;
      const constructing = (b.buildProgress ?? 1) < 1;
      const wonderStage =
        b.type === 'wonder' ? (this.sim.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1) : undefined;
      if (existing) {
        existing.type = b.type;
        existing.team = b.team;
        existing.x = b.x;
        existing.z = b.z;
        existing.tx = b.tx;
        existing.tz = b.tz;
        existing.w = w;
        existing.h = h;
        existing.lastSeen = now;
        existing.isDefense = isDefense;
        existing.isProduction = isProduction;
        existing.isYard = isYard;
        existing.hpEst = b.hp;
        existing.maxHp = maxHp;
        existing.shieldHpEst = shieldHpEst;
        existing.maxShieldHp = maxShieldHp;
        existing.poweredOff = poweredOff;
        existing.empDisabled = empDisabled;
        existing.constructing = constructing;
        existing.wonderStage = wonderStage;
      } else {
        this.knownEnemyBuildings.set(b.id, {
          id: b.id,
          type: b.type,
          team: b.team,
          x: b.x,
          z: b.z,
          tx: b.tx,
          tz: b.tz,
          w,
          h,
          lastSeen: now,
          isDefense,
          isProduction,
          isYard,
          hpEst: b.hp,
          maxHp,
          shieldHpEst,
          maxShieldHp,
          poweredOff,
          empDisabled,
          constructing,
          wonderStage,
        });
      }
    }

    // Only rechecking the old footprint can disprove a sighting. Whether
    // the same ID still exists elsewhere under fog is private.
    if (fog) {
      for (const [id, rec] of this.knownEnemyBuildings.entries()) {
        if (!visibleIds.has(id) && isBuildingInLiveVision(fog, rec)) this.knownEnemyBuildings.delete(id);
      }
    }
  }

  _perceiveEnemyUnits(units: AIUnitState[], fog: AIFogLike | null, now: number): void {
    // Decay after 16s, or clear stale ghost if its last-seen tile is currently in live FoW
    for (const [id, rec] of this.knownEnemyUnits.entries()) {
      if (now - rec.lastSeen > UNIT_MEMORY_DECAY_SEC) {
        this.knownEnemyUnits.delete(id);
      } else if (isWorldVis(fog, rec.x, rec.z)) {
        this.knownEnemyUnits.delete(id);
      }
    }

    if (!fog) return;

    const visibility = { hazards: this.sim.hazards ?? undefined };
    // Cover is judged only against fields this team has explored, as the player's ring is
    this._refreshKnownCoverFields(fog, now, this.sim.mutators?.sceneRules !== false);
    const coverFields = this.knownCoverFields;
    const support: AIUnitState[] = [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.garrisonedIn || !this.isEnemy(u.team)) continue;
      if (!isWorldVis(fog, u.x, u.z)) continue;
      if (isEnemyUnitConcealedToViewer(u, visibility, this.team)) continue;

      if (isSupportVehicle(u.type) && !u.isDecoy && (u.empTimer ?? 0) <= 0) support.push(u);
      const enemyFaction = this.sim.teams?.[u.team]?.faction || this.sim.teams?.[u.team]?.factionId;
      const def: UnitDef | undefined = resolveUnitDef(u.type, enemyFaction) || UNITS[u.type];
      const movementClass = getMovementClass(u, def);
      const flying = Boolean(u.flying || u.isAir || def?.flying);
      const isInfantry = (u.category === 'droid' || def?.category === 'droid') && !flying;
      let coverDamageMult = 1.0;
      let inCover = false;
      if (isInfantry && coverFields.length > 0) {
        for (let ci = 0; ci < coverFields.length; ci++) {
          const cf = coverFields[ci];
          if (!cf || !(cf.radius > 0)) continue;
          const dx = u.x - cf.x;
          const dz = u.z - cf.z;
          if (dx * dx + dz * dz <= cf.radius * cf.radius) {
            const mult = clamp(cf.damageMult || 0.78, 0.35, 0.99);
            if (mult < coverDamageMult) coverDamageMult = mult;
            inCover = true;
          }
        }
      }
      const threatValue = computeUnitThreatValue(u, def) * (inCover ? 1 / coverDamageMult : 1);
      const maxHp = u.maxHp || def?.hp || u.hp;
      const isHarvester = u.type === 'harvester';
      const isMcv = u.type === 'mcv' || Boolean(u.isMcv || def?.isMcv);
      const isDecoy = Boolean(u.isDecoy);
      const existing = this.knownEnemyUnits.get(u.id);
      if (existing) {
        existing.type = u.type;
        existing.team = u.team;
        existing.x = u.x;
        existing.z = u.z;
        existing.flying = flying;
        existing.movementClass = movementClass;
        existing.lastSeen = now;
        existing.threatValue = threatValue;
        existing.hpEst = u.hp;
        existing.maxHp = maxHp;
        existing.isHarvester = isHarvester;
        existing.isMcv = isMcv;
        existing.isDecoy = isDecoy;
        existing.inCover = inCover;
        existing.coverDamageMult = coverDamageMult;
      } else {
        this.knownEnemyUnits.set(u.id, {
          id: u.id,
          type: u.type,
          team: u.team,
          x: u.x,
          z: u.z,
          flying,
          movementClass,
          lastSeen: now,
          threatValue,
          hpEst: u.hp,
          maxHp,
          isHarvester,
          isMcv,
          isDecoy,
          inCover,
          coverDamageMult,
        });
      }
    }
    // Price the strength of the supported line, never the replacement cost
    // of an unarmed hull. Only current sightings can establish coverage.
    if (!support.length) return;
    for (const contact of this.knownEnemyUnits.values()) {
      if (contact.lastSeen !== now || contact.isDecoy || !UNITS[contact.type]?.weapon) continue;
      let command = false,
        repair = false;
      for (const source of support) {
        if (!isAllyTeamFor(this.sim, contact.team, source.team)) continue;
        const d2 = (contact.x - source.x) ** 2 + (contact.z - source.z) ** 2;
        if (source.type === 'leviathan' && d2 <= LEVIATHAN_AURA_RADIUS ** 2) command = true;
        if (source.type === 'logistics' && d2 <= LOGISTICS.radius ** 2) repair = true;
        if (command && repair) break;
      }
      // The geometric mean gives one weight for offensive and defensive
      // strength. Discount potential repairs because drone locks are shared.
      if (command) contact.threatValue *= Math.sqrt(LEVIATHAN_ARMOR_MULT * LEVIATHAN_DAMAGE_MULT);
      if (repair) contact.threatValue *= 1.12;
    }
  }

  _perceiveNeutralGuards(fog: AIFogLike | null, now: number): void {
    if (!fog || typeof fog.isWorldVisible !== 'function') return;
    const guards = this.sim?.caches?.neutralEntities || [];
    const byId = this._neutralGuardById;
    byId.clear();
    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      if (g && g.hp > 0) byId.set(g.id, g);
    }

    for (const [id, rec] of this.knownNeutralGuards.entries()) {
      const live = byId.get(id);
      if (!live) {
        if (fog.isWorldVisible(rec.x, rec.z)) {
          this.knownNeutralGuards.delete(id);
        }
        continue;
      }
      if (fog.isWorldVisible(live.x, live.z)) {
        rec.x = live.x;
        rec.z = live.z;
        rec.hp = live.hp;
        rec.lastSeen = now;
      }
    }

    for (let i = 0; i < guards.length; i++) {
      const g = guards[i];
      if (!g || g.hp <= 0) continue;
      if (!fog.isWorldVisible(g.x, g.z)) continue;
      this.knownNeutralGuards.set(g.id, {
        id: g.id,
        type: g.type,
        x: g.x,
        z: g.z,
        hp: g.hp,
        maxHp: g.maxHp || g.hp,
        lastSeen: now,
      });
    }
  }

  _updateObservedThreats(fog: AIFogLike | null): void {
    const counts: Required<ObservedThreats> = {
      air: 0,
      swarm: 0,
      heavy: 0,
      walls: 0,
      infantry: 0,
      hover: 0,
      sleepers: 0,
      siege: 0,
    };

    const countedSleeperBuildingIds = new Set<number>();
    for (const rec of this.knownEnemyBuildings.values()) {
      countBuildingThreat(counts, rec.type);
      if (rec.type === 'sleeper') countedSleeperBuildingIds.add(rec.id);
    }

    // Count exposed/sensor-revealed sleepers if not already counted via buildings
    this._visiblePods.length = 0;
    const sleepers = this.sim.sleepers?.sleepers;
    if (fog && Array.isArray(sleepers)) {
      for (let i = 0; i < sleepers.length; i++) {
        const s = sleepers[i];
        if (!s || s.state === 'depleted' || !this.isEnemy(s.team)) continue;
        if (s.buildingId != null && countedSleeperBuildingIds.has(s.buildingId)) continue;
        if (!isWorldVis(fog, s.x, s.z)) continue;
        if (
          typeof this.sim.sleepers?.isVisibleToTeam === 'function' &&
          !this.sim.sleepers.isVisibleToTeam(s as never, this.team)
        ) {
          continue;
        }
        counts.sleepers += 1;
        this._visiblePods.push(s);
      }
    }

    for (const rec of this.knownEnemyUnits.values()) {
      if (rec.isDecoy) continue;
      countUnitThreat(counts, rec);
    }

    this.observedThreats = counts;
  }

  _getHomeCenter(myBuildings: AIBuildingState[]): { x: number; z: number } {
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (yard && Number.isFinite(yard.x) && Number.isFinite(yard.z)) {
      return { x: yard.x, z: yard.z };
    }
    const ownSpawn = this.sim?.map?.spawns?.[this.team];
    if (ownSpawn) {
      const pos = resolveFeaturePos(this.sim, ownSpawn);
      if (pos) return pos;
    }
    const mapWorld = (this.sim?.map?.size || MAP_SIZE) * TILE_SIZE;
    return { x: mapWorld * 0.5, z: mapWorld * 0.5 };
  }

  _updateInferredSpawns(myBuildings: AIBuildingState[], fog: AIFogLike | null): void {
    const map = this.sim?.map;
    const mapSize = map?.size || MAP_SIZE;
    const worldSize = mapSize * TILE_SIZE;
    const home = this._getHomeCenter(myBuildings);
    const mirrorX = worldSize - home.x;
    const mirrorZ = worldSize - home.z;

    const spawns = Array.isArray(map?.spawns) ? map.spawns : [];
    const unvisited: InferredSpawn[] = [];
    const siegeCtx = getMonolithSiegeContext(this.sim, this.team);

    const tryAddUnvisitedSpawn = (
      sp: AIHazardRecord | null | undefined,
      spawnIndex: number,
      scoreLikelihood: (pos: { x: number; z: number }, unitHintBoost: number) => number
    ): void => {
      const pos = resolveFeaturePos(this.sim, sp);
      if (!pos) return;
      if (Math.hypot(pos.x - home.x, pos.z - home.z) < 24) return;
      if (myBuildings.some((b) => Math.hypot(b.x - pos.x, b.z - pos.z) < 20)) return;
      if (isWorldExp(fog, pos.x, pos.z)) return;

      let unitHintBoost = 0;
      for (const u of this.knownEnemyUnits.values()) {
        const du = Math.hypot(u.x - pos.x, u.z - pos.z);
        if (du < 70) {
          unitHintBoost = Math.max(unitHintBoost, (70 - du) / 140);
        }
      }

      unvisited.push({
        x: pos.x,
        z: pos.z,
        tx: sp?.tx ?? Math.floor(pos.x / TILE_SIZE),
        tz: sp?.tz ?? Math.floor(pos.z / TILE_SIZE),
        spawnIndex,
        likelihood: clamp(scoreLikelihood(pos, unitHintBoost), 0.1, 0.99),
        explored: false,
        confirmed: false,
        kind: 'spawn',
      });
    };

    if (siegeCtx) {
      const rolePool = siegeCtx.role === 'attacker' ? map?.roleSpawns?.defender : map?.roleSpawns?.attacker;
      const hasRolePool = Array.isArray(rolePool) && rolePool.length > 0;
      const staticSpawns = hasRolePool ? rolePool : spawns;
      const rolePriority = hasRolePool ? 0.92 : 0.72;
      for (let i = 0; i < staticSpawns.length; i++) {
        tryAddUnvisitedSpawn(staticSpawns[i], i, (_pos, unitHintBoost) => rolePriority + unitHintBoost * 0.07);
      }
    } else {
      for (let i = 0; i < spawns.length; i++) {
        if (i === this.team || this.isAlly(i)) continue;
        // Score likelihood using static geometry (mirror symmetry + distance + known unit direction hints)
        tryAddUnvisitedSpawn(spawns[i], i, (pos, unitHintBoost) => {
          const mirrorDist = Math.hypot(pos.x - mirrorX, pos.z - mirrorZ);
          const mirrorScore = 1.0 / (1.0 + mirrorDist / Math.max(40, worldSize * 0.35));
          return 0.45 + mirrorScore * 0.45 + unitHintBoost;
        });
      }
    }

    // Fallback to unexplored static map sectors if all spawns have been visited
    if (unvisited.length === 0) {
      const margin = Math.min(28, worldSize * 0.12);
      const mid = worldSize * 0.5;
      const candidates = [
        [worldSize - margin, worldSize - margin],
        [margin, margin],
        [worldSize - margin, margin],
        [margin, worldSize - margin],
        [mid, mid],
      ];
      for (let i = 0; i < candidates.length; i++) {
        const [cx, cz] = candidates[i];
        if (Math.hypot(cx - home.x, cz - home.z) < 32) continue;
        if (isWorldExp(fog, cx, cz)) continue;
        unvisited.push({
          x: cx,
          z: cz,
          tx: Math.floor(cx / TILE_SIZE),
          tz: Math.floor(cz / TILE_SIZE),
          spawnIndex: -1,
          likelihood: 0.35,
          explored: false,
          confirmed: false,
          kind: 'landmark',
        });
      }
    }

    unvisited.sort((a, b) => b.likelihood - a.likelihood);
    this.inferredEnemySpawns = unvisited;

    // Build confirmed enemy base anchors strictly from knownEnemyBuildings
    const confirmedBases: InferredBase[] = [];
    const prioritized = Array.from(this.knownEnemyBuildings.values()).sort((a, b) => {
      const aRank = a.isYard ? 3 : a.isProduction ? 2 : 1;
      const bRank = b.isYard ? 3 : b.isProduction ? 2 : 1;
      return bRank - aRank;
    });

    for (let i = 0; i < prioritized.length; i++) {
      const b = prioritized[i];
      let cluster: InferredBase | null = null;
      // Competing expansions can be adjacent. Never credit one opponent
      // with another's yard, even if their structures share a relay.
      for (const base of confirmedBases) {
        if (base.team === b.team && Math.hypot(b.x - base.x, b.z - base.z) <= 28) {
          cluster = base;
          break;
        }
      }
      if (!cluster) {
        cluster = {
          x: b.x,
          z: b.z,
          tx: b.tx ?? Math.floor(b.x / TILE_SIZE),
          tz: b.tz ?? Math.floor(b.z / TILE_SIZE),
          team: b.team,
          buildingCount: 1,
          hasYard: b.isYard,
          likelihood: 1.0,
          explored: true,
          confirmed: true,
          kind: 'confirmed_base',
        };
        confirmedBases.push(cluster);
      } else {
        cluster.buildingCount = (cluster.buildingCount || 0) + 1;
        if (b.isYard && !cluster.hasYard) {
          cluster.hasYard = true;
          cluster.x = b.x;
          cluster.z = b.z;
          cluster.tx = b.tx ?? Math.floor(b.x / TILE_SIZE);
          cluster.tz = b.tz ?? Math.floor(b.z / TILE_SIZE);
        }
      }
    }

    this.inferredEnemyBases = [...confirmedBases, ...unvisited];
  }

  _updateFeatureMemory(fog: AIFogLike | null, now: number): void {
    const sim = this.sim;

    // 1. Relics (exposed or carried are global intel; otherwise FoW-gated)
    const exposedRelics: KnownRelic[] = [];
    const visibleRelics: KnownRelic[] = [];
    const relics = sim.relics?.relics || [];
    const activeRelicIds = new Set<number>();

    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      if (r.carrierId != null && sim.legends?.bound(r.carrierId)) continue;
      activeRelicIds.add(r.id);

      const isExposed = Boolean(r.exposed || r.carrierId != null);
      const isVisible = isWorldVis(fog, r.x, r.z);
      const isExplored = isWorldExp(fog, r.x, r.z);

      if (!isExposed && !isVisible && !isExplored) continue;

      const prev = this._relicMap.get(r.id);
      let rec: KnownRelic;
      if (isExposed || isVisible) {
        rec = {
          id: r.id,
          x: r.x,
          z: r.z,
          carrierId: r.carrierId ?? null,
          carrierTeam: r.carrierTeam ?? -1,
          socketBuildingId: r.socketBuildingId ?? null,
          socketTeam: r.socketTeam ?? -1,
          exposed: isExposed,
          visible: isVisible,
          cooldown: r.cooldown || 0,
          lastSeen: now,
        };
      } else if (prev) {
        rec = {
          ...prev,
          exposed: false,
          visible: false,
        };
      } else {
        if (r.socketBuildingId != null) continue;
        rec = {
          id: r.id,
          x: r.x,
          z: r.z,
          carrierId: null,
          carrierTeam: -1,
          socketBuildingId: null,
          socketTeam: -1,
          exposed: false,
          visible: false,
          cooldown: 0,
          lastSeen: now,
        };
      }
      this._relicMap.set(r.id, rec);

      if (isExposed) exposedRelics.push(rec);
      if (isVisible) visibleRelics.push(rec);
    }
    for (const id of this._relicMap.keys()) {
      if (!activeRelicIds.has(id)) this._relicMap.delete(id);
    }
    this.exposedRelics = exposedRelics;
    this.visibleRelics = visibleRelics;
    this.knownRelics = Array.from(this._relicMap.values());

    // 2. Supply Caches (FoW-gated, pruned when live vision sees them collected/gone)
    const caches = sim.caches?.caches || [];
    const activeCacheIds = new Set<number>();
    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c || c.collected) continue;
      activeCacheIds.add(c.id);
      const isVis = isWorldVis(fog, c.x, c.z);
      const isExp = isWorldExp(fog, c.x, c.z);
      if (!isVis && !isExp) continue;

      this._cacheMap.set(c.id, {
        id: c.id,
        kind: c.kind,
        x: c.x,
        z: c.z,
        isDropPod: Boolean(c.isDropPod),
        armed: Boolean(c.armed),
        collected: false,
        unlocked: true,
        lastSeen: now,
      });
    }
    for (const [id, rec] of this._cacheMap.entries()) {
      if (!activeCacheIds.has(id) && isWorldVis(fog, rec.x, rec.z)) {
        this._cacheMap.delete(id);
      }
    }
    this.knownCaches = Array.from(this._cacheMap.values());

    // 3. Guarded Corporate Vaults (FoW-gated)
    const vaults = sim.caches?.vaults || [];
    const guards = sim.caches?.neutralEntities || [];
    for (let i = 0; i < vaults.length; i++) {
      const v = vaults[i];
      if (!v) continue;
      const isVis = isWorldVis(fog, v.x, v.z);
      const isExp = isWorldExp(fog, v.x, v.z);
      if (!isVis && !isExp) continue;

      const prev = this._vaultMap.get(v.id);
      let guardCount = prev?.guardCount ?? 3;
      if (isVis) {
        guardCount = 0;
        for (let gi = 0; gi < guards.length; gi++) {
          const g = guards[gi];
          if (g && g.hp > 0 && g.vaultId === v.id && isWorldVis(fog, g.x, g.z)) {
            guardCount++;
          }
        }
      }

      this._vaultMap.set(v.id, {
        id: v.id,
        x: v.x,
        z: v.z,
        unlocked: isVis ? Boolean(v.unlocked) : Boolean(prev?.unlocked ?? v.unlocked),
        cracked: isVis ? Boolean(v.cracked) : Boolean(prev?.cracked),
        crackedByTeam: isVis ? (v.crackedByTeam ?? -1) : (prev?.crackedByTeam ?? -1),
        guardCount,
        lastSeen: now,
      });
    }
    this.knownVaults = Array.from(this._vaultMap.values());

    // 4. Geo-Vents (FoW-gated)
    const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
    for (let i = 0; i < geoVents.length; i++) {
      const v = geoVents[i];
      const pos = resolveFeaturePos(sim, v);
      if (!pos) continue;
      const isVis = isWorldVis(fog, pos.x, pos.z);
      const isExp = isWorldExp(fog, pos.x, pos.z);
      const ownedByUs = v.tappedByTeam === this.team;
      if (!isVis && !isExp && !ownedByUs) continue;

      const key = v.id ?? i;
      const prev = this._geoVentMap.get(key);
      const suppressed = isVis || ownedByUs ? Boolean(v.suppressed) : Boolean(prev?.suppressed);
      let eruptionTimer: number | undefined;
      if (isVis || ownedByUs) {
        eruptionTimer =
          typeof v.eruptionTimer === 'number' && Number.isFinite(v.eruptionTimer)
            ? Math.max(0, v.eruptionTimer)
            : prev?.eruptionTimer;
      } else if (prev && typeof prev.eruptionTimer === 'number' && Number.isFinite(prev.eruptionTimer)) {
        if (suppressed) {
          eruptionTimer = prev.eruptionTimer;
        } else {
          const elapsed = Math.max(0, now - prev.lastSeen);
          eruptionTimer = Math.max(0, prev.eruptionTimer - elapsed);
        }
      }
      this._geoVentMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        tx: Math.floor(pos.x / TILE_SIZE),
        tz: Math.floor(pos.z / TILE_SIZE),
        radius: v.radius || 5.0,
        suppressed,
        tappedByTeam: isVis || ownedByUs ? (v.tappedByTeam ?? -1) : (prev?.tappedByTeam ?? -1),
        ...(eruptionTimer !== undefined ? { eruptionTimer } : {}),
        lastSeen: now,
      });
    }
    this.knownGeoVents = Array.from(this._geoVentMap.values());

    // 5. Stealth Bio-Parks (FoW-gated)
    const parks = sim.hazards?.stealthParks || sim.map?.stealthParks || [];
    for (let i = 0; i < parks.length; i++) {
      const p = parks[i];
      const pos = resolveFeaturePos(sim, p);
      if (!pos) continue;
      if (!isWorldExp(fog, pos.x, pos.z)) continue;
      const key = p.id ?? i;
      this._stealthParkMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        radius: p.radius || 8.5,
        lastSeen: now,
      });
    }
    this.knownStealthParks = Array.from(this._stealthParkMap.values());

    // 6. Cryo-Coolant Leaks (FoW-gated)
    const cryoLeaks = sim.hazards?.cryoLeaks || sim.map?.cryoLeaks || [];
    for (let i = 0; i < cryoLeaks.length; i++) {
      const c = cryoLeaks[i];
      const pos = resolveFeaturePos(sim, c);
      if (!pos) continue;
      const pumpX = typeof c.pumpX === 'number' && Number.isFinite(c.pumpX) ? c.pumpX : pos.x;
      const pumpZ = typeof c.pumpZ === 'number' && Number.isFinite(c.pumpZ) ? c.pumpZ : pos.z;
      const isVis = isWorldVis(fog, pos.x, pos.z) || isWorldVis(fog, pumpX, pumpZ);
      const isExp = isWorldExp(fog, pos.x, pos.z) || isWorldExp(fog, pumpX, pumpZ);
      if (!isVis && !isExp) continue;
      const key = c.id ?? i;
      const prev = this._cryoLeakMap.get(key);
      this._cryoLeakMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        radius: c.radius || 6.5,
        steamTimer: isVis ? c.steamTimer || 0 : (prev?.steamTimer ?? 0),
        sealed: isVis ? Boolean(c.sealed) : Boolean(prev?.sealed),
        pumpX,
        pumpZ,
        lastSeen: now,
      });
    }
    this.knownCryoLeaks = Array.from(this._cryoLeakMap.values());

    // 7. Street Transformers (FoW-gated)
    const transformers = sim.hazards?.streetTransformers || sim.map?.streetTransformers || [];
    for (let i = 0; i < transformers.length; i++) {
      const t = transformers[i];
      const pos = resolveFeaturePos(sim, t);
      if (!pos) continue;
      const isVis = isWorldVis(fog, pos.x, pos.z);
      const isExp = isWorldExp(fog, pos.x, pos.z);
      if (!isVis && !isExp) continue;
      const key = t.id ?? i;
      const prev = this._transformerMap.get(key);
      this._transformerMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        hp: isVis ? (t.hp ?? 250) : (prev?.hp ?? t.hp ?? 250),
        maxHp: t.maxHp ?? 250,
        destroyed: isVis ? Boolean(t.destroyed || (t.hp !== undefined && t.hp <= 0)) : Boolean(prev?.destroyed),
        empRadius: t.empRadius || 9.0,
        lastSeen: now,
      });
    }
    this.knownTransformers = Array.from(this._transformerMap.values());

    // 8. Salvage Relays (FoW-gated, except relays already owned by us)
    const relays = sim.salvageNodes || [];
    for (let i = 0; i < relays.length; i++) {
      const sn = relays[i];
      if (!sn) continue;
      const snX = sn.x ?? (sn.tx + 0.5) * TILE_SIZE;
      const snZ = sn.z ?? (sn.tz + 0.5) * TILE_SIZE;
      const isVis = isWorldVis(fog, snX, snZ);
      const isExp = isWorldExp(fog, snX, snZ);
      const isOurs = sn.owner === this.team;
      if (!isVis && !isExp && !isOurs) continue;

      const key = sn.id ?? i + 1;
      const prev = this._relayMap.get(key);
      this._relayMap.set(key, {
        id: key,
        tx: sn.tx,
        tz: sn.tz,
        x: snX,
        z: snZ,
        owner: isVis || isOurs ? (sn.owner ?? -1) : (prev?.owner ?? -1),
        captureTeam: isVis ? (sn.captureTeam ?? -1) : (prev?.captureTeam ?? -1),
        captureProgress: isVis ? (sn.captureProgress ?? 0) : (prev?.captureProgress ?? 0),
        lastSeen: now,
      });
    }
    this.knownRelays = Array.from(this._relayMap.values());

    // 9. Tech Landmarks (FoW-gated, except landmarks owned by us; respect sceneRules mutator)
    const sceneRulesOn = sim.mutators?.sceneRules !== false;
    const landmarks = sim.worldMechanics?.techLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm) continue;
      const key = lm.id ?? i;
      if (!sceneRulesOn && isNewSceneRuleItem('techLandmark', lm)) {
        this._landmarkMap.delete(key);
        continue;
      }
      const isVis = isWorldVis(fog, lm.x, lm.z);
      const isExp = isWorldExp(fog, lm.x, lm.z);
      const isOurs = lm.owner === this.team;
      if (!isVis && !isExp && !isOurs) continue;

      const prev = this._landmarkMap.get(key);
      this._landmarkMap.set(key, {
        id: key,
        type: lm.type,
        x: lm.x,
        z: lm.z,
        owner: isVis || isOurs ? (lm.owner ?? -1) : (prev?.owner ?? -1),
        lastSeen: now,
      });
    }
    this.knownLandmarks = Array.from(this._landmarkMap.values());

    // 10. Garrisons & Fortified Ruins (FoW-gated, except owned by us/ally; respect sceneRules mutator)
    const garrisons = sim.worldMechanics?.garrisons || [];
    for (let i = 0; i < garrisons.length; i++) {
      const g = garrisons[i];
      if (!g) continue;
      const key = g.id ?? i;
      if (!sceneRulesOn && isNewSceneRuleItem('garrison', g)) {
        this._garrisonMap.delete(key);
        continue;
      }
      const isVis = isWorldVis(fog, g.x, g.z);
      const isExp = isWorldExp(fog, g.x, g.z);
      const isOurs = (g.owner ?? -1) >= 0 && (g.owner === this.team || this.isAlly(g.owner));
      if (!isVis && !isExp && !isOurs) continue;

      const prev = this._garrisonMap.get(key);
      const occCount = Array.isArray(g.occupants) ? g.occupants.length : (g.occupantCount ?? 0);
      this._garrisonMap.set(key, {
        id: key,
        type: g.type || 'garrison_strongpoint',
        x: g.x,
        z: g.z,
        owner: isVis || isOurs ? (g.owner ?? -1) : (prev?.owner ?? -1),
        occupantCount: isVis || isOurs ? occCount : (prev?.occupantCount ?? occCount),
        maxOccupants: g.maxOccupants ?? (g.type === 'fortified_ruin' ? 3 : 4),
        hp: isVis || isOurs ? (g.hp ?? 850) : (prev?.hp ?? g.hp ?? 850),
        maxHp: g.maxHp ?? g.hp ?? 850,
        destroyed: isVis || isOurs ? Boolean(g.destroyed) : Boolean(prev?.destroyed),
        lastSeen: now,
      });
    }
    this.knownGarrisons = Array.from(this._garrisonMap.values());

    // 11. Destroyable Crossings: Bridges, Causeways, Viaducts (FoW-gated, respect bridges mutator)
    const bridgesOn = sim.mutators?.bridges !== false;
    if (!bridgesOn) {
      this._bridgeMap.clear();
      this.knownBridges = [];
    } else {
      const bridges = sim.worldMechanics?.bridges || [];
      for (let i = 0; i < bridges.length; i++) {
        const br = bridges[i];
        if (!br) continue;
        const kx = br.kioskX ?? br.x;
        const kz = br.kioskZ ?? br.z;
        const isVis = isWorldVis(fog, br.x, br.z) || isWorldVis(fog, kx, kz);
        const isExp = isWorldExp(fog, br.x, br.z) || isWorldExp(fog, kx, kz);
        if (!isVis && !isExp) continue;

        const key = br.id ?? i;
        const prev = this._bridgeMap.get(key);
        this._bridgeMap.set(key, {
          id: key,
          kind: br.kind || 'bridge',
          x: br.x,
          z: br.z,
          kioskX: kx,
          kioskZ: kz,
          // Unseen with no earlier record (first explored between two updates): the generation-time
          // values, intact at full HP with no holo team, until the next sighting corrects them (#62).
          state: isVis ? (br.state ?? 'intact') : prev ? prev.state : 'intact',
          hp: isVis ? (br.hp ?? 800) : prev ? prev.hp : (br.maxHp ?? 800),
          maxHp: br.maxHp ?? br.hp ?? 800,
          holoTeam: isVis ? (br.holoTeam ?? -1) : prev ? prev.holoTeam : -1,
          lastSeen: now,
        });
      }
      this.knownBridges = Array.from(this._bridgeMap.values());
    }

    // 12. Collapsible Chokes & Tunnel Portals (FoW-gated, respect sceneRules mutator for tunnels)
    const chokes = sim.worldMechanics?.collapsibleChokes || [];
    for (let i = 0; i < chokes.length; i++) {
      const ch = chokes[i];
      if (!ch) continue;
      const key = ch.id ?? i;
      if (!sceneRulesOn && isNewSceneRuleItem('choke', ch)) {
        this._chokeMap.delete(key);
        continue;
      }
      const isVis = isWorldVis(fog, ch.x, ch.z);
      const isExp = isWorldExp(fog, ch.x, ch.z);
      if (!isVis && !isExp) continue;

      const prev = this._chokeMap.get(key);
      this._chokeMap.set(key, {
        id: key,
        kind: ch.kind || 'causeway',
        type: ch.type || 'collapsible_gantry',
        x: ch.x,
        z: ch.z,
        // As for bridges: generation-time values when unseen with no earlier record (#62).
        state: isVis ? (ch.state ?? 'intact') : prev ? prev.state : 'intact',
        hp: isVis ? (ch.hp ?? 240) : prev ? prev.hp : (ch.maxHp ?? 240),
        maxHp: ch.maxHp ?? ch.hp ?? 240,
        debrisHp: isVis ? (ch.debrisHp ?? 350) : prev ? prev.debrisHp : (ch.debrisMaxHp ?? 350),
        lastSeen: now,
      });
    }
    this.knownChokes = Array.from(this._chokeMap.values());

    // 13. Sacred Resonators (KOTH sites, FoW-gated except sites owned by us)
    const sacredSites = sim.worldMechanics?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const s = sacredSites[i] as {
        id?: number | string;
        tx?: number;
        tz?: number;
        x?: number;
        z?: number;
        owner?: number;
        captureTeam?: number;
        captureProgress?: number;
      };
      if (!s || typeof s.x !== 'number' || typeof s.z !== 'number') continue;
      const sx = s.x;
      const sz = s.z;
      const ownerLive = typeof s.owner === 'number' ? s.owner : -1;
      const isVis = isWorldVis(fog, sx, sz);
      const isExp = isWorldExp(fog, sx, sz);
      const isOurs = ownerLive >= 0 && (ownerLive === this.team || this.isAlly(ownerLive));
      const key = s.id ?? i + 1;
      const prev = this._sacredSiteMap.get(key);
      if (!isVis && !isExp && !isOurs && !prev) continue;
      // Losing a friendly site is known to its owners. The new occupier
      // and the progress of any unseen capture are not.
      const rememberedOwner = prev && !this.isAlly(prev.owner) ? prev.owner : -1;
      this._sacredSiteMap.set(key, {
        id: key,
        tx: typeof s.tx === 'number' ? s.tx : Math.floor(sx / TILE_SIZE),
        tz: typeof s.tz === 'number' ? s.tz : Math.floor(sz / TILE_SIZE),
        x: sx,
        z: sz,
        owner: isVis || isOurs ? ownerLive : rememberedOwner,
        captureTeam: isVis && typeof s.captureTeam === 'number' ? s.captureTeam : -1,
        captureProgress: isVis && typeof s.captureProgress === 'number' ? s.captureProgress : 0,
        lastSeen: isVis ? now : (prev?.lastSeen ?? 0),
      });
    }
    this.knownSacredSites = Array.from(this._sacredSiteMap.values());

    // 14. Maglev Waystations & Cargo Drops (FoW-gated except waystations owned by us)
    const maglevActive = sim.worldMechanics?.maglev?.active !== false;
    const waystations = maglevActive
      ? sim.worldMechanics?.maglev?.waystations || sim.worldMechanics?.waystations || []
      : [];
    for (let i = 0; i < waystations.length; i++) {
      const ws = waystations[i];
      if (!ws) continue;
      const isVis = isWorldVis(fog, ws.x, ws.z);
      const isExp = isWorldExp(fog, ws.x, ws.z);
      const isOurs = (ws.owner ?? -1) >= 0 && (ws.owner === this.team || this.isAlly(ws.owner));
      if (!isVis && !isExp && !isOurs) continue;

      const key = ws.id ?? i + 1;
      const prev = this._waystationMap.get(key);
      this._waystationMap.set(key, {
        id: key,
        x: ws.x,
        z: ws.z,
        owner: isVis || isOurs ? (ws.owner ?? -1) : (prev?.owner ?? -1),
        captureTeam: isVis ? (ws.captureTeam ?? -1) : (prev?.captureTeam ?? -1),
        captureProgress: isVis ? (ws.captureProgress ?? 0) : (prev?.captureProgress ?? 0),
        passCooldown: isVis ? (ws.passCooldown ?? 0) : (prev?.passCooldown ?? 0),
        lastSeen: now,
      });
    }
    this.knownWaystations = Array.from(this._waystationMap.values());

    const cargoDrops = maglevActive ? sim.worldMechanics?.maglev?.cargoDrops || [] : [];
    const activeDropIds = new Set<number | string>();
    for (let i = 0; i < cargoDrops.length; i++) {
      const cd = cargoDrops[i];
      if (!cd || cd.collected) continue;
      const key = cd.id ?? i + 1;
      activeDropIds.add(key);
      if (!isWorldVis(fog, cd.x, cd.z) && !isWorldExp(fog, cd.x, cd.z)) continue;
      this._cargoDropMap.set(key, {
        id: key,
        x: cd.x,
        z: cd.z,
        alloy: cd.alloy ?? 240,
        lastSeen: now,
      });
    }
    for (const [id, rec] of this._cargoDropMap.entries()) {
      if (!activeDropIds.has(id) && isWorldVis(fog, rec.x, rec.z)) {
        this._cargoDropMap.delete(id);
      }
    }
    this.knownCargoDrops = Array.from(this._cargoDropMap.values());

    // 15. Scrap Fields (FoW-gated, pruned when visible and depleted/gone)
    const scrapFields = sim.scrapFields || [];
    const activeScrapKeys = new Set<number | string>();
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (!sf || (sf.amount ?? 0) <= 0) continue;
      const sx = sf.x ?? ((sf.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sf.z ?? ((sf.tz ?? 0) + 0.5) * TILE_SIZE;
      const key = sf.id ?? `${sf.tx ?? Math.floor(sx / TILE_SIZE)}:${sf.tz ?? Math.floor(sz / TILE_SIZE)}`;
      activeScrapKeys.add(key);
      const isVis = isWorldVis(fog, sx, sz);
      const isExp = isWorldExp(fog, sx, sz);
      if (!isVis && !isExp) continue;

      const prev = this._scrapFieldMap.get(key);
      const sfMax = typeof sf.maxAmount === 'number' && Number.isFinite(sf.maxAmount) ? sf.maxAmount : (sf.amount ?? 0);
      const prevBase = this._scrapBaselines.get(key);
      this._scrapBaselines.set(key, {
        x: sx,
        z: sz,
        maxAmount: Math.max(prevBase?.maxAmount ?? 0, sfMax, sf.amount ?? 0),
      });
      this._scrapFieldMap.set(key, {
        id: key,
        tx: sf.tx ?? Math.floor(sx / TILE_SIZE),
        tz: sf.tz ?? Math.floor(sz / TILE_SIZE),
        x: sx,
        z: sz,
        amount: isVis ? (sf.amount ?? 0) : (prev?.amount ?? sf.amount ?? 0),
        lastSeen: now,
      });
    }
    for (const [key, rec] of this._scrapFieldMap.entries()) {
      if (!activeScrapKeys.has(key) && isWorldVis(fog, rec.x, rec.z)) {
        this._scrapFieldMap.delete(key);
      }
    }
    this.knownScrapFields = Array.from(this._scrapFieldMap.values());

    // 16. Vehicle Wreckage & Crashed Hulks (FoW-gated, pruned when seen salvaged/cleared)
    const wreckage = sim.wreckage || [];
    const activeWreckIds = new Set<number>();
    for (let i = 0; i < wreckage.length; i++) {
      const w = wreckage[i];
      if (!w) continue;
      activeWreckIds.add(w.id);
      if (!isWorldVis(fog, w.x, w.z) && !isWorldExp(fog, w.x, w.z)) continue;
      this._wreckageMap.set(w.id, { id: w.id, x: w.x, z: w.z, lastSeen: now });
    }
    for (const [id, rec] of this._wreckageMap.entries()) {
      if (!activeWreckIds.has(id) && isWorldVis(fog, rec.x, rec.z)) {
        this._wreckageMap.delete(id);
      }
    }
    this.knownWreckage = Array.from(this._wreckageMap.values());

    const crashedHulks = sim.disasters?.crashedHulks || [];
    const activeHulkIds = new Set<number>();
    for (let i = 0; i < crashedHulks.length; i++) {
      const h = crashedHulks[i];
      if (!h) continue;
      activeHulkIds.add(h.id);
      const isVis = isWorldVis(fog, h.x, h.z);
      const isExp = isWorldExp(fog, h.x, h.z);
      if (!isVis && !isExp) continue;
      const prev = this._crashedHulkMap.get(h.id);
      this._crashedHulkMap.set(h.id, {
        id: h.id,
        x: h.x,
        z: h.z,
        scrapped: isVis ? Boolean(h.scrapped) : Boolean(prev?.scrapped),
        lastSeen: now,
      });
    }
    for (const [id, rec] of this._crashedHulkMap.entries()) {
      if (!activeHulkIds.has(id) && isWorldVis(fog, rec.x, rec.z)) {
        this._crashedHulkMap.delete(id);
      }
    }
    this.knownCrashedHulks = Array.from(this._crashedHulkMap.values());
  }

  /**
   * Static infantry cover fields (#112): a field becomes known once its centre is explored or
   * visible, and every field is forgotten while scene rules are off.
   */
  _refreshKnownCoverFields(fog: AIFogLike | null, now: number, sceneRulesOn: boolean): void {
    if (!sceneRulesOn) {
      this._coverFieldMap.clear();
      this.knownCoverFields = [];
      return;
    }
    const coverFields = this.sim.map?.coverFields || [];
    for (let i = 0; i < coverFields.length; i++) {
      const cf = coverFields[i];
      if (!cf || !(cf.radius > 0)) continue;
      const isVis =
        isWorldVis(fog, cf.x, cf.z) ||
        Boolean(fog && typeof fog.isVisible === 'function' && fog.isVisible(cf.tx, cf.tz));
      const isExp =
        isWorldExp(fog, cf.x, cf.z) ||
        Boolean(fog && typeof fog.isExplored === 'function' && fog.isExplored(cf.tx, cf.tz));
      if (!isVis && !isExp) continue;
      this._coverFieldMap.set(cf.id, {
        id: cf.id,
        siteId: cf.siteId,
        kitId: cf.kitId,
        tx: cf.tx,
        tz: cf.tz,
        x: cf.x,
        z: cf.z,
        radius: cf.radius,
        damageMult: cf.damageMult,
        lastSeen: now,
      });
    }
    this.knownCoverFields = Array.from(this._coverFieldMap.values());
  }

  _updateUnderAttackState(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    now: number
  ): void {
    let bestThreat: { x: number; z: number; unitId: number } | null = null;
    let bestDist = Infinity;

    for (const e of this.knownEnemyUnits.values()) {
      // Passing workers are economic targets, not an attack on the base.
      if (e.isHarvester || e.type === 'salvager' || e.isDecoy) continue;
      // Prioritize enemies currently visible or very recently spotted near home
      if (now - e.lastSeen > 4.0) continue;
      if (fog && !isWorldVis(fog, e.x, e.z) && now - e.lastSeen > 2.0) continue;

      for (let i = 0; i < myBuildings.length; i++) {
        const b = myBuildings[i];
        const d = Math.hypot(e.x - b.x, e.z - b.z);
        if (d < 26 && d < bestDist) {
          bestDist = d;
          bestThreat = { x: e.x, z: e.z, unitId: e.id };
        }
      }

      if (!bestThreat) {
        for (let i = 0; i < myUnits.length; i++) {
          const u = myUnits[i];
          if (u.type !== 'harvester' && u.type !== 'salvager') continue;
          const d = Math.hypot(e.x - u.x, e.z - u.z);
          if (d < 16 && d < bestDist) {
            bestDist = d;
            bestThreat = { x: e.x, z: e.z, unitId: e.id };
          }
        }
      }
    }

    let recentHit: DamageAlertEvent | null = null;
    for (let i = this.recentDamageEvents.length - 1; i >= 0; i--) {
      const ev = this.recentDamageEvents[i];
      if (now - ev.time <= 4.5) {
        recentHit = ev;
        break;
      }
    }

    if (bestThreat) {
      this.underAttack = true;
      this.baseThreatPos = { x: bestThreat.x, z: bestThreat.z };
    } else if (recentHit) {
      this.underAttack = true;
      this.baseThreatPos = { x: recentHit.x, z: recentHit.z };
    } else {
      this.underAttack = false;
      this.baseThreatPos = null;
    }
  }

  _updateNomadicCrystalMemory(fog: AIFogLike | null, myBuildings: AIBuildingState[]): void {
    const sim = this.sim;
    const cs = sim?.crystalSim;
    if (!cs || !cs.amount) return;
    const mapSize = sim.map?.size || MAP_SIZE;
    const N = mapSize * mapSize;
    if (this._exploredCrystalAmount.length !== N) {
      this._exploredCrystalAmount = new Int16Array(N).fill(-1);
      this._exploredCrystalPeak = new Uint16Array(N);
      this._initialCrystalAmountByIdx = null;
    }

    if (this._initialCrystalMapRef !== (sim.map ?? null)) {
      this._initialCrystalMapRef = sim.map ?? null;
      const initList = sim.map?.initialCrystals;
      if (Array.isArray(initList) && initList.length > 0) {
        const scale =
          sim.nomadic?.reserveScale ??
          sim.nomadic?.getState?.()?.reserveScale ??
          (sim.nomadicConfig?.depletionRate === 'extreme' ? 0.35 : 0.45);
        const initArr = new Uint16Array(N);
        for (let i = 0; i < initList.length; i++) {
          const c = initList[i];
          if (!c || c.tx < 0 || c.tx >= mapSize || c.tz < 0 || c.tz >= mapSize) continue;
          const idx = c.tz * mapSize + c.tx;
          const baseAmt = normalizeNomadicCrystalAmount(c.amount || 0, c.variant ?? 1);
          const scaled = Math.max(1, Math.min(65535, Math.round(baseAmt * scale)));
          if (scaled > initArr[idx]) initArr[idx] = scaled;
        }
        this._initialCrystalAmountByIdx = initArr;
      } else {
        this._initialCrystalAmountByIdx = null;
      }
    }

    const hasIsVis = Boolean(fog && (typeof fog.isVisible === 'function' || typeof fog.isWorldVisible === 'function'));
    const hasIsExp = Boolean(
      fog && (typeof fog.isExplored === 'function' || typeof fog.isWorldExplored === 'function')
    );

    const csAmount = cs.amount;
    forEachMapTile(mapSize, (tx, tz, idx, wx, wz) => {
      let isVis = false;
      let isExp = false;
      if (fog) {
        if (hasIsVis) {
          isVis = Boolean(typeof fog.isVisible === 'function' ? fog.isVisible(tx, tz) : fog.isWorldVisible?.(wx, wz));
        }
        isExp =
          isVis ||
          (hasIsExp
            ? Boolean(typeof fog.isExplored === 'function' ? fog.isExplored(tx, tz) : fog.isWorldExplored?.(wx, wz))
            : false);
      } else {
        for (let bi = 0; bi < myBuildings.length; bi++) {
          const b = myBuildings[bi];
          const dx = wx - b.x;
          const dz = wz - b.z;
          if (dx * dx + dz * dz <= 64 * 64) {
            isVis = true;
            isExp = true;
            break;
          }
        }
      }
      if (!isExp) return;
      if (isVis || this._exploredCrystalAmount[idx] < 0) {
        const amt = csAmount[idx] || 0;
        this._exploredCrystalAmount[idx] = amt;
        const initAmt = this._initialCrystalAmountByIdx ? this._initialCrystalAmountByIdx[idx] : 0;
        const peak = Math.max(this._exploredCrystalPeak[idx], amt, initAmt);
        this._exploredCrystalPeak[idx] = peak;
      }
    });
  }

  _forEachAlertPing(
    now: number,
    visitor: (ping: {
      id?: number | string;
      x: number;
      z: number;
      team?: number;
      kind: string;
      label: string;
      cue: string;
      time: number;
      fromLast: boolean;
    }) => void
  ): void {
    const sim = this.sim;
    const pings = sim?.alertPings;
    if (Array.isArray(pings)) {
      for (let i = 0; i < pings.length; i++) {
        const p = pings[i];
        if (!p || typeof p.x !== 'number' || typeof p.z !== 'number') continue;
        const pTime = typeof p.time === 'number' && Number.isFinite(p.time) ? p.time : now;
        visitor({
          id: p.id,
          x: p.x,
          z: p.z,
          team: p.team,
          kind: String(p.kind || ''),
          label: String(p.label || ''),
          cue: String(p.cue || ''),
          time: pTime,
          fromLast: false,
        });
      }
    }
    const lastPing = sim?._lastAlertPing;
    if (lastPing && typeof lastPing.x === 'number' && typeof lastPing.z === 'number') {
      const pTime = typeof lastPing.time === 'number' && Number.isFinite(lastPing.time) ? lastPing.time : now;
      if (now - pTime <= 60) {
        visitor({
          x: lastPing.x,
          z: lastPing.z,
          team: lastPing.team,
          kind: String(lastPing.kind || ''),
          label: String(lastPing.label || ''),
          cue: String(lastPing.cue || ''),
          time: pTime,
          fromLast: true,
        });
      }
    }
  }

  _updateNomadicOasisPings(fog: AIFogLike | null, now: number): void {
    const sim = this.sim;
    const isOasisLikePing = (kind: string, label: string, cue: string): boolean => {
      if (
        kind === 'oasis' ||
        kind === 'oasis_bloom' ||
        kind === 'bloom' ||
        kind === 'cache' ||
        kind === 'drop_pod' ||
        kind === 'supply_drop'
      ) {
        return true;
      }
      return /oasis|bloom|starfire|drop[- ]?pod|scrap\s*drop/i.test(`${label} ${cue}`);
    };

    const recordPing = (
      id: string | number,
      x: number,
      z: number,
      kind: string,
      label: string,
      pingTime: number
    ): void => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const isExp = isWorldExp(fog, x, z);
      const prev = this._oasisPingMap.get(id);
      const exploredAt = isExp ? (prev && prev.exploredAt >= 0 ? prev.exploredAt : now) : -1;
      this._oasisPingMap.set(id, {
        id,
        x,
        z,
        kind,
        label,
        time: prev ? Math.min(prev.time, pingTime) : pingTime,
        explored: isExp,
        exploredAt,
      });
    };

    this._forEachAlertPing(now, (p) => {
      if (!isOasisLikePing(p.kind, p.label, p.cue)) return;
      const key = p.fromLast
        ? `last:${Math.round(p.x)}:${Math.round(p.z)}:${Math.round(p.time)}`
        : (p.id ?? `ping:${Math.round(p.x)}:${Math.round(p.z)}`);
      recordPing(key, p.x, p.z, p.kind || 'oasis', p.label, p.time);
    });

    const oasisLists = [sim?.nomadic?.activeOases, sim?.nomadic?.oases, sim?.nomadic?.getState?.()?.activeOases];
    for (let li = 0; li < oasisLists.length; li++) {
      const list = oasisLists[li];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (!o || typeof o.x !== 'number' || typeof o.z !== 'number') continue;
        // Zero-cheat FoW: only expose unvisited oases when explicitly pinged/exposed globally or already explored
        const globallyPinged = o.pinged === true || o.exposed === true;
        if (!globallyPinged && !isWorldExp(fog, o.x, o.z)) continue;
        const key = o.id ?? `oasis:${Math.round(o.x)}:${Math.round(o.z)}`;
        recordPing(key, o.x, o.z, 'oasis', 'STARFIRE OASIS BLOOM', now);
      }
    }

    for (const [key, rec] of this._oasisPingMap.entries()) {
      const isExp = isWorldExp(fog, rec.x, rec.z);
      if (isExp && !rec.explored) {
        rec.explored = true;
        rec.exploredAt = now;
      }
      if (now - rec.time > 110 || (rec.explored && rec.exploredAt >= 0 && now - rec.exploredAt > 18)) {
        this._oasisPingMap.delete(key);
      }
    }
    this.knownOasisPings = Array.from(this._oasisPingMap.values());
  }

  _updateNomadicIntel(
    myBuildings: AIBuildingState[],
    myUnits: AIUnitState[],
    fog: AIFogLike | null,
    now: number
  ): void {
    const sim = this.sim;
    const nomadicActive = sim?.gameMode === 'nomadic_mcv' || Boolean(sim?.nomadic?.active);
    if (!nomadicActive) {
      this.nomadicIntel = null;
      this.knownOasisPings = [];
      this._nomadicCampAnchor = null;
      return;
    }

    this._updateNomadicCrystalMemory(fog, myBuildings);
    this._updateNomadicOasisPings(fog, now);

    const cfg = sim.nomadic?.config || sim.nomadic?.getState?.()?.config || sim.nomadicConfig || {};
    const suddenDeathMcv = cfg.suddenDeathMcv !== undefined ? Boolean(cfg.suddenDeathMcv) : true;
    const maxYardCount = typeof cfg.maxYardCount === 'number' ? cfg.maxYardCount : 1;
    const buildingCap = typeof cfg.buildingCap === 'number' ? cfg.buildingCap : 14;
    const salvageRefundMult = typeof cfg.salvageRefundMult === 'number' ? cfg.salvageRefundMult : 0.85;
    const packDurationSec = typeof cfg.packDurationSec === 'number' ? cfg.packDurationSec : 4.0;

    let yardCount = 0;
    let nonWallBuildingCount = 0;
    let primaryYard: AIBuildingState | null = null;
    const packingYards: AIBuildingState[] = [];
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      if (!BUILDINGS[b.type]?.isWall) nonWallBuildingCount++;
      if (b.type === 'yard') {
        yardCount++;
        if (!primaryYard) primaryYard = b;
        if (b.packing) packingYards.push(b);
      }
    }

    const myMcvs: AIUnitState[] = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u && u.hp > 0 && (u.type === 'mcv' || u.isMcv || UNITS[u.type]?.isMcv)) {
        myMcvs.push(u);
      }
    }

    // Compute local Vitrix + Scrap reserves near primary Construction Yard (strictly from FoW-gated memory)
    let localReserves: NomadicLocalReserves | null = null;
    if (primaryYard) {
      const mapSize = sim.map?.size || MAP_SIZE;
      const hx = primaryYard.x;
      const hz = primaryYard.z;
      const vitrixRadius = 64;
      const scrapRadius = 46;
      let vitrixRemaining = 0;
      let vitrixBaseline = 0;
      forEachWorldRadiusTile(hx, hz, vitrixRadius, mapSize, (idx) => {
        const rem = this._exploredCrystalAmount[idx];
        if (rem < 0) return; // Unexplored tile
        vitrixRemaining += rem;
        vitrixBaseline += Math.max(rem, this._exploredCrystalPeak[idx] || 0);
      });

      let scrapRemaining = 0;
      let scrapBaseline = 0;
      for (const [key, base] of this._scrapBaselines.entries()) {
        if ((base.x - hx) * (base.x - hx) + (base.z - hz) * (base.z - hz) > scrapRadius * scrapRadius) continue;
        scrapBaseline += base.maxAmount;
        const cur = this._scrapFieldMap.get(key);
        if (cur && cur.amount > 0) scrapRemaining += cur.amount;
      }

      const vitrixPct = vitrixBaseline > 0 ? clamp(vitrixRemaining / vitrixBaseline, 0, 1) : 0;
      const scrapPct = scrapBaseline > 0 ? clamp(scrapRemaining / scrapBaseline, 0, 1) : 0;
      const totalBaseline = vitrixBaseline + scrapBaseline * 0.5;
      const totalRemaining = vitrixRemaining + scrapRemaining * 0.5;
      const combinedPct = totalBaseline > 0 ? clamp(totalRemaining / totalBaseline, 0, 1) : 0;
      const depleted =
        totalBaseline > 0
          ? combinedPct < 0.15 || (vitrixBaseline > 0 && vitrixPct < 0.1 && vitrixRemaining < 25)
          : true;

      localReserves = {
        homeX: hx,
        homeZ: hz,
        vitrixRemaining,
        vitrixBaseline,
        vitrixPct,
        scrapRemaining,
        scrapBaseline,
        scrapPct,
        combinedPct,
        depleted,
      };
    }

    const spottedEnemyMcvs: KnownEnemyUnit[] = [];
    for (const eu of this.knownEnemyUnits.values()) {
      if (eu && (eu.isMcv || eu.type === 'mcv')) {
        spottedEnemyMcvs.push(eu);
      }
    }

    let ownMcvThreatened = false;
    let ownMcvThreatPos: { x: number; z: number } | null = null;
    let bestThreatDist = Infinity;
    const mcvAnchors: Array<{ id: number; x: number; z: number }> = [
      ...myMcvs.map((m) => ({ id: m.id, x: m.x, z: m.z })),
      ...packingYards.map((y) => ({ id: y.id, x: y.x, z: y.z })),
    ];
    if (mcvAnchors.length > 0) {
      for (const eu of this.knownEnemyUnits.values()) {
        if (now - eu.lastSeen > 4.0) continue;
        for (let ai = 0; ai < mcvAnchors.length; ai++) {
          const a = mcvAnchors[ai];
          const d = Math.hypot(eu.x - a.x, eu.z - a.z);
          if (d <= 28 && d < bestThreatDist) {
            bestThreatDist = d;
            ownMcvThreatened = true;
            ownMcvThreatPos = { x: eu.x, z: eu.z };
          }
        }
      }
      if (!ownMcvThreatened) {
        const anchorIds = new Set(mcvAnchors.map((a) => a.id));
        for (let i = this.recentDamageEvents.length - 1; i >= 0; i--) {
          const ev = this.recentDamageEvents[i];
          if (now - ev.time <= 4.5 && anchorIds.has(ev.entityId)) {
            ownMcvThreatened = true;
            ownMcvThreatPos = { x: ev.x, z: ev.z };
            break;
          }
        }
      }
    }

    let stagnantCampSec = 0;
    if (!primaryYard) {
      this._nomadicCampAnchor = null;
    } else {
      const simCampSec =
        typeof sim.nomadic?.getTeamCampSec === 'function'
          ? sim.nomadic.getTeamCampSec(this.team)
          : sim.nomadic?.yardCampAnchors?.[this.team]?.campSec;
      if (typeof simCampSec === 'number' && Number.isFinite(simCampSec)) {
        stagnantCampSec = Math.max(0, simCampSec);
        this._nomadicCampAnchor = { x: primaryYard.x, z: primaryYard.z, campSec: stagnantCampSec, lastTime: now };
      } else {
        const prevAnchor = this._nomadicCampAnchor;
        if (!prevAnchor || Math.hypot(primaryYard.x - prevAnchor.x, primaryYard.z - prevAnchor.z) > 16.0) {
          this._nomadicCampAnchor = { x: primaryYard.x, z: primaryYard.z, campSec: 0, lastTime: now };
          stagnantCampSec = 0;
        } else {
          const dt = Math.max(0, now - prevAnchor.lastTime);
          prevAnchor.campSec += dt;
          prevAnchor.lastTime = now;
          stagnantCampSec = prevAnchor.campSec;
        }
      }
    }

    this.nomadicIntel = {
      active: true,
      suddenDeathMcv,
      maxYardCount,
      buildingCap,
      salvageRefundMult,
      packDurationSec,
      hasYard: yardCount > 0,
      hasMcv: myMcvs.length > 0,
      yardCount,
      mcvCount: myMcvs.length,
      nonWallBuildingCount,
      localReserves,
      knownOasisPings: this.knownOasisPings,
      spottedEnemyMcvs,
      ownMcvThreatened,
      ownMcvThreatPos,
      stagnantCampSec,
    };
  }

  _updateDoomsdayIntel(myBuildings: AIBuildingState[]): void {
    const sim = this.sim;
    const doomsdayActive = sim?.gameMode === 'superweapon_race' || Boolean(sim?.doomsday?.active);
    if (!doomsdayActive) {
      this.doomsdayIntel = null;
      return;
    }

    // Viewer-scoped Doomsday telemetry (never leaks unrevealed enemy coordinates: x/z stay null under FoW)
    const tel = typeof sim.doomsday?.getState === 'function' ? sim.doomsday.getState(this.team) : null;
    const cfg = tel?.config || sim.doomsday?.config || sim.superweaponConfig || {};
    const globalTelemetry =
      tel?.globalTelemetry ?? (cfg.globalTelemetry !== undefined ? Boolean(cfg.globalTelemetry) : true);
    const rawCap = tel?.catalystCapLimit !== undefined ? tel.catalystCapLimit : sim.doomsday?.getCatalystCapLimit?.();
    const catalystCapLimit =
      rawCap === null
        ? null
        : typeof rawCap === 'number'
          ? rawCap
          : cfg.catalystCap === 'unlimited'
            ? null
            : typeof cfg.catalystCap === 'number'
              ? cfg.catalystCap
              : 2;

    const knownEnemyShieldDomes: KnownEnemyBuilding[] = [];
    const knownEnemyPowerPlants: KnownEnemyBuilding[] = [];
    const knownEnemySuperweapons: KnownEnemyBuilding[] = [];
    const knownEnemyWonders: KnownEnemyBuilding[] = [];
    for (const eb of this.knownEnemyBuildings.values()) {
      if (!eb) continue;
      if (eb.type === 'aegis_dome') knownEnemyShieldDomes.push(eb);
      else if (eb.type === 'power' || eb.type === 'geotap') knownEnemyPowerPlants.push(eb);
      else if (eb.type === 'superweapon') knownEnemySuperweapons.push(eb);
      else if (eb.type === 'wonder') knownEnemyWonders.push(eb);
    }

    let ownCannonCount = 0;
    let ownAegisCount = 0;
    let ownWonderCount = 0;
    let ownWonderStage = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!b || b.hp <= 0) continue;
      if (b.type === 'superweapon') ownCannonCount++;
      else if (b.type === 'aegis_dome') ownAegisCount++;
      else if (b.type === 'wonder') {
        ownWonderCount++;
        const st = sim.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1;
        if (st > ownWonderStage) ownWonderStage = st;
      }
    }

    const ownTel = tel?.teams?.find((t) => t.team === this.team);
    const enemies: DoomsdayEnemySummary[] = [];
    let enemyHasUnrevealedSuperweapon = false;
    let enemyHasActiveCountdown = false;

    if (tel && globalTelemetry && Array.isArray(tel.teams)) {
      for (let i = 0; i < tel.teams.length; i++) {
        const et = tel.teams[i];
        if (!et || et.defeated || !this.isEnemy(et.team)) continue;
        const revealedLaunchers = (et.cannons || [])
          .filter((c) => c.revealed && c.x !== null && c.z !== null)
          .map((c) => ({ buildingId: c.buildingId, x: c.x!, z: c.z!, status: c.status }));
        const revealedWonders = (et.wonders || [])
          .filter((w) => w.revealed && w.x !== null && w.z !== null)
          .map((w) => ({ buildingId: w.buildingId, x: w.x!, z: w.z!, stage: w.stage }));
        const hasUnrevealedLauncher = (et.cannons || []).some((c) => !c.revealed);
        const hasUnrevealedWonder = (et.wonders || []).some((w) => !w.revealed);
        if (hasUnrevealedLauncher || hasUnrevealedWonder) enemyHasUnrevealedSuperweapon = true;
        if ((et.wonderCountdownRemaining ?? 0) > 0 || (et.readyCannonCount || 0) > 0) {
          enemyHasActiveCountdown = true;
        }
        enemies.push({
          team: et.team,
          cannonCount: et.cannonCount,
          totalCannonCount: et.totalCannonCount,
          constructingCannonCount: et.constructingCannonCount,
          readyCannonCount: et.readyCannonCount,
          onlineCannonCount: et.onlineCannonCount,
          lowPower: Boolean(et.lowPower),
          wonderStage: et.wonderStage,
          wonderCountdownRemaining: et.wonderCountdownRemaining,
          hasUnrevealedLauncher,
          hasUnrevealedWonder,
          revealedLaunchers,
          revealedWonders,
        });
      }
    }

    const incomingThreatStrikes = (tel?.pendingStrikes || [])
      .filter((s) => s.revealed && s.x !== null && s.z !== null && this.isEnemy(s.team))
      .map((s) => ({
        id: s.id,
        team: s.team,
        x: s.x!,
        z: s.z!,
        delayRemaining: s.delayRemaining,
      }));

    this.doomsdayIntel = {
      active: true,
      economyPace: String(cfg.economyPace || 'fast'),
      catalystCapLimit,
      catalystCooldownSec: typeof cfg.catalystCooldownSec === 'number' ? cfg.catalystCooldownSec : 45,
      wonderCountdownSec: typeof cfg.wonderCountdownSec === 'number' ? cfg.wonderCountdownSec : 150,
      globalTelemetry,
      ownCannonCount: ownTel?.cannonCount ?? ownCannonCount,
      ownReadyCannonCount: ownTel?.readyCannonCount ?? 0,
      ownConstructingCannonCount: ownTel?.constructingCannonCount ?? 0,
      ownOnlineCannonCount: ownTel?.onlineCannonCount ?? 0,
      ownNextReadySec: ownTel?.nextReadySec ?? null,
      ownAegisCount,
      ownWonderCount,
      ownWonderStage: ownTel?.wonderStage ?? ownWonderStage,
      incomingThreatStrikes,
      enemies,
      enemyHasUnrevealedSuperweapon,
      enemyHasActiveCountdown,
      knownEnemyShieldDomes,
      knownEnemyPowerPlants,
      knownEnemySuperweapons,
      knownEnemyWonders,
    };
  }

  _updateWonderPingTarget(myBuildings: AIBuildingState[], fog: AIFogLike | null, now: number): void {
    const sim = this.sim;
    const wv = sim?.strategy?.wonderVictory;
    const isWonderPing = (kind: string, cue: string): boolean =>
      kind === 'wonder' || kind === 'wonder_ascendance' || cue === 'wonder_ascendance';

    const inferPingTeam = (x: number, z: number, rawTeam: number | undefined): number => {
      if (typeof rawTeam === 'number' && Number.isFinite(rawTeam) && rawTeam >= 0) return rawTeam;
      if (Array.isArray(sim?.alerts)) {
        for (let i = sim.alerts.length - 1; i >= 0; i--) {
          const a = sim.alerts[i];
          if (
            a &&
            a.type === 'wonder' &&
            typeof a.team === 'number' &&
            a.team >= 0 &&
            typeof a.x === 'number' &&
            typeof a.z === 'number' &&
            Math.hypot(a.x - x, a.z - z) <= 10
          ) {
            return a.team;
          }
        }
      }
      if (wv?.active && typeof wv.team === 'number' && wv.team >= 0) {
        return wv.team;
      }
      return -1;
    };

    const considerPing = (x: number, z: number, rawTeam: number | undefined, pingTime: number): void => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const team = inferPingTeam(x, z, rawTeam);
      if (team >= 0 && !this.isEnemy(team)) return;
      if (team < 0 && myBuildings.some((b) => b.type === 'wonder' && Math.hypot(b.x - x, b.z - z) <= 10)) {
        return;
      }
      const prev = this.wonderPingTarget;
      if (!prev || pingTime >= prev.time) {
        this.wonderPingTarget = { x, z, team, time: pingTime };
      }
    };

    this._forEachAlertPing(now, (p) => {
      if (!isWonderPing(p.kind, p.cue)) return;
      considerPing(p.x, p.z, p.team, p.time);
    });

    if (wv?.active) {
      this._wonderVictoryWasActive = true;
    } else if (this._wonderVictoryWasActive && wv && !wv.active) {
      this._wonderVictoryWasActive = false;
      this.wonderPingTarget = null;
    }

    // Clear stale ping if live FoW inspects the pinged location and confirms no enemy wonder stands there
    if (this.wonderPingTarget && isWorldVis(fog, this.wonderPingTarget.x, this.wonderPingTarget.z)) {
      let hasEnemyWonderAtPing = false;
      for (const eb of this.knownEnemyBuildings.values()) {
        if (eb.type === 'wonder' && Math.hypot(eb.x - this.wonderPingTarget.x, eb.z - this.wonderPingTarget.z) <= 12) {
          hasEnemyWonderAtPing = true;
          break;
        }
      }
      if (!hasEnemyWonderAtPing && now - this.wonderPingTarget.time > 2.0) {
        this.wonderPingTarget = null;
      }
    }
  }

  _updateDisasterFlags(): void {
    const sim = this.sim;
    const activeType = sim?.disasters?.activeDisaster?.type;
    const activePhase = sim?.disasters?.activeDisaster?.phase;
    const isEffectPhase = !activePhase || activePhase === 'active';
    this.ionStormActive = Boolean(
      sim?.disasters?.ionStormActive || sim?.ionStormActive || (activeType === 'ion_storm' && isEffectPhase)
    );
    this.acidSurgeActive = Boolean(
      sim?.disasters?.acidSurgeActive || sim?.acidSurgeActive || (activeType === 'acid_surge' && isEffectPhase)
    );
  }

  _updateWaveSurvivalIntel(): void {
    const sim = this.sim;
    if (sim?.gameMode !== 'siege_protocol' && !sim?.waveSurvival) {
      this.waveSurvivalIntel = null;
      return;
    }
    const ws = sim.waveSurvival;
    const raw = typeof ws?.getSnapshot === 'function' ? ws.getSnapshot() : null;
    if (!raw) {
      this.waveSurvivalIntel = null;
      return;
    }
    const portals: WaveSurvivalPortalIntel[] = [];
    const rawPortals = Array.isArray(raw.activePortals) ? raw.activePortals : [];
    for (let i = 0; i < rawPortals.length; i++) {
      const p = rawPortals[i];
      if (!p) continue;
      const pos = resolveFeaturePos(sim, p);
      if (!pos) continue;
      portals.push({
        id: String(p.id),
        name: p.name,
        tx: p.tx,
        tz: p.tz,
        x: pos.x,
        z: pos.z,
        sector: p.sector,
        laneTag: p.laneTag,
      });
    }
    const targetWaves = raw.targetWaves === undefined ? null : raw.targetWaves;
    const variant = String(
      raw.variant ??
        sim.siegeConfig?.variant ??
        (targetWaves === null ? 'endless' : targetWaves <= 15 ? 'holdout_15' : 'holdout_20')
    );
    const nextWaveSec =
      typeof raw.nextWaveSec === 'number' && Number.isFinite(raw.nextWaveSec)
        ? Math.max(0, raw.nextWaveSec)
        : typeof raw.timeToNextWave === 'number' && Number.isFinite(raw.timeToNextWave)
          ? Math.max(0, raw.timeToNextWave)
          : 0;
    this.waveSurvivalIntel = {
      active: raw.active !== undefined ? Boolean(raw.active) : ws?.active !== false,
      wave: raw.wave ?? 0,
      targetWaves,
      phase: String(raw.phase || 'grace'),
      variant,
      threatClass: String(raw.threatClass || 'probe'),
      isBossWave: Boolean(raw.isBossWave),
      activePortals: portals,
      compositionPreview: Array.isArray(raw.compositionPreview)
        ? raw.compositionPreview.map((c) => ({
            unitType: String(c.unitType),
            count: Number(c.count) || 0,
            ...(c.veterancy !== undefined ? { veterancy: c.veterancy } : {}),
          }))
        : null,
      nextWaveSec,
      remainingHostiles: raw.remainingHostiles ?? 0,
      activeEvent: raw.activeEvent ?? null,
    };
  }

  _updateGauntletIntel(): void {
    const sim = this.sim;
    if (sim?.gameMode !== 'tactical_gauntlet' && !sim?.tacticalGauntlet?.active) {
      this.gauntletIntel = null;
      return;
    }
    const tg = sim.tacticalGauntlet;
    if (!tg) {
      this.gauntletIntel = null;
      return;
    }
    const raw =
      typeof tg.getSnapshot === 'function'
        ? tg.getSnapshot()
        : typeof tg.getState === 'function'
          ? tg.getState()
          : null;
    if (!raw) {
      this.gauntletIntel = null;
      return;
    }
    const rawObjectives = Array.isArray(raw.objectives) ? raw.objectives : [];
    const objectives: GauntletObjectiveIntel[] = [];
    for (let i = 0; i < rawObjectives.length; i++) {
      const o = rawObjectives[i];
      if (!o || typeof o !== 'object') continue;
      const pos = resolveFeaturePos(sim, o as AIHazardRecord);
      objectives.push({
        id: String(o.id ?? i),
        label: String(o.label ?? ''),
        priority: String(o.priority ?? 'primary'),
        kind: String(o.kind ?? 'destroy'),
        completed: Boolean(o.completed),
        ...(o.failed !== undefined ? { failed: Boolean(o.failed) } : {}),
        ...(pos ? { x: pos.x, z: pos.z } : {}),
        ...(typeof o.tx === 'number' ? { tx: o.tx } : {}),
        ...(typeof o.tz === 'number' ? { tz: o.tz } : {}),
        ...(typeof o.radius === 'number' ? { radius: o.radius } : {}),
        ...(typeof o.sectorId === 'string' ? { sectorId: o.sectorId } : {}),
        ...(typeof o.targetBuildingType === 'string' ? { targetBuildingType: o.targetBuildingType } : {}),
        ...(Array.isArray(o.targetBuildingTypes) ? { targetBuildingTypes: o.targetBuildingTypes.map(String) } : {}),
        ...(Array.isArray(o.targetBuildingIds) ? { targetBuildingIds: o.targetBuildingIds.map(Number) } : {}),
      });
    }
    const rawCheckpoints = Array.isArray(raw.checkpoints) ? raw.checkpoints : [];
    const checkpoints: GauntletCheckpointIntel[] = [];
    for (let i = 0; i < rawCheckpoints.length; i++) {
      const c = rawCheckpoints[i];
      if (!c || typeof c !== 'object') continue;
      const pos = resolveFeaturePos(sim, c as AIHazardRecord);
      if (!pos) continue;
      checkpoints.push({
        id: String(c.id ?? i),
        ...(typeof c.label === 'string' ? { label: c.label } : {}),
        x: pos.x,
        z: pos.z,
        radius: typeof c.radius === 'number' && Number.isFinite(c.radius) ? c.radius : 8,
        reached: Boolean(c.reached),
        ...(c.grantNanoKit !== undefined ? { grantNanoKit: Boolean(c.grantNanoKit) } : {}),
      });
    }
    const rawSkydrops = Array.isArray(raw.pendingSkydrops)
      ? raw.pendingSkydrops
      : Array.isArray(tg.pendingSkydrops)
        ? tg.pendingSkydrops
        : [];
    const pendingSkydrops: GauntletSkydropIntel[] = [];
    for (let i = 0; i < rawSkydrops.length; i++) {
      const sd = rawSkydrops[i];
      if (!sd || (typeof sd.team === 'number' && !this.isAlly(sd.team))) continue;
      pendingSkydrops.push({
        id: sd.id,
        team: sd.team,
        x: sd.x,
        z: sd.z,
        remainingSec: sd.remainingSec,
        squad: Array.isArray(sd.squad) ? [...sd.squad] : [],
      });
    }
    this.gauntletIntel = {
      active: raw.active !== undefined ? Boolean(raw.active) : Boolean(tg.active),
      objectives,
      checkpoints,
      pendingSkydrops,
      ...(typeof raw.outcome === 'string' ? { outcome: raw.outcome } : {}),
    };
  }

  _buildSnapshot(): AIPerceptionSnapshot {
    return {
      time: this.sim?.time || 0,
      team: this.team,
      fog: this._lastFog,
      siegeContext: getMonolithSiegeContext(this.sim, this.team),
      myBuildings: this._myBuildings,
      myUnits: this._myUnits,
      knownEnemyBuildings: this.knownEnemyBuildings,
      knownEnemyUnits: this.knownEnemyUnits,
      knownNeutralGuards: this.knownNeutralGuards,
      observedThreats: { ...this.observedThreats },
      counterIntel: this._counterIntel,
      inferredEnemySpawns: this.inferredEnemySpawns,
      inferredEnemyBases: this.inferredEnemyBases,
      exposedRelics: this.exposedRelics,
      visibleRelics: this.visibleRelics,
      knownRelics: this.knownRelics,
      knownRelays: this.knownRelays,
      knownGeoVents: this.knownGeoVents,
      knownStealthParks: this.knownStealthParks,
      knownCryoLeaks: this.knownCryoLeaks,
      knownTransformers: this.knownTransformers,
      knownCaches: this.knownCaches,
      knownVaults: this.knownVaults,
      knownLandmarks: this.knownLandmarks,
      knownGarrisons: this.knownGarrisons,
      knownBridges: this.knownBridges,
      knownChokes: this.knownChokes,
      knownCoverFields: this.knownCoverFields,
      knownSacredSites: this.knownSacredSites,
      knownWaystations: this.knownWaystations,
      knownCargoDrops: this.knownCargoDrops,
      knownScrapFields: this.knownScrapFields,
      knownWreckage: this.knownWreckage,
      knownCrashedHulks: this.knownCrashedHulks,
      nomadicIntel: this.nomadicIntel,
      doomsdayIntel: this.doomsdayIntel,
      waveSurvivalIntel: this.waveSurvivalIntel,
      gauntletIntel: this.gauntletIntel,
      wonderPingTarget: this.wonderPingTarget ? { ...this.wonderPingTarget } : null,
      ionStormActive: this.ionStormActive,
      acidSurgeActive: this.acidSurgeActive,
      underAttack: this.underAttack,
      baseThreatPos: this.baseThreatPos ? { ...this.baseThreatPos } : null,
      recentDamageEvents: this.recentDamageEvents,
    };
  }

  getSnapshot(): AIPerceptionSnapshot {
    if (this._cachedSnapshot) {
      this._cachedSnapshot.time = this.sim?.time || 0;
      return this._cachedSnapshot;
    }
    return this._buildSnapshot();
  }
}
