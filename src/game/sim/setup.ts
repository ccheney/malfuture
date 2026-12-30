import { MAP_SIZE, WORLD_SIZE, clamp, SeededRNG } from '../../engine/math.js';
import {
  STARTING_CREDITS,
  BASE_STORAGE,
  FACTIONS,
  FACTION_ORDER,
  normalizeSiegeConfig,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSuperweaponRaceConfig,
  normalizeGauntletConfig,
  normalizeGameModeId,
} from '../config.js';
import { CONTESTED_SCRAP_ALLOY, STARTER_SCRAP_ALLOY, generateMap, resolveMapSeed } from '../mapGen.js';
import { createCrystalSim } from '../crystalSim.js';
import { Pathfinder } from '../pathfinding.js';
import { FogOfWar } from '../fogOfWar.js';
import { MUTATOR_DEFAULTS } from '../expansionConfig.js';
import { LegendSystem } from './legends.js';
import { RelicSystem } from '../relicSystem.js';
import { CacheVaultSystem } from '../cacheVaultSystem.js';
import { WorldMechanics } from '../worldMechanics.js';
import { DisasterSystem } from '../disasterSystem.js';
import { SleeperSystem } from '../sleeperSystem.js';
import { HazardSystem } from '../hazardSystem.js';
import { StrategySystem } from '../strategySystem.js';
import { MonolithSiegeSystem } from '../monolithSiegeSystem.js';
import { WaveSurvivalSystem } from '../waveSurvivalSystem.js';
import { NomadicSystem } from '../nomadicSystem.js';
import { SuperweaponModeSystem } from '../superweaponMode.js';
import { TacticalGauntletSystem } from '../tacticalGauntletSystem.js';
import { seedStoryCore } from './operations/war/pentad/custody.js';
import { operationFor } from '../campaign/deadWeight/book.js';
import { FIELD_REVISION, warSlots } from '../campaign/deadWeight/scenario.js';
import { rememberCampaignGrids } from '../campaign/deadWeight/terrain.js';
import { CampaignScenarioEngine } from '../campaign/runtime/scenarioEngine.js';
import type { SiegeRole } from '../types.js';
import { createTeamState } from './economy.js';
import { createAiControllersForSim } from './simHelpers.js';
import type { Simulation } from '../simulation.js';
import type {
  SimMap,
  SimCrystalSim,
  SimPathfinder,
  SimFog,
  SimRelicSystem,
  SimCacheVaultSystem,
  SimWorldMechanics,
  SimDisasterSystem,
  SimSleeperSystem,
  SimHazardSystem,
  SimStrategySystem,
  SimWaveSurvivalSystem,
  SimulationSlot,
  SimulationOptions,
} from './stateTypes.js';

/** Construct one world and its deterministic subsystems from the match configuration. */
export function initializeSimulation(
  this: Simulation,
  mapOrOptions: SimMap | SimulationOptions = {},
  maybeOptions: SimulationOptions | null = null
) {
  this.visionReveals = [];
  this.structuralBreakups = [];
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
    slots: configuredSlots = null,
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
  if (campaignScenario) {
    this.campaignRuntime = new CampaignScenarioEngine(campaignScenario, { seed: this.seed });
    this.campaignRuntime.applySuppressionToMutators(this.mutators);
  }
  this.rng = new SeededRNG(this.seed);
  this.tick = 0;
  this.time = 0;
  this.nextEntityId = 1;

  this.map = (providedMap || generateMap(mapId, this.seed, procedural)) as SimMap;
  if ((this.map as { isCampaignMap?: boolean }).isCampaignMap) {
    rememberCampaignGrids(this.map);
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

  const operation =
    this.campaignRuntime?.getFlag('dw:revision') === FIELD_REVISION
      ? operationFor(this.campaignRuntime.scenarioId)
      : undefined;
  const slots: readonly SimulationSlot[] | null = operation ? warSlots(operation) : configuredSlots;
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
      campaignScenarioId: operation ? undefined : this.campaignRuntime?.scenarioId,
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
  this._victoryAllBuildings = new Int32Array(vLen);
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
  seedStoryCore(this);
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
    enableAI && !operation && !this.isNetClient
      ? createAiControllersForSim(this, (i) =>
          Boolean(this.tacticalGauntlet?.active && this.tacticalGauntlet.isHostileTeam(i))
        )
      : [];
  this.ai = this.aiControllers[0] || null;
}
