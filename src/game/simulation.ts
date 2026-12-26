/**
 * Authoritative 20 Hz Deterministic RTS Simulation Engine for MALFUTURE.
 * Pure ES module with zero DOM/WebGL dependencies.
 */

import { updateUpkeep } from './sim/upkeep.js';
import { MAP_SIZE, WORLD_SIZE, clamp, SeededRNG } from '../engine/math.js';
import {
  SIM_DT,
  STARTING_CREDITS,
  BASE_STORAGE,
  FACTIONS,
  FACTION_ORDER,
  AI_DIFFICULTIES,
  BUILDINGS,
  UNITS,
  normalizeSiegeConfig,
  getSiegeTargetWaves,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSuperweaponRaceConfig,
  normalizeGauntletConfig,
  normalizeGameModeId,
} from './config.js';
import { CONTESTED_SCRAP_ALLOY, STARTER_SCRAP_ALLOY, generateMap, resolveMapSeed } from './mapGen.js';
import {
  createCrystalSim,
  updateCrystalSim,
  type CrystalSeepNode,
  type CrystalSimLike,
  type PublishedCrystalTiles,
} from './crystalSim.js';
import { createPathRequests, beginNavigationTick } from './sim/pathRequests.js';
import { Pathfinder } from './pathfinding.js';
import { FogOfWar } from './fogOfWar.js';
import { AIController } from './ai.js';
import { MUTATOR_DEFAULTS } from './expansionConfig.js';
import { stepStructuralDebris } from './sim/structuralDebris.js';
import { LegendSystem } from './sim/legends.js';
import type { LegendSeats } from './legendRoster.js';
import { RelicSystem } from './relicSystem.js';
import { CacheVaultSystem, type CacheEntry, type VaultEntry } from './cacheVaultSystem.js';
import { WorldMechanics } from './worldMechanics.js';
import { DisasterSystem } from './disasterSystem.js';
import { SleeperSystem } from './sleeperSystem.js';
import { HazardSystem } from './hazardSystem.js';
import { StrategySystem, type WonderVictoryState } from './strategySystem.js';
import { MonolithSiegeSystem } from './monolithSiegeSystem.js';
import { WaveSurvivalSystem } from './waveSurvivalSystem.js';
import { NomadicSystem } from './nomadicSystem.js';
import { SuperweaponModeSystem } from './superweaponMode.js';
import { TacticalGauntletSystem } from './tacticalGauntletSystem.js';
import {
  CampaignScenarioEngine,
  type CampaignScenarioRuntimeDef,
  type CampaignScenarioRuntimeInput,
} from './campaign/runtime/index.js';
import type {
  CommandFailure,
  BlueprintBuff,
  BuildingState,
  CoverField,
  FactionId,
  FindPathWorldFn,
  GameModeId,
  GauntletConfig,
  GuardPost,
  LeviathanAuraBonuses,
  MapTheme,
  DestructionKind,
  StructuralBreakup,
  MonolithSiegeConfig,
  NomadicConfig,
  ProductionQueueItem,
  RelicTeamBonuses,
  RocketFlameKind,
  RocketStagePose,
  SiegeConfig,
  SiegePortalDef,
  SiegeRole,
  SimRelicEntry,
  SimVisionReveal,
  StarshipMissionPhase,
  StrategyAdjacencyBonuses,
  StrategyDirectiveBonuses,
  StrategyDoctrineBonuses,
  SuperweaponRaceConfig,
  TeamState,
  UnitState,
  WaveSurvivalSnapshot,
  WeaponDef,
} from './types.js';
export { HARV_STATE, SALVAGER_STATE } from './sim/harvesters.js';
export {
  COVER_DEFAULT_DAMAGE_MULT,
  WALL_COVER_DAMAGE_MULT,
  coverFieldMultiplierAfterWall,
  getCoverDamageMultiplier,
  getUnitCoverField,
  isInfantryUnit,
  isUnitInCover,
} from './sim/combat.js';
import { MAX_EFFECTS, propsAndCratersMethods } from './sim/propsAndCraters.js';
import { effectAudio } from './sim/effectAudio.js';
import { cityAmbientMethods } from './sim/cityAmbient.js';
import { environmentAndFogMethods } from './sim/environmentAndFog.js';
import {
  computeTeamFacilityCaps,
  createTeamState,
  economyMethods,
  getFacilitySlotInfo,
  type FacilitySlotInfo,
  type FacilityType,
  type TeamFacilityCaps,
} from './sim/economy.js';
export {
  computeTeamFacilityCaps,
  getFacilitySlotInfo,
  type FacilitySlotInfo,
  type FacilityType,
  type TeamFacilityCaps,
};
import { placementMethods } from './sim/placement.js';
import { productionMethods } from './sim/production.js';
import { buildingsAndPowersMethods } from './sim/buildingsAndPowers.js';
import { harvesterMethods } from './sim/harvesters.js';
import { combatMethods } from './sim/combat.js';
import { weaponsAndProjectilesMethods } from './sim/weaponsAndProjectiles.js';
import { repairDronesMethods } from './sim/repairDrones.js';
import { updateLogistics } from './sim/logistics.js';
import { combatDamageMethods } from './sim/combatDamage.js';
import { commandsMethods } from './sim/commands.js';
import { stepAirlifts } from './sim/airlift.js';
import { serializationMethods } from './sim/serialization.js';
export { SAVE_VERSION, validateSavedSnapshot, validateSavedMatchPayload } from './sim/serialization.js';
import { netCommandsMethods } from './sim/netCommands.js';
import { netSnapshotApplyMethods } from './sim/netSnapshotApply.js';
import {
  factionMechanicsMethods,
  stepFactionMechanics,
  type CraterMineEntry,
  type FactionBuildingLike,
  type FactionMechanicsSimLike,
  type FactionUnitLike,
  type PhotonicLinkEntry,
  type ScrapCrateEntry,
  type SlagPoolEntry,
} from './sim/factionMechanics.js';
import { recordNetEvent } from './sim/netWorldSync.js';
import { createAiControllersForSim, snapshotUnitPrevPose, stepDronePrevAndDecay } from './sim/simHelpers.js';
import { handOverStances } from './sim/pursuit.js';
import { stepCampaignMissionRuntime } from './sim/campaignMissionRuntime.js';

export interface SimQueueItem extends ProductionQueueItem {
  cost?: number;
  alloyCost?: number;
}

export interface SimTeamState extends TeamState {
  isAI?: boolean;
  readyBuildingFree?: boolean;
  _readyFromAI?: boolean;
  _readyPaidCredits?: number;
  _readyPaidAlloy?: number;
  _alloyAlertCooldown?: number;
  _trainerRoundRobin?: Record<string, number>;
  _lastSiphonPower?: number;
  heliosTier?: number;
  regulatoryFreezeTimer?: number;
  regulatoryFreezeMult?: number;
  queues: {
    building: SimQueueItem[];
    droid: SimQueueItem[];
    vehicle: SimQueueItem[];
    research: SimQueueItem[];
    [key: string]: SimQueueItem[];
  };
}

export interface SimWaypoint {
  supportOrder?: UnitState['supportOrder'];
  x: number;
  z: number;
  attackMove?: boolean;
}

type SimUnitFactionStatus = Pick<
  FactionUnitLike,
  | '_baseMaxHp'
  | 'burnTimer'
  | 'burnDps'
  | 'slagSlowTimer'
  | 'slagSlowMult'
  | 'decoyDamageMult'
  | 'morphArmorMult'
  | 'scrapRofMult'
  | 'scrapDmgMult'
  | 'volatileNitroCore'
  | 'harpoonedTimer'
  | 'harpoonSlowMult'
  | 'thermalMarkTimer'
  | 'thermalMarkMult'
  | 'orbitalMirrorTimer'
  | 'orbitalMirrorDmgMult'
  | 'orbitalMirrorRangeMult'
  | 'preyMarkTimer'
  | 'preyHuntTimer'
  | 'preySpeedMult'
  | 'bountyTimer'
  | 'bountyMarkTeam'
  | 'magneticSlowTimer'
  | 'magneticSlowMult'
  | 'sightJamTimer'
  | 'sightJamMult'
>;

type SimBuildingFactionStatus = Pick<
  FactionBuildingLike,
  | 'corrosionStacks'
  | 'corrosionTimer'
  | 'thermalMarkTimer'
  | 'thermalMarkMult'
  | 'orbitalMirrorTimer'
  | 'orbitalMirrorDmgMult'
  | 'orbitalMirrorRangeMult'
  | 'bountyTimer'
  | 'bountyMarkTeam'
  | 'sightJamTimer'
  | 'sightJamMult'
  | 'freezeTimer'
  | 'armorFractureTimer'
  | 'armorFractureReduction'
>;

export interface SimUnitState extends UnitState, SimUnitFactionStatus {
  prevX: number;
  prevZ: number;
  vx: number;
  vz: number;
  prevYaw: number;
  roll: number;
  windRoll: number;
  snowCover: number;
  hitFlash: number;
  cooldown: number;
  recoil: number;
  walkPhase: number;
  takingRad: boolean;
  firingRevealTimer?: number;
  droneDeployed: number;
  droneRegenRate: number;
  droneSortieSize: number;
  droneLossMin: number;
  droneLossMax: number;
  guardAnchor: GuardPost | null;
  path: Array<{ x: number; z: number }>;
  waypoints: SimWaypoint[];
  patrolPoints: Array<{ x: number; z: number }>;
  patrolIndex: number;
  attackMove: boolean;
  attackTargetId: number | string | null;
  attackPropId: number | null;
  engineerTargetId: number | null;
  moveGoal: { x: number; z: number } | null;
  stuckTimer: number;
  _engagedTargetId?: number | string | null;
  _lastArrivedTick?: number;
  lastDistToWaypoint: number;
  unloadTime: number;
  selfRepair: number;
  selfRepairCooldown: number;
  selfRepairDrones: number;
  selfRepairDronesMax: number;
  _prevHp: number;
  cargoValue: number;
  cargoViridian: number;
  cargoVoltaic: number;
  cargoStarfire?: number;
  cargoVariant: number;
  harvestAccum: number;
  scoopPhase: number;
  sparkTimer: number;
  unloadTimer: number;
  targetCrystal: { tx: number; tz: number } | null;
  harvestAnchor: { tx: number; tz: number } | null;
  targetRefineryId: number | null;
  badCrystalCooldown: Map<number, number>;
  targetScrapId: number | null;
  targetSmelterId: number | null;
  badScrapCooldown: Map<number, number>;
  yardTier?: number;
  _deadHandled?: boolean;
  _pendingGarrisonId?: number | string;
  wasVisibleToLocal?: boolean;
  lastSeenLocalTime?: number;
  _blockedSec?: number;
  _blockedRepathAt?: number;
  _blockedGridVer?: number;
  _nextBlockedAlertAt?: number;
  _netX?: number;
  _netY?: number;
  _netZ?: number;
  _netYaw?: number;
  _netTurretYaw?: number;
  _simIdx?: number;
  _activeMicroDrones?: number;
  _microDronesReturning?: boolean;
  _wallTick?: number;
  _wallBldVer?: number;
  _wallX?: number;
  _wallZ?: number;
  _wallBehind?: boolean;
  _prevAnchored?: boolean;
  _prevAnchorTarget?: boolean;
  _prevMorphing?: boolean;
  _prevScrapTier?: number;
  packedBuildingType?: 'factory' | 'droidbay' | null;
  blindFlashTimer?: number;
  isBroodling?: boolean;
  broodlingTimer?: number;
}

export interface InfluenceSource {
  x: number;
  z: number;
  tx: number;
  tz: number;
  radiusTiles: number;
  radiusWorld: number;
}

export interface SimBuildingState extends BuildingState, SimBuildingFactionStatus {
  cooldown: number;
  recoil: number;
  charge: number;
  hitFlash: number;
  droneDeployed: number;
  droneRegenRate?: number;
  droneSortieSize?: number;
  droneLossMin?: number;
  droneLossMax?: number;
  selfRepairCooldown?: number;
  _prevHp?: number;
  dispatchCooldown?: number;
  unloading: boolean;
  sparkTimer: number;
  animPhase: number;
  _baseMaxHp?: number;
  _paidCredits?: number | null;
  _paidAlloy?: number | null;
  _upgradePaidCredits?: number;
  _upgradePaidAlloy?: number;
  packDuration?: number;
  rallyCustomized?: boolean;
  _deployHpRatio?: number;
  _deadHandled?: boolean;
  wasVisibleToLocal?: boolean;
  lastSeenLocalTime?: number;
  _infSources?: InfluenceSource[];
  _infTick?: number;
  _infVer?: number;
  _simIdx?: number;
  _visitSeq?: number;
  blindFlashTimer?: number;
}

export interface SimRepairDrone {
  ownerUnitId?: number;
  slotIndex?: number;
  lockTime?: number;
  approachTime?: number;
  approachDistance?: number;
  recentHullDamage?: number[];
  id: number;
  kind: 'repair_drone';
  team: number;
  depotId: number;
  targetId?: number | string | null;
  targetKind?: string;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed?: number;
  healRate?: number;
  hoverHeight?: number;
  radius: number;
  flying: boolean;
  hitFlash: number;
  empTimer?: number;
  phase: string;
  sparkTimer?: number;
  orbitPhase?: number;
  beamActive: boolean;
  beamX: number;
  beamY: number;
  beamZ: number;
  _deadHandled?: boolean;
  _netX?: number;
  _netY?: number;
  _netZ?: number;
  _netYaw?: number;
}

export interface SimUnitRepairDrone {
  recentHullDamage?: number[];
  id: number;
  kind: 'unit_repair_drone';
  team: number;
  ownerUnitId: number;
  slotIndex: number;
  slotCount: number;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  flying: boolean;
  hitFlash: number;
  empTimer: number;
  phase: 'deploying' | 'darting' | 'welding' | 'returning';
  phaseTimer: number;
  orbitSeed: number;
  targetOffX: number;
  targetOffY: number;
  targetOffZ: number;
  weldOffX: number;
  weldOffY: number;
  weldOffZ: number;
  beamActive: boolean;
  beamX: number;
  beamY: number;
  beamZ: number;
  _deadHandled?: boolean;
  _netX?: number;
  _netY?: number;
  _netZ?: number;
  _netYaw?: number;
}

export interface SimActiveSwarm {
  id: number;
  launcherId: number | null;
  launcherIsBuilding?: boolean;
  team: number;
  faction: string;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  launchX?: number;
  launchY?: number;
  launchZ?: number;
  targetId?: number | string | null;
  targetPropId?: number | null;
  targetIsBuilding?: boolean;
  targetX: number;
  targetY?: number;
  targetZ: number;
  count: number;
  maxCount: number;
  phase: string;
  timer: number;
  attackDuration?: number;
  speed?: number;
  splash?: number;
  totalDmg?: number;
  dmgApplied?: number;
  lossMin?: number;
  lossMax?: number;
  targetLost?: number;
  lostSoFar?: number;
  sparkTimer?: number;
  weaveSeed: number;
  projectile?: string;
  attackerType?: string;
  canHitAir?: boolean;
  bonusVsAir?: number;
  bonusVsVehicle?: number;
  bonusVsDroid?: number;
  bonusVsBuilding?: number;
  corrosiveStacks?: number;
  _netX?: number;
  _netY?: number;
  _netZ?: number;
}

export interface SimProjectile {
  type: string;
  projectile?: string;
  attackerType?: string;
  team: number;
  attackerId: number;
  fromPurge: boolean;
  interceptable: boolean;
  targetId: number | string | null;
  targetPropId: number | null;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  startX: number;
  startY: number;
  startZ: number;
  tx: number;
  ty: number;
  tz: number;
  speed: number;
  progress: number;
  duration: number;
  damage: number;
  splash: number;
  empDuration: number;
  canHitAir: boolean;
  bonusVsAir: number;
  bonusVsVehicle: number;
  bonusVsDroid: number;
  bonusVsBuilding: number;
  bonusVsGarrison?: number;
  empShieldMult?: number;
  corrosiveStacks?: number;
  burnDps?: number;
  burnDuration?: number;
  burnsVitrix?: boolean;
  spawnsSlag?: boolean;
  weavePhase?: number;
  weaveAmp?: number;
  liftHeight?: number;
}

export interface SimProp {
  id?: number;
  stage?: string;
  type: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  propId: number;
  hp: number;
  maxHp: number;
  radius: number;
  explosive: boolean;
  blocksPath: boolean;
  state: 'intact' | 'collapsing' | 'destroyed';
  collapseProgress: number;
  collapsed?: boolean;
  collapseT?: number;
  baseY: number;
  baseScale: number;
  baseYaw: number;
  blockedTiles: number[];
  [key: string]: unknown;
}

export interface SimExternalTarget {
  id: number | string;
  _rawId?: number | string;
  kind: 'neutral' | 'garrison' | 'bridge' | 'choke' | 'maglev' | 'prop';
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp?: number;
  team?: number;
  flying?: boolean;
  radius?: number;
  w?: number;
  h?: number;
  propId?: number;
  _propRef?: SimProp;
  [key: string]: unknown;
}

export type SimTarget = SimUnitState | SimBuildingState | SimRepairDrone | SimUnitRepairDrone | SimExternalTarget;

export interface SimEffect {
  id?: number;
  sourceUnitId?: number;
  team?: number;
  type: string;
  blastProfile?: string;
  destruction?: DestructionKind;
  finish?: import('./destructionStyle.js').Finish;
  loadFraction?: number;
  toxic?: boolean;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  projectile?: string;
  tx?: number;
  ty?: number;
  tz?: number;
  bx?: number;
  bz?: number;
  variant?: number;
  radius?: number;
  height?: number;
  big?: boolean;
  shake?: number;
  color?: string;
  life: number;
  maxLife: number;
}

export interface SimBeam {
  kind: string;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  team: number;
  life: number;
  maxLife: number;
}

export interface SimPopup {
  text: string;
  textKey?: string;
  textParams?: Record<string, string | number>;
  x: number;
  y: number;
  z: number;
  team: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface SimAlert {
  type: string;
  kind?: string;
  message: string;
  textKey?: string;
  textParams?: Record<string, string | number>;
  x: number;
  z: number;
  team: number;
  time: number;
  life: number;
}

export interface SimAlertPing {
  id: number;
  kind: string;
  x: number;
  z: number;
  label: string;
  textKey?: string;
  textParams?: Record<string, string | number>;
  cue: string | null;
  age: number;
  life: number;
  maxLife: number;
  duration: number;
  time: number;
}

export interface SimLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  radius: number;
  life: number;
  maxLife: number;
}

export interface SimReconZone {
  team: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  radiusTiles: number;
  life: number;
  maxLife: number;
}

export interface SimSalvageNode {
  id: number;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  owner: number;
  captureTeam: number;
  captureProgress: number;
  animPhase: number;
}

export interface SimScrapField {
  id: number;
  tx: number;
  tz: number;
  x: number;
  y: number;
  z: number;
  radius?: number;
  amount: number;
  maxAmount: number;
  isStarter: boolean;
  isWreckagePile: boolean;
  hulkPieceId?: number;
}

// The stage-pose and mission-phase contracts live in types.ts; these names are kept for sim callers.
export type SimRocketFlameKind = RocketFlameKind;
export type SimRocketStagePose = RocketStagePose;
export type SimStarshipMissionPhase = StarshipMissionPhase;

export interface SimLaunchingRocket {
  id: number;
  buildingId: number;
  team: number;
  x: number;
  baseY: number;
  y: number;
  z: number;
  padX: number;
  padY: number;
  padZ: number;
  dirX: number;
  dirZ: number;
  age: number;
  duration: number;
  phase: SimStarshipMissionPhase;
  satsDeployed: boolean;
  padDestroyed: boolean;
  stageSepFired: boolean;
  boosterCatchFired: boolean;
  shipFlipFired: boolean;
  shipCatchFired: boolean;
  booster: SimRocketStagePose;
  ship: SimRocketStagePose;
}

export interface SimBurnupSat {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
  seed: number;
}

export interface SimOrbitalSat {
  team: number;
  active: boolean;
  passesRemaining: number;
  maxPasses: number;
  satCount: number;
  passIndex: number;
  progress: number;
  passDuration: number;
  gapDuration: number;
  gapTimer: number;
  radiusTiles: number;
  lanes: Array<[number, number, number, number]>;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  x: number;
  z: number;
  launchingRockets: SimLaunchingRocket[];
  burnupSats: SimBurnupSat[];
}

export interface SimStats {
  harvested: number;
  earned: number;
  alloyEarned: number;
  unitsBuilt: number;
  unitsLost: number;
  buildingsBuilt: number;
  buildingsLost: number;
  kills: number;
  [key: string]: number;
}

export interface SimAudioEvent {
  seq: number;
  type: string;
  time: number;
  /** Combat cues: the team that fired, or owned what blew up. */
  team?: number;
  /** Combat cues: the team that was hit, or lost what blew up. */
  victimTeam?: number;
  [key: string]: unknown;
}

export interface SimBusAudioEvent {
  kind: string;
  cue?: string;
  pingKind?: string;
  blastKind?: string;
  weaponType?: string;
  tx?: number;
  tz?: number;
  projectile?: string;
  size?: string;
  big?: boolean;
  faction?: string;
  powerId?: string;
  targetTeam?: number;
  /** Combat cues: the team that fired, or owned what blew up. */
  team?: number;
  /** Combat cues: the team that was hit, or lost what blew up. */
  victimTeam?: number;
  stance?: string;
  amount?: number;
  wx?: number;
  wz?: number;
  x?: number;
  z?: number;
  label?: string;
  textKey?: string;
  textParams?: Record<string, string | number>;
  /** false: an announce event whose spoken line is skipped (ping, toast and sound still play). */
  voiced?: boolean;
  /** Voice the line anyway when this team is the viewer's team or an ally. */
  voiceForTeam?: number;
  [key: string]: unknown;
}

export interface AlertPingOptions {
  /** false keeps the ping and the announce event but asks the consumer not to speak the cue. */
  voiced?: boolean;
  /** Skip the spatial/temporal ping dedup (used for relic transit pings throttled per core). */
  bypassDedup?: boolean;
  /** Voice an unvoiced cue anyway for this team and its allies (decided by the consumer). */
  voiceForTeam?: number;
  /** Optional team associated with the alert (used for guest-side friendly/enemy remapping). */
  team?: number;
  textKey?: string;
  textParams?: Record<string, string | number>;
}

export interface SimNetEvent {
  seq?: number;
  k: string;
  time?: number;
  attackerType?: string;
  fx?: Partial<SimEffect>;
  aud?: SimBusAudioEvent;
  dur?: number;
  r?: number;
  tid?: number;
  kind?: string;
  x0?: number;
  y0?: number;
  z0?: number;
  x1?: number;
  y1?: number;
  z1?: number;
  team?: number;
  life?: number;
  maxLife?: number;
  propId?: number;
  wx?: number;
  wz?: number;
  radius?: number;
  depth?: number;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  id?: number;
  x?: number;
  z?: number;
  yaw?: number;
  scale?: number;
  colorStyle?: number;
  oldId?: number;
  newId?: number;
  instant?: boolean;
  [key: string]: unknown;
}

export interface SimDayNight {
  enabled: boolean;
  timeOfDay: number;
  cycleDurationSec: number;
  forceNight?: boolean;
}

export interface SimWeather {
  enabled: boolean;
  neonRain?: boolean;
  type: string;
  targetType: string;
  transitionTimer: number;
  intensity: number;
  precipIntensity: number;
  snowDepth: number;
  wetness: number;
  windAngle: number;
  windSpeed: number;
  windX: number;
  windZ: number;
  gustPhase: number;
  lightningFlash: number;
  lightningCooldown: number;
  /** The MapTheme's weather bias (#79): weighs the next-weather draw toward this type. */
  bias?: string | null;
  [key: string]: unknown;
}

export interface SimCrater {
  x: number;
  z: number;
  radius: number;
  depth: number;
  time: number;
}

export interface SimRubblePile {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  kind: string;
  bornAt: number;
  smokeUntil: number;
  tx: number;
  tz: number;
}

export interface SimWreckage {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  colorStyle: number;
  bornAt: number;
  smokeUntil: number;
}

export interface SimHoverTraffic {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  scale: number;
  colorStyle: number;
  tier: number;
  _mode: string;
  _baseY: number;
  _bobAmp: number;
  _bobSeed: number;
  _waveAmp?: number;
  _hx?: number;
  _hz?: number;
  _rx?: number;
  _rz?: number;
  _ringRadius: number;
  _ringAngle?: number;
  _ringOmega?: number;
  _ringCos?: number;
  _ringSin?: number;
  _ux?: number;
  _uz?: number;
  _pos?: number;
  _halfSpan?: number;
  _speed?: number;
  _ax?: number;
  _az?: number;
  _dx?: number;
  _dz?: number;
  _segLen?: number;
  _tProg?: number;
  _tRate?: number;
}

export interface SimGroundTraffic {
  _hTileIdx?: number;
  _hVer?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  nextTx: number;
  nextTz: number;
  laneOffset: number;
  speed: number;
  scale: number;
  colorStyle: number;
  alive: boolean;
  respawnTimer: number;
  _pauseTimer: number;
}

export interface SimCivilian {
  _hTileIdx?: number;
  _hVer?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  scale: number;
  colorStyle: number;
  bobPhase: number;
  panicking: boolean;
  panicTimer: number;
  _baseSpeed: number;
  _turnTimer: number;
}

export interface SimMap {
  mapgenVersion?: number;
  id?: string;
  name?: string;
  width?: number;
  size: number;
  seed?: number;
  spawns: Array<{ tx: number; tz: number; [key: string]: unknown }>;
  biomes: Uint8Array;
  heights: Float32Array;
  cornerHeights: Float32Array;
  baseCornerHeights?: Float32Array;
  maglevRoute?: Array<{ x: number; z: number }>;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  moisture: Float32Array;
  craterDepth?: Float32Array;
  props?: SimProp[];
  urbanDistricts?: Array<{ kind: string; cx: number; cz: number; radius?: number }>;
  salvageNodes?: Array<{ tx: number; tz: number }>;
  scrapFields?: Array<{
    id?: number;
    tx: number;
    tz: number;
    x?: number;
    y?: number;
    z?: number;
    amount?: number;
    maxAmount?: number;
    isStarter?: boolean;
    isWreckagePile?: boolean;
  }>;
  initialCrystals: Array<{ tx: number; tz: number; amount: number; variant?: number }>;
  seepNodes: CrystalSeepNode[];
  geoVents?: Array<Record<string, unknown>>;
  coverFields?: CoverField[];
  breachPortals?: SiegePortalDef[];
  roleSpawns?: {
    defender?: Array<{ tx: number; tz: number }>;
    attacker?: Array<{ tx: number; tz: number }>;
  };
  citadelBlueprint?: Record<string, unknown>;
  terrainFeatures?: Record<string, unknown>;
  mapTheme?: MapTheme;
  forceNight?: boolean;
  neonRain?: boolean;
  ionStormBias?: unknown;
  inBounds: (tx: number, tz: number) => boolean;
  worldToTile: (wx: number, wz: number) => { tx: number; tz: number };
  tileToWorld: (tx: number, tz: number) => { x: number; z: number };
  getHeightAtWorld: (wx: number, wz: number) => number;
  sculptCrater?: (
    wx: number,
    wz: number,
    radius?: number,
    depth?: number
  ) => { minTx?: number; maxTx?: number; minTz?: number; maxTz?: number } | null;
  flattenCraterArea?: (
    tx: number,
    tz: number,
    w?: number,
    h?: number
  ) => {
    minTx?: number;
    maxTx?: number;
    minTz?: number;
    maxTz?: number;
    minVx?: number;
    maxVx?: number;
    minVz?: number;
    maxVz?: number;
  } | null;
  [key: string]: unknown;
}

export interface SimCrystalSim {
  loose: Uint8Array;
  roots: Float32Array;
  amount: Uint16Array;
  variant: Uint8Array;
  amountFrac: Float32Array;
  growthScale: Float32Array;
  rootVariant: Uint8Array;
  fieldMask?: Uint8Array;
  seepTimer?: number;
  seepReserves?: number[];
  _dirty?: boolean;
  activeCrystalTiles?: Int32Array;
  activeCrystalCount?: number;
  getTotalCrystalAmount?: () => number;
  packNet?: (baseline?: number[][]) => import('./types.js').NetCrystalSnapshot;
  applyNet?: (data: import('./types.js').NetCrystalSnapshot | null | undefined) => boolean;
  serialize?: () => Record<string, unknown>;
  restore?: (data: Record<string, unknown> | null | undefined) => boolean;
  invalidateWorldHeights?: (minTx?: number, maxTx?: number, minTz?: number, maxTz?: number) => void;
  canTileGrowCrystal: (
    tx: number,
    tz: number,
    buildingGrid?: Uint8Array,
    obstructGrid?: Uint8Array | null,
    ignoreRoot?: boolean
  ) => boolean;
  rebuildRenderData: () => void;
  capturePublishedTiles: () => PublishedCrystalTiles;
  rebuildRestoredRenderData: (published: PublishedCrystalTiles) => void;
  getTileCrystalWorldPos: (tx: number, tz: number) => { x: number; y: number; z: number };
  harvestTile: (tx: number, tz: number, want: number) => { harvested: number; value: number; variant: number };
  [key: string]: unknown;
}

export interface SimPathfinder {
  buildingGrid: Uint8Array;
  propGrid: Uint8Array;
  gateTeamGrid?: Int8Array;
  allyMatrix?: Uint8Array | null;
  updateBuildingObstacles: (buildings: SimBuildingState[], teams: SimTeamState[]) => void;
  updatePropObstacles: (props: SimProp[]) => void;
  clearPropTiles: (tiles?: number[]) => void;
  clearOldSearches: () => void;
  _isTileWalkableFast: (tx: number, tz: number, teamAlliance: number, moveCode: number, teamId?: number) => boolean;
  isWorldWalkableFast: (wx: number, wz: number, teamAlliance: number, moveCode: number, teamId?: number) => boolean;
  canMoveWorldFast: Pathfinder['canMoveWorldFast'];
  hasLineOfSight: (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    teamAllianceOrOptions?:
      | number
      | { teamAlliance?: number; teamId?: number; movementClass?: string; clearance?: 1 | 2 | 3 },
    movementClassArg?: string
  ) => boolean;
  isTileWalkable: (
    tx: number,
    tz: number,
    teamAlliance?: number | { teamAlliance?: number; teamId?: number; movementClass?: string; clearance?: 1 | 2 | 3 },
    movementClass?: string
  ) => boolean;
  isWorldWalkable: (
    wx: number,
    wz: number,
    opts?: number | { teamAlliance?: number; teamId?: number; movementClass?: string; clearance?: 1 | 2 | 3 }
  ) => boolean;
  findNearestWalkable: (
    tx: number,
    tz: number,
    maxRadius?: number,
    avoidTx?: number,
    avoidTz?: number,
    teamAlliance?: number | { teamAlliance?: number; teamId?: number; movementClass?: string; clearance?: 1 | 2 | 3 },
    movementClass?: string
  ) => { tx: number; tz: number } | null;
  findPathWorld: FindPathWorldFn;
  _gridVersion?: number;
  invalidateReachabilityCache?: Pathfinder['invalidateReachabilityCache'];
  forgetSearches?: () => void;
  [key: string]: unknown;
}

export interface SimFog {
  grid: Uint8Array;
  version: number;
  update: (sim: Simulation, team: number, maybeTeam?: number, skipSync?: boolean) => void;
  revealCircle: (tx: number, tz: number, radiusTiles: number) => void;
  revealCircleWithTerrain?: (
    tx: number,
    tz: number,
    radiusTiles: number,
    heights: Float32Array,
    originElev: number,
    cliffStep?: number
  ) => void;
  revealObserver?: (
    tx: number,
    tz: number,
    baseSight: number,
    map: { size: number; heights?: Float32Array; walkGrid?: Uint8Array } | null | undefined,
    flying: boolean,
    eyeOffset: number,
    sightJamTimer?: number,
    sightJamMult?: number
  ) => void;
  revealAllExplored?: () => void;
  syncTexData: () => void;
  reset: () => void;
  isWorldExplored: (wx: number, wz: number) => boolean;
  isExplored: (tx: number, tz: number) => boolean;
  isVisible?: (tx: number, tz: number) => boolean;
  isWorldVisible?: (wx: number, wz: number) => boolean;
  [key: string]: unknown;
}

export interface SimSerializableSubsystem {
  packNet?: () => Record<string, unknown> | null;
  applyNet?: (data: Record<string, unknown>) => void;
  serialize?: () => Record<string, unknown> | null;
  restore?: (data: Record<string, unknown>) => void;
  [key: string]: unknown;
}

export interface SimRelicSystem extends SimSerializableSubsystem {
  trySocket: (unit: SimUnitState, building: SimBuildingState, decommission?: boolean) => unknown;
  getMaxTeamCores: () => number;
  getTeamCoreCount: (team: number) => number;
  installCommandCore: (unit: SimUnitState, coreId: number) => boolean;
  sacrifices: number[];
  replenishAt: number;
  sacrificeCore: (team: number, id: number) => boolean;
  markNetDirty: () => void;
  relics: SimRelicEntry[];
  cores: Array<{ socketBuildingId?: number | null; [key: string]: unknown }>;
  ascendance?: { active?: boolean; [key: string]: unknown } | null;
  update: (dt: number) => void;
  getTeamBonuses: (team: number) =>
    | (RelicTeamBonuses & {
        catalystCooldownMult?: number;
        siegeSplashBonus?: number;
      })
    | null;
  infiltrateSocket?: (u: SimUnitState, target: SimBuildingState) => unknown[];
  onUnitDeath?: (unit: SimUnitState) => void;
  releaseFromBuilding?: (building: SimBuildingState, reason: string) => void;
  getChainTarget?: (attacker: SimUnitState | SimBuildingState, target: SimTarget) => SimTarget | null;
  tryPickup: (u: SimUnitState, relicId: number) => boolean;
  dropFromCarrier: (unitId: number, reason: string) => boolean;
  triggerDropBunker: (team: number, wx: number, wz: number) => boolean;
}

export interface SimCacheVaultSystem extends SimSerializableSubsystem {
  vaults: VaultEntry[];
  neutralEntities: Array<SimExternalTarget & { id: number }>;
  caches: CacheEntry[];
  update: (dt: number) => void;
  getNearestNeutralTarget: (x: number, z: number, maxRange: number) => (SimExternalTarget & { id: number }) | null;
  damageNeutralEntity: (id: number | string, dmg: number, attacker: unknown, projectile?: string) => void;
  damageNeutralEntitiesInRadius?: (
    wx: number,
    wz: number,
    radius: number,
    dmg: number,
    attacker: unknown,
    projectile?: string
  ) => void;
}

export interface SimWorldMechanics extends SimSerializableSubsystem {
  markNetDirty: () => void;
  sacredSites: Array<Record<string, unknown>>;
  techLandmarks: Array<{
    id: number | string;
    type: string;
    owner: number;
    x: number;
    z: number;
    visionRadius?: number;
    [key: string]: unknown;
  }>;
  garrisons: Array<{
    id: number | string;
    x: number;
    y?: number;
    z: number;
    owner: number;
    destroyed?: boolean;
    radius?: number;
    occupants?: unknown[];
    [key: string]: unknown;
  }>;
  bridges: Array<{
    id: number | string;
    x: number;
    y?: number;
    z: number;
    state?: string;
    kioskX?: number;
    kioskZ?: number;
    [key: string]: unknown;
  }>;
  collapsibleChokes: Array<{ id: number | string; x: number; z: number; state?: string; [key: string]: unknown }>;
  maglev?: { train?: { hp: number; x: number; y: number; z: number; [key: string]: unknown } | null } | null;
  sacredVictory?: { active?: boolean; [key: string]: unknown } | null;
  update: (dt: number) => void;
  getTeamPowerBonus?: (team: number) => number;
  enterGarrison: (unit: SimUnitState, garrisonId: number | string) => boolean;
  ejectGarrison: (team: number, garrisonId: number | string) => unknown[];
  damageGarrison: (id: number | string, dmg: number, attacker: unknown, weaponInfo?: unknown) => void;
  damageBridge: (id: number | string, dmg: number, weaponInfo?: unknown, attackerTeam?: number) => void;
  damageChoke: (id: number | string, dmg: number, attacker: unknown, projectile?: string) => void;
  damageTrain: (dmg: number, opts?: { isEmp?: boolean; projectile?: string }) => void;
  hackBridge: (unit: SimUnitState, bridgeId: number | string) => boolean;
  captureLandmark: (unit: SimUnitState, landmarkId: number | string) => boolean;
  triggerDropPod: (team: number, wx: number, wz: number) => boolean;
  getHighGroundBonus?: (attacker: unknown, target: unknown) => { damageMult?: number; dmgMult?: number } | null;
}

export interface SimDisasterSystem extends SimSerializableSubsystem {
  activeDisaster?: {
    type?: string;
    phase?: string;
    x: number;
    z: number;
    radius?: number;
    [key: string]: unknown;
  } | null;
  crashedHulks?: Array<{ id: number; x: number; z: number; scrapped?: boolean; [key: string]: unknown }>;
  cinematic?: {
    active: boolean;
    type: string;
    label: string;
    subtitle: string;
    phase: string;
    kind?: string;
    title?: string;
    disasterId: number;
    focusX: number;
    focusZ: number;
    targetHeight: number;
    elapsed: number;
    duration: number;
    timeLeft: number;
    revealRadius: number;
  } | null;
  cameraShakeImpulse?: number;
  isCinematicLocked?: () => boolean;
  update: (dt: number) => void;
  getSortieRangeMult: (entity: { x: number; z: number }) => number;
  getUnitSpeedMult?: (unit: SimUnitState) => number;
  triggerDisaster?: (type: string, payload?: Record<string, unknown>) => boolean;
}

export interface SimSleeperSystem extends SimSerializableSubsystem {
  update: (dt: number) => void;
  exposeInRadius?: (gx: number, gz: number, radius: number, duration: number, team: number) => void;
  registerSleeper?: (building: SimBuildingState) => void;
  isVisibleToTeam: (building: SimBuildingState, team: number) => boolean;
  springSleeper?: (team: number, id: unknown) => boolean;
  getSleeperState?: (idOrObj: unknown) => { state?: string; [key: string]: unknown } | null;
}

export interface SimHazardSystem extends SimSerializableSubsystem {
  geoVents: Array<{ x: number; z: number; radius?: number; [key: string]: unknown }>;
  streetTransformers: Array<{
    id: number;
    x: number;
    z: number;
    hp: number;
    destroyed?: boolean;
    [key: string]: unknown;
  }>;
  stealthParks: Array<Record<string, unknown>>;
  cryoLeaks: Array<Record<string, unknown>>;
  update: (dt: number) => void;
  getGeoTapPowerBonus?: (team: number) => number;
  getTerrainSpeedMult?: (unit: SimUnitState) => number;
  isUnitConcealed?: (unit: SimUnitState, team: number) => boolean;
  damageTransformer: (id: number, dmg: number, attacker: unknown, projectile?: string) => void;
  getAccuracyMult?: (attacker: unknown) => number;
  triggerFlashBoil?: (wx: number, wz: number, radius: number) => void;
}

export interface SimStrategySystem extends SimSerializableSubsystem {
  markNetDirty: () => void;
  diplomacy?: Record<string, { stance: string; [key: string]: unknown }>;
  update: (dt: number) => void;
  getTeamPowerBonus?: (team: number) => number;
  getDirectiveBonuses?: (team: number) => StrategyDirectiveBonuses | null;
  getUnlockedDirectives?: (team: number) => string[];
  isDirectiveUnlocked?: (team: number, edictId: string) => boolean;
  getDoctrineBonuses?: (team: number) => StrategyDoctrineBonuses | null;
  getHarpoonSpeedMult?: (unit: SimUnitState) => number;
  towAuto?: { isRetreating?: (rigId: number) => boolean; [key: string]: unknown };
  getLogisticsBoost?: (team: number) => number;
  getAdjacencyBonus?: (building: SimBuildingState) => StrategyAdjacencyBonuses | null;
  getLeviathanAura?: (unit: SimUnitState | SimRepairDrone | SimUnitRepairDrone) => LeviathanAuraBonuses | null;
  getBlueprintBuff?: (team: number) => BlueprintBuff | null;
  isBuildingLockedDown?: (building: SimBuildingState) => boolean;
  isBuildingSabotaged?: (building: SimBuildingState) => boolean;
  getExtraInfluenceSources?: (team: number) => InfluenceSource[];
  absorbDomeDamage?: (entity: SimUnitState | SimBuildingState, dmg: number) => { remainingDmg: number };
  awardBounty?: (victimTeam: number, attackerTeam: number) => void;
  activateDirective?: (team: number, edictId: unknown) => boolean;
  chooseDoctrine?: (team: number, doctrineId: unknown) => boolean;
  tradeMarket?: (team: number, action: unknown, amount: number) => boolean;
  getTradeFailureReason?: (team: number, action: string, amount: number) => CommandFailure | null;
  triggerLockdown?: (team: number, buildingId: unknown) => boolean;
  setDiplomacy?: (team: number, targetTeam: unknown, stance: unknown) => boolean;
  resetAiStances?: () => boolean;
  postBounty?: (team: number, targetTeam: unknown, amount: unknown) => boolean;
  wonderStages?: Record<number, number>;
  wonderVictory?: WonderVictoryState;
  advanceWonder?: (team: number, wonderId: unknown) => boolean;
  getWonderBonuses?: (team: number) => {
    stage: number;
    active: boolean;
    damageMult: number;
    prodSpeedMult: number;
  };
  towTarget: (rig: SimUnitState, targetId: unknown) => boolean;
  noteManualTowOrder?: (unitIds: number | readonly number[]) => void;
  noteRallyOrder?: (unitId: number) => void;
  orderTowFetch?: (rig: SimUnitState, target: { id: number; kind?: string }) => boolean;
  sabotageFactory: (sapper: SimUnitState, building: SimBuildingState) => boolean;
}

export interface SimWaveSurvivalSystem extends SimSerializableSubsystem {
  _netVer?: number;
  wavesCleared?: number;
  finalWaveCleared?: boolean;
  ledger?: { wavesCleared?: number };
  getSnapshot?: () => WaveSurvivalSnapshot;
  getPortals?: () => SiegePortalDef[];
  continueEndless?: () => boolean;
  update?: (dt: number) => void;
  onHostileKilled?: (unit: UnitState, attacker?: { team?: number; kind?: string } | null) => void;
  onDamageDealt?: (attackerTeam: number, amount: number) => void;
  onWreckageReclaimed?: (team: number, amount: number) => void;
  markNetDirty?: () => void;
}

export interface SimAIController {
  team: number;
  update: (dt: number) => void;
}

export interface SimulationSlot {
  name?: string;
  isHuman?: boolean;
  isAI?: boolean;
  isWaveDirector?: boolean;
  isHostileTeam?: boolean;
  siegeRole?: SiegeRole;
  type?: 'human' | 'ai' | string;
  faction?: FactionId | 'random' | string;
  difficulty?: string;
  aiDifficulty?: string;
  allianceTeam?: number;
  colorIndex?: number;
}

export interface SimulationOptions {
  legendSeats?: LegendSeats;
  map?: SimMap | null;
  mapId?: string;
  procedural?: Record<string, unknown> | null;
  playerFaction?: FactionId | 'random' | string;
  aiFaction?: FactionId | 'random' | string;
  difficulty?: string;
  seed?: number;
  enableAI?: boolean;
  slots?: SimulationSlot[] | null;
  startingCredits?: number;
  localTeam?: number;
  playerTeam?: number;
  isNetClient?: boolean;
  mutators?: Record<string, unknown> | null;
  gameMode?: GameModeId;
  siegeConfig?: Partial<SiegeConfig> | null;
  monolithSiegeConfig?: Partial<MonolithSiegeConfig> | null;
  nomadicConfig?: Partial<NomadicConfig> | null;
  superweaponConfig?: Partial<SuperweaponRaceConfig> | null;
  superweaponRaceConfig?: Partial<SuperweaponRaceConfig> | null;
  gauntletConfig?: Partial<GauntletConfig> | null;
  campaignScenario?: CampaignScenarioRuntimeDef | CampaignScenarioRuntimeInput | null;
  dayNightEnabled?: boolean;
  timeOfDay?: number;
  weatherEnabled?: boolean;
}

export type WeaponLike = WeaponDef | SimActiveSwarm | SimProjectile;

const CORE_PROD_TYPES = new Set(['yard', 'droidbay', 'factory', 'helipad', 'superweapon']);

export class Simulation {
  isNetClient: boolean;
  gameMode: GameModeId;
  siegeConfig: SiegeConfig | null;
  monolithSiegeConfig: MonolithSiegeConfig | null;
  nomadicConfig: NomadicConfig | null;
  superweaponConfig: SuperweaponRaceConfig | null;
  gauntletConfig: GauntletConfig | null;
  waveSurvival: SimWaveSurvivalSystem | null;
  monolithSiege: MonolithSiegeSystem | null;
  nomadic: NomadicSystem | null;
  doomsday: SuperweaponModeSystem | null;
  tacticalGauntlet: TacticalGauntletSystem | null;
  campaignRuntime: CampaignScenarioEngine | null;
  mutators: Record<string, unknown>;
  victoryReason: string | null;
  startingCredits: number;
  _recentLosses: Array<{
    kind: 'unit' | 'building';
    id: number;
    type: string;
    team: number;
    x: number;
    z: number;
    killerTeam: number | null;
    tick: number;
  }>;
  seed: number;
  speed?: number;
  paused?: boolean;
  rng: SeededRNG;
  tick: number;
  time: number;
  accumulator: number;
  nextEntityId: number;
  map: SimMap;
  crystalSim: SimCrystalSim;
  pathfinder: SimPathfinder;
  pathRequests = createPathRequests();
  fog: SimFog;
  teamFogs: SimFog[];
  dayNight: SimDayNight;
  weather: SimWeather;
  snowTrackSize: number;
  snowTrackGrid: Uint8Array;
  snowTrackVersion: number;
  _snowTrackDirty: boolean;
  _snowTrackHasAny?: boolean;
  _snowTrackUploadAccum: number;
  _snowTrackDecayAccum: number;
  teams: SimTeamState[];
  localTeam: number;
  playerTeam: number;
  _netEvents: SimNetEvent[];
  /** Host: events older than `_netEvents` that a guest must not miss. */
  _keptNetEvents: SimNetEvent[];
  /** Host: newest lasting event no longer kept. Guests further behind get the world state. */
  _netWorldSeq: number;
  _netEventSeq: number;
  _lastAppliedEventSeq: number;
  _netFogAccum: number;
  buildings: SimBuildingState[];
  units: SimUnitState[];
  projectiles: SimProjectile[];
  activeSwarms: SimActiveSwarm[];
  _nextSwarmId: number;
  repairDrones: SimRepairDrone[];
  unitRepairDrones: SimUnitRepairDrone[];
  unitById: Map<number, SimUnitState>;
  buildingById: Map<number, SimBuildingState>;
  repairDroneById: Map<number, SimRepairDrone>;
  unitRepairDroneById: Map<number, SimUnitRepairDrone>;
  scrapFieldById: Map<number, SimScrapField>;
  _allyMatrix: Uint8Array;
  _enemyMatrix: Uint8Array;
  _victoryEssential: Int32Array;
  _victoryCoreProd: Int32Array;
  _victoryTotalUnits: Int32Array;
  _victoryMcv: Int32Array;
  _victoryYard: Int32Array;
  _victoryCombatUnits: Int32Array;
  _victoryCapable: Uint8Array;
  _victoryAliveTeams: Uint32Array;
  _influenceVersion: number;
  beams: SimBeam[];
  effects: SimEffect[];
  slagPools: SlagPoolEntry[];
  photonicLinks: PhotonicLinkEntry[];
  scrapCrates: ScrapCrateEntry[];
  craterMines: CraterMineEntry[];
  _nextFactionMechId?: number;
  popups: SimPopup[];
  alerts: SimAlert[];
  lights: SimLight[];
  reconZones: SimReconZone[];
  visionReveals: SimVisionReveal[] = [];
  audioEvents: SimAudioEvent[];
  nextAudioSeq: number;
  _fxSeq: number;
  destructibleProps: SimProp[];
  _collapsingProps: SimProp[];
  _propById: Map<number, SimProp>;
  craters: SimCrater[];
  _craterHistory?: Array<{ wx: number; wz: number; radius: number; depth: number; time: number }>;
  structuralBreakups: StructuralBreakup[] = [];
  rubblePiles: SimRubblePile[];
  wreckage: SimWreckage[];
  _debrisSeq: number;
  rubbleVersion: number;
  wreckageVersion: number;
  propsVersion: number;
  propsDirty?: boolean;
  terrainVersion: number;
  terrainDirtyBounds: { minTx: number; maxTx: number; minTz: number; maxTz: number } | null;
  terrainFullDirty?: boolean;
  _propHash: Map<number, SimProp[]>;
  _collapseDepth: number;
  _collateralDepth: number;
  crystalObstructGrid?: Uint8Array;
  _crystalObstructDirty: boolean;
  influenceField: Uint8Array;
  influenceDirty: boolean;
  _unitGridCellSize: number;
  _unitGridDim: number;
  _unitGridCells: SimUnitState[][];
  _unitGridGroundCells: SimUnitState[][];
  _unitGridAirCells: SimUnitState[][];
  _unitGridDirtyCells: number[];
  _unitGridBuiltTick: number;
  _bldGridCells: SimBuildingState[][];
  _bldGridDirtyCells: number[];
  _bldSpatialVer: number;
  _bldSpatialBuiltVer: number;
  _bldSpatialBuiltLen: number;
  _bldVisitSeq: number;
  _wallBuildings: SimBuildingState[];
  _sepX: number;
  _sepZ: number;
  _groundUnitsBuf: SimUnitState[];
  /** How many units chase each target. Counted again at every step. */
  _chasersBuf: Map<number | string, number>;
  _flyingUnitsBuf: SimUnitState[];
  _aoeUnitsBuf: SimUnitState[];
  _aoeBuildingsBuf: SimBuildingState[];
  _aoeUnitsPool: SimUnitState[][];
  _aoeBuildingsPool: SimBuildingState[][];
  _aoeUnitsPoolDepth: number;
  _aoeBuildingsPoolDepth: number;
  _yardCounts: Int32Array;
  _onlineTrainersBuf: SimBuildingState[];
  _repairDroneTargetCounts: Map<number | string, number>;
  _strTargetCache: Map<string, SimTarget>;
  /** When each team last played a factory or droid bay rollout cue. Kept in replay keyframes, not in saves. */
  _rolloutCueTimers: Map<number, number>;
  /** The same for the work sounds of buildings, by building and by team. */
  _activeWorkCueTimers: Map<string, number>;
  _infSourcesCache: Array<
    { tick: number; infVer: number; salvageHash: number; sources: InfluenceSource[] } | undefined
  >;
  _exitApronGrid: Uint8Array;
  _exitApronBuiltVer: number;
  _exitApronBuiltLen: number;
  _ambientRng: SeededRNG;
  _ambientUnitMask: Uint8Array;
  hoverTraffic: SimHoverTraffic[];
  groundTraffic: SimGroundTraffic[];
  civilians: SimCivilian[];
  _roadSpawnTiles: Array<[number, number]>;
  salvageNodes: SimSalvageNode[];
  scrapFields: SimScrapField[];
  _nextScrapFieldId: number;
  orbitalSats: SimOrbitalSat[];
  orbitalSat: SimOrbitalSat | null;
  stats: SimStats[];
  winner: number | null;
  winningTeam: number | null;
  winningAlliance: number | null;
  gameOver: boolean;
  alertPings: SimAlertPing[];
  _nextAlertPingId: number;
  _lastAlertPing: {
    x: number;
    z: number;
    kind: string;
    label: string;
    textKey?: string;
    textParams?: Record<string, string | number>;
    cue: string | null;
    time: number;
  } | null;
  _alertPingRecords: Array<{ kind: string; x: number; z: number; time: number }>;
  _audioEvents: SimBusAudioEvent[];
  _selectionSwaps: Array<{ team: number; oldId: number; newId: number }>;
  _announceCooldowns: Record<string, number>;
  _prevLocalLowPower: boolean;
  _prevLocalSuperweaponReady: boolean;
  _simInitialized: boolean;
  _popCapWarnAt?: number;
  legends: LegendSystem;
  relics: SimRelicSystem;
  caches: SimCacheVaultSystem;
  worldMechanics: SimWorldMechanics;
  disasters: SimDisasterSystem;
  sleepers: SimSleeperSystem;
  hazards: SimHazardSystem;
  strategy: SimStrategySystem;
  aiControllers: SimAIController[];
  ai: SimAIController | null;

  constructor(mapOrOptions: SimMap | SimulationOptions = {}, maybeOptions: SimulationOptions | null = null) {
    let providedMap: SimMap | null = null;
    let options: SimulationOptions = {};
    const maybeMap = mapOrOptions as Partial<SimMap> | null;
    if (maybeMap && typeof maybeMap === 'object' && Array.isArray(maybeMap.spawns) && maybeMap.biomes) {
      providedMap = maybeMap as SimMap;
      options = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
    } else {
      options = mapOrOptions && typeof mapOrOptions === 'object' ? (mapOrOptions as SimulationOptions) : {};
      if (options.map && Array.isArray(options.map.spawns) && options.map.biomes) {
        providedMap = options.map;
      }
    }

    const {
      mapId = 'rustbasin',
      procedural = null,
      playerFaction = 'ironbloom',
      aiFaction = playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom',
      difficulty = 'normal',
      seed = providedMap?.seed ?? resolveMapSeed(mapId),
      enableAI = true,
      slots = null,
      startingCredits = STARTING_CREDITS,
      localTeam = options.playerTeam ?? 0,
      isNetClient = false,
      mutators = null,
      gameMode = 'skirmish',
      siegeConfig = null,
      monolithSiegeConfig = null,
      nomadicConfig = null,
      superweaponConfig = null,
      superweaponRaceConfig = null,
      gauntletConfig = null,
      campaignScenario = null,
    } = options;

    this.isNetClient = Boolean(isNetClient);
    this.gameMode = normalizeGameModeId(gameMode);
    this.siegeConfig = this.gameMode === 'siege_protocol' ? normalizeSiegeConfig(siegeConfig) : null;
    this.monolithSiegeConfig =
      this.gameMode === 'monolith_siege' ? normalizeMonolithSiegeConfig(monolithSiegeConfig) : null;
    this.nomadicConfig = this.gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(nomadicConfig) : null;
    this.superweaponConfig =
      this.gameMode === 'superweapon_race'
        ? normalizeSuperweaponRaceConfig(superweaponConfig ?? superweaponRaceConfig)
        : null;
    this.gauntletConfig = this.gameMode === 'tactical_gauntlet' ? normalizeGauntletConfig(gauntletConfig) : null;
    this.waveSurvival = null;
    this.monolithSiege = null;
    this.nomadic = null;
    this.doomsday = null;
    this.tacticalGauntlet = null;
    this.campaignRuntime = null;
    this.mutators = {
      ...MUTATOR_DEFAULTS,
      ...(mutators && typeof mutators === 'object' ? mutators : {}),
    };
    if (
      this.gameMode === 'siege_protocol' ||
      this.gameMode === 'monolith_siege' ||
      this.gameMode === 'tactical_gauntlet'
    ) {
      this.mutators.diplomacy = false;
      this.mutators.sacredVictory = false;
      if (
        this.gameMode === 'monolith_siege' ||
        this.gameMode === 'tactical_gauntlet' ||
        this.siegeConfig?.variant === 'endless'
      ) {
        this.mutators.relicVictory = false;
      }
      if (this.gameMode === 'monolith_siege' || this.gameMode === 'tactical_gauntlet') {
        this.mutators.wonders = false;
      }
    }
    this.victoryReason = null;
    this.seed = resolveMapSeed(mapId, seed);
    if (!globalThis.__MALFUTURE_NO_CAMPAIGN__ && campaignScenario) {
      this.campaignRuntime = new CampaignScenarioEngine(campaignScenario, { seed: this.seed });
      this.campaignRuntime.applySuppressionToMutators(this.mutators);
    }
    this.rng = new SeededRNG(this.seed);
    this.tick = 0;
    this.time = 0;
    this.accumulator = 0;
    this.nextEntityId = 1;

    this.map = (providedMap || generateMap(mapId, this.seed, procedural)) as SimMap;
    if ((this.map as { isCampaignMap?: boolean }).isCampaignMap) {
      if (mutators?.relics === undefined) this.mutators.relics = false;
      if (mutators?.caches === undefined) this.mutators.caches = 'off';
      if (mutators?.disasters === undefined) this.mutators.disasters = 'off';
    }
    if (!this.map.craterDepth) {
      this.map.craterDepth = new Float32Array(MAP_SIZE * MAP_SIZE);
    }
    this.crystalSim = createCrystalSim(this.map, this.rng) as unknown as SimCrystalSim;
    this._allyMatrix = new Uint8Array(64);
    this._enemyMatrix = new Uint8Array(64);
    this.pathfinder = new Pathfinder(this.map) as unknown as SimPathfinder;
    this.pathfinder.allyMatrix = this._allyMatrix;
    this.fog = new FogOfWar(this.map.size) as unknown as SimFog;
    this.teamFogs = [];

    // Dynamic Day/Night cycle & multi-state Weather simulation (both toggleable in Settings)
    const mapFeatures = this.map?.terrainFeatures as Record<string, unknown> | undefined;
    const sky = this.map?.mapTheme?.sky;
    const forceNight = Boolean(this.map?.forceNight || mapFeatures?.forceNight || sky?.lockNight);
    const neonRain = Boolean(this.map?.neonRain || mapFeatures?.neonRain || sky?.weatherBias === 'neon_rain');
    const initTimeOfDay = options.timeOfDay ?? sky?.time;
    this.dayNight = {
      enabled: forceNight ? true : options.dayNightEnabled !== false,
      timeOfDay: forceNight
        ? 0.85
        : initTimeOfDay !== undefined && Number.isFinite(initTimeOfDay)
          ? ((initTimeOfDay % 1) + 1) % 1
          : 0.28,
      cycleDurationSec: 240,
      forceNight,
    };
    const weatherEnabled = neonRain ? true : options.weatherEnabled !== false;
    const bias = sky?.weatherBias ?? (neonRain ? 'neon_rain' : null);
    const immediateInit = neonRain
      ? 'rain'
      : bias === 'rain' || bias === 'downpour' || bias === 'snow' || bias === 'blizzard' || bias === 'windstorm'
        ? bias
        : 'clear';
    const initWeather = weatherEnabled ? immediateInit : 'clear';
    const rainAngle = 0.65;
    const initWindSpeed =
      initWeather === 'windstorm'
        ? 14.5
        : initWeather === 'blizzard'
          ? 12.2
          : initWeather === 'downpour'
            ? 7.8
            : initWeather === 'rain'
              ? 4.2
              : initWeather === 'snow'
                ? 3.8
                : 1.4;
    const initPrecip =
      initWeather === 'downpour' || initWeather === 'blizzard'
        ? 1.0
        : initWeather === 'rain' || initWeather === 'snow'
          ? 0.65
          : initWeather === 'windstorm'
            ? 0.32
            : 0;
    this.weather = {
      enabled: weatherEnabled,
      neonRain,
      bias,
      type: initWeather,
      targetType: initWeather,
      transitionTimer: initWeather === 'clear' && bias && bias !== 'clear' ? 24 : 68,
      intensity: Math.max(initPrecip, initWeather === 'windstorm' ? 0.85 : 0),
      precipIntensity: initPrecip,
      snowDepth: initWeather === 'blizzard' ? 1.0 : initWeather === 'snow' ? 0.72 : 0,
      wetness: initWeather === 'downpour' ? 1.0 : initWeather === 'rain' ? 0.72 : 0,
      windAngle: rainAngle,
      windSpeed: initWindSpeed,
      windX: Math.cos(rainAngle) * initWindSpeed,
      windZ: Math.sin(rainAngle) * initWindSpeed,
      gustPhase: 0,
      lightningFlash: 0,
      lightningCooldown: 6,
    };
    this.snowTrackSize = 256;
    this.snowTrackGrid = new Uint8Array(this.snowTrackSize * this.snowTrackSize);
    this.snowTrackVersion = 1;
    this._snowTrackDirty = false;
    this._snowTrackUploadAccum = 0;
    this._snowTrackDecayAccum = 0;

    const resolveFaction = (raw: string | undefined, fallbackIdx: number): string => {
      if (raw === 'random') {
        return FACTION_ORDER[this.rng.int(0, FACTION_ORDER.length - 1)];
      }
      if (raw && FACTIONS[raw]) return raw;
      return FACTION_ORDER[fallbackIdx % FACTION_ORDER.length] || 'ironbloom';
    };

    const spawnCount = Math.max(2, this.map.spawns?.length || 2);
    const maxSlots = Math.min(6, spawnCount);
    const baseStorage =
      Number.isFinite(startingCredits) && startingCredits > BASE_STORAGE ? startingCredits : BASE_STORAGE;

    const resolvedSlots: Array<{
      slotIndex: number;
      name?: string;
      isHuman: boolean;
      isWaveDirector?: boolean;
      isHostileTeam?: boolean;
      siegeRole?: SiegeRole;
      faction: string;
      difficulty: string;
      allianceTeam: number;
      colorIndex: number;
    }> = [];
    const resolveSlotHuman = (s: SimulationSlot, idx: number): boolean =>
      s.isHuman !== undefined
        ? Boolean(s.isHuman)
        : s.isAI !== undefined
          ? !s.isAI
          : s.type === 'human'
            ? true
            : s.type === 'ai'
              ? false
              : idx === 0;
    const resolveDefaultPair = (): [string, string] => {
      const p0 = resolveFaction(playerFaction, 0);
      const p1 = resolveFaction(
        options.aiFaction !== undefined ? aiFaction : p0 === 'ironbloom' ? 'glassbone' : 'ironbloom',
        1
      );
      return [p0, p1];
    };
    const buildSlotBase = (s: SimulationSlot, idx: number, isHuman: boolean, allianceTeam: number) => ({
      slotIndex: idx,
      name: s.name,
      isHuman,
      faction: resolveFaction(s.faction, idx),
      difficulty: s.difficulty || s.aiDifficulty || difficulty,
      allianceTeam: s.allianceTeam !== undefined ? s.allianceTeam : allianceTeam,
      colorIndex: s.colorIndex !== undefined ? s.colorIndex : idx,
    });
    if (this.gameMode === 'monolith_siege') {
      if (Array.isArray(slots) && slots.length >= 2) {
        const activeCount = Math.min(slots.length, maxSlots);
        for (let i = 0; i < activeCount; i++) {
          const s = slots[i] || {};
          const siegeRole: SiegeRole =
            s.siegeRole === 'defender' || s.siegeRole === 'attacker' ? s.siegeRole : i === 0 ? 'defender' : 'attacker';
          resolvedSlots.push({
            ...buildSlotBase(s, i, resolveSlotHuman(s, i), siegeRole === 'defender' ? 1 : 2),
            siegeRole,
          });
        }
        if (!resolvedSlots.some((s) => s.siegeRole === 'defender') && resolvedSlots.length > 0) {
          resolvedSlots[0].siegeRole = 'defender';
          resolvedSlots[0].allianceTeam = 1;
        }
        if (!resolvedSlots.some((s) => s.siegeRole === 'attacker') && resolvedSlots.length > 1) {
          resolvedSlots[resolvedSlots.length - 1].siegeRole = 'attacker';
          resolvedSlots[resolvedSlots.length - 1].allianceTeam = 2;
        }
      } else {
        const [p0Faction, p1Faction] = resolveDefaultPair();
        for (let i = 0; i < maxSlots; i++) {
          const siegeRole: SiegeRole = i === 0 ? 'defender' : 'attacker';
          resolvedSlots.push({
            slotIndex: i,
            isHuman: i === 0,
            siegeRole,
            faction: i === 0 ? p0Faction : i === 1 ? p1Faction : FACTION_ORDER[i % FACTION_ORDER.length],
            difficulty,
            allianceTeam: siegeRole === 'defender' ? 1 : 2,
            colorIndex: i,
          });
        }
      }
    } else if (this.gameMode === 'siege_protocol') {
      if (Array.isArray(slots) && slots.length >= 1) {
        const activeCount = Math.min(slots.length, 6);
        for (let i = 0; i < activeCount; i++) {
          const s = slots[i] || {};
          const isWaveDirector = Boolean(s.isWaveDirector);
          resolvedSlots.push({
            ...buildSlotBase(s, i, isWaveDirector ? false : resolveSlotHuman(s, i), isWaveDirector ? 99 : 1),
            isWaveDirector,
          });
        }
        if (!resolvedSlots.some((s) => s.isWaveDirector) && resolvedSlots.length < 6) {
          const maxAlliance = resolvedSlots.reduce((m, s) => Math.max(m, s.allianceTeam), 0);
          const idx = resolvedSlots.length;
          resolvedSlots.push({
            slotIndex: idx,
            name: 'Wave Director',
            isHuman: false,
            isWaveDirector: true,
            faction: resolveFaction(options.aiFaction, idx),
            difficulty,
            allianceTeam: Math.max(99, maxAlliance + 1),
            colorIndex: idx,
          });
        }
      } else {
        const [p0Faction, p1Faction] = resolveDefaultPair();
        resolvedSlots.push(
          {
            slotIndex: 0,
            isHuman: true,
            isWaveDirector: false,
            faction: p0Faction,
            difficulty,
            allianceTeam: 1,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            name: 'Wave Director',
            isHuman: false,
            isWaveDirector: true,
            faction: p1Faction,
            difficulty,
            allianceTeam: 99,
            colorIndex: 1,
          }
        );
      }
    } else if (this.gameMode === 'tactical_gauntlet') {
      const gauntletSlots = Array.isArray(slots) && slots.length >= 1 ? slots.slice(0, 6) : null;
      if (gauntletSlots) {
        for (let i = 0; i < gauntletSlots.length; i++) {
          const s = gauntletSlots[i] || {};
          const slotIsHuman = resolveSlotHuman(s, i);
          const slotAlliance = s.allianceTeam !== undefined ? s.allianceTeam : slotIsHuman ? 1 : 2;
          resolvedSlots.push({
            ...buildSlotBase(s, i, slotIsHuman, slotAlliance),
            ...(s.isHostileTeam || (!slotIsHuman && slotAlliance !== 1) ? { isHostileTeam: true } : {}),
          });
        }
      } else {
        const [p0Faction, p1Faction] = resolveDefaultPair();
        resolvedSlots.push(
          {
            slotIndex: 0,
            isHuman: true,
            faction: p0Faction,
            difficulty,
            allianceTeam: 1,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            name: 'Hostile Garrison',
            isHuman: false,
            isHostileTeam: true,
            faction: p1Faction,
            difficulty,
            allianceTeam: 2,
            colorIndex: 1,
          }
        );
      }
    } else if (Array.isArray(slots) && slots.length >= 2) {
      const activeCount = Math.min(slots.length, maxSlots);
      for (let i = 0; i < activeCount; i++) {
        const s = slots[i] || {};
        resolvedSlots.push(buildSlotBase(s, i, resolveSlotHuman(s, i), i + 1));
      }
    } else {
      const [p0Faction, p1Faction] = resolveDefaultPair();
      const defaultFactions = [p0Faction, p1Faction];
      for (let i = 0; i < maxSlots; i++) {
        resolvedSlots.push({
          slotIndex: i,
          isHuman: i === 0,
          faction: defaultFactions[i] ?? FACTION_ORDER[i % FACTION_ORDER.length],
          difficulty,
          allianceTeam: i + 1,
          colorIndex: i,
        });
      }
    }

    this.teams = resolvedSlots.map((slot, idx) =>
      createTeamState(idx, slot.faction, {
        campaignScenarioId: this.campaignRuntime?.scenarioId,
        name: slot.name,
        allianceTeam: slot.allianceTeam,
        colorIndex: slot.colorIndex,
        difficulty: slot.difficulty,
        isHuman: slot.isHuman,
        isWaveDirector: slot.isWaveDirector,
        siegeRole: slot.siegeRole,
        isHostileTeam: slot.isHostileTeam,
        startingCredits,
        baseStorage,
      })
    );
    for (let i = 0; i < this.teams.length; i++) {
      this.teams[i].isAI = !this.teams[i].isHuman && !this.teams[i].isWaveDirector;
    }

    const rawLocalTeam = Math.floor(Number(localTeam));
    this.localTeam =
      Number.isFinite(rawLocalTeam) && rawLocalTeam < 0
        ? -1
        : clamp(Number.isFinite(rawLocalTeam) ? rawLocalTeam : 0, 0, Math.max(0, this.teams.length - 1));
    this.playerTeam = this.localTeam;
    this.startingCredits =
      Number.isFinite(startingCredits) && startingCredits >= 0 ? Math.round(startingCredits) : STARTING_CREDITS;
    this._recentLosses = [];
    this._netEvents = [];
    this._keptNetEvents = [];
    this._netWorldSeq = 0;
    this._netEventSeq = 0;
    this._lastAppliedEventSeq = 0;
    this._netFogAccum = 0;

    this.buildings = [];
    this.units = [];
    this.projectiles = [];
    this.activeSwarms = [];
    this._nextSwarmId = 1;
    this.repairDrones = [];
    this.unitRepairDrones = [];
    this.unitById = new Map();
    this.buildingById = new Map();
    this.repairDroneById = new Map();
    this.unitRepairDroneById = new Map();
    this.scrapFieldById = new Map();
    const vLen = Math.max(8, this.teams.length);
    this._victoryEssential = new Int32Array(vLen);
    this._victoryCoreProd = new Int32Array(vLen);
    this._victoryTotalUnits = new Int32Array(vLen);
    this._victoryMcv = new Int32Array(vLen);
    this._victoryYard = new Int32Array(vLen);
    this._victoryCombatUnits = new Int32Array(vLen);
    this._victoryCapable = new Uint8Array(vLen);
    this._victoryAliveTeams = new Uint32Array(vLen);
    this._influenceVersion = 1;
    this.beams = [];
    this.effects = [];
    this.slagPools = [];
    this.photonicLinks = [];
    this.scrapCrates = [];
    this.craterMines = [];
    this._nextFactionMechId = 1;
    this.popups = [];
    this.alerts = [];
    this.lights = [];
    this.reconZones = [];
    this.visionReveals = [];
    this.audioEvents = [];
    this.nextAudioSeq = 1;
    this._fxSeq = 1;

    // Destructible urban obstacles, dynamic terrain craters, persistent debris & living ambient city
    this.destructibleProps = [];
    this._collapsingProps = [];
    this._propById = new Map();
    this.craters = [];
    this.rubblePiles = [];
    this.wreckage = [];
    this._debrisSeq = 1;
    this.rubbleVersion = 1;
    this.wreckageVersion = 1;
    this.propsVersion = 1;
    this.terrainVersion = 0;
    this.terrainDirtyBounds = null;
    this._propHash = new Map();
    this._collapseDepth = 0;
    this._collateralDepth = 0;
    this._crystalObstructDirty = false;

    // Unified Team 0 base influence field (144x144 Uint8Array: 0=outside, 128=border, 255=inside)
    this.influenceField = new Uint8Array(MAP_SIZE * MAP_SIZE);
    this.influenceDirty = true;

    // Pre-allocated zero-allocation unit spatial hash grid (cellSize = 10 -> 29x29 = 841 cells)
    this._unitGridCellSize = 10;
    this._unitGridDim = Math.ceil(WORLD_SIZE / 10);
    const unitGridTotal = this._unitGridDim * this._unitGridDim;
    this._unitGridCells = Array.from({ length: unitGridTotal }, () => []);
    this._unitGridGroundCells = Array.from({ length: unitGridTotal }, () => []);
    this._unitGridAirCells = Array.from({ length: unitGridTotal }, () => []);
    this._unitGridDirtyCells = [];
    this._unitGridBuiltTick = -1;
    this._bldGridCells = Array.from({ length: unitGridTotal }, () => []);
    this._bldGridDirtyCells = [];
    this._bldSpatialVer = 1;
    this._bldSpatialBuiltVer = -1;
    this._bldSpatialBuiltLen = -1;
    this._bldVisitSeq = 1;
    this._wallBuildings = [];
    this._sepX = 0;
    this._sepZ = 0;
    this._groundUnitsBuf = [];
    this._chasersBuf = new Map();
    this._flyingUnitsBuf = [];
    this._aoeUnitsBuf = [];
    this._aoeBuildingsBuf = [];
    this._aoeUnitsPool = [[], [], [], [], []];
    this._aoeBuildingsPool = [[], [], [], [], []];
    this._aoeUnitsPoolDepth = 0;
    this._aoeBuildingsPoolDepth = 0;
    this._yardCounts = new Int32Array(Math.max(8, this.teams.length));
    this._onlineTrainersBuf = [];
    this._repairDroneTargetCounts = new Map();
    this._strTargetCache = new Map();
    this._rolloutCueTimers = new Map();
    this._activeWorkCueTimers = new Map();
    this._infSourcesCache = new Array(8);
    this._exitApronGrid = new Uint8Array(MAP_SIZE * MAP_SIZE);
    this._exitApronBuiltVer = -1;
    this._exitApronBuiltLen = -1;

    this._ambientRng = new SeededRNG((this.seed ^ 0x9e3779b9) >>> 0);
    this._ambientUnitMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
    this.hoverTraffic = [];
    this.groundTraffic = [];
    this.civilians = [];
    this._roadSpawnTiles = [];

    // Neutral map Salvage Relays (captured by ground/air presence to generate Alloy/s)
    this.salvageNodes = (this.map.salvageNodes || []).map((n, idx) => {
      const w = this.map.tileToWorld(n.tx, n.tz);
      return {
        id: idx + 1,
        tx: n.tx,
        tz: n.tz,
        x: w.x,
        y: this.map.getHeightAtWorld(w.x, w.z),
        z: w.z,
        owner: -1,
        captureTeam: -1,
        captureProgress: 0,
        animPhase: (idx * 1.37) % (Math.PI * 2),
      };
    });

    // Finite Scrap Fields & Salvage Yards (harvested by Salvage Crawlers)
    this.scrapFields = (this.map.scrapFields || []).map((sf, idx) => {
      const w = this.map.tileToWorld(sf.tx, sf.tz);
      return {
        id: sf.id ?? idx + 1,
        tx: sf.tx,
        tz: sf.tz,
        x: sf.x ?? w.x,
        y: sf.y ?? this.map.getHeightAtWorld(w.x, w.z),
        z: sf.z ?? w.z,
        amount: sf.amount ?? (sf.isStarter ? STARTER_SCRAP_ALLOY : CONTESTED_SCRAP_ALLOY),
        maxAmount: sf.maxAmount ?? sf.amount ?? (sf.isStarter ? STARTER_SCRAP_ALLOY : CONTESTED_SCRAP_ALLOY),
        isStarter: Boolean(sf.isStarter),
        isWreckagePile: Boolean(sf.isWreckagePile),
      };
    });
    this._nextScrapFieldId = this.scrapFields.reduce((m, sf) => Math.max(m, sf.id || 0), 0) + 1;

    // Per-team Orbiting LEO Space Infrastructure Sweep (each commander owns an independent radar starting near their own frontier)
    this.orbitalSats = this.teams.map((_, ti) => this._createTeamOrbitalSat(ti));
    this.orbitalSat = this.orbitalSats[this.localTeam] || this.orbitalSats[0] || null;

    this.stats = this.teams.map(() => ({
      harvested: 0,
      earned: 0,
      alloyEarned: 0,
      unitsBuilt: 0,
      unitsLost: 0,
      buildingsBuilt: 0,
      buildingsLost: 0,
      kills: 0,
    }));

    this.winner = null;
    this.winningTeam = null;
    this.winningAlliance = null;
    this.gameOver = false;

    // Tactical Radar Alert Pings & Faction-Tagged Audio Event Bus
    this.alertPings = [];
    this._nextAlertPingId = 1;
    this._lastAlertPing = null;
    this._alertPingRecords = [];
    this._audioEvents = [];
    this._selectionSwaps = [];
    this._announceCooldowns = {
      enemy_detected: -999,
      under_attack: -999,
      unit_under_attack: -999,
      low_power: -999,
      silos_full: -999,
      insufficient_funds: -999,
      superweapon_ready: -999,
    };
    this._prevLocalLowPower = false;
    this._prevLocalSuperweaponReady = false;
    this._simInitialized = false;

    this._initDestructibleProps();
    this._initStartingForces();
    this._initAmbientCity();
    this.relics = new RelicSystem(
      this as unknown as ConstructorParameters<typeof RelicSystem>[0]
    ) as unknown as SimRelicSystem;
    this.legends = new LegendSystem(this, campaignScenario ? undefined : options.legendSeats);
    this.caches = new CacheVaultSystem(
      this as unknown as ConstructorParameters<typeof CacheVaultSystem>[0]
    ) as unknown as SimCacheVaultSystem;
    this.worldMechanics = new WorldMechanics(
      this as unknown as ConstructorParameters<typeof WorldMechanics>[0]
    ) as unknown as SimWorldMechanics;
    this.disasters = new DisasterSystem(
      this as unknown as ConstructorParameters<typeof DisasterSystem>[0]
    ) as unknown as SimDisasterSystem;
    this.sleepers = new SleeperSystem(
      this as unknown as ConstructorParameters<typeof SleeperSystem>[0]
    ) as unknown as SimSleeperSystem;
    this.hazards = new HazardSystem(
      this as unknown as ConstructorParameters<typeof HazardSystem>[0]
    ) as unknown as SimHazardSystem;
    this.strategy = new StrategySystem(
      this as unknown as ConstructorParameters<typeof StrategySystem>[0]
    ) as unknown as SimStrategySystem;
    if (this.gameMode === 'monolith_siege') {
      this.monolithSiege = new MonolithSiegeSystem(this);
    } else if (this.gameMode === 'siege_protocol') {
      this.waveSurvival = new WaveSurvivalSystem(
        this as unknown as ConstructorParameters<typeof WaveSurvivalSystem>[0]
      ) as unknown as SimWaveSurvivalSystem;
    }
    if (this.gameMode === 'nomadic_mcv') {
      this.nomadic = new NomadicSystem(this);
    }
    if (this.gameMode === 'superweapon_race') {
      this.doomsday = new SuperweaponModeSystem(this);
    }
    if (this.gameMode === 'tactical_gauntlet') {
      this.tacticalGauntlet = new TacticalGauntletSystem(this);
    }
    this.campaignRuntime?.enforceSuppressionOnSim(this);
    this._rebuildEntityIndexMaps();
    this._rebuildDiplomacyMatrices();
    this.recalculateEconomy();
    this._rebuildInfluenceField();
    this.teamFogs = this.teams.map((_, ti) =>
      this.localTeam >= 0 && ti === this.localTeam
        ? this.fog
        : (new FogOfWar(this.map.size, { trackTexture: this.localTeam < 0 && ti === 0 }) as unknown as SimFog)
    );
    this._revealOpeningVista();
    this._updateWallConnections();
    this._prevLocalLowPower = this.localTeam >= 0 ? Boolean(this.teams[this.localTeam]?.lowPower) : false;
    this._simInitialized = true;

    this.aiControllers =
      enableAI && !this.isNetClient
        ? createAiControllersForSim(this, (i) =>
            Boolean(this.tacticalGauntlet?.active && this.tacticalGauntlet.isHostileTeam(i))
          )
        : [];
    this.ai = this.aiControllers[0] || null;
  }

  _getToggleableAITeam(teamIndex: number): SimTeamState | null {
    if (this.isNetClient || this.campaignRuntime) return null;
    const ts = this.teams[teamIndex];
    if (!ts || ts.defeated || ts.isWaveDirector) return null;
    if (this.tacticalGauntlet?.active && this.tacticalGauntlet.isHostileTeam(teamIndex)) return null;
    return ts;
  }

  enableAIForTeam(teamIndex: number, difficulty = 'normal'): boolean {
    const ts = this._getToggleableAITeam(teamIndex);
    if (!ts) return false;
    ts.isHuman = false;
    ts.isAI = true;
    ts.difficulty = Object.hasOwn(AI_DIFFICULTIES, difficulty) ? difficulty : 'normal';
    handOverStances(this.units, teamIndex, ts);
    // The team leaves diplomacy: its stances go back to what the lobby set.
    this.strategy?.resetAiStances?.();
    const existing = this.aiControllers.find((c) => c && c.team === teamIndex);
    if (existing) return true;
    const ctrl = new AIController(this, teamIndex, { difficulty: ts.difficulty }) as unknown as SimAIController;
    this.aiControllers.push(ctrl);
    if (!this.ai) this.ai = ctrl;
    return true;
  }

  disableAIForTeam(teamIndex: number): boolean {
    const ts = this._getToggleableAITeam(teamIndex);
    if (!ts) return false;
    ts.isHuman = true;
    ts.isAI = false;
    handOverStances(this.units, teamIndex, ts);
    this.aiControllers = this.aiControllers.filter((c) => !c || c.team !== teamIndex);
    this.ai = this.aiControllers[0] || null;
    return true;
  }

  _recordNetEvent(ev: SimNetEvent | null): void {
    if (this.isNetClient || !ev) return;
    recordNetEvent(this, ev);
  }

  _recordEntityLoss(
    kind: 'unit' | 'building',
    id: number,
    type: string,
    team: number,
    x: number,
    z: number,
    killerTeam: number | null
  ): void {
    const rec = {
      kind,
      id,
      type,
      team,
      x: Math.round((Number(x) || 0) * 10) / 10,
      z: Math.round((Number(z) || 0) * 10) / 10,
      killerTeam: typeof killerTeam === 'number' && Number.isInteger(killerTeam) && killerTeam >= 0 ? killerTeam : null,
      tick: this.tick ?? 0,
    };
    this._recentLosses.push(rec);
    if (this._recentLosses.length > 128) {
      this._recentLosses.shift();
    }
    this._recordNetEvent({
      k: 'loss',
      kind: rec.kind,
      id: rec.id,
      type: rec.type,
      team: rec.team,
      x: rec.x,
      z: rec.z,
      killerTeam: rec.killerTeam,
      tick: rec.tick,
    });
  }

  _rebuildEntityIndexMaps(): void {
    this._strTargetCache.clear();
    this.unitById.clear();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u) {
        u._activeMicroDrones = 0;
        u._microDronesReturning = false;
        if (u.id != null) this.unitById.set(u.id, u);
      }
    }
    this.buildingById.clear();
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.id != null) this.buildingById.set(b.id, b);
    }
    this.repairDroneById.clear();
    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (d && d.id != null) this.repairDroneById.set(d.id, d);
    }
    this.unitRepairDroneById.clear();
    for (let i = 0; i < this.unitRepairDrones.length; i++) {
      const d = this.unitRepairDrones[i];
      if (d && d.id != null) {
        this.unitRepairDroneById.set(d.id, d);
        if (d.hp > 0 && !d._deadHandled) {
          const owner = this.unitById.get(d.ownerUnitId);
          if (owner) {
            owner._activeMicroDrones = (owner._activeMicroDrones || 0) + 1;
            if (d.phase === 'returning') owner._microDronesReturning = true;
          }
        }
      }
    }
    this.scrapFieldById.clear();
    for (let i = 0; i < this.scrapFields.length; i++) {
      const sf = this.scrapFields[i];
      if (sf && sf.id != null) this.scrapFieldById.set(sf.id, sf);
    }
  }

  _rebuildDiplomacyMatrices(): void {
    this._allyMatrix.fill(0);
    this._enemyMatrix.fill(0);
    const n = Math.min(8, this.teams.length);
    const diploMap = this.strategy?.diplomacy;
    for (let a = 0; a < n; a++) {
      const ta = this.teams[a];
      for (let b = 0; b < n; b++) {
        const idx = (a << 3) | b;
        if (a === b) {
          this._allyMatrix[idx] = 1;
          this._enemyMatrix[idx] = 0;
          continue;
        }
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        const diplo = diploMap?.[key];
        if (diplo) {
          this._allyMatrix[idx] = diplo.stance === 'ally' ? 1 : 0;
          this._enemyMatrix[idx] = diplo.stance === 'war' ? 1 : 0;
        } else {
          const tb = this.teams[b];
          if (ta && tb && ta.allianceTeam !== undefined && tb.allianceTeam !== undefined) {
            const same = ta.allianceTeam === tb.allianceTeam;
            this._allyMatrix[idx] = same ? 1 : 0;
            this._enemyMatrix[idx] = same ? 0 : 1;
          } else {
            this._allyMatrix[idx] = 0;
            this._enemyMatrix[idx] = 1;
          }
        }
      }
    }
    this._bldSpatialVer = (this._bldSpatialVer || 0) + 1;
    this.pathfinder?.invalidateReachabilityCache?.();
  }

  _checkTeamRelation(
    teamA: number | null | undefined,
    teamB: number | null | undefined,
    mode: 'enemy' | 'ally'
  ): boolean {
    if (teamA === undefined || teamA === null || teamB === undefined || teamB === null) return false;
    if (teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return mode === 'ally';
    if (teamA < 8 && teamB < 8) {
      const mat = mode === 'enemy' ? this._enemyMatrix : this._allyMatrix;
      return mat[(teamA << 3) | teamB] === 1;
    }
    const key = teamA < teamB ? `${teamA}:${teamB}` : `${teamB}:${teamA}`;
    const diplo = this.strategy?.diplomacy?.[key];
    if (diplo) {
      return diplo.stance === (mode === 'enemy' ? 'war' : 'ally');
    }
    const a = this.teams[teamA];
    const b = this.teams[teamB];
    if (a && b && a.allianceTeam !== undefined && b.allianceTeam !== undefined) {
      return mode === 'enemy' ? a.allianceTeam !== b.allianceTeam : a.allianceTeam === b.allianceTeam;
    }
    return mode === 'enemy' ? teamA !== teamB : false;
  }

  isEnemyTeam(teamA: number | null | undefined, teamB: number | null | undefined): boolean {
    return this._checkTeamRelation(teamA, teamB, 'enemy');
  }

  isAllyTeam(teamA: number | null | undefined, teamB: number | null | undefined): boolean {
    return this._checkTeamRelation(teamA, teamB, 'ally');
  }

  pushEffect(fx: SimEffect | null): SimEffect | null {
    if (!fx) return null;
    fx.id = this._fxSeq++;
    if (this.effects.length >= MAX_EFFECTS) {
      let dropIdx = -1;
      for (let i = 0; i < this.effects.length; i++) {
        const e = this.effects[i];
        if (
          e.type === 'muzzle' ||
          e.type === 'impact' ||
          e.type === 'harvest_spark' ||
          e.type === 'repair_spark' ||
          e.type === 'bio_spark' ||
          e.type === 'spore' ||
          e.blastProfile === 'debris_puff'
        ) {
          dropIdx = i;
          break;
        }
      }
      this.effects.splice(dropIdx >= 0 ? dropIdx : 0, 1);
    }
    this.effects.push(fx);
    const sound = effectAudio(fx);
    if (sound) this._queueAudioEvent(sound);
    if (!this.isNetClient && fx.type !== 'muzzle' && fx.type !== 'harvest_spark' && fx.type !== 'impact') {
      this._recordNetEvent({
        k: 'fx',
        fx: {
          type: fx.type,
          team: fx.team,
          blastProfile: fx.blastProfile,
          destruction: fx.destruction,
          finish: fx.finish,
          loadFraction: fx.loadFraction,
          variant:
            fx.destruction === 'harvester' ||
            fx.type === 'voltaic_burst' ||
            fx.type === 'airlift' ||
            fx.type === 'repair_spark'
              ? fx.variant
              : undefined,
          ...(fx.type === 'airlift' ? { tx: fx.tx, ty: fx.ty, tz: fx.tz } : {}),
          toxic: fx.toxic,
          x: Math.round((fx.x || 0) * 10) / 10,
          y: Math.round((fx.y || 0) * 10) / 10,
          z: Math.round((fx.z || 0) * 10) / 10,
          radius: fx.radius,
          height: fx.height,
          big: fx.big,
          shake: fx.shake,
          color: fx.color,
          life: fx.life,
          maxLife: fx.maxLife,
        },
      });
    }
    return fx;
  }

  _getAlliance(team: number): number {
    return this.teams?.[team]?.allianceTeam ?? team ?? -1;
  }

  _getPooledStringTarget(
    id: string,
    kind: SimTarget['kind'],
    rawId: number | string,
    src: Record<string, unknown>,
    hpVal?: number
  ): SimTarget {
    let cached = this._strTargetCache.get(id) as (SimTarget & Record<string, unknown>) | undefined;
    if (!cached) {
      cached = { ...src, id, _rawId: rawId, kind } as unknown as SimTarget & Record<string, unknown>;
      this._strTargetCache.set(id, cached);
    } else {
      Object.assign(cached, src);
      cached.id = id;
      cached._rawId = rawId;
      cached.kind = kind;
    }
    if (cached.y === undefined) cached.y = 0;
    if (hpVal !== undefined) cached.hp = hpVal;
    else if (cached.hp === undefined) cached.hp = 1;
    return cached;
  }

  findEntityById(id: number | string | null | undefined): SimTarget | null {
    if (id == null) return null;
    if (typeof id === 'string') {
      if (id.startsWith('neutral:')) {
        const rawId = Number(id.slice(8));
        const list = this.caches?.neutralEntities;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (n && n.id === rawId) {
            return this._getPooledStringTarget(id, 'neutral', n.id, n as unknown as Record<string, unknown>, n.hp);
          }
        }
        return null;
      }
      if (id.startsWith('garrison:')) {
        const rawKey = id.slice(9);
        const list = this.worldMechanics?.garrisons;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const g = list[i];
          if (g && String(g.id) === rawKey && !g.destroyed) {
            return this._getPooledStringTarget(
              id,
              'garrison',
              g.id,
              g as unknown as Record<string, unknown>,
              (g.hp as number) ?? 1
            );
          }
        }
        return null;
      }
      if (id.startsWith('bridge:')) {
        const rawKey = id.slice(7);
        const list = this.worldMechanics?.bridges;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b && String(b.id) === rawKey && b.state !== 'destroyed') {
            return this._getPooledStringTarget(
              id,
              'bridge',
              b.id,
              b as unknown as Record<string, unknown>,
              (b.hp as number) ?? 1
            );
          }
        }
        return null;
      }
      if (id.startsWith('choke:')) {
        const rawKey = id.slice(6);
        const list = this.worldMechanics?.collapsibleChokes;
        if (!list) return null;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c && String(c.id) === rawKey) {
            if (c.state === 'cleared') return null;
            const chokeHp =
              c.state === 'collapsed' ? ((c.debrisHp as number | undefined) ?? 0) : ((c.hp as number | undefined) ?? 1);
            return chokeHp > 0
              ? this._getPooledStringTarget(id, 'choke', c.id, c as unknown as Record<string, unknown>, chokeHp)
              : null;
          }
        }
        return null;
      }
      if (id === 'maglev:train') {
        const tr = this.worldMechanics?.maglev?.train;
        return tr && tr.hp > 0
          ? this._getPooledStringTarget(id, 'maglev', 'train', tr as unknown as Record<string, unknown>, tr.hp)
          : null;
      }
      return null;
    }
    return (
      this.unitById.get(id) ??
      this.buildingById.get(id) ??
      this.repairDroneById.get(id) ??
      this.unitRepairDroneById.get(id) ??
      null
    );
  }

  update(frameDt: number): void {
    if (!Number.isFinite(frameDt) || frameDt <= 0) return;
    this.accumulator += Math.min(frameDt, 0.25);
    while (this.accumulator >= SIM_DT) {
      this.step(SIM_DT);
      this.accumulator -= SIM_DT;
    }
  }

  step(dt = SIM_DT): void {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : SIM_DT;
    if (this.gameOver) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      snapshotUnitPrevPose(u);
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
      u.empTimer = Math.max(0, (u.empTimer || 0) - stepDt);
    }
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p) continue;
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;
    }
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b) continue;
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - stepDt * 6);
      b.empTimer = Math.max(0, (b.empTimer || 0) - stepDt);
      if (b.buildProgress === undefined) {
        b.buildProgress = b.buildAnim ?? 1.0;
      } else {
        b.buildAnim = b.buildProgress;
      }
    }

    stepDronePrevAndDecay(this.repairDrones, stepDt, true);
    stepDronePrevAndDecay(this.unitRepairDrones, stepDt, true);

    this.tick++;
    this.time += stepDt;
    for (let t = 0; t < this.teams.length; t++) {
      if (this.teams[t]) this.teams[t].alloyDrain = 0;
    }
    beginNavigationTick(this);
    this._updateEnvironment(stepDt);

    // Tick commander power cooldowns and active recon zones
    for (let t = 0; t < this.teams.length; t++) {
      const cds = this.teams[t].powerCooldowns;
      cds.recon_sweep = Math.max(0, cds.recon_sweep - stepDt);
      cds.emp_shockwave = Math.max(0, (cds.emp_shockwave || 0) - stepDt);
      cds.catalyst_strike = Math.max(0, cds.catalyst_strike - stepDt);
    }
    for (let i = this.reconZones.length - 1; i >= 0; i--) {
      this.reconZones[i].life -= stepDt;
      if (this.reconZones[i].life <= 0) {
        this.reconZones.splice(i, 1);
      }
    }
    this._decayVisionReveals(stepDt);

    const cinLocked = this.isCinematicLocked();
    this.campaignRuntime?.enforceSuppressionOnSim(this);

    if (!cinLocked) {
      this._rebuildUnitSpatialGrid();
      this._updateOrbitalSatellite(stepDt);
      this._updateSalvageAndAlloy(stepDt);
      updateUpkeep(this, stepDt);
      this._updateProduction(stepDt);
      this._updateBuildings(stepDt);

      for (let i = 0; i < this.aiControllers.length; i++) {
        this.aiControllers[i].update(stepDt);
      }

      this._updateUnits(stepDt);
      stepAirlifts(this, stepDt);
      this._updateProjectiles(stepDt);
      this._updateActiveSwarms(stepDt);
      this._updateRepairDrones(stepDt);
      this._updateUnitRepairDrones(stepDt);
      this._updateAmbientCity(stepDt);
      this._ensureCrystalObstructGrid();
      updateCrystalSim(this as unknown as CrystalSimLike, stepDt);
      this.legends.update(stepDt);
      this.relics?.update(stepDt);
      this.caches?.update(stepDt);
      this.worldMechanics?.update(stepDt);
    }

    stepStructuralDebris(this);
    this._updateCollapsingProps(stepDt);
    this._ensureCrystalObstructGrid();
    this.disasters?.update(stepDt);

    if (!cinLocked) {
      this.sleepers?.update(stepDt);
      this.hazards?.update(stepDt);
      this.strategy?.update(stepDt);
      stepFactionMechanics(this as unknown as FactionMechanicsSimLike, stepDt);
      this.monolithSiege?.update(stepDt);
      this.waveSurvival?.update?.(stepDt);
      this.nomadic?.update(stepDt);
      this.doomsday?.update(stepDt);
      this.tacticalGauntlet?.update(stepDt);
    }

    this._cleanupDead();
    this._ensureCrystalObstructGrid();
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);

    if (this.tick % 2 === 0 || this.tick === 1) {
      this._updateFog();
    }
    if (!cinLocked) updateLogistics(this, stepDt);
    if (this.tick % 10 === 0) {
      this._checkLocalAlerts();
    }

    if (!globalThis.__MALFUTURE_NO_CAMPAIGN__ && this.campaignRuntime) {
      stepCampaignMissionRuntime(this, stepDt);
      this.campaignRuntime.stepFromSimulation(this, stepDt, cinLocked);
    }
    this._checkVictory();
  }

  /** Whether an active cataclysm cinematic locks tactical input and AI/unit simulation. */
  isCinematicLocked(): boolean {
    return Boolean(this.disasters?.isCinematicLocked?.());
  }

  _cleanupDead(): void {
    let buildingsRemoved = false;
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      if (this.buildings[i].hp <= 0) {
        const b = this.buildings[i];
        if (!b._deadHandled) this.killBuilding(b);
        this.buildings.splice(i, 1);
        this.buildingById.delete(b.id);
        buildingsRemoved = true;
      }
    }
    if (buildingsRemoved) {
      this._bldSpatialVer++;
      this._influenceVersion = (this._influenceVersion || 0) + 1;
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
      this.recalculateEconomy();
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i].hp <= 0) {
        const u = this.units[i];
        if (!u._deadHandled) this.killUnit(u);
        this.units.splice(i, 1);
        this.unitById.delete(u.id);
      }
    }
  }

  _scuttleDefeatedTeam(team: number): void {
    const ts = this.teams[team];
    if (!ts) return;
    if (ts.queues) {
      ts.queues.building.length = 0;
      ts.queues.droid.length = 0;
      ts.queues.vehicle.length = 0;
      ts.queues.research.length = 0;
    }
    ts.readyBuilding = null;
    ts.readyBuildingFree = false;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.team !== team) continue;
      b.packing = false;
      b.packProgress = 0;
      b.repairing = false;
      b.poweredOff = true;
    }
  }

  surrenderTeam(team: number): boolean {
    const ts = this.teams[team];
    if (!ts || ts.defeated || this.gameOver) return false;
    ts.surrendered = true;
    ts.defeated = true;
    this._scuttleDefeatedTeam(team);
    this._checkVictory();
    return true;
  }

  _tallyVictoryAssets(teamCount: number): {
    essentialCount: Int32Array;
    allBuildingsCount: Int32Array;
    coreProdCount: Int32Array;
    totalUnits: Int32Array;
    mcvCount: Int32Array;
    yardCount: Int32Array;
    combatUnits: Int32Array;
    capable: Uint8Array;
  } {
    if (this._victoryEssential.length < teamCount) {
      this._victoryEssential = new Int32Array(teamCount);
      this._victoryCoreProd = new Int32Array(teamCount);
      this._victoryTotalUnits = new Int32Array(teamCount);
      this._victoryMcv = new Int32Array(teamCount);
      this._victoryYard = new Int32Array(teamCount);
      this._victoryCombatUnits = new Int32Array(teamCount);
      this._victoryCapable = new Uint8Array(teamCount);
      this._victoryAliveTeams = new Uint32Array(teamCount);
    }
    const essentialCount = this._victoryEssential;
    const allBuildingsCount = new Int32Array(teamCount);
    const coreProdCount = this._victoryCoreProd;
    const totalUnits = this._victoryTotalUnits;
    const mcvCount = this._victoryMcv;
    const yardCount = this._victoryYard;
    const combatUnits = this._victoryCombatUnits;
    const capable = this._victoryCapable;
    essentialCount.fill(0, 0, teamCount);
    coreProdCount.fill(0, 0, teamCount);
    totalUnits.fill(0, 0, teamCount);
    mcvCount.fill(0, 0, teamCount);
    yardCount.fill(0, 0, teamCount);
    combatUnits.fill(0, 0, teamCount);
    capable.fill(0, 0, teamCount);

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team < 0 || b.team >= teamCount) continue;
      allBuildingsCount[b.team]++;
      if (b.type === 'yard') yardCount[b.team]++;
      const def = BUILDINGS[b.type];
      if (!def || def.nonEssentialForVictory) continue;
      essentialCount[b.team]++;
      if (CORE_PROD_TYPES.has(b.type)) coreProdCount[b.team]++;
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.team < 0 || u.team >= teamCount) continue;
      totalUnits[u.team]++;
      if (u.type === 'mcv' || UNITS[u.type]?.isMcv) mcvCount[u.team]++;
      else if (u.type === 'dropship') combatUnits[u.team] += u.passengerCount ?? 0;
      else if (u.type !== 'harvester' && u.type !== 'salvager' && !u.isSalvager) combatUnits[u.team]++;
    }
    return {
      essentialCount,
      allBuildingsCount,
      coreProdCount,
      totalUnits,
      mcvCount,
      yardCount,
      combatUnits,
      capable,
    };
  }

  _isTeamOutOfAssets(
    teamIndex: number,
    essentialCount: Int32Array,
    mcvCount: Int32Array,
    totalUnits: Int32Array,
    combatUnits: Int32Array
  ): boolean {
    return (
      essentialCount[teamIndex] === 0 &&
      mcvCount[teamIndex] === 0 &&
      (totalUnits[teamIndex] === 0 || combatUnits[teamIndex] === 0 || (this.stats[teamIndex]?.buildingsBuilt || 0) > 0)
    );
  }

  _resolveTeamVictoryOutcome(winTeamObj: SimTeamState | null, reason: string, teamCount: number, lt: number): void {
    this.gameOver = true;
    this.victoryReason = reason;
    if (!winTeamObj) {
      this.winningTeam = -1;
      this.winningAlliance = -1;
      this.winner = -1;
      return;
    }
    this.winningTeam = winTeamObj.id;
    this.winningAlliance = winTeamObj.allianceTeam ?? winTeamObj.id + 1;
    this.winner =
      lt >= 0 && this.isAllyTeam(lt, winTeamObj.id) ? lt : teamCount === 2 ? winTeamObj.id : this.winningAlliance;
  }

  _forEachTeamDefeatCheck(
    teamCount: number,
    checkDefeat: (t: number, ts: SimTeamState, wasDefeated: boolean) => void
  ): void {
    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      const wasDefeated = Boolean(ts.defeated);
      if (ts.surrendered) {
        ts.defeated = true;
      } else {
        checkDefeat(t, ts, wasDefeated);
      }
      if (ts.defeated && !wasDefeated) {
        this._scuttleDefeatedTeam(t);
      }
    }
  }

  _checkVictory(): void {
    if (this.gameOver) return;
    if (this.campaignRuntime) {
      if (this.campaignRuntime.applyOutcomeToSimulation(this)) return;
      if (this.campaignRuntime.suppressesCompetingEnding('elimination')) return;
    }
    if (this.gameMode === 'siege_protocol') {
      this._checkSiegeProtocolVictory();
      return;
    }
    if (this.gameMode === 'monolith_siege') {
      this._checkMonolithSiegeVictory();
      return;
    }
    if (this.gameMode === 'tactical_gauntlet') {
      this._checkTacticalGauntletVictory();
      return;
    }
    const teamCount = this.teams.length;
    const { essentialCount, coreProdCount, totalUnits, mcvCount, yardCount, combatUnits, capable } =
      this._tallyVictoryAssets(teamCount);

    for (let t = 0; t < teamCount; t++) {
      if (this.teams[t] && !this.teams[t].defeated) {
        if (coreProdCount[t] > 0 || mcvCount[t] > 0 || combatUnits[t] > 0) capable[t] = 1;
      }
    }

    const suddenDeathMcv = this.gameMode === 'nomadic_mcv' && Boolean(this.nomadic?.isSuddenDeathMcvEnabled());
    let anyNewSuddenDeath = false;

    this._forEachTeamDefeatCheck(teamCount, (t, ts, wasDefeated) => {
      if (suddenDeathMcv && yardCount[t] === 0 && mcvCount[t] === 0) {
        ts.defeated = true;
        if (!wasDefeated) {
          anyNewSuddenDeath = true;
          this.nomadic?.markTeamSuddenDeathEliminated?.(t);
        }
      } else if (this._isTeamOutOfAssets(t, essentialCount, mcvCount, totalUnits, combatUnits)) {
        ts.defeated = true;
      } else if (
        coreProdCount[t] === 0 &&
        mcvCount[t] === 0 &&
        combatUnits[t] === 0 &&
        (this.stats[t]?.buildingsBuilt || 0) > 0
      ) {
        let enemyCapable = false;
        for (let o = 0; o < teamCount; o++) {
          if (capable[o] && this.isEnemyTeam(t, o)) {
            enemyCapable = true;
            break;
          }
        }
        if (enemyCapable) ts.defeated = true;
      }
    });

    const lt = this.localTeam ?? 0;
    let humanCount = 0;
    let anyAlive = false;
    let firstAlive: SimTeamState | null = null;
    let anyAliveEnemy = false;
    let firstAliveEnemy: SimTeamState | null = null;
    // The match ends for an observer when every surviving team is allied with every other. Read the
    // live stance (diplomacy between humans can ally or split teams), not the lobby alliance id.
    let aliveCount = 0;
    let allAliveAllied = true;
    const aliveTeams = this._victoryAliveTeams;

    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      if (ts.isHuman) humanCount++;
      if (ts.defeated) continue;
      anyAlive = true;
      if (!firstAlive) firstAlive = ts;
      for (let a = 0; allAliveAllied && a < aliveCount; a++) {
        if (!this.isAllyTeam(aliveTeams[a], t)) allAliveAllied = false;
      }
      aliveTeams[aliveCount++] = t;
      if (t !== lt && !this.isAllyTeam(lt, t)) {
        anyAliveEnemy = true;
        if (!firstAliveEnemy) firstAliveEnemy = ts;
      }
    }

    if (!anyAlive || !firstAlive) {
      this.gameOver = true;
      this.winner = -1;
      this.winningTeam = -1;
      this.winningAlliance = -1;
    } else if (lt < 0) {
      if (allAliveAllied) {
        this.gameOver = true;
        this.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
        this.winningTeam = firstAlive.id;
        this.winningAlliance = firstAlive.allianceTeam ?? firstAlive.id + 1;
      }
    } else if (allAliveAllied) {
      this.gameOver = true;
      const winTeam = this.isAllyTeam(lt, firstAlive.id) ? lt : firstAlive.id;
      const winTeamObj = this.teams[winTeam] || firstAlive;
      this.winningTeam = winTeam;
      this.winningAlliance = winTeamObj.allianceTeam ?? winTeam + 1;
      if (this.isAllyTeam(lt, firstAlive.id)) {
        this.winner = lt;
      } else {
        this.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
      }
    } else if (humanCount <= 1 && this.teams[lt]?.defeated) {
      this.gameOver = true;
      const winTeamObj = firstAliveEnemy || firstAlive;
      this.winningTeam = winTeamObj.id;
      this.winningAlliance = winTeamObj.allianceTeam ?? winTeamObj.id + 1;
      if (firstAliveEnemy) {
        this.winner = teamCount === 2 ? firstAliveEnemy.id : (firstAliveEnemy.allianceTeam ?? firstAliveEnemy.id);
      } else {
        this.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
      }
    } else if (!anyAliveEnemy) {
      this.gameOver = true;
      this.winner = lt;
      this.winningTeam = lt;
      this.winningAlliance = this.teams[lt]?.allianceTeam ?? lt + 1;
    }
    if (this.gameOver && anyNewSuddenDeath && !this.victoryReason) {
      this.victoryReason = 'sudden_death_mcv';
    }
  }

  continueSiegeEndless(): boolean {
    if (this.gameMode !== 'siege_protocol' || !this.waveSurvival) return false;
    return Boolean(this.waveSurvival.continueEndless?.());
  }

  _checkSiegeProtocolVictory(): void {
    if (this.gameOver) return;
    const teamCount = this.teams.length;
    const { essentialCount, allBuildingsCount, mcvCount } = this._tallyVictoryAssets(teamCount);

    const cfg = this.siegeConfig || normalizeSiegeConfig(null);
    const defeatRule = cfg.defeatRule;

    this._forEachTeamDefeatCheck(teamCount, (t, ts) => {
      if (ts.isWaveDirector) {
        // Wave Director never auto-defeats for 0 buildings or 0 units during wave lulls.
      } else if (defeatRule === 'all_buildings') {
        if (allBuildingsCount[t] === 0 && mcvCount[t] === 0) {
          ts.defeated = true;
        }
      } else if (essentialCount[t] === 0 && mcvCount[t] === 0) {
        ts.defeated = true;
      }
    });

    const lt = this.localTeam ?? 0;
    let defenderCount = 0;
    let firstAliveDefender: SimTeamState | null = null;
    let directorTeam: SimTeamState | null = null;
    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      if (ts.isWaveDirector) {
        if (!directorTeam) directorTeam = ts;
        continue;
      }
      defenderCount++;
      if (!ts.defeated && !firstAliveDefender) {
        firstAliveDefender = ts;
      }
    }

    if (defenderCount > 0 && !firstAliveDefender) {
      this.gameOver = true;
      this.victoryReason = 'siege_defeat';
      if (directorTeam) {
        this.winningTeam = directorTeam.id;
        this.winningAlliance = directorTeam.allianceTeam ?? directorTeam.id + 1;
        this.winner = teamCount === 2 ? directorTeam.id : this.winningAlliance;
      } else {
        this.winningTeam = -1;
        this.winningAlliance = -1;
        this.winner = -1;
      }
      return;
    }

    const targetWaves = getSiegeTargetWaves(cfg.variant);
    if (targetWaves === null || !firstAliveDefender) return;

    let wonderWinnerTeam: number | null = null;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.type !== 'wonder' || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      const owner = this.teams[b.team];
      if (!owner || owner.isWaveDirector || owner.defeated) continue;
      const stage = this.strategy?.wonderStages?.[b.id] ?? b.wonderStage ?? 1;
      if (stage >= 3) {
        wonderWinnerTeam = b.team;
        break;
      }
    }

    const ws = this.waveSurvival;
    const wsSnap = typeof ws?.getSnapshot === 'function' ? ws.getSnapshot() : null;
    const wavesCleared = ws?.ledger?.wavesCleared ?? ws?.wavesCleared ?? wsSnap?.ledger?.wavesCleared ?? 0;
    const finalWaveCleared = Boolean(ws?.finalWaveCleared) || wavesCleared >= targetWaves;

    if (wonderWinnerTeam !== null || finalWaveCleared) {
      const winTeamObj =
        (wonderWinnerTeam !== null ? this.teams[wonderWinnerTeam] : null) ||
        (lt >= 0 && this.teams[lt] && !this.teams[lt].isWaveDirector && !this.teams[lt].defeated
          ? this.teams[lt]
          : firstAliveDefender);
      this._resolveTeamVictoryOutcome(
        winTeamObj,
        wonderWinnerTeam !== null ? 'wonder_ascendance' : 'siege_holdout',
        teamCount,
        lt
      );
    }
  }

  _checkMonolithSiegeVictory(): void {
    if (this.gameOver) return;
    const teamCount = this.teams.length;
    const { essentialCount, totalUnits, mcvCount, combatUnits } = this._tallyVictoryAssets(teamCount);

    this._forEachTeamDefeatCheck(teamCount, (t, ts) => {
      if (ts.siegeRole === 'defender') {
        if (essentialCount[t] === 0 && mcvCount[t] === 0) {
          ts.defeated = true;
        }
      } else if (this._isTeamOutOfAssets(t, essentialCount, mcvCount, totalUnits, combatUnits)) {
        ts.defeated = true;
      }
    });

    const lt = this.localTeam ?? 0;
    let defenderCount = 0;
    let firstAliveDefender: SimTeamState | null = null;
    let firstDefender: SimTeamState | null = null;
    let attackerCount = 0;
    let firstAliveAttacker: SimTeamState | null = null;
    let firstAttacker: SimTeamState | null = null;

    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      if (ts.siegeRole === 'defender') {
        defenderCount++;
        if (!firstDefender) firstDefender = ts;
        if (!ts.defeated && !firstAliveDefender) firstAliveDefender = ts;
      } else {
        attackerCount++;
        if (!firstAttacker) firstAttacker = ts;
        if (!ts.defeated && !firstAliveAttacker) firstAliveAttacker = ts;
      }
    }

    const resolveOutcome = (winTeamObj: SimTeamState | null, reason: string): void => {
      this._resolveTeamVictoryOutcome(winTeamObj, reason, teamCount, lt);
    };

    // 1. All Defenders defeated -> Attacker victory (Citadel falls)
    if (defenderCount > 0 && !firstAliveDefender) {
      const localAttacker =
        lt >= 0 && this.teams[lt]?.siegeRole === 'attacker' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
      resolveOutcome(localAttacker || firstAliveAttacker || firstAttacker, 'citadel_fallen');
      return;
    }

    // 2. All Attackers eliminated -> Defender victory
    if (attackerCount > 0 && !firstAliveAttacker) {
      const localDefender =
        lt >= 0 && this.teams[lt]?.siegeRole === 'defender' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
      resolveOutcome(localDefender || firstAliveDefender || firstDefender, 'attackers_eliminated');
      return;
    }

    // 3. Orbital Relief Siege Clock reaches 0:00 -> Defender victory
    if (this.monolithSiege?.isReliefArrived() && firstAliveDefender) {
      const localDefender =
        lt >= 0 && this.teams[lt]?.siegeRole === 'defender' && !this.teams[lt]?.defeated ? this.teams[lt] : null;
      resolveOutcome(localDefender || firstAliveDefender, 'orbital_relief');
    }
  }

  _checkTacticalGauntletVictory(): void {
    if (this.gameOver || !this.tacticalGauntlet) return;
    this.tacticalGauntlet.evaluateObjectivesAndCheckpoints();
    const playerTeams = this.tacticalGauntlet.playerTeams;
    const hostileTeams = this.tacticalGauntlet.hostileTeams;
    const summary = this.tacticalGauntlet.getObjectiveSummary();
    const lt = this.localTeam ?? 0;

    const allPlayersSurrendered =
      playerTeams.length > 0 && playerTeams.every((t) => Boolean(this.teams[t]?.surrendered));

    if (!allPlayersSurrendered && summary.allPrimaryComplete) {
      this.tacticalGauntlet.lockVictoryOutcome();
      this.gameOver = true;
      this.victoryReason = 'gauntlet_victory';
      const winTeam = lt >= 0 && this.tacticalGauntlet.isPlayerTeam(lt) ? lt : (playerTeams[0] ?? 0);
      const winObj = this.teams[winTeam];
      this.winningTeam = winTeam;
      this.winningAlliance = winObj?.allianceTeam ?? winTeam + 1;
      this.winner =
        lt >= 0 && this.isAllyTeam(lt, winTeam) ? lt : this.teams.length === 2 ? winTeam : this.winningAlliance;
      return;
    }

    const aliveSquad = this.tacticalGauntlet.countAlivePlayerSquadUnits();
    const pendingDrops = this.tacticalGauntlet.getPendingSkydropCount();
    if (allPlayersSurrendered || (playerTeams.length > 0 && aliveSquad === 0 && pendingDrops === 0)) {
      for (let i = 0; i < playerTeams.length; i++) {
        const t = playerTeams[i];
        const ts = this.teams[t];
        if (ts && !ts.defeated) {
          ts.defeated = true;
          this._scuttleDefeatedTeam(t);
        }
      }
      this.tacticalGauntlet.lockDefeatOutcome();
      this.gameOver = true;
      this.victoryReason = 'gauntlet_defeat';
      const hostTeam = hostileTeams[0] ?? -1;
      const hostObj = hostTeam >= 0 ? this.teams[hostTeam] : null;
      this.winningTeam = hostObj ? hostObj.id : -1;
      this.winningAlliance = hostObj ? (hostObj.allianceTeam ?? hostObj.id + 1) : -1;
      this.winner = hostObj ? (this.teams.length === 2 ? hostObj.id : this.winningAlliance) : -1;
    }
  }
}

type PropsAndCratersMethods = typeof propsAndCratersMethods;
type CityAmbientMethods = typeof cityAmbientMethods;
type EnvironmentAndFogMethods = typeof environmentAndFogMethods;
type EconomyMethods = typeof economyMethods;
type PlacementMethods = typeof placementMethods;
type ProductionMethods = typeof productionMethods;
type BuildingsAndPowersMethods = typeof buildingsAndPowersMethods;
type HarvesterMethods = typeof harvesterMethods;
type CombatMethods = typeof combatMethods;
type WeaponsAndProjectilesMethods = typeof weaponsAndProjectilesMethods;
type RepairDronesMethods = typeof repairDronesMethods;
type CombatDamageMethods = typeof combatDamageMethods;
type CommandsMethods = typeof commandsMethods;
type SerializationMethods = typeof serializationMethods;
type NetCommandsMethods = typeof netCommandsMethods;
type NetSnapshotApplyMethods = typeof netSnapshotApplyMethods;
type BoundMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : T[K];
};
type FactionMechanicsMethods = BoundMethods<typeof factionMechanicsMethods>;

export interface Simulation
  extends
    PropsAndCratersMethods,
    CityAmbientMethods,
    EnvironmentAndFogMethods,
    EconomyMethods,
    PlacementMethods,
    ProductionMethods,
    BuildingsAndPowersMethods,
    HarvesterMethods,
    CombatMethods,
    WeaponsAndProjectilesMethods,
    RepairDronesMethods,
    CombatDamageMethods,
    CommandsMethods,
    SerializationMethods,
    NetCommandsMethods,
    NetSnapshotApplyMethods,
    FactionMechanicsMethods {}

Object.assign(
  Simulation.prototype,
  propsAndCratersMethods,
  cityAmbientMethods,
  environmentAndFogMethods,
  economyMethods,
  placementMethods,
  productionMethods,
  buildingsAndPowersMethods,
  harvesterMethods,
  combatMethods,
  weaponsAndProjectilesMethods,
  repairDronesMethods,
  combatDamageMethods,
  commandsMethods,
  serializationMethods,
  netCommandsMethods,
  netSnapshotApplyMethods,
  factionMechanicsMethods
);
