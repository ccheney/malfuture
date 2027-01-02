/**
 * Shared TypeScript contracts for MALFUTURE / Malfuture game data, simulation,
 * networking, entity stats, map objects, and HUD callbacks.
 */

/** Map generator version (v1 was unversioned; bump A = 2 for Phase 0/1; bump B = 3 for Phase 2a/2b; bump C = 4 for Phase 3 themes & curated seeds; bump D = 5 for the Phase 5 hazard warning rows, #100; bump E = 6 for cover field hosts and placement, #112; bump F = 7 for viaduct crossings, slope ramps, MapTheme.ground 3D palette, and procedural symmetry, #224; 8 adds fault blocks, start ridges and maglev clearance; 9 adds connected suburban street lots; 10 opens plateau approaches to starter scrap, 11 preserves the original plateau walls outside the selected openings). */
export const MAPGEN_VERSION = 11;

// Short-lived visual event. Material alone cannot distinguish a hit from a kill.
export type DestructionKind = 'droid' | 'vehicle' | 'armor' | 'harvester' | 'aircraft' | 'building';

export type PlaceKind = 'base' | 'district' | 'scene' | 'resource' | 'junction' | 'portal';
export type StarshipMissionPhase =
  | 'liftoff'
  | 'stage_sep'
  | 'booster_return'
  | 'sat_deploy'
  | 'booster_catch'
  | 'ship_reentry'
  | 'ship_flip'
  | 'ship_catch'
  | 'restacking';
export type RocketFlameKind = 'none' | 'raptor_amber' | 'vacuum_cyan' | 'landing_gold' | 'reentry_plasma';

export interface RocketStagePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  throttle: number;
  flameKind: RocketFlameKind;
  caught: boolean;
  crashed: boolean;
  visible: boolean;
}
export type LinkClass = 'highway' | 'arterial' | 'track' | 'maglev' | 'power' | 'pipeline';
export type CrossingKind = 'ford' | 'bridge' | 'causeway' | 'viaduct' | 'tunnel' | 'ramp';

export type ZoneId =
  | 'energy_belt'
  | 'industrial_fringe'
  | 'scrap_wastes'
  | 'crystal_blight'
  | 'waterfront'
  | 'border'
  | 'market_fringe'
  | 'open_flats';

export type NaturalSetId = 'arid' | 'urban_scrub' | 'marsh' | 'volcanic' | 'coastal' | 'highland' | 'solarpunk_garden';
export type SignTone = 'corporate' | 'industrial' | 'frontier' | 'bio' | 'military' | 'blackout' | 'solarpunk';

export interface MapThemeSky {
  time?: number;
  lockNight?: boolean;
  weatherBias?: 'clear' | 'rain' | 'downpour' | 'snow' | 'blizzard' | 'windstorm' | 'neon_rain' | null;
  haze: string;
  ionStormBias?: number | string | null;
}

export interface MapTheme {
  id: string;
  brief: string;
  assetPack?: 'cyberpunk' | 'solarpunk';
  ground: [string, string, string?];
  zoneMix: Partial<Record<ZoneId, number>>;
  kits: string[];
  hero: string;
  districtStyles: number[];
  naturalSet: NaturalSetId;
  /**
   * #78: the fewest distinct prop types a preset on this theme places at its played seed: 95% of the
   * count measured when the floor was set. Procedural themes leave it out.
   */
  propTypeFloor?: number;
  sky: MapThemeSky;
  signTone: SignTone;
  ambience: string;
  music: string;
}

export interface MapFields {
  size: number;
  /** Quantized max neighbor height delta per tile (steps of 1/64). */
  slope: Float32Array;
  /** 4-neighbor BFS tile distance to BIOME.WATER / SEEP / FORD (0xffff if none). */
  distToWater: Uint16Array;
  /** 4-neighbor BFS tile distance to BIOME.CLIFF (0xffff if none). */
  distToCliff: Uint16Array;
  /** 4-neighbor BFS tile distance to BIOME.ASPHALT or road links in worldGraph. */
  distToRoad: Uint16Array;
  /** 4-neighbor BFS tile distance to urbanDistricts footprints (0xffff if none). */
  distToDistrict: Uint16Array;
  /** Per-spawn walkable path distance grid in integer tile units (0xffff if unreachable). */
  spawnPathDistances: Uint16Array[];
  /** Widened mask (1 = lane, 0 = off-lane) covering spawn-to-spawn and spawn-to-resource corridors. */
  lanes: Uint8Array;
  /** Optional theme-driven zone weight multipliers propagated from MapTheme.zoneMix. */
  zoneMix?: Partial<Record<ZoneId, number>>;
  /**
   * Kept-clear walk paths (#64, #19): the whole walk path from each new rule anchor and each salvage
   * relay to its nearest spawns, widened by one tile. Blocking props are refused on it.
   */
  anchorLanes?: Uint8Array;
}

export interface MapLandUseZones {
  size: number;
  /** Index into `zoneByIndex` per tile (255 = non-outskirts / non-walkable). */
  grid: Uint8Array;
  /** Ordered ZoneId lookup table for byte values stored in `grid`. */
  zoneByIndex: readonly ZoneId[];
}

export type SceneState = 'intact' | 'abandoned' | 'ruined' | 'overgrown' | 'crystal';
export type SceneAccess = 'highway' | 'arterial' | 'track' | 'none';
export type SceneBlocking = 'none' | 'offLane';
export type SceneTier = 'hero' | 'major' | 'minor';

export type KitRule =
  | { host: 'techLandmark'; type: string }
  | { host: 'garrison'; type: string }
  | { host: 'relay' }
  | { host: 'choke'; type: string }
  | { host: 'cache' | 'vault' | 'relic' | 'stealthPark' | 'waystation' | 'bridge' }
  | { host: 'hazardSource'; hazard: string };

export interface CoverField {
  id: string;
  siteId: string;
  kitId: string;
  tx: number;
  tz: number;
  x: number;
  z: number;
  /** Cover perimeter radius in world units. */
  radius: number;
  /** Damage multiplier applied to infantry inside this cover field (e.g. 0.78 => -22% damage). */
  damageMult: number;
}

export interface PlaceNameParts {
  tokenKey: string;
  prefixIdx?: number;
  nounIdx?: number;
  callsignIdx?: number;
  adjIdx?: number;
  sectorTagIdx?: number;
  disambigIdx?: number;
  disambigNum?: number;
  cardinal?: string;
  isSolarpunk?: boolean;
}

export interface SceneSite {
  id: string;
  kitId: string;
  name: string;
  nameParts?: PlaceNameParts;
  zone: ZoneId;
  state: SceneState;
  tier: SceneTier;
  blocking: SceneBlocking;
  access: SceneAccess;
  tx: number;
  tz: number;
  x: number;
  z: number;
  yaw: number;
  footprint: [number, number];
  /** The `'scene'` place of a site with a spur or a utility tap, else null. */
  placeId: number | null;
  /** The routed, paved `'arterial'` spur from the road network to `placeId`, else null. */
  spurLinkId: number | null;
  /** The road link a site stands on (portal, tunnel deck, toll, gantry, interchange, severed overpass), else null. */
  hostLinkId: number | null;
  /** Utility links that feed the site: its taps, or the line it stands beside. */
  utilityLinkIds: number[];
  propIds: number[];
  rule?: KitRule;
  anchorId?: string | number;
  hazardKind?: 'acid' | 'cryo' | 'heat' | 'emp' | 'stealth' | 'choke';
  coverRadius?: number;
  coverDamageMult?: number;
  sound?: string;
  padRadius?: number;
  wetApron?: boolean;
}

export interface Place {
  id: number;
  kind: PlaceKind;
  tx: number;
  tz: number;
  name: string;
  nameParts?: PlaceNameParts;
}

export interface Crossing {
  kind: CrossingKind;
  a: [number, number];
  b: [number, number];
  bridgeId?: string;
}

export interface Link {
  id: number;
  cls: LinkClass;
  from: number;
  to: number;
  path: Array<[number, number]>;
  crossings: Crossing[];
  state: 'intact' | 'severed';
}

export interface WorldGraph {
  places: Place[];
  links: Link[];
}

/**
 * A map id (preset id or 'procedural'). Plain alias of `string`: it documents intent but the
 * compiler accepts any string, so it does not catch a mistyped map id.
 */
export type MapId = string;

export type FactionId = 'ironbloom' | 'glassbone' | 'chitin' | 'aurelia' | 'rustborn';

export type FactionSelectionId = FactionId | 'random';

export type GameModeId =
  | 'skirmish'
  | 'siege_protocol'
  | 'monolith_siege'
  | 'nomadic_mcv'
  | 'superweapon_race'
  | 'tactical_gauntlet';

export interface MapMeta {
  id: string;
  name: string;
  shortName?: string;
  players: number;
  configurablePlayers?: number[];
  supportedPlayers?: number[];
  size?: number;
  theme: string;
  badge?: string;
  tag: string;
  tagline?: string;
  subtitle: string;
  desc: string;
  teamsHint?: string;
  suggestedAlliances?: string[];
  layout: string;
  seed?: number;
  specs?: Record<string, unknown>;
  terrainFeatures?: Record<string, unknown>;
  expansion?: boolean;
  wave2?: boolean;
  survival?: boolean;
  modeTags?: GameModeId[];
}
export type SuperweaponEconomyPace = 'fast' | 'overdrive';
export type SuperweaponCatalystCap = 1 | 2 | 'unlimited';

export interface SuperweaponRaceConfig {
  economyPace: SuperweaponEconomyPace;
  catalystCap: SuperweaponCatalystCap;
  catalystCooldownSec: number;
  wonderCountdownSec: number;
  globalTelemetry: boolean;
}

export type DoomsdayLauncherStatus = 'constructing' | 'ready' | 'charging' | 'offline';

export interface DoomsdayLauncherTelemetry {
  buildingId: number;
  team: number;
  status: DoomsdayLauncherStatus;
  cooldownRemaining: number;
  fullCooldown: number;
  chargeProgress: number;
  constructing: boolean;
  buildProgress: number;
  online: boolean;
  lowPower: boolean;
  poweredOff: boolean;
  empDisabled: boolean;
  revealed: boolean;
  x: number | null;
  z: number | null;
}

export interface DoomsdayWonderTelemetry {
  buildingId: number;
  team: number;
  stage: number;
  constructing: boolean;
  buildProgress: number;
  ascendanceActive: boolean;
  countdownRemaining: number;
  countdownDuration: number;
  revealed: boolean;
  x: number | null;
  z: number | null;
}

export interface DoomsdayTeamTelemetry {
  team: number;
  faction: FactionId | string;
  name: string;
  allianceTeam: number;
  defeated: boolean;
  cannonCount: number;
  totalCannonCount: number;
  constructingCannonCount: number;
  onlineCannonCount: number;
  readyCannonCount: number;
  offlineCannonCount: number;
  lowPower: boolean;
  nextReadySec: number | null;
  cannons: DoomsdayLauncherTelemetry[];
  wonderStage: number;
  wonders: DoomsdayWonderTelemetry[];
  wonderCountdownRemaining: number | null;
  wonderCountdownDuration: number | null;
}

export interface DoomsdayPendingStrike {
  id: number;
  team: number;
  launcherId: number;
  x: number;
  z: number;
  delayRemaining: number;
  totalDelay: number;
  launchedAtSec: number;
}

export interface DoomsdayTelemetryStrike {
  id: number;
  team: number;
  launcherId: number;
  delayRemaining: number;
  totalDelay: number;
  launchedAtSec: number;
  revealed: boolean;
  x: number | null;
  z: number | null;
}

export type DoomsdayAnnouncementKind = 'doomsday_built' | 'doomsday_ready' | 'doomsday_launch' | 'wonder_stage';

export interface DoomsdayAnnouncement {
  seq: number;
  kind: DoomsdayAnnouncementKind;
  team: number;
  teamId?: number;
  faction: string;
  buildingId: number | null;
  stage?: number;
  windupSec?: number;
  time: number;
  label: string;
  textKey?: string;
  textParams?: Record<string, string | number>;
  revealed: boolean;
  x: number | null;
  z: number | null;
}

export interface DoomsdayTelemetryState {
  active: boolean;
  config: SuperweaponRaceConfig;
  economyMult: number;
  techTimeMult: number;
  catalystCapLimit: number | null;
  strikeWindupSec: number;
  elapsedSec: number;
  globalTelemetry: boolean;
  teams: DoomsdayTeamTelemetry[];
  pendingStrikes: DoomsdayTelemetryStrike[];
  wonderVictory: {
    active: boolean;
    team: number;
    alliance: number;
    buildingId: number | null;
    timeLeft: number;
    duration: number;
  };
  announcements: DoomsdayAnnouncement[];
}
export type NomadicDepletionRate = 'fast' | 'extreme';
export type NomadicMaxYardCount = 1 | 2;

export interface NomadicConfig {
  depletionRate: NomadicDepletionRate;
  suddenDeathMcv: boolean;
  maxYardCount: NomadicMaxYardCount;
  buildingCap: number;
  packDurationSec: number;
  salvageRefundMult: number;
}

export interface NomadicTeamStats {
  yards: number;
  mcvs: number;
  buildings: number;
  nonWallBuildings: number;
  relocations: number;
  suddenDeathEliminated: boolean;
}

export interface NomadicOasisEntry {
  id: number;
  tx: number;
  tz: number;
  x: number;
  z: number;
  radiusTiles: number;
  spawnedAtSec: number;
  crystalTiles: number;
  scrapFieldId: number | null;
  exposed: boolean;
  pinged: boolean;
}

export interface NomadicDirectorState {
  nextOasisBloomIn: number;
  oasisBloomsTriggered: number;
  dropPodsTriggered: number;
  cataclysmsTriggered: number;
  lastBloomAtSec: number | null;
  lastDropPodAtSec: number | null;
  lastCataclysmAtSec: number | null;
  lastCataclysmType: string | null;
  creepingCataclysmEnabled: boolean;
}

export interface NomadicState {
  active: boolean;
  config: NomadicConfig;
  depletionRate: NomadicDepletionRate;
  suddenDeathMcv: boolean;
  maxYardCount: NomadicMaxYardCount;
  buildingCap: number;
  packDurationSec: number;
  salvageRefundMult: number;
  reserveScale: number;
  elapsedSec: number;
  totalRelocations: number;
  teamStats: Record<number, NomadicTeamStats>;
  activeOases: NomadicOasisEntry[];
  director: NomadicDirectorState;
}

export type GauntletLoadoutId = 'combined_arms' | 'stealth_specops' | 'heavy_breacher';
export type GauntletObjectivePriority = 'primary' | 'secondary';
export type GauntletObjectiveKind = 'destroy' | 'capture' | 'reach' | 'blackout';
export type GauntletMedal = 'gold' | 'silver' | 'bronze';

export interface GauntletObjective {
  id: string;
  objectiveId?: string;
  label: string;
  priority: GauntletObjectivePriority;
  kind: GauntletObjectiveKind;
  completed: boolean;
  failed?: boolean;
  current?: number;
  target?: number;
  progress?: number;
  desc?: string;
  sectorId?: string;
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  radius?: number;
  requireAll?: boolean;
  targetCount?: number;
  targetBuildingType?: string;
  targetBuildingTypes?: string[];
  targetBuildingIds?: number[];
  targetUnitIds?: number[];
  targetUnitTypes?: string[];
  targetLandmarkType?: string;
  targetLandmarkIds?: Array<number | string>;
  targetSalvageIds?: number[];
  targetTransformerIds?: Array<number | string>;
  completedAtSec?: number | null;
}

export interface GauntletCheckpoint {
  id: string;
  checkpointId?: string;
  label?: string;
  tx?: number;
  tz?: number;
  x: number;
  z: number;
  radius: number;
  reached: boolean;
  reachedAtSec: number | null;
  reachedByTeam?: number | null;
  sectorId?: string;
  reinforcementType?: string;
  reinforcementSquad?: string[];
  grantNanoKit?: boolean;
  skydropDelaySec?: number;
}

export type GauntletUnitRole = 'garrison' | 'patrol' | 'reserve' | 'boss';
export type GauntletAlarmState = 'calm' | 'alerting' | 'alarmed';

export interface GauntletSectorDef {
  id: string;
  label?: string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  radius?: number;
  leashRadius?: number;
  alarmDurationSec?: number;
  powerBuildingIds?: number[];
  defenseBuildingIds?: number[];
}

export interface GauntletPatrolRouteDef {
  id: string;
  sectorId: string;
  points: Array<{ tx?: number; tz?: number; x?: number; z?: number }>;
  leashRadius?: number;
}

export interface GauntletEnemyPlacementDef {
  id?: string;
  sectorId: string;
  kind: 'unit' | 'building' | 'sleeper' | 'garrison_unit';
  type: string;
  team?: number;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  yaw?: number;
  role?: GauntletUnitRole;
  stance?: 'hold' | 'guard' | 'aggressive' | string;
  leashRadius?: number;
  patrolRouteId?: string;
  patrolPoints?: Array<{ tx?: number; tz?: number; x?: number; z?: number }>;
  powerTag?: string;
  linkedPowerTag?: string;
  graceTimer?: number;
  garrisonId?: number | string;
}

export interface GauntletPowerLinkDef {
  id?: string;
  sectorId?: string;
  powerTag?: string;
  powerBuildingIds?: number[];
  defenseBuildingIds?: number[];
}

export interface GauntletCacheSpawnDef {
  kind: string;
  tx?: number;
  tz?: number;
  x?: number;
  z?: number;
  sectorId?: string;
}

export interface GauntletScript {
  operationId?: string;
  sectors?: GauntletSectorDef[];
  patrolRoutes?: GauntletPatrolRouteDef[];
  enemyPlacements?: GauntletEnemyPlacementDef[];
  powerLinks?: GauntletPowerLinkDef[];
  objectives?: Array<Partial<GauntletObjective>>;
  checkpoints?: Array<Partial<GauntletCheckpoint>>;
  caches?: GauntletCacheSpawnDef[];
  blownBridgeIds?: string[];
  medalThresholds?: Partial<GauntletMedalThresholds>;
}

export interface GauntletSectorSummary {
  id: string;
  sectorId?: string;
  label: string;
  anchorX: number;
  anchorZ: number;
  radius: number;
  leashRadius: number;
  alarmDurationSec: number;
  alarmState: GauntletAlarmState;
  alarmTimer: number;
  alarmTargetX: number | null;
  alarmTargetZ: number | null;
  reservesScrambled: boolean;
  blackedOut: boolean;
  lowPower: boolean;
  powerBuildingIds: number[];
  defenseBuildingIds: number[];
  activeUnitCount: number;
}

export interface GauntletMedalThresholds {
  goldMaxTimeSec: number;
  silverMaxTimeSec: number;
  goldMinPreservationPct: number;
  silverMinPreservationPct: number;
  goldMinSecondaryPct: number;
  silverMinSecondaryPct: number;
}

export interface GauntletConfig {
  loadout: GauntletLoadoutId;
  operationId: string;
  difficulty: 'standard' | 'hard' | 'brutal' | string;
  objectives: GauntletObjective[];
  checkpoints: GauntletCheckpoint[];
  medalThresholds: GauntletMedalThresholds;
  allowSapperCapture: boolean;
  allowSkydrop: boolean;
}

export interface GauntletLoadoutUnitEntry {
  type: string;
  count: number;
}

export interface GauntletLoadoutSpec {
  id: GauntletLoadoutId;
  name: string;
  shortName: string;
  desc: string;
  units: readonly GauntletLoadoutUnitEntry[];
  totalUnits: number;
}

export interface GauntletMedalBreakdown {
  medal: GauntletMedal;
  completionTimeSec: number;
  squadAlive: number;
  squadInitial: number;
  squadPreservationPct: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  secondaryPct: number;
  score: number;
}

export interface GauntletState {
  active: boolean;
  config: GauntletConfig;
  loadout: GauntletLoadoutId;
  elapsedSec: number;
  playerTeams: number[];
  hostileTeams: number[];
  initialSquadCount: number;
  aliveSquadCount: number;
  preservationPct: number;
  pendingSkydropCount: number;
  objectives: GauntletObjective[];
  checkpoints: GauntletCheckpoint[];
  primaryCompleted: number;
  primaryTotal: number;
  secondaryCompleted: number;
  secondaryTotal: number;
  allPrimaryComplete: boolean;
  medal: GauntletMedal | null;
  medalBreakdown: GauntletMedalBreakdown | null;
  outcome: 'ongoing' | 'victory' | 'defeat';
}
export type SiegeRole = 'attacker' | 'defender';
export type MonolithSiegeSplit = '1v1' | '1v2' | '2v1' | '2v2' | '1v3';

export interface CitadelBlueprintStructureHint {
  type: string;
  tx?: number;
  tz?: number;
  dx?: number;
  dz?: number;
}

export interface CitadelBlueprintHint {
  centerTx?: number;
  centerTz?: number;
  radius?: number;
  structures?: CitadelBlueprintStructureHint[];
}

export interface RoleSpawns {
  defender: Array<{ tx: number; tz: number; team?: number; height?: number }>;
  attacker: Array<{ tx: number; tz: number; team?: number; height?: number }>;
}
export type MonolithSiegeDurationSec = 900 | 1200 | 1500;
export type CitadelTier = 'standard' | 'fortified';
export type MonolithDefenderResources = 'standard' | 'boosted' | 'abundant';
export type CitadelBreachPhase = 'intact' | 'outer_bailey' | 'inner_keep' | 'collapsed';

export interface MonolithSiegeConfig {
  siegeDurationSec: MonolithSiegeDurationSec;
  citadelTier: CitadelTier;
  defenderResources: MonolithDefenderResources;
}

export interface CitadelIntegrityTelemetry {
  outerBaileyHp: number;
  outerBaileyMaxHp: number;
  outerBaileyPct: number;
  outerBaileyStanding: number;
  outerBaileyTotal: number;
  innerKeepHp: number;
  innerKeepMaxHp: number;
  innerKeepPct: number;
  innerKeepStanding: number;
  innerKeepTotal: number;
  totalHp: number;
  totalMaxHp: number;
  totalPct: number;
  phase: CitadelBreachPhase;
}

export interface MonolithSiegeState {
  active: boolean;
  siegeDurationSec: MonolithSiegeDurationSec;
  clockRemainingSec: number;
  elapsedSec: number;
  reliefArrived: boolean;
  citadelTier: CitadelTier;
  defenderResources: MonolithDefenderResources;
  defenderTeams: number[];
  attackerTeams: number[];
  citadelCenter: { tx: number; tz: number; x: number; z: number } | null;
  outerBaileyBuildingIds: number[];
  innerKeepBuildingIds: number[];
  garrisonIds: Array<number | string>;
  integrity: CitadelIntegrityTelemetry;
  firstOuterBreachAtSec: number | null;
  firstInnerBreachAtSec: number | null;
}

export type SiegeVariant = 'endless' | 'holdout_15' | 'holdout_20';
export type SiegeDifficulty = 'standard' | 'hard' | 'brutal' | 'nightmare';
export type SiegeDefeatRule = 'essential' | 'all_buildings';

export interface SiegeConfig {
  variant: SiegeVariant;
  difficulty: SiegeDifficulty;
  defeatRule: SiegeDefeatRule;
  graceSec?: number;
}

export interface SiegePortalDef {
  id: string;
  name: string;
  tx: number;
  tz: number;
  x?: number;
  z?: number;
  sector?: string;
  laneTag?: string;
}

export type WavePhase = 'grace' | 'lull' | 'telegraph' | 'spawning' | 'active';
export type WaveThreatClass =
  | 'probe'
  | 'swarm'
  | 'armor'
  | 'air_emp'
  | 'siege'
  | 'boss'
  | 'overdrive'
  | 'combined_arms';

export interface WaveCompositionPreviewItem {
  unitType: string;
  count: number;
  veterancy?: number;
}

export interface WavePlayerScoreEntry {
  team: number;
  kills: number;
  bossesKilled: number;
  damageDealt: number;
  wreckageReclaimed: number;
  score: number;
}

export interface WaveScoreLedger {
  totalScore: number;
  wavesCleared: number;
  kills: number;
  bossesDestroyed: number;
  earlyClearBonus: number;
  wreckageReclaimed: number;
  survivalTimeSec: number;
  perTeam: Record<number, WavePlayerScoreEntry>;
}

export type SiegeEventType =
  | 'meteor_shower'
  | 'gravity_vortex'
  | 'ion_storm'
  | 'acid_surge'
  | 'orbital_crash'
  | 'orbital_supply_drop'
  | 'guarded_vault';

export interface WaveEventRecord {
  wave: number;
  type: SiegeEventType;
  phase: WavePhase;
  x: number;
  z: number;
  time: number;
}

export interface WaveSurvivalSnapshot {
  wave: number;
  targetWaves: number | null;
  phase: WavePhase;
  phaseTimeLeft: number;
  phaseDuration: number;
  timeToNextWave: number;
  remainingHostiles: number;
  totalWaveHostiles: number;
  threatClass: WaveThreatClass;
  waveFaction: FactionId;
  isBossWave: boolean;
  activePortals: SiegePortalDef[];
  compositionPreview: WaveCompositionPreviewItem[] | null;
  activeEvent: string | null;
  nextEventWave?: number;
  lastEvent?: WaveEventRecord | null;
  score: number;
  ledger: WaveScoreLedger;
}

export interface FactionDef {
  id: FactionId | string;
  name: string;
  shortName: string;
  tagline: string;
  costMult: number;
  unitCostMult?: number;
  buildSpeedMult: number;
  hpMult: number;
  buildingHpMult?: number;
  buildingShieldMult?: number;
  powerOutputMult?: number;
  speedMult: number;
  damageMult: number;
  harvestMult: number;
  harvestRateMult: number;
  salvageMult?: number;
  wreckRecoveryMult?: number;
  vitrixImmune: boolean;
  vitrixRegen: number;
  hoverFocus?: boolean;
  convoyFocus?: boolean;
  color: string;
  secondaryColor: string;
  accentColor?: string;
  glowColor?: string;
}

export interface WeaponDef {
  damage: number;
  range: number;
  minRange?: number;
  cooldown: number;
  projectile: string;
  speed: number;
  splash: number;
  canHitAir: boolean;
  /** Restricts both target acquisition and the impact area to flying units. */
  airOnly?: boolean;
  salvoCount?: number;
  bonusVsVehicle?: number;
  bonusVsDroid?: number;
  bonusVsBuilding?: number;
  bonusVsAir?: number;
  bonusVsSiege?: number;
  bonusVsGarrison?: number;
  empDuration?: number;
  empShieldMult?: number;
  interceptsSwarms?: boolean;
  ambushBonusMult?: number;
  piercingLine?: boolean;
  prismSplitCount?: number;
  corrosiveStacks?: number;
  burnDps?: number;
  burnDuration?: number;
  burnsVitrix?: boolean;
  fireOnMove?: boolean;
}

export type BuildingDefOverride = Partial<Omit<BuildingDef, 'weapon' | 'factionOverrides'>> & {
  weapon?: Partial<WeaponDef> | null;
};

export type UnitDefOverride = Partial<Omit<UnitDef, 'weapon' | 'factionOverrides'>> & {
  weapon?: Partial<WeaponDef> | null;
};

export interface BuildingDef {
  id: string;
  name: string;
  short: string;
  tier: number;
  category?: string;
  uiCategory: string;
  w: number;
  h: number;
  cost: number;
  alloyCost: number;
  buildTime: number;
  hp: number;
  power: number;
  sight: number;
  influenceRadius: number;
  storage: number;
  alloyStorage?: number;
  prereq: string[];
  buildable: boolean;
  desc: string;
  allowedFactions?: readonly FactionId[];
  factionOverrides?: Partial<Record<FactionId, BuildingDefOverride>>;
  nonEssentialForVictory?: boolean;
  spawnsHarvester?: boolean;
  spawnsSalvager?: boolean;
  volatileOnDeath?: boolean;
  alloyRate?: number;
  creditsPerSec?: number;
  trains?: 'droid' | 'vehicle' | string;
  isWall?: boolean;
  isGate?: boolean;
  continuousPlace?: boolean;
  requiresPower?: boolean;
  requiresGeovent?: boolean;
  weapon?: WeaponDef | null;
  droneMax?: number;
  droneSortieSize?: number;
  droneLossMin?: number;
  droneLossMax?: number;
  droneRegenRate?: number;
  droneHp?: number;
  droneSpeed?: number;
  droneHoverHeight?: number;
  healRadius?: number;
  healRate?: number;
  stealth?: boolean;
  isSleeper?: boolean;
  ambushRadius?: number;
  isRelayPylon?: boolean;
  powerLinkRadius?: number;
  isAegisDome?: boolean;
  shieldRadius?: number;
  shieldHp?: number;
  shieldRegen?: number;
  isWonder?: boolean;
  wonderStages?: number;
  stageCost?: number;
  stageAlloyCost?: number;
}

export interface UnitDef {
  id: string;
  name: string;
  short: string;
  tier: number;
  category: 'droid' | 'vehicle' | string;
  uiCategory: string;
  prereq: string[];
  cost: number;
  alloyCost: number;
  popCost: number;
  buildTime: number;
  hp: number;
  speed: number;
  turnRate: number;
  radius: number;
  _simIdx?: number;
  sight: number;
  radResist: number;
  weapon: WeaponDef | null;
  desc: string;
  allowedFactions?: readonly FactionId[];
  factionOverrides?: Partial<Record<FactionId, UnitDefOverride>>;
  isEngineer?: boolean;
  cargoCapacity?: number;
  harvestRate?: number;
  unloadTime?: number;
  selfRepair?: number;
  isSalvager?: boolean;
  trainedAt?: string;
  isMcv?: boolean;
  flying?: boolean;
  hoverHeight?: number;
  maglev?: boolean;
  hoverOffset?: number;
  movementClass?: string;
  canCrossWater?: boolean;
  droneMax?: number;
  droneSortieSize?: number;
  droneLossMin?: number;
  droneLossMax?: number;
  droneRegenRate?: number;
  isTowRig?: boolean;
  towRange?: number;
  salvageBonus?: number;
  repairRate?: number;
  isLeviathan?: boolean;
  commandAuraRadius?: number;
}

export interface ResearchDef {
  id: string;
  name: string;
  short: string;
  uiCategory: string;
  cost: number;
  alloyCost: number;
  buildTime: number;
  prereq: string[];
  desc: string;
  allowedFactions?: readonly FactionId[];
  factionOverrides?: Partial<Record<FactionId, Partial<Omit<ResearchDef, 'factionOverrides'>>>>;
}

export interface PowerDef {
  id: string;
  name: string;
  short: string;
  prereq: string[];
  cooldown: number;
  reducedCooldown?: number;
  radiusTiles?: number;
  duration?: number;
  damage?: number;
  empDuration?: number;
  desc: string;
}

export interface YardTierSpec {
  tier: number;
  name: string;
  popCap: number;
  cost: number;
  alloyCost: number;
  time: number;
  hpBonus: number;
  powerBonus: number;
  desc: string;
}

export interface FacilityTierSpec {
  tier: number;
  name: string;
  cost: number;
  alloyCost: number;
  time: number;
  powerDelta: number;
  hpBonus: number;
  processRate: number;
  rawCap: number;
  unloadTime: number;
  prereq: string[];
}

export type FacilityType = 'refinery' | 'extractor';

export interface FacilitySlotInfo {
  buildingId: number;
  type: FacilityType;
  tier: number;
  rank: number;
  slotWeight: number;
  baseRate: number;
  effectiveRate: number;
  rawCap: number;
  unloadTime: number;
  online: boolean;
}

export interface TeamFacilityCaps {
  type: FacilityType;
  processCap: number;
  rawCap: number;
  purityMult: number;
  slots: FacilitySlotInfo[];
}

export interface VeterancyRankSpec {
  rank: number;
  name: string;
  label?: string;
  kills: number;
  xpMult: number;
  hpMult: number;
  dmgMult: number;
  regen: number;
}

export type PlacementFailureReason =
  | 'OUT_OF_INFLUENCE'
  | 'BLOCKED_BY_PROP'
  | 'BLOCKED_EXIT_ZONE'
  | 'BLOCKED_TERRAIN'
  | 'BLOCKED_ENTITY'
  | 'BUILDING_CAP'
  | 'YARD_CAP'
  | 'ZERO_BASE_MODE';

/**
 * Why a command would be (or was) refused, from read-only checks on the sender's own team (#167).
 * Only the team's own funds, prerequisites, queues and population appear here, never anything about
 * other teams, so a reason never reveals more than the HUD shows.
 */
export type CommandFailureCode =
  | 'UNKNOWN_TYPE'
  | 'TEAM_DEFEATED'
  | 'MISSING_PREREQ'
  | 'QUEUE_FULL'
  | 'BUILD_PENDING'
  | 'POP_CAP'
  | 'INSUFFICIENT_CREDITS'
  | 'INSUFFICIENT_ALLOY'
  | 'ALREADY_RESEARCHED'
  | 'ALREADY_QUEUED'
  | 'INVALID_AMOUNT'
  | 'CREDIT_STORAGE_FULL'
  | 'ALLOY_STORAGE_FULL'
  | 'NOT_YOUR_UNIT'
  | 'INVALID_COORDS'
  | 'BUILDING_NOT_FOUND'
  | 'NO_TARGET'
  | 'NOT_IN_MATCH'
  | 'NO_SEAT'
  | 'UNSUPPORTED_COMMAND'
  | 'ALREADY_MAX_TIER'
  | 'REJECTED'
  | PlacementFailureReason;

export interface CommandFailure {
  code: CommandFailureCode;
  /** Funds or population the team has, for INSUFFICIENT_* and POP_CAP. */
  have?: number;
  /** Funds or population the order needs. */
  need?: number;
  /** Missing prerequisite ids, for MISSING_PREREQ. */
  missing?: string[];
}

export interface ProductionQueueItem {
  /** Reserved socket, or zero for a sealed command reactor. */
  commandCoreId?: number;
  id?: string;
  type: string;
  progress: number;
  buildTime: number;
}

export interface TeamState {
  id: number;
  name: string;
  faction: FactionId | string;
  allianceTeam: number;
  colorIndex: number;
  difficulty: string;
  isHuman: boolean;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  isHostileTeam?: boolean;
  defeated: boolean;
  surrendered?: boolean;
  credits: number;
  alloy: number;
  alloyIncome: number;
  alloyDrain: number;
  /** Current nominal maintenance cost in VTX per minute. */
  upkeepPerMinute: number;
  /** Unpaid maintenance expressed as equivalent seconds of upkeep. */
  upkeepShortfallSec: number;
  vtxRelayIncome: number;
  baseStorage: number;
  storageCap: number;
  baseAlloyStorage: number;
  alloyStorageCap: number;
  rawVtx: number;
  rawVtxCap: number;
  vtxProcessCap: number;
  vtxProcessRate: number;
  vtxPurityMult: number;
  rawScrap: number;
  rawScrapCap: number;
  scrapProcessCap: number;
  scrapProcessRate: number;
  scrapPurityMult: number;
  _rawVtxAlertCooldown?: number;
  _rawScrapAlertCooldown?: number;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  powerFactor: number;
  readyBuilding: string | null;
  research: Set<string>;
  powerCooldowns: {
    recon_sweep: number;
    emp_shockwave: number;
    catalyst_strike: number;
    [key: string]: number;
  };
  queues: {
    building: ProductionQueueItem[];
    droid: ProductionQueueItem[];
    vehicle: ProductionQueueItem[];
    research: ProductionQueueItem[];
  };
}

/** Infantry carried off the battlefield. Orders, location and live combat references stay behind. */
export interface AirPassenger {
  id: number;
  type: string;
  team: number;
  hp: number;
  maxHp: number;
  kills: number;
  vetRank: number;
  vetXp: number;
  popCost: number;
  stance: string;
  cooldown: number;
  walkPhase: number;
  status?: Record<string, number | boolean>;
}

/** Where a Guard unit stood, or left its attack-move route, when it began to chase. */
export interface GuardPost {
  x: number;
  z: number;
  /** Why it is on its way back: it lost its target, or ran to the end of its leash. */
  back?: 'lost' | 'leashed';
}

export interface UnitState {
  dead?: boolean;
  _ionRangeApplied?: boolean;
  inStealthPark?: boolean;
  inCryoLeak?: boolean;
  isNeutralGuard?: boolean;
  isStealth?: boolean;
  anchorTarget?: boolean;
  canBoardTransport?: boolean;
  concealed?: boolean;
  morphing?: boolean;
  relicExposed?: boolean;
  stealthBlocked?: boolean;
  takingAcidSurge?: boolean;
  _ionSpeedApplied?: boolean;
  hover?: boolean;
  ionGrounded?: boolean;
  isLeviathan?: boolean;
  isMcv?: boolean;
  selected?: boolean;
  wx?: number;
  wz?: number;
  hitFlash?: number;
  selfRepairCooldown?: number;
  droneSortieSize?: number;
  _preStormRange?: number;
  _lastHitDirX?: number;
  _lastHitDirZ?: number;
  _lastHitTick?: number;
  _baseSpeedBeforeRelic?: number;
  _bioHealTimer?: number;
  _preStormHoverHeight?: number;
  _preStormSpeed?: number;
  pounceCooldown?: number;
  relicSpeedMult?: number;
  shieldHitFlash?: number;
  prevX?: number;
  prevZ?: number;
  windRoll?: number;
  yardTier?: number;
  hoverJitter?: number;
  armorFractureTimer?: number;
  armorFractureReduction?: number;
  freezeTimer?: number;
  faction?: string;
  _lastHitType?: string;
  garrisonedIn?: number | string | null;
  attackTargetId?: number | string | null;
  engineerTargetId?: number | null;
  path?: Array<{ x: number; z: number }>;
  id: number;
  kind: 'unit';
  type: string;
  category: string;
  team: number;
  flying: boolean;
  hoverHeight: number;
  movementClass: string;
  maglev: boolean;
  hoverOffset: number;
  isEngineer: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  turretYaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  turnRate: number;
  radius: number;
  _simIdx?: number;
  sight: number;
  radResist: number;
  weapon: WeaponDef | null;
  empTimer: number;
  kills: number;
  vetRank: number;
  vetXp?: number;
  state: string;
  stance: string;
  cargo: number;
  cargoCapacity: number;
  boardTargetId?: number;
  passengers?: AirPassenger[];
  passengerCount?: number;
  liftOrigin?: { x: number; z: number };
  dropTarget?: { x: number; z: number };
  liftCooldown?: number;
  harvestRate: number;
  popCost?: number;
  isSalvager?: boolean;
  hasRelicId?: number | null;
  logisticsSlots?: number[];
  logisticsCooldown?: number;
  logisticsRebuild?: number;
  logisticsDry?: number;
  recentHullDamage?: number[];
  supportOrder?: { escortIds: number[]; x: number; z: number };
  stealthed?: boolean;
  pathBlocked?: boolean;
  pathBlockedReason?: string;
  moveGoal?: { x: number; z: number } | null;
  stuckTimer?: number;
  _engagedTargetId?: number | string | null;
  _lastArrivedTick?: number;
  droneMax: number;
  droneReserve: number;
  selfRepairActive: boolean;
  selfRepair?: number;
  selfRepairDrones?: number;
  selfRepairDronesMax?: number;
  inSteamCloud?: boolean;
  overshield?: number;
  overshieldTimer?: number;
  towingTargetId?: number | null;
  towingTargetKind?: string | null;
  cargoStarfire?: number;
  firingRevealTimer?: number;
  cryoChillTimer?: number;
  exposedTimer?: number;
  guardAnchor?: GuardPost | null;
  harvestAnchor?: { tx: number; tz: number } | null;
  attackPropId?: number | null;
  canCrossWater?: boolean;
  shieldHp?: number;
  maxShieldHp?: number;
  shieldRegenDelay?: number;
  scrapTier?: number;
  takingRad?: boolean;
  corrosionStacks?: number;
  corrosionTimer?: number;
  anchored?: boolean;
  anchorProgress?: number;
  cloakTimer?: number;
  leapCooldown?: number;
  harpoonCooldown?: number;
  harpoonedTimer?: number;
  harpoonedById?: number | null;
  bountyTimer?: number;
  thermalMarkTimer?: number;
  preyMarkTimer?: number;
  burnTimer?: number;
  burnDps?: number;
  morphTargetType?: string | null;
  morphProgress?: number;
  packedBuildingType?: string | null;
  mirageDecoyCooldown?: number;
  isDecoy?: boolean;
  decoyTimer?: number;
  decoyOwnerId?: number | null;
  isBroodling?: boolean;
  broodlingTimer?: number;
}

export interface BuildingState {
  dead?: boolean;
  _ionRangeApplied?: boolean;
  powerDisabled?: boolean;
  sleeperBattery?: number;
  shieldHitFlash?: number;
  unloading?: boolean;
  wx?: number;
  wz?: number;
  hitFlash?: number;
  selfRepairCooldown?: number;
  droneSortieSize?: number;
  _preStormRange?: number;
  _lastHitDirX?: number;
  _lastHitDirZ?: number;
  _lastHitTick?: number;
  yaw?: number;
  recoil?: number;
  _cultivateAccum?: number;
  shieldRegenDelay?: number;
  preyMarkTimer?: number;
  cooldown?: number;
  faction?: string;
  _lastHitType?: string;
  flying?: false;
  id: number;
  kind: 'building';
  type: string;
  team: number;
  allianceTeam: number;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  sight: number;
  weapon: WeaponDef | null;
  requiresPower: boolean;
  poweredOff: boolean;
  lowPower?: boolean;
  turretYaw: number;
  empTimer: number;
  kills: number;
  constructing: boolean;
  buildDuration: number;
  buildAnim: number;
  buildProgress: number;
  wallTier: number;
  wallMask: number;
  gateOpen: number;
  yardTier: number;
  upgradingTier: number;
  upgradeProgress: number;
  droneMax: number;
  droneReserve: number;
  repairing: boolean;
  selfRepairActive: boolean;
  processingActive?: boolean;
  packing?: boolean;
  packProgress?: number;
  shieldHp?: number;
  maxShieldHp?: number;
  lockedDown?: boolean;
  lockdownTimer?: number;
  lockdownArmorMult?: number;
  sabotaged?: boolean;
  sabotageTimer?: number;
  wonderStage?: number;
  socketedCores?: number;
  rocketStage?: string;
  rocketProgress?: number;
  rocketTimer?: number;
  rocketDuration?: number;
  flightCount?: number;
  catchCarriageY?: number;
  catchArmClose?: number;
  missionPhase?: StarshipMissionPhase | '';
  sleeperState?: string;
  stealthed?: boolean;
  ambushShotsRemaining?: number;
  rallyPoint: { x: number; z: number } | null;
  queueLength?: number;
  trainProgress?: number;
  furnaceStacks?: number;
  harmonicTier?: number;
  siphonPower?: number;
  freezeTimer?: number;
  armorFractureTimer?: number;
}

export interface RelicTeamBonuses {
  tier: number;
  coreCount: number;
  faction?: FactionId | string;
  industrialOverdrive?: boolean;
  apexProtocol?: boolean;
  singularitySupercharge?: boolean;
  yieldMult?: number;
  buildSpeedMult?: number;
  armorMult?: number;
  vitrixRegenMult?: number;
  siegeSplashBonus?: number;
  shieldRechargeMult?: number;
  salvageYieldMult?: number;
  bonusScrapCrates?: boolean;
  dropBunkerUnlocked?: boolean;
  dropBunkerReady?: boolean;
  dropBunkerCooldown?: number;
  dropBunkerCooldownSec?: number;
  defenseDamageMult?: number;
  defenseFireRateMult?: number;
  activeEffects?: string[];
  [key: string]: unknown;
}

export interface StrategyDirectiveQueries {
  getDirectiveBonuses?: (team: number) => StrategyDirectiveBonuses | null;
  getUnlockedDirectives?: (team: number) => string[];
  isDirectiveUnlocked?: (team: number, edictId: string) => boolean;
  getDoctrineBonuses?: (team: number) => StrategyDoctrineBonuses | null;
}

export interface StrategyDirectiveBonuses {
  id?: string;
  activeId?: string | null;
  activeTimer?: number;
  cooldownTimer?: number;
  label?: string;
  name?: string | null;
  rofMult?: number;
  speedMult?: number;
  buildSpeedMult?: number;
  prodSpeedMult?: number;
  powerEffMult?: number;
  detectRadiusMult?: number;
  researchCostMult?: number;
  siegeDmgMult?: number;
  volatileWrecks?: boolean;
  [key: string]: unknown;
}

export interface StrategyDoctrineBonuses {
  id?: string;
  doctrineId?: string | null;
  label?: string;
  name?: string | null;
  damageMult?: number;
  rangeMult?: number;
  speedMult?: number;
  armorMult?: number;
  hpMult?: number;
  buildSpeedMult?: number;
  powerMult?: number;
  salvageMult?: number;
  shieldMult?: number;
  regenMult?: number;
  costMult?: number;
  unitCostOnly?: boolean;
  dropBunkerBaseline?: boolean;
  wallWeldAura?: boolean;
  rammingPlow?: boolean;
  tankSlagPools?: boolean;
  mobilePrismConduit?: boolean;
  domeReflectPct?: number;
  fastCloak?: boolean;
  mirageDecoy?: boolean;
  voltaicImmune?: boolean;
  twinMantis?: boolean;
  deathSporelingsAll?: boolean;
  shieldCap50Pct?: boolean;
  combatShieldRegen?: boolean;
  orbitalDropPods?: boolean;
  eliteAntiHeavy?: boolean;
  fastPackConvoy?: boolean;
  spawnScrapTier1?: boolean;
  nitroCharge?: boolean;
  permanentVolatileWrecks?: boolean;
  doubleRaidBounty?: boolean;
  [key: string]: unknown;
}

export interface StrategyAdjacencyBonuses {
  tags?: string[];
  powerBonus?: number;
  prodSpeedMult?: number;
  bastionFireRateMult?: number;
  bastionArmorMult?: number;
  wallBastionBonus?: boolean;
  furnaceStacks?: number;
  [key: string]: unknown;
}

export interface LeviathanAuraBonuses {
  active?: boolean;
  sourceId?: number | null;
  damageMult?: number;
  armorMult?: number;
  [key: string]: unknown;
}

export interface BlueprintBuff {
  damageMult?: number;
  [key: string]: unknown;
}

export type NetCommandName =
  | 'move'
  | 'attackTarget'
  | 'attackProp'
  | 'stop'
  | 'harvest'
  | 'placeBuilding'
  | 'queueBuilding'
  | 'cancelBuild'
  | 'cancelConstruction'
  | 'trainUnit'
  | 'cancelTrain'
  | 'research'
  | 'usePower'
  | 'setRally'
  | 'sellBuilding'
  | 'repairBuilding'
  | 'setBasePatrol'
  | 'setStance'
  | 'packYard'
  | 'deployMcv'
  | 'decommissionLeviathan'
  | 'upgradeYard'
  | 'cancelYardUpgrade'
  | 'upgradeSilo'
  | 'cancelSiloUpgrade'
  | 'upgradeFacility'
  | 'cancelFacilityUpgrade'
  | 'launchpadAction'
  | 'salvage'
  | 'surrender'
  | 'pickupRelic'
  | 'dropRelic'
  | 'legend'
  | 'sacrificeCore'
  | 'loadDropship'
  | 'unloadDropship'
  | 'garrison'
  | 'ungarrison'
  | 'hackBridge'
  | 'captureLandmark'
  | 'triggerDropPod'
  | 'triggerDropBunker'
  | 'triggerDisaster'
  | 'springSleeper'
  | 'setDirective'
  | 'chooseDoctrine'
  | 'tradeMarket'
  | 'triggerLockdown'
  | 'setDiplomacy'
  | 'postBounty'
  | 'advanceWonder'
  | 'towTarget'
  | 'sabotageFactory'
  | 'continueSiegeEndless'
  | 'toggleAnchor'
  | 'morphUnit'
  | 'packFacility'
  | 'deployTrailer'
  | 'harpoonTarget'
  /** Host-only: a disconnected player's team is handed to the AI. Never accepted from guests. */
  | 'aiTakeover'
  /** Host-only: a reconnected player reclaims their team from the AI. Never accepted from guests. */
  | 'humanReclaim';

export interface NetCommand<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  t: 'cmd';
  cmd: NetCommandName;
  payload: TPayload;
  seq?: number;
}

export interface EntityLossRecord {
  kind: 'unit' | 'building';
  id: number;
  type: string;
  team: number;
  x: number;
  z: number;
  killerTeam: number | null;
  tick: number;
}

export interface NetTeamSnapshot {
  id: number;
  name?: string;
  faction: FactionId | string;
  colorIndex: number;
  allianceTeam: number;
  isHuman: boolean;
  isWaveDirector?: boolean;
  siegeRole?: SiegeRole;
  isHostileTeam?: boolean;
  defeated: boolean;
  surrendered: boolean;
  credits: number;
  alloy: number;
  alloyIncome: number;
  alloyDrain: number;
  upkeepPerMinute?: number;
  upkeepShortfallSec?: number;
  vtxRelayIncome: number;
  storageCap: number;
  alloyStorageCap: number;
  rawVtx?: number;
  rawVtxCap?: number;
  vtxProcessCap?: number;
  vtxProcessRate?: number;
  vtxPurityMult?: number;
  rawScrap?: number;
  rawScrapCap?: number;
  scrapProcessCap?: number;
  scrapProcessRate?: number;
  scrapPurityMult?: number;
  powerProduced: number;
  powerConsumed: number;
  lowPower: boolean;
  readyBuilding: string | null;
  research: string[];
  queues: {
    building: ProductionQueueItem[];
    droid: ProductionQueueItem[];
    vehicle: ProductionQueueItem[];
    research: ProductionQueueItem[];
  };
  powerCooldowns: {
    recon_sweep: number;
    emp_shockwave: number;
    catalyst_strike: number;
  };
  stats: Record<string, unknown>;
}

export interface NetCrystalSnapshot {
  version: number;
  tiles: number[][];
  seepReserves: number[];
}

export type FindPathWorldFn = (
  sx: number,
  sz: number,
  tx: number,
  tz: number,
  opts?: {
    teamAlliance?: number;
    teamId?: number;
    movementClass?: string;
    allowPartial?: boolean;
    clearance?: 1 | 2 | 3;
    work?: import('./pathfinding.js').PathWork;
    shared?: boolean;
    landmarks?: number[];
  }
) => Array<{ x: number; z: number }>;

export interface PartialModeConfigFields {
  gameMode?: GameModeId;
  siegeConfig?: Partial<SiegeConfig> | null;
  monolithSiegeConfig?: Partial<MonolithSiegeConfig> | null;
  superweaponConfig?: Partial<SuperweaponRaceConfig> | null;
  nomadicConfig?: Partial<NomadicConfig> | null;
  gauntletConfig?: Partial<GauntletConfig> | null;
}

export interface MatchModeAndSystemFields {
  gameMode?: GameModeId;
  siegeConfig?: SiegeConfig | null;
  monolithSiegeConfig?: MonolithSiegeConfig | null;
  monolithSiege?: Record<string, unknown> | null;
  nomadicConfig?: NomadicConfig | null;
  nomadic?: Record<string, unknown> | null;
  superweaponConfig?: SuperweaponRaceConfig | null;
  doomsday?: Record<string, unknown> | null;
  gauntletConfig?: GauntletConfig | null;
  tacticalGauntlet?: Record<string, unknown> | null;
  victoryReason?: string | null;
  legends?: Record<string, unknown> | null;
  relics?: Record<string, unknown> | null;
  caches?: Record<string, unknown> | null;
  worldMechanics?: Record<string, unknown> | null;
  disasters?: Record<string, unknown> | null;
  sleepers?: Record<string, unknown> | null;
  hazards?: Record<string, unknown> | null;
  strategy?: Record<string, unknown> | null;
  waveSurvival?: Record<string, unknown> | null;
}

export interface SimRelicEntry {
  id: number;
  x: number;
  y?: number;
  z: number;
  exposed?: boolean;
  socketBuildingId?: number | null;
  carrierId?: number | null;
  [key: string]: unknown;
}

// Retain only the pose and landing schedule after an entity leaves the live list.
export interface StructuralBreakup {
  /** Immutable ballistic endpoint. The host alone advances nextImpact. */
  crash?: Readonly<{
    x: number;
    y: number;
    z: number;
    at: number;
    nitro: boolean;
    volatile: boolean;
  }>;
  concealed?: boolean;
  world?: boolean;
  deckLength?: number;
  finish: import('./destructionStyle.js').Finish;
  unit?: boolean;
  vetRank?: number;
  flying?: boolean;
  id: number;
  prop: boolean;
  type: string;
  team: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  span: number;
  buildProgress: number;
  yardTier?: number;
  wallTier?: number;
  wallMask?: number;
  gateOpen?: number;
  wonderStage?: number;
  turretYaw?: number;
  animPhase?: number;
  poweredOff?: boolean;
  startedAt: number;
  attackerTeam?: number;
  impacts: number;
  nextImpact: number;
}

export interface SimVisionReveal {
  /** Team receiving the temporary vision reveal. */
  team: number;
  x: number;
  z: number;
  /** Reveal radius in tiles. */
  radiusTiles: number;
  /** Remaining duration in seconds. */
  timer: number;
  kind?: 'fire' | 'death';
}

export type PropStateRow = [id: number, hp: number, collapseProgress: number, blocked: 0 | 1];
export interface NetSnapshot extends MatchModeAndSystemFields {
  mapgenVersion?: number;
  netSeq?: number;
  /** Only present in the full simulation view. Hidden casualties must stay hidden. */
  nextDebrisId?: number;
  serverTime?: number;
  eventSeq?: number;
  lastEventSeq?: number;
  audioEventSeq?: number;
  tick: number;
  time: number;
  startingCredits?: number;
  winner: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  gameOver: boolean;
  teams: NetTeamSnapshot[];
  units: unknown[][];
  buildings: unknown[][];
  activeSwarms?: unknown[][];
  repairDrones?: unknown[][];
  unitRepairDrones?: unknown[][];
  salvageNodes?: unknown[][];
  scrapFields?: unknown[][];
  crystals?: NetCrystalSnapshot | null;
  orbitalSats?: Array<Record<string, unknown>>;
  orbitalSat?: Record<string, unknown> | null;
  structuralBreakups?: StructuralBreakup[];
  reconZones?: Array<Record<string, unknown>>;
  visionReveals?: SimVisionReveal[];
  dayNight?: { enabled: boolean; timeOfDay: number; cycleDurationSec?: number; forceNight?: boolean } | null;
  weather?: Record<string, unknown> | null;
  mutators?: (Partial<MatchMutators> & Record<string, unknown>) | null;
  events?: Array<Record<string, unknown>>;
  /** `events` holds everything since this event that the guest still needs. Without that event it must ask again. */
  eventsAfter?: number;
  /** Present when the host no longer keeps every event since `eventsAfter`. */
  world?: NetWorldState;
  propStates?: PropStateRow[];
}

/** What events have done to the map and the match records, for a guest that missed too many of them. */
export interface NetWorldState {
  /** Newest event of this kind the host no longer keeps: guests past it do not need this state. */
  after: number;
  /** Terrain corners that differ from the generated map: [first index, centimetres below the highest rim...]. */
  corners: number[][];
  /** Scorched tiles: [first index, hundredths...]. */
  scorch: number[][];
  /** Destroyed props: gaps between their indices. */
  props: number[];
  craters: number[][];
  rubble: number[][];
  wreckage: number[][];
  losses: unknown[][];
}

export interface MatchMutators {
  relics: boolean;
  relicVictory: boolean;
  caches: 'off' | 'standard' | 'chaos' | string | boolean;
  disasters: 'off' | 'rare' | 'standard' | 'chaos' | string | boolean;
  bridges: boolean;
  sacredVictory: boolean;
  wonders?: boolean;
  sceneRules: boolean;
  /** Stance changes and bounties between human players (3+ teams, 2+ humans). Never involves AI teams. */
  diplomacy: boolean;
  /** Start with terrain, roads, bridges, and neutral layout explored while enemy bases & units remain hidden. */
  exploredMap?: boolean;
}

export interface SimulationLike {
  legends?: import('./sim/legends.js').LegendSystem;
  structuralBreakups?: StructuralBreakup[];
  tick?: number;
  time?: number;
  localTeam?: number;
  playerTeam?: number;
  winner?: number | null;
  winningTeam?: number | null;
  winningAlliance?: number | null;
  gameOver?: boolean;
  victoryReason?: string | null;
  gameMode?: GameModeId;
  siegeConfig?: SiegeConfig | null;
  monolithSiegeConfig?: MonolithSiegeConfig | null;
  monolithSiege?: { getState?: () => MonolithSiegeState; [key: string]: unknown } | null;
  nomadicConfig?: NomadicConfig | null;
  nomadic?: {
    active?: boolean;
    getState?: () => NomadicState;
    suppressCrystalRegrowth?: () => boolean;
    isCreepingCataclysmEnabled?: () => boolean;
    getStagnantCampSpot?: () => { team: number; tx: number; tz: number; x: number; z: number; campSec: number } | null;
    recordDropPodSpawned?: (cache: { id: number; kind: string; x: number; z: number }) => void;
    recordCataclysm?: (type: string, tx: number, tz: number, wx: number, wz: number) => void;
    [key: string]: unknown;
  } | null;
  superweaponConfig?: SuperweaponRaceConfig | null;
  doomsday?: {
    active: boolean;
    getState?: (viewerTeam?: number) => DoomsdayTelemetryState;
    getEconomyYieldMult?: () => number;
    getBuildTimeMult?: (category: string, type: string) => number;
    getCatalystBaseCooldownSec?: () => number;
    getWonderCountdownSec?: () => number;
    [key: string]: unknown;
  } | null;
  gauntletConfig?: GauntletConfig | null;
  tacticalGauntlet?: {
    active: boolean;
    getState?: () => GauntletState;
    [key: string]: unknown;
  } | null;
  campaignRuntime?: {
    getFlag?: (flag: string) => boolean | number | string | undefined;
    readonly scenarioId: string;
    readonly difficulty: string;
    readonly briefingPaused: boolean;
    readonly outcome: 'running' | 'victory' | 'defeat';
    setBriefingPaused: (paused: boolean, reason?: string) => void;
    suppressesCompetingEnding: (kind: 'elimination' | 'wonder' | 'relic' | 'resonator') => boolean;
    getState: () => unknown;
    [key: string]: unknown;
  } | null;
  mutators?: Partial<MatchMutators> & Record<string, unknown>;
  visionReveals?: SimVisionReveal[];
  teams?: TeamState[];
  units?: UnitState[];
  buildings?: BuildingState[];
  map?: {
    mapgenVersion?: number;
    width?: number;
    size?: number;
    craterDepth?: Float32Array;
    worldGraph?: WorldGraph;
    coverFields?: CoverField[];
    seepNodes?: Array<{
      id?: number | string;
      x?: number;
      z?: number;
      tx: number;
      tz: number;
      reserve?: number;
      maxReserve?: number;
      variant?: number;
    }>;
    breachPortals?: SiegePortalDef[];
    roleSpawns?: RoleSpawns;
    citadelBlueprint?: CitadelBlueprintHint | Record<string, unknown>;
    gauntletScript?: GauntletScript | null;
    oasisBasins?: Array<{ id?: string; tx: number; tz: number; x?: number; z?: number; radius?: number }>;
    worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
    getHeightAtWorld?: (wx: number, wz: number) => number;
    geoVents?: Array<Record<string, any>>;
  };
  fog?: {
    isWorldExplored?: (wx: number, wz: number) => boolean;
    isExplored?: (tx: number, tz: number) => boolean;
  } | null;
  salvageNodes?: Array<{
    id: number;
    x: number;
    y?: number;
    z: number;
    owner: number;
    captureTeam?: number;
    captureProgress?: number;
  }>;
  scrapFields?: Array<{
    id: number;
    tx?: number;
    tz?: number;
    x: number;
    y?: number;
    z: number;
    amount?: number;
    maxAmount?: number;
    isStarter?: boolean;
    isWreckagePile?: boolean;
    hulkPieceId?: number;
  }>;
  getTeamFog?: (team: number) => {
    isWorldExplored?: (wx: number, wz: number) => boolean;
    isExplored?: (tx: number, tz: number) => boolean;
  } | null;
  isAllyTeam?: (teamA: number, teamB: number) => boolean;
  getFaction?: (team: number) => FactionDef;
  getWallTier?: (team: number) => number;
  getFacilitySlotInfo?: (building: BuildingState | null | undefined) => FacilitySlotInfo | null;
  upgradeFacility?: (team: number, buildingId: number) => boolean;
  cancelFacilityUpgrade?: (team: number, buildingId: number) => boolean;
  depositRawVtx?: (
    team: number,
    amount: number,
    opts?: { silent?: boolean; worldX?: number; worldZ?: number }
  ) => number;
  depositRawScrap?: (
    team: number,
    amount: number,
    opts?: { silent?: boolean; worldX?: number; worldZ?: number }
  ) => number;
  isUnitBehindFriendlyWall?: (unit: UnitState) => boolean;
  isUnitInCover?: (unit: UnitState) => boolean;
  getCoverDamageMultiplier?: (unit: UnitState) => number;
  canPlaceBuilding?: (team: number, type: string, tx: number, tz: number) => boolean;
  getPlacementFailureReason?: (team: number, type: string, tx: number, tz: number) => PlacementFailureReason | null;
  executeNetCommand?: (team: number, cmd: NetCommandName | string, payload?: Record<string, unknown>) => boolean;
  packNetSnapshot?: (lastEventSeq?: number) => NetSnapshot | null;
  applyNetSnapshot?: (snap: NetSnapshot, nowMs?: number) => boolean;
  serializeState?: () => Record<string, unknown>;
  restoreState?: (snap: Record<string, unknown>) => boolean;
  relics?: {
    relics?: SimRelicEntry[];
    cores?: Array<{ socketBuildingId?: number | null; [key: string]: unknown }>;
    getTeamBonuses?: (team: number) => RelicTeamBonuses | null;
    [key: string]: unknown;
  } | null;
  strategy?:
    | (StrategyDirectiveQueries & {
        ugvPatrol?: { isEnabled(id: number): boolean };
        getAdjacencyBonus?: (building: BuildingState) => StrategyAdjacencyBonuses | null;
        getLeviathanAura?: (
          unit: Pick<UnitState, 'team' | 'x' | 'z' | 'hp'> & { kind?: string; type?: string; garrisonedIn?: unknown }
        ) => LeviathanAuraBonuses | null;
        getBlueprintBuff?: (team: number) => BlueprintBuff | null;
        isBuildingLockedDown?: (building: BuildingState) => boolean;
        getWonderBonuses?: (team: number) => {
          stage: number;
          active: boolean;
          damageMult: number;
          prodSpeedMult: number;
        };
        getLogisticsBoost?: (team: number) => number;
        getExtraInfluenceSources?: (
          team: number
        ) => Array<{ tx: number; tz: number; radiusTiles: number; sourceType?: string }>;
        [key: string]: unknown;
      })
    | null;
  disasters?: {
    getSortieRangeMult?: (entity: UnitState | BuildingState) => number;
    getUnitSpeedMult?: (unit: UnitState) => number;
    crashedHulks?: Array<Record<string, any>>;
    [key: string]: unknown;
  } | null;
  hazards?: {
    getTerrainSpeedMult?: (unit: UnitState) => number;
    getAccuracyMult?: (unit: UnitState) => number;
    geoVents?: Array<Record<string, any>>;
    streetTransformers?: Array<Record<string, any>>;
    stealthParks?: Array<Record<string, any>>;
    cryoLeaks?: Array<Record<string, any>>;
    [key: string]: unknown;
  } | null;
  caches?: {
    vaults?: Array<Record<string, any>>;
    neutralEntities?: Array<Record<string, any>>;
    caches?: Array<Record<string, any>>;
    [key: string]: unknown;
  } | null;
  worldMechanics?: {
    sacredSites?: Array<Record<string, any>>;
    techLandmarks?: Array<Record<string, any>>;
    garrisons?: Array<Record<string, any>>;
    bridges?: Array<Record<string, any>>;
    collapsibleChokes?: Array<Record<string, any>>;
    maglev?: { waystations?: Array<Record<string, any>>; [key: string]: unknown };
    [key: string]: unknown;
  } | null;
  _unitGridBuiltTick?: number;
  _unitGridCellSize?: number;
  _unitGridDim?: number;
  _unitGridCells?: UnitState[][];
  _bldGridCells?: BuildingState[][];
  _bldSpatialVer?: number;
  _bldSpatialBuiltVer?: number;
  _bldSpatialBuiltLen?: number;
  _influenceVersion?: number;
  unitById?: Map<number, UnitState>;
  buildingById?: Map<number, BuildingState>;
}

export type EntityStatBadgeTone = 'veterancy' | 'cover' | 'repair' | 'power' | 'emp' | 'harvest' | 'idle';

export interface EntityStatBadge {
  label: string;
  kind: 'trait' | 'buff' | 'debuff';
  title?: string;
  /** Chip tone by modifier kind (#134); chips without one use the kind's tone. */
  tone?: EntityStatBadgeTone;
}

export interface EntityStatRow {
  id: string;
  label: string;
  value: string;
  delta: string;
  state: 'normal' | 'buff' | 'debuff';
  title?: string;
}

export interface EntityInspectorData {
  role: string;
  description: string;
  maxHp: number;
  baseHp: number;
  hpDelta: number;
  stats: EntityStatRow[];
  buffs: EntityStatBadge[];
}

export interface MultiSelectionSummary {
  description: string;
  stats: EntityStatRow[];
  buffs: EntityStatBadge[];
}

export type MapObjectKind =
  | 'salvage_relay'
  | 'sacred_site'
  | 'tech_landmark'
  | 'vault'
  | 'neutral_guard'
  | 'relic'
  | 'cache'
  | 'garrison'
  | 'bridge'
  | 'choke'
  | 'waystation'
  | 'tunnel'
  | 'edge_portal'
  | 'geovent'
  | 'transformer'
  | 'crashed_hulk'
  | 'stealth_park'
  | 'cover_field'
  | 'cryo_leak'
  | 'cryo_pump_station'
  | 'scrap_field'
  | 'seep'
  | 'vitrix_crystal';

export interface MapObjectStub {
  kind: MapObjectKind;
  id: number | string;
  x: number;
  y: number;
  z: number;
  hitRadiusPx: number;
  worldRadius: number;
  priority: number;
}

export interface MapObjectDescription {
  kind: MapObjectKind;
  id: number | string;
  title: string;
  hoverLabel?: string;
  canEject?: boolean;
  capacity?: string;
  owner?: number;
  ownerLabel?: string;
  captureProgress?: number;
  cover?: CoverField;
  condition?: 'sealed' | 'tapped' | 'steam' | 'venting' | 'idle';
  secondsLeft?: number;
  subtitle: string;
  ringBadge: string;
  accentColor: string;
  emblemKey: string;
  barLabel: string | null;
  barRatio: number | null;
  barText: string;
  barClass: string;
  badges: string[];
  howToUse: string;
  benefit: string;
  x: number;
  y: number;
  z: number;
  worldRadius: number;
}

export interface HudCallbacks {
  musicCatalog?: Array<{
    id: string;
    title: string;
    mood: string;
    beatless: boolean;
    bpm?: number;
    tag?: string;
  }>;
  onUiClick?: () => void;
  onSendChat?: (text: string, scope: string) => void;
  onJumpHome?: () => void;
  onJumpToAlert?: () => void;
  /** A placed chip in the alert stack jumps to its own place (B still jumps to the latest alert). */
  onJumpToAlertAt?: (x: number, z: number) => void;
  onJumpToHarvester?: () => void;
  onJumpToSalvager?: () => void;
  onSelectAllArmy?: () => void;
  onOpenTechTree?: () => void;
  onOpenSettings?: () => void;
  onActivatePower?: (powerId: string) => void;
  onCallDropBunker?: () => void;
  onCallSkyDrop?: () => void;
  onDropCore?: (unitIds: number[]) => void;
  onEjectGarrison?: (strongpointId: number | string) => void;
  onHackBridge?: (sapperId: number, bridgeId: number) => void;
  onInfiltrateLab?: (sapperId: number, buildingId: number) => void;
  onJumpToTarget?: (pos: { x: number; z: number }) => void;
  onCycleSpeed?: () => void;
  onTogglePause?: () => void;
  onToggleMute?: () => void;
  onToggleMusic?: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onSelectTrack?: (trackId: string) => void;
  onSetMusicManualMode?: (manual: boolean) => void;
  onMusicVolumeChange?: (vol: number) => void;
  onOpenHelp?: () => void;
  onOpenMenu?: () => void;
  onToggleRepairMode?: () => void;
  onToggleSellMode?: () => void;
  onCancelActiveQueue?: () => void;
  onCancelConstruction?: (buildingIds: number[]) => void;
  onProductionClick?: (kind: string, type: string, event?: MouseEvent) => void;
  onProductionRightClick?: (kind: string, type: string) => void;
  onCommandAttackMove?: () => void;
  onCommandBasePatrol?: (enabled: boolean) => void;
  onCommandPatrol?: () => void;
  onCommandStop?: () => void;
  onCommandStance?: (stance: string) => void;
  onCommandReturnCargo?: () => void;
  onCommandRallyMode?: () => void;
  onCommandPowerToggle?: () => void;
  /** Toggle repair on the selected own structures (#134). */
  onCommandRepair?: () => void;
  /** Sell the selected own structures (#134). */
  onCommandSell?: () => void;
  onPackYard?: () => void;
  onDeployMcv?: () => void;
  onNomadicPackOrJump?: () => void;
  onSurrender?: () => void;
  onLensChange?: (lens: string) => void;
  onTradeMarket?: (action: string, amount: number) => void;
  onActivateDirective?: (edictId: string) => void;
  onChooseDoctrine?: (doctrineId: string) => void;
  onSelectGroup?: (num: number) => void;
  onSetDiplomacy?: (targetTeam: number, stance: string) => void;
  onPostBounty?: (targetTeam: number, amount: number) => void;
  onSpringSleeper?: (ids: number | number[]) => void;
  onTriggerLockdown?: (buildingId: number) => void;
  onAdvanceWonder?: (buildingId: number) => void;
  onSabotageFactory?: (sapperId: number, buildingId: number) => void;
  onUpgradeYard?: (buildingId: number) => boolean | void;
  onCancelYardUpgrade?: (buildingId: number) => boolean | void;
  onUpgradeSilo?: (buildingId: number) => boolean | void;
  onCancelSiloUpgrade?: (buildingId: number) => boolean | void;
  onUpgradeFacility?: (buildingId: number) => boolean | void;
  onCancelFacilityUpgrade?: (buildingId: number) => boolean | void;
  onLaunchpadAction?: (buildingId: number, action: 'build_rocket' | 'build_sat' | 'launch') => boolean | void;
}
