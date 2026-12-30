import type { HarvesterComponent, AirliftComponent, UnitFactionStatus } from './unitComponents.js';
import type { SeededRNG } from '../../engine/math.js';
import type { CrystalSeepNode, PublishedCrystalTiles } from '../crystalSim.js';
import type { Pathfinder } from '../pathfinding.js';
import type { LegendSystem } from './legends.js';
import type { LegendSeats } from '../legendRoster.js';
import type { CacheEntry, VaultEntry } from '../cacheVaultSystem.js';
import type { WonderVictoryState } from '../strategySystem.js';
import type { MonolithSiegeSystem } from '../monolithSiegeSystem.js';
import type { NomadicSystem } from '../nomadicSystem.js';
import type { SuperweaponModeSystem } from '../superweaponMode.js';
import type { TacticalGauntletSystem } from '../tacticalGauntletSystem.js';
import type {
  CampaignScenarioEngine,
  CampaignScenarioRuntimeDef,
  CampaignScenarioRuntimeInput,
} from '../campaign/runtime/index.js';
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
} from '../types.js';
import type {
  CraterMineEntry,
  FactionBuildingLike,
  FactionUnitLike,
  PhotonicLinkEntry,
  ScrapCrateEntry,
  SlagPoolEntry,
} from './factionMechanics.js';
import type { Simulation } from '../simulation.js';

export interface SimQueueItem extends ProductionQueueItem {
  cost?: number;
  alloyCost?: number;
}

export interface SimTeamState extends TeamState {
  _wonderAttempt?: import('../ai/wonderCapture.js').WonderAttempt;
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
  harvester: HarvesterComponent | null;
  airlift: AirliftComponent | null;
  factionFx: UnitFactionStatus | null;
  _acidSurgePreMaxHp?: number;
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
  targetScrapId: number | null;
  targetSmelterId: number | null;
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
  hostileTeams?: number;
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
  finish?: import('../destructionStyle.js').Finish;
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
  hostileTeams?: number;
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
  packNet?: (baseline?: number[][]) => import('../types.js').NetCrystalSnapshot;
  applyNet?: (data: import('../types.js').NetCrystalSnapshot | null | undefined) => boolean;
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
  spawnRelicAt?: (
    x: number,
    z: number,
    options?: { force?: boolean; revealAt?: number; expose?: boolean; cooldown?: number; source?: string }
  ) => SimRelicEntry | null;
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
  grantOvershield: (unit: Pick<UnitState, 'overshield' | 'overshieldTimer'>, amount: number, duration: number) => void;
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
export interface SimulationState {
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
  nextEntityId: number;
  map: SimMap;
  crystalSim: SimCrystalSim;
  pathfinder: SimPathfinder;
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
  _victoryAllBuildings: Int32Array;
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
  visionReveals: SimVisionReveal[];
  audioEvents: SimAudioEvent[];
  nextAudioSeq: number;
  _fxSeq: number;
  destructibleProps: SimProp[];
  _collapsingProps: SimProp[];
  _propById: Map<number, SimProp>;
  craters: SimCrater[];
  _craterHistory?: Array<{ wx: number; wz: number; radius: number; depth: number; time: number }>;
  structuralBreakups: StructuralBreakup[];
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
}
