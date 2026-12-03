/**
 * Authoritative 20 Hz Deterministic RTS Simulation Engine for POSTFLESH.
 * Pure ES module with zero DOM/WebGL dependencies.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, angleDiff, lerpAngle, SeededRNG } from '../engine/math.js';
import * as CONFIG from './config.js';
import {
  SIM_DT,
  STARTING_CREDITS,
  STARTING_ALLOY,
  BASE_STORAGE,
  BASE_ALLOY_STORAGE,
  BUILD_RADIUS_TILES,
  BASE_ALLOY_TRICKLE,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_VTX_RATE,
  REPAIR_CONFIG,
  FACTIONS,
  FACTION_ORDER,
  AI_DIFFICULTIES,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  VETERANCY,
  CRYSTAL_CONFIG,
  YARD_TIERS,
} from './config.js';
import { generateMap, BIOME, getSpawnZoneBounds } from './mapGen.js';
import {
  createCrystalSim,
  updateCrystalSim,
  detonateCrystal,
  CRYSTAL_NONE,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_STARFIRE,
} from './crystalSim.js';
import { Pathfinder } from './pathfinding.js';
import { FogOfWar } from './fogOfWar.js';
import { AIController } from './ai.js';
import { MUTATOR_DEFAULTS } from './expansionConfig.js';
import { RelicSystem } from './relicSystem.js';
import { CacheVaultSystem } from './cacheVaultSystem.js';
import { WorldMechanics } from './worldMechanics.js';
import { DisasterSystem } from './disasterSystem.js';
import { SleeperSystem } from './sleeperSystem.js';
import { HazardSystem } from './hazardSystem.js';
import { StrategySystem } from './strategySystem.js';
import { WAVE4_CITY_PROP_STATS } from '../assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../assets/cityPropsWave5.js';

export const HARV_STATE = {
  SEEK_CRYSTAL: 'SEEK_CRYSTAL',
  MOVE_TO_CRYSTAL: 'MOVE_TO_CRYSTAL',
  HARVESTING: 'HARVESTING',
  RETURN_REFINERY: 'RETURN_REFINERY',
  UNLOADING: 'UNLOADING',
};

export const SALVAGER_STATE = {
  SEEK_SCRAP: 'SEEK_SCRAP',
  MOVE_TO_SCRAP: 'MOVE_TO_SCRAP',
  GATHER_SCRAP: 'GATHER_SCRAP',
  RETURN_SMELTER: 'RETURN_SMELTER',
  UNLOAD_SCRAP: 'UNLOAD_SCRAP',
};

const VALID_STANCES = new Set(['aggressive', 'guard', 'hold']);

const CARDINAL_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const GROUND_LANE_OFFSET = 0.3 * TILE_SIZE; // 0.60 world units right-of-center for clean two-way passing

const MAX_RUBBLE_PILES = 300;
const MAX_WRECKAGE = 320;
const MAX_EFFECTS = 280;
const CRUSHABLE_STREET_PROPS = new Set([
  'streetLamp',
  'cyberFence',
  'parkedCar',
  'signpost',
  'debrisPile',
  'neonSign',
  'holoBillboard',
]);

const PROP_HASH_CELL = 8;

function propBucketKey(cx, cz) {
  return ((cx + 256) << 12) | (cz + 256);
}

const PROP_SPECS = {
  // Massive compounds (2x2 footprint)
  megaplexBlock: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  skylineCitadel: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  urbanCanopyBlock: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  pyramidZiggurat: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  holoMall: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  skybridgeTwin: { hp: 460, radius: 2.5, footprint: 2, explosive: false },
  corpPyramid: { hp: 460, radius: 2.5, footprint: 2, explosive: false },

  // Tall towers (1x1 footprint)
  cyberSpire: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  hexArcology: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  dataMonolith: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  vertSignTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  arcologyBlock: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  megaTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  cantileverPlaza: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  commsRelayTower: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  neoPagoda: { hp: 300, radius: 1.75, footprint: 1, explosive: false },
  serverVault: { hp: 300, radius: 1.75, footprint: 1, explosive: false },

  // Medium structures (1x1 footprint)
  habBlock: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  neonShantyStack: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  domeConservatory: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  transitArcade: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  ruinedOverpass: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  ramenArcade: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  neonBillboardStack: { hp: 230, radius: 1.65, footprint: 1, explosive: false },
  monorailGantry: { hp: 230, radius: 1.65, footprint: 1, explosive: false },

  // Explosive industrial & vehicles
  refinerySiloBlock: { hp: 220, radius: 1.7, footprint: 1, explosive: true },
  industrialComplex: { hp: 220, radius: 1.7, footprint: 1, explosive: true },
  pipeBridge: { hp: 185, radius: 1.55, footprint: 1, explosive: true },
  cyberCrateCluster: { hp: 160, radius: 1.4, footprint: 1, explosive: true },
  parkedCar: { hp: 160, radius: 1.4, footprint: 1, explosive: true },

  // Street hardware
  holoBillboard: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  neonSign: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  cyberFence: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  streetLamp: { hp: 85, radius: 0.9, footprint: 1, explosive: false },
  ...WAVE4_CITY_PROP_STATS,
  ...WAVE5_CITY_PROP_STATS,
};

function createTeamState(id, factionId, meta = {}) {
  const faction = FACTIONS[factionId] ? factionId : FACTION_ORDER[id % FACTION_ORDER.length] || 'ironbloom';
  const startCredits =
    Number.isFinite(meta.startingCredits) && meta.startingCredits >= 0 ? meta.startingCredits : STARTING_CREDITS;
  const baseStorage =
    Number.isFinite(meta.baseStorage) && meta.baseStorage > BASE_STORAGE ? meta.baseStorage : BASE_STORAGE;
  const rawDiff = meta.difficulty || 'normal';
  const difficulty = AI_DIFFICULTIES[rawDiff] ? rawDiff : 'normal';
  return {
    id,
    faction,
    allianceTeam: meta.allianceTeam !== undefined ? meta.allianceTeam : id + 1,
    colorIndex: meta.colorIndex !== undefined ? meta.colorIndex : id,
    difficulty,
    isHuman: meta.isHuman !== undefined ? Boolean(meta.isHuman) : id === 0,
    defeated: false,
    credits: startCredits,
    alloy: STARTING_ALLOY,
    alloyIncome: BASE_ALLOY_TRICKLE,
    alloyDrain: 0,
    vtxRelayIncome: 0,
    baseStorage,
    storageCap: baseStorage,
    baseAlloyStorage: BASE_ALLOY_STORAGE,
    alloyStorageCap: BASE_ALLOY_STORAGE,
    _alloyAlertCooldown: 0,
    surrendered: false,
    _trainerRoundRobin: {},
    powerProduced: 0,
    powerConsumed: 0,
    lowPower: false,
    powerFactor: 1.0,
    readyBuilding: null,
    research: new Set(),
    powerCooldowns: {
      recon_sweep: 0,
      emp_shockwave: 0,
      catalyst_strike: 0,
    },
    queues: {
      building: [],
      droid: [],
      vehicle: [],
      research: [],
    },
  };
}

export class Simulation {
  constructor(mapOrOptions = {}, maybeOptions = null) {
    let providedMap = null;
    let options = {};
    if (mapOrOptions && typeof mapOrOptions === 'object' && Array.isArray(mapOrOptions.spawns) && mapOrOptions.biomes) {
      providedMap = mapOrOptions;
      options = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
    } else {
      options = mapOrOptions && typeof mapOrOptions === 'object' ? mapOrOptions : {};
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
      seed = providedMap?.seed ?? 1337,
      enableAI = true,
      slots = null,
      startingCredits = STARTING_CREDITS,
      localTeam = options.playerTeam ?? 0,
      isNetClient = false,
      mutators = null,
    } = options;

    this.isNetClient = Boolean(isNetClient);
    this.mutators = {
      ...MUTATOR_DEFAULTS,
      ...(mutators && typeof mutators === 'object' ? mutators : {}),
    };
    this.victoryReason = null;
    this.seed = (seed ?? 1337) >>> 0;
    this.rng = new SeededRNG(this.seed);
    this.tick = 0;
    this.time = 0;
    this.accumulator = 0;
    this.nextEntityId = 1;

    this.map = providedMap || generateMap(mapId, this.seed, procedural);
    if (!this.map.craterDepth) {
      this.map.craterDepth = new Float32Array(MAP_SIZE * MAP_SIZE);
    }
    this.crystalSim = createCrystalSim(this.map, this.rng);
    this.pathfinder = new Pathfinder(this.map);
    this.fog = new FogOfWar(this.map.size);
    this.teamFogs = [];

    // Dynamic Day/Night cycle & multi-state Weather simulation (both toggleable in Settings)
    this.dayNight = {
      enabled: options.dayNightEnabled !== false,
      timeOfDay: Number.isFinite(options.timeOfDay) ? ((options.timeOfDay % 1) + 1) % 1 : 0.28,
      cycleDurationSec: 240,
    };
    this.weather = {
      enabled: options.weatherEnabled !== false,
      type: 'clear',
      targetType: 'clear',
      transitionTimer: 68,
      intensity: 0,
      precipIntensity: 0,
      snowDepth: 0,
      wetness: 0,
      windAngle: 0.65,
      windSpeed: 1.4,
      windX: 1.1,
      windZ: 0.85,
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

    const resolveFaction = (raw, fallbackIdx) => {
      if (raw === 'random') {
        return FACTION_ORDER[this.rng.int(0, FACTION_ORDER.length - 1)];
      }
      if (FACTIONS[raw]) return raw;
      return FACTION_ORDER[fallbackIdx % FACTION_ORDER.length] || 'ironbloom';
    };

    const spawnCount = Math.max(2, this.map.spawns?.length || 2);
    const maxSlots = Math.min(6, spawnCount);
    const baseStorage =
      Number.isFinite(startingCredits) && startingCredits > BASE_STORAGE ? startingCredits : BASE_STORAGE;

    let resolvedSlots;
    if (Array.isArray(slots) && slots.length >= 2) {
      const activeCount = Math.min(slots.length, maxSlots);
      resolvedSlots = [];
      for (let i = 0; i < activeCount; i++) {
        const s = slots[i] || {};
        const slotIsHuman =
          s.isHuman !== undefined
            ? Boolean(s.isHuman)
            : s.isAI !== undefined
              ? !s.isAI
              : s.type === 'human'
                ? true
                : s.type === 'ai'
                  ? false
                  : i === 0;
        resolvedSlots.push({
          slotIndex: i,
          isHuman: slotIsHuman,
          faction: resolveFaction(s.faction, i),
          difficulty: s.difficulty || s.aiDifficulty || difficulty,
          allianceTeam: s.allianceTeam !== undefined ? s.allianceTeam : i + 1,
          colorIndex: s.colorIndex !== undefined ? s.colorIndex : i,
        });
      }
    } else {
      const p0Faction = resolveFaction(playerFaction, 0);
      const p1Faction = resolveFaction(
        options.aiFaction !== undefined ? aiFaction : p0Faction === 'ironbloom' ? 'glassbone' : 'ironbloom',
        1
      );
      resolvedSlots = [];
      for (let i = 0; i < maxSlots; i++) {
        const f = i === 0 ? p0Faction : i === 1 ? p1Faction : FACTION_ORDER[i % FACTION_ORDER.length];
        resolvedSlots.push({
          slotIndex: i,
          isHuman: i === 0,
          faction: f,
          difficulty,
          allianceTeam: i + 1,
          colorIndex: i,
        });
      }
    }

    this.teams = resolvedSlots.map((slot, idx) =>
      createTeamState(idx, slot.faction, {
        allianceTeam: slot.allianceTeam,
        colorIndex: slot.colorIndex,
        difficulty: slot.difficulty,
        isHuman: slot.isHuman,
        startingCredits,
        baseStorage,
      })
    );
    for (let i = 0; i < this.teams.length; i++) {
      this.teams[i].isAI = !this.teams[i].isHuman;
    }

    this.localTeam = clamp(Math.floor(Number(localTeam) || 0), 0, Math.max(0, this.teams.length - 1));
    this.playerTeam = this.localTeam;
    this._netEvents = [];
    this._netEventSeq = 0;
    this._lastAppliedEventSeq = 0;
    this._netFogAccum = 0;

    this.buildings = [];
    this.units = [];
    this.projectiles = [];
    this.activeSwarms = [];
    this._nextSwarmId = 1;
    this.repairDrones = [];
    this._influenceVersion = 1;
    this.beams = [];
    this.effects = [];
    this.popups = [];
    this.alerts = [];
    this.lights = [];
    this.reconZones = [];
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
        amount: sf.amount ?? (sf.isStarter ? 1400 : 3200),
        maxAmount: sf.maxAmount ?? sf.amount ?? (sf.isStarter ? 1400 : 3200),
        isStarter: Boolean(sf.isStarter),
        isWreckagePile: Boolean(sf.isWreckagePile),
      };
    });
    this._nextScrapFieldId = this.scrapFields.reduce((m, sf) => Math.max(m, sf.id || 0), 0) + 1;

    // Per-team Orbiting LEO Space Infrastructure Sweep (each commander owns an independent radar starting near their own frontier)
    this.orbitalSats = this.teams.map((_, ti) => this._createTeamOrbitalSat(ti));
    this.orbitalSat = this.orbitalSats[this.localTeam] || this.orbitalSats[0];

    this.stats = this.teams.map(() => ({
      harvested: 0,
      earned: 0,
      alloyEarned: 0,
      unitsBuilt: 0,
      unitsLost: 0,
      buildingsBuilt: 0,
      kills: 0,
    }));

    this.winner = null;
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
    this.relics = new RelicSystem(this);
    this.caches = new CacheVaultSystem(this);
    this.worldMechanics = new WorldMechanics(this);
    this.disasters = new DisasterSystem(this);
    this.sleepers = new SleeperSystem(this);
    this.hazards = new HazardSystem(this);
    this.strategy = new StrategySystem(this);
    this.recalculateEconomy();
    this._rebuildInfluenceField();
    this.teamFogs = this.teams.map((_, ti) =>
      ti === (this.localTeam ?? 0) ? this.fog : new FogOfWar(this.map.size, { trackTexture: false })
    );
    this._revealOpeningVista();
    this._updateWallConnections();
    this._prevLocalLowPower = Boolean(this.teams[this.localTeam ?? 0]?.lowPower);
    this._simInitialized = true;

    this.aiControllers = [];
    if (enableAI && !this.isNetClient) {
      for (let i = 0; i < this.teams.length; i++) {
        if (!this.teams[i].isHuman && this.teams[i].isAI !== false) {
          this.aiControllers.push(new AIController(this, i, { difficulty: this.teams[i].difficulty }));
        }
      }
    }
    this.ai = this.aiControllers[0] || null;
  }

  enableAIForTeam(teamIndex, difficulty = 'normal') {
    if (this.isNetClient) return false;
    const ts = this.teams[teamIndex];
    if (!ts || ts.defeated) return false;
    ts.isHuman = false;
    ts.isAI = true;
    ts.difficulty = AI_DIFFICULTIES[difficulty] ? difficulty : 'normal';
    const existing = this.aiControllers.find((c) => c && c.team === teamIndex);
    if (existing) return true;
    const ctrl = new AIController(this, teamIndex, { difficulty: ts.difficulty });
    this.aiControllers.push(ctrl);
    if (!this.ai) this.ai = ctrl;
    return true;
  }

  _recordNetEvent(ev) {
    if (this.isNetClient || !ev) return;
    ev.seq = ++this._netEventSeq;
    this._netEvents.push(ev);
    if (this._netEvents.length > 300) {
      this._netEvents.shift();
    }
  }

  isEnemyTeam(teamA, teamB) {
    if (teamA === undefined || teamA === null || teamB === undefined || teamB === null) return false;
    if (teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return false;
    const key = teamA < teamB ? `${teamA}:${teamB}` : `${teamB}:${teamA}`;
    const diplo = this.strategy?.diplomacy?.[key];
    if (diplo) {
      return diplo.stance === 'war';
    }
    const a = this.teams[teamA];
    const b = this.teams[teamB];
    if (a && b && a.allianceTeam !== undefined && b.allianceTeam !== undefined) {
      return a.allianceTeam !== b.allianceTeam;
    }
    return teamA !== teamB;
  }

  isAllyTeam(teamA, teamB) {
    if (teamA === undefined || teamA === null || teamB === undefined || teamB === null) return false;
    if (teamA < 0 || teamB < 0) return false;
    if (teamA === teamB) return true;
    const key = teamA < teamB ? `${teamA}:${teamB}` : `${teamB}:${teamA}`;
    const diplo = this.strategy?.diplomacy?.[key];
    if (diplo) {
      return diplo.stance === 'ally';
    }
    const a = this.teams[teamA];
    const b = this.teams[teamB];
    if (a && b && a.allianceTeam !== undefined && b.allianceTeam !== undefined) {
      return a.allianceTeam === b.allianceTeam;
    }
    return false;
  }

  getEffectiveCost(team, baseCost) {
    if (!baseCost || baseCost <= 0) return 0;
    const mult = this.getFaction(team).costMult ?? 1.0;
    return Math.max(0, Math.round(baseCost * mult));
  }

  pushEffect(fx) {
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
    if (!this.isNetClient && fx.type !== 'muzzle' && fx.type !== 'harvest_spark' && fx.type !== 'impact') {
      this._recordNetEvent({
        k: 'fx',
        fx: {
          type: fx.type,
          blastProfile: fx.blastProfile,
          toxic: fx.toxic,
          x: Math.round((fx.x || 0) * 10) / 10,
          y: Math.round((fx.y || 0) * 10) / 10,
          z: Math.round((fx.z || 0) * 10) / 10,
          radius: fx.radius,
          height: fx.height,
          big: fx.big,
          shake: fx.shake,
          color: fx.color,
          variant: fx.variant,
          life: fx.life,
          maxLife: fx.maxLife,
        },
      });
    }
    return fx;
  }

  _mergeTerrainDirtyBounds(minTx, maxTx, minTz, maxTz) {
    const dMinTx = clamp(Math.floor(minTx), 0, MAP_SIZE - 1);
    const dMaxTx = clamp(Math.ceil(maxTx), 0, MAP_SIZE - 1);
    const dMinTz = clamp(Math.floor(minTz), 0, MAP_SIZE - 1);
    const dMaxTz = clamp(Math.ceil(maxTz), 0, MAP_SIZE - 1);
    if (!this.terrainDirtyBounds) {
      this.terrainDirtyBounds = { minTx: dMinTx, maxTx: dMaxTx, minTz: dMinTz, maxTz: dMaxTz };
    } else {
      this.terrainDirtyBounds.minTx = Math.min(this.terrainDirtyBounds.minTx, dMinTx);
      this.terrainDirtyBounds.maxTx = Math.max(this.terrainDirtyBounds.maxTx, dMaxTx);
      this.terrainDirtyBounds.minTz = Math.min(this.terrainDirtyBounds.minTz, dMinTz);
      this.terrainDirtyBounds.maxTz = Math.max(this.terrainDirtyBounds.maxTz, dMaxTz);
    }
    this.terrainVersion++;
  }

  _pushRubble(x, z, scale = 1.0, yaw = null) {
    const tile = this.map.worldToTile(x, z);
    const rx = clamp(x, 2.0, WORLD_SIZE - 2.0);
    const rz = clamp(z, 2.0, WORLD_SIZE - 2.0);
    const item = {
      id: this._debrisSeq++,
      x: rx,
      y: this.map.getHeightAtWorld(rx, rz),
      z: rz,
      yaw: yaw !== null ? yaw : this.rng.range(0, Math.PI * 2),
      scale,
      kind: 'building',
      bornAt: this.time,
      smokeUntil: this.time + 26,
      tx: tile.tx,
      tz: tile.tz,
    };
    this.rubblePiles.push(item);
    if (this.rubblePiles.length > MAX_RUBBLE_PILES) {
      this.rubblePiles.shift();
    }
    this.rubbleVersion++;
    this._recordNetEvent({
      k: 'rubble',
      id: item.id,
      x: Math.round(item.x * 10) / 10,
      z: Math.round(item.z * 10) / 10,
      yaw: Math.round(item.yaw * 100) / 100,
      scale: Math.round(item.scale * 100) / 100,
      tx: item.tx,
      tz: item.tz,
    });
  }

  _pushWreckage(x, z, scale = 1.0, colorStyle = 0, yaw = null) {
    const wx = clamp(x, 2.0, WORLD_SIZE - 2.0);
    const wz = clamp(z, 2.0, WORLD_SIZE - 2.0);
    const item = {
      id: this._debrisSeq++,
      x: wx,
      y: this.map.getHeightAtWorld(wx, wz),
      z: wz,
      yaw: yaw !== null ? yaw : this.rng.range(0, Math.PI * 2),
      scale,
      colorStyle,
      bornAt: this.time,
      smokeUntil: this.time + 18,
    };
    this.wreckage.push(item);
    if (this.wreckage.length > MAX_WRECKAGE) {
      this.wreckage.shift();
    }
    this.wreckageVersion++;
    this._recordNetEvent({
      k: 'wreck',
      id: item.id,
      x: Math.round(item.x * 10) / 10,
      z: Math.round(item.z * 10) / 10,
      yaw: Math.round(item.yaw * 100) / 100,
      scale: Math.round(item.scale * 100) / 100,
      colorStyle: item.colorStyle,
    });
  }

  _getAlliance(team) {
    return this.teams?.[team]?.allianceTeam ?? team ?? -1;
  }

  _unlockDemolishedTiles(tiles) {
    if (!Array.isArray(tiles) || tiles.length === 0) return;
    const salvageNodes = this.map.salvageNodes || [];
    for (let i = 0; i < tiles.length; i++) {
      const idx = tiles[i];
      if (idx < 0 || idx >= MAP_SIZE * MAP_SIZE) continue;
      if (this.map.walkGrid[idx] !== 1) continue;
      const biome = this.map.biomes[idx];
      if (biome === BIOME.SEEP || biome === BIOME.CLIFF) continue;
      const tx = idx % MAP_SIZE;
      const tz = (idx - tx) / MAP_SIZE;
      let onSalvagePad = false;
      for (let s = 0; s < salvageNodes.length; s++) {
        const sn = salvageNodes[s];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) {
          onSalvagePad = true;
          break;
        }
      }
      if (!onSalvagePad) {
        this.map.buildGrid[idx] = 1;
      }
    }
  }

  _getBuildingInfluenceRadius(type) {
    const def = BUILDINGS[type];
    return def?.influenceRadius || CONFIG.BUILD_RADIUS_TILES || BUILD_RADIUS_TILES;
  }

  _getSalvageInfluenceRadius() {
    return CONFIG.SALVAGE_INFLUENCE_RADIUS || 10;
  }

  getInfluenceSources(team) {
    const sources = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team !== team || (b.buildProgress ?? 1.0) < 1.0) continue;
      const rTiles = this._getBuildingInfluenceRadius(b.type);
      sources.push({
        x: b.x,
        z: b.z,
        tx: b.tx + b.w * 0.5,
        tz: b.tz + b.h * 0.5,
        radiusTiles: rTiles,
        radiusWorld: rTiles * TILE_SIZE,
      });
    }
    const salvageR = this._getSalvageInfluenceRadius();
    for (let i = 0; i < this.salvageNodes.length; i++) {
      const sn = this.salvageNodes[i];
      if (!sn || sn.owner !== team) continue;
      sources.push({
        x: sn.x,
        z: sn.z,
        tx: sn.tx + 0.5,
        tz: sn.tz + 0.5,
        radiusTiles: salvageR,
        radiusWorld: salvageR * TILE_SIZE,
      });
    }
    const extraInf = this.strategy?.getExtraInfluenceSources?.(team);
    if (Array.isArray(extraInf) && extraInf.length > 0) {
      for (let i = 0; i < extraInf.length; i++) {
        sources.push(extraInf[i]);
      }
    }
    return sources;
  }

  isInBuildInfluence(team, tx, tz, w = 1, h = 1) {
    const sources = this.getInfluenceSources(team);
    if (sources.length === 0) return true;
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      if (Math.hypot(cx - s.tx, cz - s.tz) <= s.radiusTiles) {
        return true;
      }
    }
    return false;
  }

  _recomputeInfluenceField() {
    return this._rebuildInfluenceField();
  }

  _rebuildInfluenceField() {
    const field = this.influenceField;
    const sources = this.getInfluenceSources(this.localTeam ?? 0);
    if (sources.length === 0) {
      field.fill(0);
      this.influenceDirty = true;
      return;
    }
    const sCount = sources.length;
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      const cz = tz + 0.5;
      const rowOff = tz * MAP_SIZE;
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const cx = tx + 0.5;
        let minSd = Infinity;
        for (let s = 0; s < sCount; s++) {
          const src = sources[s];
          const sd = Math.hypot(cx - src.tx, cz - src.tz) - src.radiusTiles;
          if (sd < minSd) minSd = sd;
        }
        // Smooth linear ramp over +/- 2.0 tiles: 0 outside, 128 exact border, 255 deep inside
        const norm = clamp(0.5 - minSd * 0.25, 0, 1);
        field[rowOff + tx] = Math.round(norm * 255);
      }
    }
    this.influenceDirty = true;
  }

  _rebuildUnitSpatialGrid() {
    const dirty = this._unitGridDirtyCells;
    const allCells = this._unitGridCells;
    const gCells = this._unitGridGroundCells;
    const aCells = this._unitGridAirCells;
    for (let i = 0; i < dirty.length; i++) {
      const cIdx = dirty[i];
      allCells[cIdx].length = 0;
      gCells[cIdx].length = 0;
      aCells[cIdx].length = 0;
    }
    dirty.length = 0;

    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    const units = this.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0) continue;
      const cx = clamp(Math.floor(u.x * invCell), 0, maxC);
      const cz = clamp(Math.floor(u.z * invCell), 0, maxC);
      const cIdx = cz * dim + cx;
      const cell = allCells[cIdx];
      if (cell.length === 0) dirty.push(cIdx);
      cell.push(u);
      if (u.flying) aCells[cIdx].push(u);
      else gCells[cIdx].push(u);
    }
    this._unitGridBuiltTick = this.tick;
  }

  _computeSeparationFast(unit, isFlying, strength = 2.4) {
    let sx = 0;
    let sz = 0;
    const rA = unit.radius || 0.5;
    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    const cx0 = clamp(Math.floor(unit.x * invCell), 0, maxC);
    const cz0 = clamp(Math.floor(unit.z * invCell), 0, maxC);
    const minCx = cx0 > 0 ? cx0 - 1 : 0;
    const maxCx = cx0 < maxC ? cx0 + 1 : maxC;
    const minCz = cz0 > 0 ? cz0 - 1 : 0;
    const maxCz = cz0 < maxC ? cz0 + 1 : maxC;
    const grid = isFlying ? this._unitGridAirCells : this._unitGridGroundCells;

    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOff = cz * dim;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = grid[rowOff + cx];
        for (let i = 0; i < cell.length; i++) {
          const other = cell[i];
          if (other === unit || other.hp <= 0) continue;
          const dx = unit.x - other.x;
          const dz = unit.z - other.z;
          const minDist = rA + (other.radius || 0.5) + 0.35;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              const push = ((minDist - dist) / minDist) * strength;
              sx += (dx / dist) * push;
              sz += (dz / dist) * push;
            } else {
              const angle = ((unit.id * 1.618) % 1) * Math.PI * 2;
              sx += Math.cos(angle) * strength * 0.5;
              sz += Math.sin(angle) * strength * 0.5;
            }
          }
        }
      }
    }
    return { sx, sz };
  }

  pickDestructibleProp(wx, wz, maxDist = 2.6) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || this.destructibleProps.length === 0) return null;
    const searchR = maxDist + 3.5;
    const minCx = Math.floor((wx - searchR) / PROP_HASH_CELL);
    const maxCx = Math.floor((wx + searchR) / PROP_HASH_CELL);
    const minCz = Math.floor((wz - searchR) / PROP_HASH_CELL);
    const maxCz = Math.floor((wz + searchR) / PROP_HASH_CELL);

    let best = null;
    let bestScore = Infinity;
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this._propHash.get(propBucketKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (!p || p.state !== 'intact') continue;
          const d = Math.hypot(p.x - wx, p.z - wz);
          const effMax = maxDist + (p.radius || 0.8) * 0.35;
          if (d <= effMax && d < bestScore) {
            bestScore = d;
            best = p;
          }
        }
      }
    }
    return best;
  }

  issueAttackProp(unitIds, propId) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const prop = this._propById.get(propId);
    if (!prop || prop.state !== 'intact') return false;

    let assigned = false;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u || !u.weapon) continue;
      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.attackPropId = prop.propId;
      u.state = 'ATTACK_PROP';
      u.path = this._computePathForUnit(u, prop.x, prop.z);
      u.stuckTimer = 0;
      assigned = true;
    }
    return assigned;
  }

  _initDestructibleProps() {
    this.destructibleProps.length = 0;
    this._collapsingProps.length = 0;
    this._propHash.clear();
    this._propById.clear();

    const props = this.map.props || [];
    const spawns = this.map.spawns || [];
    const spawnBounds = spawns.map((s) => getSpawnZoneBounds(s));
    const salvageNodes = this.map.salvageNodes || [];

    const isBlockedTileAllowed = (tx, tz) => {
      if (!this.map.inBounds(tx, tz)) return false;
      const idx = tz * MAP_SIZE + tx;
      const biome = this.map.biomes[idx];
      if (biome === BIOME.ASPHALT || biome === BIOME.CONCRETE) return false;
      if (this.map.walkGrid[idx] !== 1) return false;
      for (let s = 0; s < spawnBounds.length; s++) {
        const b = spawnBounds[s];
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return false;
      }
      for (let s = 0; s < salvageNodes.length; s++) {
        const sn = salvageNodes[s];
        if (Math.abs(tx - sn.tx) <= 2 && Math.abs(tz - sn.tz) <= 2) return false;
      }
      return true;
    };

    let nextPropId = 1;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p) continue;
      const spec = PROP_SPECS[p.type];
      if (!spec) continue;

      const blockedTiles = [];
      if (spec.footprint >= 2) {
        const tx0 = Math.floor(p.x / TILE_SIZE - 0.5);
        const tz0 = Math.floor(p.z / TILE_SIZE - 0.5);
        for (let dz = 0; dz < 2; dz++) {
          for (let dx = 0; dx < 2; dx++) {
            const cx = tx0 + dx;
            const cz = tz0 + dz;
            if (isBlockedTileAllowed(cx, cz)) {
              blockedTiles.push(cz * MAP_SIZE + cx);
            }
          }
        }
      } else {
        const tile = this.map.worldToTile(p.x, p.z);
        if (isBlockedTileAllowed(tile.tx, tile.tz)) {
          blockedTiles.push(tile.tz * MAP_SIZE + tile.tx);
        }
      }

      const baseScale = Number.isFinite(p.scale) ? p.scale : 1.0;
      p.propId = nextPropId++;
      p.hp = spec.hp;
      p.maxHp = spec.hp;
      p.radius = spec.radius * clamp(baseScale, 0.75, 1.45);
      p.explosive = spec.explosive;
      p.blocksPath = true;
      p.state = 'intact';
      p.collapseProgress = 0;
      p.baseY = p.y;
      p.baseScale = baseScale;
      p.baseYaw = p.yaw;
      p.blockedTiles = blockedTiles;

      this.destructibleProps.push(p);
      this._propById.set(p.propId, p);

      const hx = Math.floor(p.x / PROP_HASH_CELL);
      const hz = Math.floor(p.z / PROP_HASH_CELL);
      const key = propBucketKey(hx, hz);
      let bucket = this._propHash.get(key);
      if (!bucket) {
        bucket = [];
        this._propHash.set(key, bucket);
      }
      bucket.push(p);
    }

    this.pathfinder.updatePropObstacles(this.destructibleProps);
    this._rebuildCrystalObstructGrid();
    this._scrubObstructedCrystals();
    this.propsVersion++;
  }

  _rebuildCrystalObstructGrid() {
    const N = MAP_SIZE * MAP_SIZE;
    if (!this.crystalObstructGrid || this.crystalObstructGrid.length !== N) {
      this.crystalObstructGrid = new Uint8Array(N);
    } else {
      this.crystalObstructGrid.fill(0);
    }
    const propGrid = this.pathfinder?.propGrid;
    if (propGrid) {
      for (let i = 0; i < N; i++) {
        if (propGrid[i]) this.crystalObstructGrid[i] = 1;
      }
    }
    const props = this.map?.props || [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.state === 'collapsing' || p.state === 'destroyed') continue;
      if (p.type === 'skyDrone' || p.type === 'acidIslet') continue;
      const scale = Number.isFinite(p.baseScale) ? p.baseScale : Number.isFinite(p.scale) ? p.scale : 1.0;
      let visR = 0.85 * scale;
      if (p.propId) {
        visR = Math.max(1.25, (p.radius || 1.5) * 0.92);
      } else if (p.type === 'rockCrag') {
        visR = 1.55 * scale;
      } else if (p.type === 'treeCluster') {
        visR = 1.35 * scale;
      }
      const visR2 = visR * visR;
      const minTx = clamp(Math.floor((p.x - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const maxTx = clamp(Math.floor((p.x + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const minTz = clamp(Math.floor((p.z - visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      const maxTz = clamp(Math.floor((p.z + visR) / TILE_SIZE), 0, MAP_SIZE - 1);
      for (let tz = minTz; tz <= maxTz; tz++) {
        const wz = (tz + 0.5) * TILE_SIZE;
        const dz = wz - p.z;
        const rowOff = tz * MAP_SIZE;
        for (let tx = minTx; tx <= maxTx; tx++) {
          const wx = (tx + 0.5) * TILE_SIZE;
          const dx = wx - p.x;
          if (dx * dx + dz * dz <= visR2) {
            this.crystalObstructGrid[rowOff + tx] = 1;
          }
        }
      }
    }
  }

  _scrubObstructedCrystals() {
    if (!this.crystalSim || !this.pathfinder) return;
    const cs = this.crystalSim;
    const propGrid = this.pathfinder.propGrid;
    const buildingGrid = this.pathfinder.buildingGrid;
    const obstructGrid = this.crystalObstructGrid;
    const biomes = this.map?.biomes;
    let changed = false;
    for (let i = 0; i < cs.amount.length; i++) {
      const b = biomes ? biomes[i] : 0;
      if (
        (obstructGrid && obstructGrid[i]) ||
        (propGrid && propGrid[i]) ||
        (buildingGrid && buildingGrid[i]) ||
        b === BIOME.CONCRETE ||
        b === BIOME.ASPHALT
      ) {
        if (cs.amount[i] > 0 || cs.roots[i] > 0) {
          cs.amount[i] = 0;
          cs.amountFrac[i] = 0;
          cs.variant[i] = CRYSTAL_NONE;
          cs.growthScale[i] = 0;
          cs.roots[i] = 0;
          cs.rootVariant[i] = 0;
          changed = true;
        }
      }
    }
    if (changed) cs.rebuildRenderData();
  }

  _isHarvestableCrystalTile(tx, tz) {
    if (!this.map.inBounds(tx, tz)) return false;
    const idx = tz * MAP_SIZE + tx;
    if (this.crystalSim.amount[idx] <= 0 || this.crystalSim.variant[idx] === CRYSTAL_NONE) return false;
    const biome = this.map.biomes[idx];
    if (biome === BIOME.CONCRETE || biome === BIOME.ASPHALT) return false;
    if (this.map.walkGrid[idx] !== 1) return false;
    if (this.pathfinder?.buildingGrid?.[idx]) return false;
    if (this.pathfinder?.propGrid?.[idx]) return false;
    if (this.crystalObstructGrid?.[idx]) return false;
    return true;
  }

  damageProp(prop, amount, attacker = null) {
    if (!prop || prop.state !== 'intact' || !Number.isFinite(amount) || amount <= 0) return;
    prop.hp -= amount;
    if (prop.hp > 0) {
      if (amount >= 18) {
        this.pushEffect({
          type: 'impact',
          blastProfile: 'debris_puff',
          x: prop.x,
          y: prop.y + 1.1 * (prop.baseScale || 1.0),
          z: prop.z,
          radius: Math.max(0.75, (prop.radius || 1.0) * 0.55),
          life: 0.32,
          maxLife: 0.32,
        });
      }
      return;
    }
    this._collapseProp(prop, attacker);
  }

  _damageNearbyProps(wx, wz, radius, dmg, attacker = null) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0 || dmg <= 0) return;
    if (this.destructibleProps.length === 0) return;

    const searchR = radius + 3.5;
    const minCx = Math.floor((wx - searchR) / PROP_HASH_CELL);
    const maxCx = Math.floor((wx + searchR) / PROP_HASH_CELL);
    const minCz = Math.floor((wz - searchR) / PROP_HASH_CELL);
    const maxCz = Math.floor((wz + searchR) / PROP_HASH_CELL);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this._propHash.get(propBucketKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (!p || p.state !== 'intact') continue;
          const d = Math.hypot(p.x - wx, p.z - wz);
          const effR = radius + (p.radius || 1.2);
          if (d <= effR) {
            const falloff = 1.0 - 0.45 * clamp(d / effR, 0, 1);
            this.damageProp(p, dmg * falloff, attacker);
          }
        }
      }
    }
  }

  _collapseProp(prop, attacker = null) {
    if (!prop || prop.state !== 'intact') return;
    prop.state = 'collapsing';
    prop.hp = 0;
    prop.collapseProgress = 0;
    this._collapsingProps.push(prop);
    this._rebuildCrystalObstructGrid();
    this.propsVersion++;
    this._recordNetEvent({ k: 'prop', propId: prop.propId });

    const scale = prop.baseScale || 1.0;
    const rad = prop.radius || 1.5;
    const isTinyProp = CRUSHABLE_STREET_PROPS.has(prop.type);

    this.pushAudioEvent('explosion', { x: prop.x, z: prop.z, radius: rad * 2.2, big: !isTinyProp });
    if (prop.explosive) {
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: 'fuel_thermobaric',
        size: isTinyProp ? 'small' : 'large',
        faction: this._getTeamFactionId(attacker?.team ?? this.localTeam ?? 0),
        wx: prop.x,
        wz: prop.z,
      });
    } else if (!isTinyProp) {
      this._emitAudioEvent({
        kind: 'building_collapse',
        faction: this._getTeamFactionId(attacker?.team ?? this.localTeam ?? 0),
        wx: prop.x,
        wz: prop.z,
      });
    }
    this._alertCivilians(prop.x, prop.z, 20);

    if (prop.explosive) {
      this.pushEffect({
        type: 'explosion',
        blastProfile: 'fuel_thermobaric',
        toxic: false,
        x: prop.x,
        y: prop.y + 1.2,
        z: prop.z,
        radius: 4.5,
        big: true,
        shake: 0.85,
        life: 0.95,
        maxLife: 0.95,
      });
      this.lights.push({
        x: prop.x,
        y: prop.y + 2.6,
        z: prop.z,
        r: 1.0,
        g: 0.48,
        b: 0.14,
        intensity: 4.2,
        radius: 14.0,
        life: 0.22,
        maxLife: 0.22,
      });
      this.createCrater(prop.x, prop.z, clamp(rad * 1.85, 2.8, 3.8), isTinyProp ? 0.72 : 1.42);
      this._pushRubble(prop.x, prop.z, isTinyProp ? 0.56 : clamp(rad * 0.56, 0.82, 1.32), prop.baseYaw);
      this._applyCollateralAoE(prop.x, prop.z, 5.0, 55, attacker);
      if (this._collapseDepth < 10) {
        this._collapseDepth++;
        try {
          this._damageNearbyProps(prop.x, prop.z, 5.2, 85, attacker);
        } finally {
          this._collapseDepth--;
        }
      }
    } else {
      this.pushEffect({
        type: 'building_collapse',
        blastProfile: 'building_collapse',
        toxic: false,
        x: prop.x,
        y: prop.y + 0.4,
        z: prop.z,
        radius: rad * 2.2,
        height: 5.0 * scale,
        big: !isTinyProp,
        shake: isTinyProp ? 0.24 : 0.72,
        life: 1.5,
        maxLife: 1.5,
      });
      const craterR = isTinyProp ? 1.5 : clamp(rad * 1.55, 2.8, 3.8);
      const craterD = isTinyProp ? 0.42 : clamp(1.15 + (rad - 1.4) * 0.24, 1.15, 1.52);
      this.createCrater(prop.x, prop.z, craterR, craterD);
      this._pushRubble(prop.x, prop.z, isTinyProp ? 0.48 : clamp(rad * 0.55, 0.78, 1.35), prop.baseYaw);
      this._applyCollateralAoE(prop.x, prop.z, rad + 1.8, 34, attacker);
    }
  }

  _updateCollapsingProps(dt) {
    if (this._collapsingProps.length === 0) return;
    let dirty = false;
    for (let i = this._collapsingProps.length - 1; i >= 0; i--) {
      const prop = this._collapsingProps[i];
      if (!prop || prop.state !== 'collapsing') {
        this._collapsingProps.splice(i, 1);
        continue;
      }
      prop.collapseProgress = Math.min(1.0, prop.collapseProgress + dt / 1.35);
      const p = prop.collapseProgress;
      const scale = prop.baseScale || 1.0;
      prop.y = prop.baseY - p * p * (6.2 * scale);
      prop.yaw =
        (prop.baseYaw ?? prop.yaw) + Math.sin(p * Math.PI * 14.0 + (prop.propId || 0)) * 0.045 * (1.0 - p * 0.4);
      dirty = true;

      if (p >= 0.6 && prop.blocksPath) {
        prop.blocksPath = false;
        this.pathfinder.clearPropTiles(prop.blockedTiles);
        this._unlockDemolishedTiles(prop.blockedTiles);
      }

      if (p >= 1.0) {
        prop.state = 'destroyed';
        prop.scale = 0.0;
        prop.blocksPath = false;
        this.pathfinder.clearPropTiles(prop.blockedTiles);
        this._unlockDemolishedTiles(prop.blockedTiles);
        this._collapsingProps.splice(i, 1);
      }
    }
    if (dirty) {
      this.propsVersion++;
    }
  }

  createCrater(wx, wz, radius = 3.0, depth = 0.5) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || radius <= 0 || depth <= 0) return;
    if (!this.map.craterDepth) {
      this.map.craterDepth = new Float32Array(MAP_SIZE * MAP_SIZE);
    }

    const outerR = radius * 1.18;
    const minTx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const minTz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 0, MAP_SIZE - 1);
    const maxTz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 0, MAP_SIZE - 1);

    if (typeof this.map.sculptCrater === 'function') {
      const bounds = this.map.sculptCrater(wx, wz, radius, depth);
      if (bounds) {
        this._mergeTerrainDirtyBounds(
          (bounds.minTx ?? minTx) - 1,
          (bounds.maxTx ?? maxTx) + 1,
          (bounds.minTz ?? minTz) - 1,
          (bounds.maxTz ?? maxTz) + 1
        );
      } else {
        this._mergeTerrainDirtyBounds(minTx - 1, maxTx + 1, minTz - 1, maxTz + 1);
      }
    } else {
      const stride = MAP_SIZE + 1;
      const innerR = radius * 0.82;
      const lipSpan = Math.max(0.001, outerR - innerR);

      const minGx = clamp(Math.floor((wx - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const maxGx = clamp(Math.ceil((wx + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const minGz = clamp(Math.floor((wz - outerR) / TILE_SIZE), 1, MAP_SIZE - 1);
      const maxGz = clamp(Math.ceil((wz + outerR) / TILE_SIZE), 1, MAP_SIZE - 1);

      for (let gz = minGz; gz <= maxGz; gz++) {
        const cz = gz * TILE_SIZE;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const cx = gx * TILE_SIZE;
          const dist = Math.hypot(cx - wx, cz - wz);
          if (dist >= outerR) continue;

          const tIdx = Math.min(gz, MAP_SIZE - 1) * MAP_SIZE + Math.min(gx, MAP_SIZE - 1);
          const biome = this.map.biomes[tIdx];
          const matScale = biome === BIOME.CONCRETE ? 0.5 : 1.0;
          const cIdx = gz * stride + gx;

          if (dist <= innerR) {
            const t = dist / Math.max(0.001, innerR);
            const bowl = 0.5 * (1.0 + Math.cos(t * Math.PI));
            const delta = -depth * matScale * bowl;
            this.map.cornerHeights[cIdx] = Math.max(-2.0, this.map.cornerHeights[cIdx] + delta);
          } else {
            const lt = (dist - innerR) / lipSpan;
            const lip = Math.sin(lt * Math.PI) * clamp(depth * 0.28, 0.08, 0.44) * matScale;
            this.map.cornerHeights[cIdx] = Math.max(-2.0, this.map.cornerHeights[cIdx] + lip);
          }
        }
      }

      for (let tz = minTz; tz <= maxTz; tz++) {
        const tzW = (tz + 0.5) * TILE_SIZE;
        for (let tx = minTx; tx <= maxTx; tx++) {
          const txW = (tx + 0.5) * TILE_SIZE;
          const idx = tz * MAP_SIZE + tx;
          const d = Math.hypot(txW - wx, tzW - wz);
          if (d < radius) {
            const matScale = this.map.biomes[idx] === BIOME.CONCRETE ? 0.55 : 1.0;
            const norm = 1.0 - d / radius;
            const cd = clamp(norm * Math.min(1.0, depth / 0.65) * matScale, 0, 1);
            if (cd > this.map.craterDepth[idx]) {
              this.map.craterDepth[idx] = cd;
            }
          }
          const h00 = this.map.cornerHeights[tz * stride + tx];
          const h10 = this.map.cornerHeights[tz * stride + tx + 1];
          const h01 = this.map.cornerHeights[(tz + 1) * stride + tx];
          const h11 = this.map.cornerHeights[(tz + 1) * stride + tx + 1];
          this.map.heights[idx] = (h00 + h10 + h01 + h11) * 0.25;
        }
      }

      this._mergeTerrainDirtyBounds(minTx - 1, maxTx + 1, minTz - 1, maxTz + 1);
    }

    this.craters.push({ x: wx, z: wz, radius, depth, time: this.time });
    if (this.crystalSim) {
      this.crystalSim._dirty = true;
    }
    if (this.craters.length > 120) {
      this.craters.shift();
    }
    if (!this._craterHistory) this._craterHistory = [];
    this._craterHistory.push({ wx, wz, radius, depth });
    if (this._craterHistory.length > 240) {
      this._craterHistory.shift();
    }
    this._recordNetEvent({
      k: 'crater',
      wx: Math.round(wx * 10) / 10,
      wz: Math.round(wz * 10) / 10,
      radius: Math.round(radius * 10) / 10,
      depth: Math.round(depth * 100) / 100,
    });
    if (this._simInitialized && depth >= 0.45) {
      this._emitAudioEvent({
        kind: 'crater_impact',
        size: radius >= 3.5 ? 'large' : 'small',
        wx,
        wz,
      });
    }
  }

  _getBlastProfile(entity) {
    if (!entity) return 'heavy_armor';
    if (entity.kind === 'building') {
      const def = BUILDINGS[entity.type];
      if (
        def?.volatileOnDeath ||
        entity.type === 'refinery' ||
        entity.type === 'silo' ||
        entity.type === 'superweapon' ||
        entity.type === 'tech'
      ) {
        return 'crystal_vitrix';
      }
      if (entity.type === 'emptower' || entity.type === 'obelisk' || entity.type === 'radar') {
        return 'emp_plasma';
      }
      if (entity.type === 'power' || entity.type === 'factory' || entity.type === 'extractor') {
        return 'fuel_thermobaric';
      }
      return 'heavy_armor';
    }
    if (entity.flying || entity.type === 'gunship') return 'air_crash';
    if (entity.category === 'droid') return 'cyber_droid';
    if (entity.type === 'flamer') return 'fuel_thermobaric';
    if (entity.type === 'empwalker' || entity.type === 'emp_walker' || entity.type === 'railgun') return 'emp_plasma';
    if (entity.type === 'harvester') return 'crystal_vitrix';
    return 'heavy_armor';
  }

  _applyCollateralAoE(wx, wz, radius, damage, attacker = null, excludeId = null, empDuration = 0) {
    if (radius <= 0 || this._collateralDepth >= 4) return;
    this._collateralDepth++;
    try {
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || u.id === excludeId) continue;
        if (u.flying && empDuration <= 0) continue;
        const effR = radius + (u.radius || 0.5);
        const d = Math.hypot(u.x - wx, u.z - wz);
        if (d <= effR) {
          const falloff = 1.0 - 0.5 * clamp(d / effR, 0, 1);
          if (empDuration > 0) {
            u.empTimer = Math.max(u.empTimer || 0, empDuration);
          }
          if (damage > 0) {
            this.damageUnit(u, damage * falloff, attacker);
          }
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.id === excludeId) continue;
        const effR = radius + Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - wx, b.z - wz);
        if (d <= effR) {
          const falloff = 1.0 - 0.5 * clamp(d / effR, 0, 1);
          if (empDuration > 0) {
            b.empTimer = Math.max(b.empTimer || 0, empDuration * 0.8);
          }
          if (damage > 0) {
            this.damageBuilding(b, damage * 0.75 * falloff, attacker);
          }
        }
      }
      this._damageGroundTrafficInRadius(wx, wz, radius + 0.8, damage);
    } finally {
      this._collateralDepth--;
    }
  }

  _initAmbientCity() {
    const rng = this._ambientRng;
    this.hoverTraffic.length = 0;
    this.groundTraffic.length = 0;
    this.civilians.length = 0;
    this._roadSpawnTiles.length = 0;

    // 1. 720 miniature Flying Hover-Cars: ~85% concentrated in multi-plane city-center orbits & canyon shuttles,
    //    ~15% sparse inter-city commuter airways flying cleanly between urban hubs
    const halfWorld = WORLD_SIZE * 0.5;
    const rawDistricts = Array.isArray(this.map?.urbanDistricts) ? this.map.urbanDistricts : [];
    const allHubs =
      rawDistricts.length > 0
        ? rawDistricts.map((d) => ({
            kind: d.kind,
            hx: clamp((d.cx + 0.5) * TILE_SIZE, 18, WORLD_SIZE - 18),
            hz: clamp((d.cz + 0.5) * TILE_SIZE, 18, WORLD_SIZE - 18),
            rWorld: Math.max(18, (d.radius || 16) * TILE_SIZE),
          }))
        : [{ kind: 'megacity_core', hx: halfWorld, hz: halfWorld, rWorld: 38 }];
    const megaHubs = allHubs.filter((h) => h.kind === 'megacity_core');
    const secondaryHubs = allHubs.filter((h) => h.kind !== 'megacity_core');
    const hoverCount = 720;

    const pickWeightedHub = (preferMegaBias = 0.82) => {
      if (megaHubs.length > 0 && (secondaryHubs.length === 0 || rng.next() < preferMegaBias)) {
        return megaHubs[rng.int(0, megaHubs.length - 1)];
      }
      return allHubs[rng.int(0, allHubs.length - 1)];
    };

    const shuttleAngles = [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, (2 * Math.PI) / 3, (3 * Math.PI) / 4];

    for (let i = 0; i < hoverCount; i++) {
      const tier = i < 240 ? 0 : i < 500 ? 1 : 2;
      const roleBucket = (i * 7 + (i >> 3)) % 20;
      const isRing = roleBucket < 12; // ~60%: heavy multi-plane city-core orbital rings
      const isShuttle = roleBucket >= 12 && roleBucket < 17; // ~25%: dense city canyon shuttles
      // else ~15%: sparse inter-city commuter airways between districts

      const alt = tier === 0 ? rng.range(2.1, 3.4) : tier === 1 ? rng.range(4.2, 6.8) : rng.range(7.8, 12.8);
      const speed = tier === 0 ? rng.range(6.8, 9.6) : tier === 1 ? rng.range(10.5, 14.5) : rng.range(15.0, 21.0);
      const scale = tier === 0 ? rng.range(0.76, 1.0) : tier === 1 ? rng.range(0.8, 1.08) : rng.range(0.78, 1.12);
      const bobAmp = tier === 0 ? 0.08 : tier === 1 ? 0.14 : 0.22;

      if (isRing) {
        const hub = pickWeightedHub(0.8);
        const ringDir = i % 2 === 0 ? 1 : -1;
        const rx = clamp(hub.rWorld * rng.range(0.24, 1.0), 7.5, hub.rWorld * 1.02);
        const rz = clamp(rx * rng.range(0.72, 1.28), 7.5, hub.rWorld * 1.05);
        const ringRadius = (rx + rz) * 0.5;
        const ringAngle = rng.range(0, Math.PI * 2);
        const rot = rng.range(0, Math.PI);
        const ringCos = Math.cos(rot);
        const ringSin = Math.sin(rot);
        const ringOmega = (ringDir * speed) / Math.max(8, ringRadius);

        const lx = Math.cos(ringAngle) * rx;
        const lz = Math.sin(ringAngle) * rz;
        const dlx = -Math.sin(ringAngle) * rx * ringOmega;
        const dlz = Math.cos(ringAngle) * rz * ringOmega;
        const x = clamp(hub.hx + lx * ringCos - lz * ringSin, 6, WORLD_SIZE - 6);
        const z = clamp(hub.hz + lx * ringSin + lz * ringCos, 6, WORLD_SIZE - 6);
        const vx = dlx * ringCos - dlz * ringSin;
        const vz = dlx * ringSin + dlz * ringCos;

        this.hoverTraffic.push({
          x,
          y: alt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'city_ring',
          _baseY: alt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _waveAmp: tier === 0 ? rng.range(0.12, 0.28) : rng.range(0.32, 0.92),
          _hx: hub.hx,
          _hz: hub.hz,
          _rx: rx,
          _rz: rz,
          _ringRadius: ringRadius,
          _ringAngle: ringAngle,
          _ringOmega: ringOmega,
          _ringCos: ringCos,
          _ringSin: ringSin,
        });
      } else if (isShuttle) {
        const hub = pickWeightedHub(0.85);
        const baseAng = shuttleAngles[rng.int(0, shuttleAngles.length - 1)] + (i % 2 === 0 ? 0 : Math.PI);
        const ux = Math.cos(baseAng);
        const uz = Math.sin(baseAng);
        const px = -uz;
        const pz = ux;
        const halfSpan = hub.rWorld * rng.range(0.62, 1.02);
        const laneOff = rng.range(-hub.rWorld * 0.72, hub.rWorld * 0.72);
        const pos = rng.range(-halfSpan, halfSpan);
        const x = clamp(hub.hx + ux * pos + px * laneOff, 6, WORLD_SIZE - 6);
        const z = clamp(hub.hz + uz * pos + pz * laneOff, 6, WORLD_SIZE - 6);
        const vx = ux * speed;
        const vz = uz * speed;

        this.hoverTraffic.push({
          x,
          y: alt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'city_shuttle',
          _baseY: alt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _hx: hub.hx + px * laneOff,
          _hz: hub.hz + pz * laneOff,
          _ux: ux,
          _uz: uz,
          _pos: pos,
          _halfSpan: halfSpan,
          _speed: speed,
          _ringRadius: 0,
        });
      } else {
        // Sparse inter-city commuters gliding directly between urban hubs (mostly mid/high plane)
        const commAlt = tier === 0 ? rng.range(3.6, 5.2) : alt;
        const hubA = pickWeightedHub(0.75);
        let hubB = hubA;
        if (allHubs.length > 1) {
          for (let tries = 0; tries < 6 && hubB === hubA; tries++) {
            hubB = allHubs[rng.int(0, allHubs.length - 1)];
          }
          if (hubB === hubA) {
            hubB = allHubs[(allHubs.indexOf(hubA) + 1) % allHubs.length];
          }
        }
        const dirSign = i % 2 === 0 ? 1 : -1;
        const rawDx = hubB.hx - hubA.hx;
        const rawDz = hubB.hz - hubA.hz;
        const segLen = Math.max(16, Math.hypot(rawDx, rawDz));
        const ux = rawDx / segLen;
        const uz = rawDz / segLen;
        const px = -uz;
        const pz = ux;
        const laneOff = dirSign * rng.range(1.6, 4.2);
        const ax = hubA.hx + px * laneOff;
        const az = hubA.hz + pz * laneOff;
        const bx = hubB.hx + px * laneOff;
        const bz = hubB.hz + pz * laneOff;
        const tProg = rng.next();
        const x = clamp(lerp(ax, bx, tProg), 6, WORLD_SIZE - 6);
        const z = clamp(lerp(az, bz, tProg), 6, WORLD_SIZE - 6);
        const vx = ux * dirSign * speed;
        const vz = uz * dirSign * speed;

        this.hoverTraffic.push({
          x,
          y: commAlt,
          z,
          yaw: Math.atan2(vx, vz),
          vx,
          vz,
          scale,
          colorStyle: rng.int(0, 9),
          tier,
          _mode: 'commuter',
          _baseY: commAlt,
          _bobAmp: bobAmp,
          _bobSeed: rng.range(0, Math.PI * 2),
          _ax: ax,
          _az: az,
          _dx: bx - ax,
          _dz: bz - az,
          _segLen: segLen,
          _tProg: tProg,
          _tRate: (dirSign * speed) / segLen,
          _ringRadius: 0,
        });
      }
    }

    // Collect valid asphalt road tiles with at least one adjacent asphalt tile (outside spawn build zones)
    const spawns = this.map.spawns || [];
    const spawnBounds = spawns.map((s) => getSpawnZoneBounds(s));
    const inSpawnZone = (tx, tz) => {
      for (let i = 0; i < spawnBounds.length; i++) {
        const b = spawnBounds[i];
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) return true;
      }
      return false;
    };

    const isRoadTile = (tx, tz) => {
      if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
      const idx = tz * MAP_SIZE + tx;
      return this.map.biomes[idx] === BIOME.ASPHALT && this.map.walkGrid[idx] === 1;
    };

    const sidewalkTiles = [];

    for (let tz = 3; tz < MAP_SIZE - 3; tz++) {
      for (let tx = 3; tx < MAP_SIZE - 3; tx++) {
        if (inSpawnZone(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        const biome = this.map.biomes[idx];
        if (biome === BIOME.ASPHALT && this.map.walkGrid[idx] === 1) {
          let hasNext = false;
          for (let d = 0; d < 4; d++) {
            if (isRoadTile(tx + CARDINAL_DIRS[d][0], tz + CARDINAL_DIRS[d][1])) {
              hasNext = true;
              break;
            }
          }
          if (hasNext) this._roadSpawnTiles.push([tx, tz]);
        } else if (biome === BIOME.DIRT && this.pathfinder.isTileWalkable(tx, tz)) {
          let adjUrbanOrRoad = false;
          for (let d = 0; d < 4; d++) {
            const nx = tx + CARDINAL_DIRS[d][0];
            const nz = tz + CARDINAL_DIRS[d][1];
            const nIdx = nz * MAP_SIZE + nx;
            if (this.map.biomes[nIdx] === BIOME.ASPHALT || this.pathfinder.propGrid[nIdx] === 1) {
              adjUrbanOrRoad = true;
              break;
            }
          }
          if (adjUrbanOrRoad) sidewalkTiles.push([tx, tz]);
        }
      }
    }

    // 2. 680 miniature Ground Cars aligned to two-way BIOME.ASPHALT lanes (0.28..0.44 tile right-hand offset)
    const roadCount = this._roadSpawnTiles.length;
    const groundCount = roadCount > 0 ? 680 : 0;
    for (let i = 0; i < groundCount; i++) {
      const tileIdx = Math.floor(((i + 0.5) / groundCount) * roadCount) % roadCount;
      const pick = this._roadSpawnTiles[tileIdx];
      const tx = pick[0];
      const tz = pick[1];
      let nCount = 0;
      let n0x = tx,
        n0z = tz,
        n1x = tx,
        n1z = tz,
        n2x = tx,
        n2z = tz,
        n3x = tx,
        n3z = tz;
      for (let d = 0; d < 4; d++) {
        const nx = tx + CARDINAL_DIRS[d][0];
        const nz = tz + CARDINAL_DIRS[d][1];
        if (isRoadTile(nx, nz)) {
          if (nCount === 0) {
            n0x = nx;
            n0z = nz;
          } else if (nCount === 1) {
            n1x = nx;
            n1z = nz;
          } else if (nCount === 2) {
            n2x = nx;
            n2z = nz;
          } else {
            n3x = nx;
            n3z = nz;
          }
          nCount++;
        }
      }
      const chosenDir = nCount > 0 ? rng.int(0, nCount - 1) : 0;
      const nextTx = chosenDir === 0 ? n0x : chosenDir === 1 ? n1x : chosenDir === 2 ? n2x : n3x;
      const nextTz = chosenDir === 0 ? n0z : chosenDir === 1 ? n1z : chosenDir === 2 ? n2z : n3z;
      const dtx = Math.sign(nextTx - tx);
      const dtz = Math.sign(nextTz - tz);
      const laneOffset = rng.range(0.28, 0.44) * TILE_SIZE;
      const stagger = rng.range(0.0, 0.85);
      const wx = clamp((tx + 0.5 + dtx * stagger) * TILE_SIZE - dtz * laneOffset, 2.0, WORLD_SIZE - 2.0);
      const wz = clamp((tz + 0.5 + dtz * stagger) * TILE_SIZE + dtx * laneOffset, 2.0, WORLD_SIZE - 2.0);
      this.groundTraffic.push({
        x: wx,
        y: this.map.getHeightAtWorld(wx, wz),
        z: wz,
        yaw: Math.atan2(dtx, dtz),
        tx,
        tz,
        nextTx,
        nextTz,
        laneOffset,
        speed: rng.range(3.2, 5.8),
        scale: rng.range(1.18, 1.48),
        colorStyle: rng.int(0, 9),
        alive: true,
        respawnTimer: 0,
        _pauseTimer: 0,
      });
    }

    // 3. 480 miniature Pedestrian Civilians bustling on walkable sidewalks, plazas & crosswalk edges
    const civPool = sidewalkTiles.length > 0 ? sidewalkTiles : this._roadSpawnTiles;
    const civCount = civPool.length > 0 ? 480 : 0;
    for (let i = 0; i < civCount; i++) {
      const pick = civPool[rng.int(0, civPool.length - 1)];
      const tx = pick[0];
      const tz = pick[1];
      const wx = clamp((tx + 0.5) * TILE_SIZE + rng.range(-0.62, 0.62), 3, WORLD_SIZE - 3);
      const wz = clamp((tz + 0.5) * TILE_SIZE + rng.range(-0.62, 0.62), 3, WORLD_SIZE - 3);
      const ang = rng.range(0, Math.PI * 2);
      const spd = rng.range(1.1, 1.75);
      this.civilians.push({
        x: wx,
        y: this.map.getHeightAtWorld(wx, wz),
        z: wz,
        yaw: ang,
        vx: Math.sin(ang) * spd,
        vz: Math.cos(ang) * spd,
        speed: spd,
        scale: rng.range(0.84, 1.14),
        colorStyle: rng.int(0, 9),
        bobPhase: rng.range(0, Math.PI * 2),
        panicking: false,
        panicTimer: 0,
        _baseSpeed: spd,
        _turnTimer: rng.range(2.5, 6.5),
      });
    }
  }

  _alertCivilians(wx, wz, radius = 18) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || this.civilians.length === 0) return;
    const r2 = radius * radius;
    for (let i = 0; i < this.civilians.length; i++) {
      const c = this.civilians[i];
      const dx = c.x - wx;
      const dz = c.z - wz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= r2) {
        const d = Math.sqrt(d2);
        const nx = d > 0.01 ? dx / d : Math.sin(c.bobPhase);
        const nz = d > 0.01 ? dz / d : Math.cos(c.bobPhase);
        c.panicking = true;
        c.panicTimer = 5.0;
        c.speed = 4.5;
        c.vx = nx * 4.5;
        c.vz = nz * 4.5;
        c.yaw = Math.atan2(c.vx, c.vz);
      }
    }
  }

  _damageGroundTrafficInRadius(wx, wz, radius, dmg) {
    if (dmg < 15 || this.groundTraffic.length === 0) return;
    const hitR = radius + 0.9;
    const hitR2 = hitR * hitR;
    for (let i = 0; i < this.groundTraffic.length; i++) {
      const car = this.groundTraffic[i];
      if (!car.alive) continue;
      const dx = car.x - wx;
      const dz = car.z - wz;
      if (dx * dx + dz * dz <= hitR2) {
        car.alive = false;
        car.respawnTimer = 18.0 + this._ambientRng.range(0, 12.0);
        this.pushEffect({
          type: 'explosion',
          blastProfile: 'fuel_thermobaric',
          toxic: false,
          x: car.x,
          y: car.y + 0.5,
          z: car.z,
          radius: 2.6,
          big: false,
          shake: 0.36,
          life: 0.65,
          maxLife: 0.65,
        });
        this.pushAudioEvent('explosion', { x: car.x, z: car.z, radius: 2.6, big: false });
        this._alertCivilians(car.x, car.z, 16);
      }
    }
  }

  _updateAmbientCity(dt) {
    const rng = this._ambientRng;
    const minBound = 6.0;
    const maxBound = WORLD_SIZE - 6.0;
    const biomes = this.map.biomes;
    const walkGrid = this.map.walkGrid;
    const buildingGrid = this.pathfinder.buildingGrid;
    const craterDepth = this.map.craterDepth;
    const unitMask = this._ambientUnitMask;

    // Stamp live ground units into O(1) occupancy mask once per tick (zero nested loops!)
    unitMask.fill(0);
    for (let uIdx = 0; uIdx < this.units.length; uIdx++) {
      const u = this.units[uIdx];
      if (!u || u.hp <= 0 || u.flying) continue;
      const utx = clamp(Math.floor(u.x / TILE_SIZE), 1, MAP_SIZE - 2);
      const utz = clamp(Math.floor(u.z / TILE_SIZE), 1, MAP_SIZE - 2);
      const base = utz * MAP_SIZE + utx;
      unitMask[base] = 1;
      unitMask[base - 1] = 1;
      unitMask[base + 1] = 1;
      unitMask[base - MAP_SIZE] = 1;
      unitMask[base + MAP_SIZE] = 1;
    }

    // 1. Multi-plane city-center flying hover-cars + sparse inter-city commuter airways (zero allocations)
    for (let i = 0; i < this.hoverTraffic.length; i++) {
      const h = this.hoverTraffic[i];
      if (h._mode === 'city_ring') {
        h._ringAngle += h._ringOmega * dt;
        const cosA = Math.cos(h._ringAngle);
        const sinA = Math.sin(h._ringAngle);
        const lx = cosA * h._rx;
        const lz = sinA * h._rz;
        const dlx = -sinA * h._rx * h._ringOmega;
        const dlz = cosA * h._rz * h._ringOmega;
        h.x = clamp(h._hx + lx * h._ringCos - lz * h._ringSin, minBound, maxBound);
        h.z = clamp(h._hz + lx * h._ringSin + lz * h._ringCos, minBound, maxBound);
        h.vx = dlx * h._ringCos - dlz * h._ringSin;
        h.vz = dlx * h._ringSin + dlz * h._ringCos;
        h.yaw = Math.atan2(h.vx, h.vz);
        h.y =
          h._baseY +
          Math.sin(h._ringAngle * 2.0 + h._bobSeed) * (h._waveAmp || 0.3) +
          Math.sin(this.time * 1.4 + h._bobSeed) * (h._bobAmp || 0.12);
      } else if (h._mode === 'city_shuttle') {
        h._pos += h._speed * dt;
        if (h._pos > h._halfSpan) h._pos -= h._halfSpan * 2.0;
        h.x = clamp(h._hx + h._ux * h._pos, minBound, maxBound);
        h.z = clamp(h._hz + h._uz * h._pos, minBound, maxBound);
        h.y = h._baseY + Math.sin(this.time * 1.6 + h._bobSeed) * (h._bobAmp || 0.12);
      } else if (h._mode === 'commuter') {
        h._tProg += h._tRate * dt;
        if (h._tProg > 1.0) h._tProg -= 1.0;
        else if (h._tProg < 0.0) h._tProg += 1.0;
        h.x = clamp(h._ax + h._dx * h._tProg, minBound, maxBound);
        h.z = clamp(h._az + h._dz * h._tProg, minBound, maxBound);
        h.y = h._baseY + Math.sin(this.time * 1.2 + h._bobSeed) * (h._bobAmp || 0.14);
      } else {
        h.x += h.vx * dt;
        h.z += h.vz * dt;
        if (h.x > maxBound) h.x = minBound;
        else if (h.x < minBound) h.x = maxBound;
        if (h.z > maxBound) h.z = minBound;
        else if (h.z < minBound) h.z = maxBound;
        h.y = h._baseY + Math.sin(this.time * 1.4 + h._bobSeed) * (h._bobAmp || 0.12);
      }
    }

    // 2. Two-way lane-offset ground cars following BIOME.ASPHALT network (O(1) unit yielding, zero allocations)
    const isAsphalt = (tx, tz) => {
      if (tx < 2 || tx >= MAP_SIZE - 2 || tz < 2 || tz >= MAP_SIZE - 2) return false;
      const idx = tz * MAP_SIZE + tx;
      return biomes[idx] === BIOME.ASPHALT && walkGrid[idx] === 1 && buildingGrid[idx] === 0;
    };

    for (let i = 0; i < this.groundTraffic.length; i++) {
      const car = this.groundTraffic[i];
      if (!car.alive) {
        car.respawnTimer -= dt;
        if (car.respawnTimer <= 0 && this._roadSpawnTiles.length > 0) {
          const pick = this._roadSpawnTiles[rng.int(0, this._roadSpawnTiles.length - 1)];
          const rtx = pick[0];
          const rtz = pick[1];
          car.tx = rtx;
          car.tz = rtz;
          car.nextTx = rtx;
          car.nextTz = rtz;
          for (let d = 0; d < 4; d++) {
            const nx = rtx + CARDINAL_DIRS[d][0];
            const nz = rtz + CARDINAL_DIRS[d][1];
            if (isAsphalt(nx, nz)) {
              car.nextTx = nx;
              car.nextTz = nz;
              break;
            }
          }
          const dtx = Math.sign(car.nextTx - car.tx);
          const dtz = Math.sign(car.nextTz - car.tz);
          const laneOff = car.laneOffset ?? GROUND_LANE_OFFSET;
          car.x = clamp((rtx + 0.5) * TILE_SIZE - dtz * laneOff, 2.0, WORLD_SIZE - 2.0);
          car.z = clamp((rtz + 0.5) * TILE_SIZE + dtx * laneOff, 2.0, WORLD_SIZE - 2.0);
          car.y = this.map.getHeightAtWorld(car.x, car.z);
          car.yaw = Math.atan2(dtx, dtz);
          car.alive = true;
          car._pauseTimer = 0;
        }
        continue;
      }

      // Check for deep crater ahead -> reverse cleanly
      const nextIdx = car.nextTz * MAP_SIZE + car.nextTx;
      if ((craterDepth && craterDepth[nextIdx] > 0.35) || !isAsphalt(car.nextTx, car.nextTz)) {
        const prevTx = car.tx;
        const prevTz = car.tz;
        car.tx = car.nextTx;
        car.tz = car.nextTz;
        car.nextTx = prevTx;
        car.nextTz = prevTz;
        if (!isAsphalt(car.nextTx, car.nextTz)) {
          car.nextTx = car.tx;
          car.nextTz = car.tz;
        }
      }

      // O(1) tile lookup to smoothly yield for combat units on the tile ahead
      const curCheckIdx = car.nextTz * MAP_SIZE + car.nextTx;
      if (unitMask[curCheckIdx] !== 0) {
        car._pauseTimer = 0.25;
        continue;
      }
      if (car._pauseTimer > 0) {
        car._pauseTimer = Math.max(0, car._pauseTimer - dt);
        continue;
      }

      const dirX = Math.sign(car.nextTx - car.tx);
      const dirZ = Math.sign(car.nextTz - car.tz);
      const laneOff = car.laneOffset ?? GROUND_LANE_OFFSET;
      const targetX = clamp((car.nextTx + 0.5) * TILE_SIZE - dirZ * laneOff, 2.0, WORLD_SIZE - 2.0);
      const targetZ = clamp((car.nextTz + 0.5) * TILE_SIZE + dirX * laneOff, 2.0, WORLD_SIZE - 2.0);
      const dx = targetX - car.x;
      const dz = targetZ - car.z;
      const dist = Math.hypot(dx, dz);

      if (dist <= 0.34 || (car.nextTx === car.tx && car.nextTz === car.tz)) {
        const curTx = car.nextTx;
        const curTz = car.nextTz;

        let straightTx = -1,
          straightTz = -1;
        let backTx = -1,
          backTz = -1;
        let turn0Tx = -1,
          turn0Tz = -1;
        let turn1Tx = -1,
          turn1Tz = -1;
        let turnCount = 0;

        for (let d = 0; d < 4; d++) {
          const ddx = CARDINAL_DIRS[d][0];
          const ddz = CARDINAL_DIRS[d][1];
          const ntx = curTx + ddx;
          const ntz = curTz + ddz;
          if (!isAsphalt(ntx, ntz)) continue;
          const nIdx = ntz * MAP_SIZE + ntx;
          if (craterDepth && craterDepth[nIdx] > 0.35) continue;
          if (ddx === dirX && ddz === dirZ) {
            straightTx = ntx;
            straightTz = ntz;
          } else if (ddx === -dirX && ddz === -dirZ) {
            backTx = ntx;
            backTz = ntz;
          } else {
            if (turnCount === 0) {
              turn0Tx = ntx;
              turn0Tz = ntz;
            } else {
              turn1Tx = ntx;
              turn1Tz = ntz;
            }
            turnCount++;
          }
        }

        let chosenTx = curTx;
        let chosenTz = curTz;
        if (straightTx >= 0 && (turnCount === 0 || rng.next() < 0.74)) {
          chosenTx = straightTx;
          chosenTz = straightTz;
        } else if (turnCount > 0) {
          if (turnCount === 1 || rng.next() < 0.5) {
            chosenTx = turn0Tx;
            chosenTz = turn0Tz;
          } else {
            chosenTx = turn1Tx;
            chosenTz = turn1Tz;
          }
        } else if (straightTx >= 0) {
          chosenTx = straightTx;
          chosenTz = straightTz;
        } else if (backTx >= 0) {
          chosenTx = backTx;
          chosenTz = backTz;
        }

        car.tx = curTx;
        car.tz = curTz;
        car.nextTx = chosenTx;
        car.nextTz = chosenTz;
      } else {
        const step = Math.min(dist, car.speed * dt);
        car.x = clamp(car.x + (dx / dist) * step, 2.0, WORLD_SIZE - 2.0);
        car.z = clamp(car.z + (dz / dist) * step, 2.0, WORLD_SIZE - 2.0);
        car.y = this.map.getHeightAtWorld(car.x, car.z);
        const desiredYaw = Math.atan2(dx, dz);
        car.yaw = lerpAngle(car.yaw, desiredYaw, clamp(10.0 * dt, 0, 1));
      }
    }

    // 3. Pedestrians strolling sidewalks & sprinting away when panicking (zero allocations)
    for (let i = 0; i < this.civilians.length; i++) {
      const c = this.civilians[i];
      if (c.panicking) {
        c.panicTimer -= dt;
        c.speed = 4.5;
        if (c.panicTimer <= 0) {
          c.panicking = false;
          c.panicTimer = 0;
          c.speed = c._baseSpeed;
          const vLen = Math.hypot(c.vx, c.vz) || 1;
          c.vx = (c.vx / vLen) * c.speed;
          c.vz = (c.vz / vLen) * c.speed;
        }
      } else {
        c._turnTimer -= dt;
        if (c._turnTimer <= 0) {
          c._turnTimer = rng.range(3.0, 7.0);
          const ang = c.yaw + rng.range(-1.2, 1.2);
          c.vx = Math.sin(ang) * c.speed;
          c.vz = Math.cos(ang) * c.speed;
        }
      }

      const nx = clamp(c.x + c.vx * dt, 3.0, WORLD_SIZE - 3.0);
      const nz = clamp(c.z + c.vz * dt, 3.0, WORLD_SIZE - 3.0);
      const nTx = clamp(Math.floor(nx / TILE_SIZE), 0, MAP_SIZE - 1);
      const nTz = clamp(Math.floor(nz / TILE_SIZE), 0, MAP_SIZE - 1);
      const nIdx = nTz * MAP_SIZE + nTx;
      const nBiome = biomes[nIdx];
      const canStep =
        this.pathfinder.isTileWalkable(nTx, nTz) && nBiome !== BIOME.SEEP && (c.panicking || nBiome !== BIOME.ASPHALT);

      if (canStep) {
        c.x = nx;
        c.z = nz;
        c.y = this.map.getHeightAtWorld(c.x, c.z);
      } else {
        const turnAng = c.yaw + (rng.next() < 0.5 ? 1.57 : -1.57) + rng.range(-0.4, 0.4);
        c.vx = Math.sin(turnAng) * c.speed;
        c.vz = Math.cos(turnAng) * c.speed;
      }

      c.yaw = Math.atan2(c.vx, c.vz);
      c.bobPhase += dt * (c.panicking ? 15.0 : 8.5);
    }
  }

  _initStartingForces() {
    const spawns = this.map.spawns || [];
    const teamCount = Math.min(this.teams.length, spawns.length);
    const centerTile = MAP_SIZE * 0.5;
    const yw = BUILDINGS.yard?.w || 4;
    const yh = BUILDINGS.yard?.h || 4;
    const rw = BUILDINGS.refinery?.w || 4;
    const rh = BUILDINGS.refinery?.h || 3;

    for (let team = 0; team < teamCount; team++) {
      const spawn = spawns[team];
      if (!spawn) continue;

      // Construction Yard (BUILDINGS.yard.w x BUILDINGS.yard.h, e.g. 4x4) centered at spawn
      const yardTx = clamp(spawn.tx - Math.floor(yw / 2), 1, MAP_SIZE - yw - 1);
      const yardTz = clamp(spawn.tz - Math.floor(yh / 2), 1, MAP_SIZE - yh - 1);
      this.placeBuilding(team, 'yard', yardTx, yardTz, { free: true, instant: true });

      // Starting Refinery (BUILDINGS.refinery.w x BUILDINGS.refinery.h, e.g. 4x3) adjacent without overlapping Yard
      const isClassic2P = teamCount === 2 && (team === 0 || team === 1);
      const dxCenter = centerTile - spawn.tx;
      const dzCenter = centerTile - spawn.tz;
      const dLen = Math.hypot(dxCenter, dzCenter) || 1;
      const ux = dxCenter / dLen;
      const uz = dzCenter / dLen;

      let refPlaced = null;
      const midTz = clamp(spawn.tz - Math.floor(rh / 2), 1, MAP_SIZE - rh - 1);
      const midTx = clamp(spawn.tx - Math.floor(rw / 2), 1, MAP_SIZE - rw - 1);
      if (isClassic2P) {
        const refTx = team === 0 ? spawn.tx + Math.ceil(yw / 2) + 1 : spawn.tx - Math.floor(yw / 2) - 1 - rw;
        refPlaced = this.placeBuilding(team, 'refinery', refTx, midTz, { free: true, instant: true });
      }
      if (!refPlaced) {
        // General N-player & obstructed fallback: probe non-overlapping slots around Yard
        const rightTx = yardTx + yw + 1;
        const leftTx = yardTx - 1 - rw;
        const downTz = yardTz + yh + 1;
        const upTz = yardTz - 1 - rh;
        const prefTx = ux >= 0 ? rightTx : leftTx;
        const altTx = ux >= 0 ? leftTx : rightTx;
        const prefTz = uz >= 0 ? downTz : upTz;
        const altTz = uz >= 0 ? upTz : downTz;
        const offsets = [
          [prefTx, midTz],
          [midTx, prefTz],
          [prefTx, yardTz],
          [yardTx, prefTz],
          [altTx, midTz],
          [midTx, altTz],
          [prefTx, prefTz],
          [altTx, prefTz],
          [prefTx, altTz],
        ];
        for (let oi = 0; oi < offsets.length && !refPlaced; oi++) {
          const rx = offsets[oi][0];
          const rz = offsets[oi][1];
          refPlaced = this.placeBuilding(team, 'refinery', rx, rz, { free: true, instant: true });
        }
        if (!refPlaced) {
          for (let r = 3; r <= 9 && !refPlaced; r++) {
            for (let dz = -r; dz <= r && !refPlaced; dz++) {
              for (let dx = -r; dx <= r && !refPlaced; dx++) {
                if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                refPlaced = this.placeBuilding(team, 'refinery', spawn.tx + dx, spawn.tz + dz, {
                  free: true,
                  instant: true,
                });
              }
            }
          }
        }
      }

      // Starting escort units (2 Enforcer Droids + 1 Recon Buggy) placed outside BOTH Yard & Refinery footprints
      const yaw = Math.atan2(ux, uz);
      const px = -uz;
      const pz = ux;
      const isClearEscortPos = (wx, wz, pad = 1.2) => {
        const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
        if (this.map?.walkGrid && this.map.walkGrid[tz * MAP_SIZE + tx] !== 1) return false;
        for (let bi = 0; bi < this.buildings.length; bi++) {
          const b = this.buildings[bi];
          if (!b || b.team !== team || b.hp <= 0) continue;
          const minX = b.tx * TILE_SIZE - pad;
          const maxX = (b.tx + b.w) * TILE_SIZE + pad;
          const minZ = b.tz * TILE_SIZE - pad;
          const maxZ = (b.tz + b.h) * TILE_SIZE + pad;
          if (wx >= minX && wx <= maxX && wz >= minZ && wz <= maxZ) return false;
        }
        return true;
      };
      const resolveClearEscortPos = (wx, wz) => {
        const cx0 = clamp(wx, 4, WORLD_SIZE - 4);
        const cz0 = clamp(wz, 4, WORLD_SIZE - 4);
        if (isClearEscortPos(cx0, cz0)) return [cx0, cz0];
        for (let step = 1; step <= 8; step++) {
          const d = step * TILE_SIZE;
          const probes = [
            [cx0 + ux * d, cz0 + uz * d],
            [cx0 + px * d, cz0 + pz * d],
            [cx0 - px * d, cz0 - pz * d],
            [cx0 + (ux + px) * d * 0.75, cz0 + (uz + pz) * d * 0.75],
            [cx0 + (ux - px) * d * 0.75, cz0 + (uz - pz) * d * 0.75],
          ];
          for (let pi = 0; pi < probes.length; pi++) {
            const cx = clamp(probes[pi][0], 4, WORLD_SIZE - 4);
            const cz = clamp(probes[pi][1], 4, WORLD_SIZE - 4);
            if (isClearEscortPos(cx, cz)) return [cx, cz];
          }
        }
        return [cx0, cz0];
      };

      const fx = clamp((spawn.tx + ux * 6.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
      const fz = clamp((spawn.tz + uz * 6.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
      const [d1x, d1z] = resolveClearEscortPos(fx - px * 1.4, fz - pz * 1.4);
      const [d2x, d2z] = resolveClearEscortPos(fx + px * 1.4, fz + pz * 1.4);
      const [scx, scz] = resolveClearEscortPos(fx + ux * 2.2, fz + uz * 2.2);

      this.spawnUnit(team, 'droid', d1x, d1z, yaw);
      this.spawnUnit(team, 'droid', d2x, d2z, yaw);
      this.spawnUnit(team, 'scout', scx, scz, yaw);
    }
  }

  _revealOpeningVista() {
    const lt = this.localTeam ?? 0;
    this.fog.update(this, lt);
    const spawnLocal = this.map.spawns?.[lt] || this.map.spawns?.[0];
    if (spawnLocal) {
      // Reveal 20-tile radius around local team's spawn
      this.fog.revealCircle(spawnLocal.tx + 0.5, spawnLocal.tz + 0.5, 20);

      // Reveal nearest bio-mineral Vitrix field
      let bestCrystal = null;
      let bestDist = Infinity;
      for (let i = 0; i < this.map.initialCrystals.length; i++) {
        const c = this.map.initialCrystals[i];
        const d = Math.hypot(c.tx - spawnLocal.tx, c.tz - spawnLocal.tz);
        if (d < bestDist) {
          bestDist = d;
          bestCrystal = c;
        }
      }
      if (bestCrystal) {
        this.fog.revealCircle(bestCrystal.tx + 0.5, bestCrystal.tz + 0.5, 10);
      }

      // Reveal nearest Salvage Relay
      let bestSalvage = null;
      let bestSalvageDist = Infinity;
      for (let i = 0; i < this.salvageNodes.length; i++) {
        const s = this.salvageNodes[i];
        const d = Math.hypot(s.tx - spawnLocal.tx, s.tz - spawnLocal.tz);
        if (d < bestSalvageDist) {
          bestSalvageDist = d;
          bestSalvage = s;
        }
      }
      if (bestSalvage) {
        this.fog.revealCircle(bestSalvage.tx + 0.5, bestSalvage.tz + 0.5, 9);
      }

      const localSat = this.orbitalSats?.[lt] || this.orbitalSat;
      if (localSat?.active) {
        this.fog.revealCircle(localSat.x / TILE_SIZE, localSat.z / TILE_SIZE, localSat.radiusTiles);
      }

      this.fog.syncTexData();
      this.fog.version++;
    }

    // Initialize fair per-team Fog of War for AI & non-local teams around their own spawn
    for (let t = 0; t < this.teams.length; t++) {
      if (t === lt) continue;
      const tFog = this.teamFogs?.[t];
      if (!tFog) continue;
      tFog.update(this, t);
      const sp = this.map.spawns?.[t];
      if (sp) tFog.revealCircle(sp.tx + 0.5, sp.tz + 0.5, 16);
      tFog.version++;
    }
  }

  getTeamFog(teamId = 0) {
    if (teamId === (this.localTeam ?? 0)) return this.fog;
    return this.teamFogs?.[teamId] || this.fog;
  }

  updateTeamFog(teamId = 0) {
    const lt = this.localTeam ?? 0;
    if (teamId === lt) {
      this._updateFog();
      return this.fog;
    }
    const tFog = this.teamFogs?.[teamId];
    if (!tFog) return this.fog;

    const N = tFog.grid.length;
    for (let i = 0; i < N; i++) {
      if (tFog.grid[i] === 2) tFog.grid[i] = 1;
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || !this.isAllyTeam(teamId, b.team)) continue;
      const sight = b.sight || BUILDINGS[b.type]?.sight || 8;
      tFog.revealCircle(b.tx + b.w * 0.5, b.tz + b.h * 0.5, sight);
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || !this.isAllyTeam(teamId, u.team)) continue;
      const sight = u.sight || UNITS[u.type]?.sight || 8;
      tFog.revealCircle(u.x / TILE_SIZE, u.z / TILE_SIZE, sight);
    }
    if (this.orbitalSats && this.orbitalSats.length > 0) {
      for (let t = 0; t < this.orbitalSats.length; t++) {
        const sat = this.orbitalSats[t];
        if (!sat || !sat.active || !this.isAllyTeam(teamId, t)) continue;
        const satR = this.teams[t]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles || 22;
        tFog.revealCircle(sat.x / TILE_SIZE, sat.z / TILE_SIZE, satR);
      }
    }
    if (this.reconZones.length > 0) {
      for (let i = 0; i < this.reconZones.length; i++) {
        const rz = this.reconZones[i];
        if (rz.life <= 0 || !this.isAllyTeam(teamId, rz.team)) continue;
        tFog.revealCircle(rz.tx + 0.5, rz.tz + 0.5, rz.radiusTiles);
      }
    }
    const stormActive = this.disasters?.activeDisaster?.type === 'ion_storm';
    if (this.worldMechanics?.techLandmarks) {
      for (let i = 0; i < this.worldMechanics.techLandmarks.length; i++) {
        const lm = this.worldMechanics.techLandmarks[i];
        if (lm && lm.type === 'overwatch_spire' && lm.owner >= 0 && this.isAllyTeam(teamId, lm.owner)) {
          tFog.revealCircle(lm.x / TILE_SIZE, lm.z / TILE_SIZE, stormActive ? 12 : lm.visionRadius || 24);
        }
      }
    }
    tFog.version++;
    return tFog;
  }

  _updateFog() {
    const lt = this.localTeam ?? 0;
    this.fog.update(this, lt);
    let extraReveal = false;

    // Shared allied Fog of War vision for localTeam's alliance partners
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team === lt || !this.isAllyTeam(lt, b.team)) continue;
      const sight = b.sight || BUILDINGS[b.type]?.sight || 8;
      this.fog.revealCircle(b.tx + b.w * 0.5, b.tz + b.h * 0.5, sight);
      extraReveal = true;
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.team === lt || !this.isAllyTeam(lt, u.team)) continue;
      const sight = u.sight || UNITS[u.type]?.sight || 8;
      this.fog.revealCircle(u.x / TILE_SIZE, u.z / TILE_SIZE, sight);
      extraReveal = true;
    }

    if (this.orbitalSats && this.orbitalSats.length > 0) {
      for (let t = 0; t < this.orbitalSats.length; t++) {
        const sat = this.orbitalSats[t];
        if (!sat || !sat.active || !this.isAllyTeam(lt, t)) continue;
        const satR = this.teams[t]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles || 22;
        this.fog.revealCircle(sat.x / TILE_SIZE, sat.z / TILE_SIZE, satR);
        extraReveal = true;
      }
    } else if (this.orbitalSat?.active) {
      const satR = this.teams[lt]?.research?.has('upg_sat_optics') ? 30 : this.orbitalSat.radiusTiles || 22;
      this.fog.revealCircle(this.orbitalSat.x / TILE_SIZE, this.orbitalSat.z / TILE_SIZE, satR);
      extraReveal = true;
    }

    if (this.reconZones.length > 0) {
      for (let i = 0; i < this.reconZones.length; i++) {
        const rz = this.reconZones[i];
        if (rz.life <= 0 || !this.isAllyTeam(lt, rz.team)) continue;
        this.fog.revealCircle(rz.tx + 0.5, rz.tz + 0.5, rz.radiusTiles);
        extraReveal = true;
      }
    }
    const stormActive = this.disasters?.activeDisaster?.type === 'ion_storm';
    if (this.worldMechanics?.techLandmarks) {
      for (let i = 0; i < this.worldMechanics.techLandmarks.length; i++) {
        const lm = this.worldMechanics.techLandmarks[i];
        if (lm && lm.type === 'overwatch_spire' && lm.owner >= 0 && this.isAllyTeam(lt, lm.owner)) {
          this.fog.revealCircle(lm.x / TILE_SIZE, lm.z / TILE_SIZE, stormActive ? 12 : lm.visionRadius || 24);
          extraReveal = true;
        }
      }
    }
    if (this.worldMechanics?.garrisons) {
      for (let i = 0; i < this.worldMechanics.garrisons.length; i++) {
        const g = this.worldMechanics.garrisons[i];
        if (g && !g.destroyed && g.owner >= 0 && this.isAllyTeam(lt, g.owner)) {
          this.fog.revealCircle(g.x / TILE_SIZE, g.z / TILE_SIZE, 7);
          extraReveal = true;
        }
      }
    }
    if (this.relics?.relics) {
      for (let i = 0; i < this.relics.relics.length; i++) {
        const r = this.relics.relics[i];
        if (r && (r.exposed || r.carrierId != null)) {
          this.fog.revealCircle(r.x / TILE_SIZE, r.z / TILE_SIZE, 3);
          extraReveal = true;
        }
      }
    }

    if (extraReveal) {
      this.fog.syncTexData();
      this.fog.version++;
    }

    // Enemy Detected radar ping: trigger when hostile units/buildings first enter live local vision
    if (this._simInitialized) {
      const grid = this.fog.grid;
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(lt, u.team)) continue;
        const tx = clamp(Math.floor(u.x / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(u.z / TILE_SIZE), 0, MAP_SIZE - 1);
        const visible = grid[tz * MAP_SIZE + tx] === 2;
        if (visible && !u.wasVisibleToLocal) {
          u.wasVisibleToLocal = true;
          this.pushAlertPing('enemy', u.x, u.z, 'ENEMY DETECTED', 'enemy_detected');
        } else if (!visible) {
          u.wasVisibleToLocal = false;
        }
      }
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(lt, b.team)) continue;
        const tx = clamp(Math.floor(b.x / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(b.z / TILE_SIZE), 0, MAP_SIZE - 1);
        const visible = grid[tz * MAP_SIZE + tx] === 2;
        if (visible && !b.wasVisibleToLocal) {
          b.wasVisibleToLocal = true;
          this.pushAlertPing('enemy', b.x, b.z, 'ENEMY DETECTED', 'enemy_detected');
        } else if (!visible) {
          b.wasVisibleToLocal = false;
        }
      }
    }
  }

  getTeam(team) {
    return this.teams[team];
  }

  getFaction(team) {
    return FACTIONS[this.teams[team]?.faction] || FACTIONS.ironbloom;
  }

  hasPrereqs(team, prereqs) {
    if (!prereqs || prereqs.length === 0) return true;
    const ts = this.teams[team];
    for (let i = 0; i < prereqs.length; i++) {
      const req = prereqs[i];
      if (RESEARCH[req]) {
        if (!ts?.research?.has(req)) return false;
        continue;
      }
      const has = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === req
      );
      if (!has) return false;
    }
    return true;
  }

  getWallTier(team) {
    const ts = this.teams[team];
    if (ts?.research?.has('upg_wall_t3')) return 3;
    if (ts?.research?.has('upg_wall_t2')) return 2;
    return 1;
  }

  _applyWallTierStats(b, tier) {
    if (!b) return;
    const def = BUILDINGS[b.type];
    if (!def || !def.isWall) return;
    const faction = this.getFaction(b.team);
    const tierHpMult = tier >= 3 ? 2.6 : tier === 2 ? 1.75 : 1.0;
    const oldMax = b.maxHp || Math.round(def.hp * faction.hpMult);
    const newMax = Math.round(def.hp * faction.hpMult * tierHpMult);
    b.wallTier = tier;
    if (newMax > oldMax) {
      b.hp = Math.min(newMax, (b.hp || oldMax) + (newMax - oldMax));
    } else if ((b.hp || 0) > newMax) {
      b.hp = newMax;
    }
    b.maxHp = newMax;

    if (b.type === 'wallturret' && def.weapon && b.weapon) {
      const tierDmgMult = tier >= 3 ? 1.25 : tier === 2 ? 1.15 : 1.0;
      const rangeBonus = tier >= 3 ? 2.0 : tier === 2 ? 1.0 : 0;
      b.weapon.damage = Math.round(def.weapon.damage * tierDmgMult);
      b.weapon.range = def.weapon.range + rangeBonus;
    }
  }

  _updateWallConnections() {
    const wallMap = new Map();
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      if (!BUILDINGS[b.type]?.isWall) continue;
      wallMap.set(`${b.team}:${b.tx},${b.tz}`, b);
    }
    for (const b of wallMap.values()) {
      let mask = 0;
      if (wallMap.has(`${b.team}:${b.tx},${b.tz - 1}`)) mask |= 1; // North (-Z)
      if (wallMap.has(`${b.team}:${b.tx + 1},${b.tz}`)) mask |= 2; // East (+X)
      if (wallMap.has(`${b.team}:${b.tx},${b.tz + 1}`)) mask |= 4; // South (+Z)
      if (wallMap.has(`${b.team}:${b.tx - 1},${b.tz}`)) mask |= 8; // West (-X)
      b.wallMask = mask;
    }
  }

  canAffordBuilding(team, type) {
    const ts = this.teams[team];
    const def = BUILDINGS[type];
    if (!ts || !def || !def.buildable) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    if (ts.credits < this.getEffectiveCost(team, def.cost)) return false;
    if ((ts.alloy ?? 0) < this.getEffectiveCost(team, def.alloyCost || 0)) return false;
    return true;
  }

  startBuildingQueue(team, type) {
    return this.queueProduction(team, 'building', type);
  }

  cancelConstruction(team, buildingId) {
    const idx = this.buildings.findIndex(
      (b) => b.id === buildingId && b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) < 1.0
    );
    if (idx < 0) return false;
    const b = this.buildings[idx];
    const def = BUILDINGS[b.type];
    const ts = this.teams[team];
    const refundCredits =
      b._paidCredits != null
        ? Math.round(b._paidCredits * 0.75)
        : Math.round(this.getEffectiveCost(team, def?.cost || 0) * 0.75);
    const refundAlloy =
      b._paidAlloy != null
        ? Math.round(b._paidAlloy * 0.75)
        : Math.round(this.getEffectiveCost(team, def?.alloyCost || 0) * 0.75);

    if (ts) {
      ts.credits += refundCredits;
      ts.alloy = (ts.alloy ?? 0) + refundAlloy;
    }
    if (refundCredits > 0) {
      this.popups.push({
        text: `+$${refundCredits}`,
        x: b.x,
        y: b.y + 3.0,
        z: b.z,
        team,
        color: '#e8b339',
        life: 1.4,
        maxLife: 1.4,
      });
    }

    this.buildings.splice(idx, 1);
    this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    this._updateWallConnections();
    this.recalculateEconomy();
    if (team === this.localTeam) this._rebuildInfluenceField();
    this._checkVictory();
    return true;
  }

  recalculateEconomy() {
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      const hasGridUpgrade = ts.research.has('upg_power_grid');
      let produced = 0;
      let consumed = 0;
      let storage = ts.baseStorage || BASE_STORAGE;
      let alloyStorage = ts.baseAlloyStorage || BASE_ALLOY_STORAGE;

      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b.team !== t || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
        const def = BUILDINGS[b.type];
        if (!def) continue;
        if (b.poweredOff) continue;
        if (def.storage) storage += def.storage;
        if (def.alloyStorage) alloyStorage += def.alloyStorage;

        const tierPowerBonus = b.type === 'yard' ? YARD_TIERS[b.yardTier || 1]?.powerBonus || 0 : 0;
        const effectivePow = (def.power || 0) + tierPowerBonus;
        if (effectivePow > 0) {
          const gridMult = hasGridUpgrade && (b.type === 'yard' || b.type === 'power') ? 1.3 : 1.0;
          const facPowMult = this.getFaction(t).powerOutputMult ?? 1.0;
          produced += Math.round(effectivePow * gridMult * facPowMult);
        } else if (effectivePow < 0) {
          consumed += -effectivePow;
        }
      }

      produced += this.worldMechanics?.getTeamPowerBonus?.(t) || 0;
      produced += this.hazards?.getGeoTapPowerBonus?.(t) || 0;
      produced += this.strategy?.getTeamPowerBonus?.(t) || 0;
      ts.powerProduced = produced;
      ts.powerConsumed = consumed;
      ts.lowPower = consumed > produced;
      ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
      ts.storageCap = storage;
      ts.alloyStorageCap = alloyStorage;
    }

    // Low Power announcement when localTeam flips false -> true (or persists every 32s)
    const lt = this.localTeam ?? 0;
    const isLow = Boolean(this.teams[lt]?.lowPower);
    if (this._simInitialized && isLow) {
      if (!this._prevLocalLowPower || this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0) {
        this._announceCooldowns.low_power = this.time;
        const yard = this.buildings.find((b) => b.team === lt && b.hp > 0);
        this._emitAudioEvent({
          kind: 'announce',
          cue: 'low_power',
          faction: this._getTeamFactionId(lt),
          wx: yard?.x ?? 0,
          wz: yard?.z ?? 0,
          label: 'LOW POWER',
        });
      }
    }
    this._prevLocalLowPower = isLow;
  }

  getPopCap(team) {
    let maxCap = 0;
    let yardCount = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.team !== team || b.hp <= 0 || b.type !== 'yard') continue;
      if ((b.buildProgress ?? 1.0) < 1.0 || b.packing) continue;
      yardCount++;
      const tier = clamp(b.yardTier || 1, 1, 4);
      const tCap = YARD_TIERS[tier]?.popCap ?? 32;
      if (tCap > maxCap) maxCap = tCap;
    }
    if (yardCount === 0) return 0;
    return Math.min(YARD_TIERS[4]?.popCap ?? 120, maxCap);
  }

  getPopUsage(team) {
    const ts = this.teams[team];
    let used = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.team !== team || u.hp <= 0) continue;
      used += UNITS[u.type]?.popCost ?? 1;
    }
    let queued = 0;
    if (ts?.queues) {
      for (const cat of ['droid', 'vehicle']) {
        const q = ts.queues[cat] || [];
        for (let i = 0; i < q.length; i++) {
          queued += UNITS[q[i].type]?.popCost ?? 1;
        }
      }
    }
    const cap = this.getPopCap(team);
    return {
      used,
      queued,
      cap,
      maxCap: YARD_TIERS[4]?.popCap ?? 120,
    };
  }

  _applyYardTierStats(b, tier, { healDelta = false } = {}) {
    if (!b || b.type !== 'yard') return;
    const clampedTier = clamp(tier || 1, 1, 4);
    b.yardTier = clampedTier;
    const tierDef = YARD_TIERS[clampedTier] || YARD_TIERS[1];
    const faction = this.getFaction(b.team);
    const baseMaxHp = b._baseMaxHp || Math.round((BUILDINGS.yard?.hp || 1800) * (faction?.hpMult ?? 1.0));
    b._baseMaxHp = baseMaxHp;
    const prevMax = b.maxHp || baseMaxHp;
    const newMax = Math.round(baseMaxHp * (1 + (tierDef.hpBonus || 0)));
    b.maxHp = Math.max(1, newMax);
    if (healDelta && b.maxHp > prevMax) {
      b.hp = Math.min(b.maxHp, b.hp + (b.maxHp - prevMax));
    } else if (b.hp > b.maxHp) {
      b.hp = b.maxHp;
    }
  }

  upgradeYard(team, buildingId = null) {
    const ts = this.teams[team];
    if (!ts || ts.defeated) return false;
    const b =
      buildingId != null
        ? this.buildings.find(
            (item) => item && item.id === buildingId && item.team === team && item.type === 'yard' && item.hp > 0
          )
        : this.buildings.find(
            (item) =>
              item &&
              item.team === team &&
              item.type === 'yard' &&
              item.hp > 0 &&
              (item.yardTier || 1) < 4 &&
              !item.upgradingTier &&
              !item.packing &&
              (item.buildProgress ?? 1.0) >= 1.0
          );
    if (!b || (b.buildProgress ?? 1.0) < 1.0 || b.packing) return false;
    const curTier = clamp(b.yardTier || 1, 1, 4);
    if (curTier >= 4 || (b.upgradingTier || 0) > 0) return false;

    const nextTier = curTier + 1;
    const tierDef = YARD_TIERS[nextTier];
    if (!tierDef) return false;
    const creditCost = tierDef.cost || 0;
    const alloyCost = tierDef.alloyCost || 0;
    if (ts.credits < creditCost || (ts.alloy ?? 0) < alloyCost) {
      this._emitInsufficientFunds(team);
      return false;
    }

    ts.credits -= creditCost;
    ts.alloy = (ts.alloy ?? 0) - alloyCost;
    b.upgradingTier = nextTier;
    b.upgradeProgress = 0;
    b._upgradePaidCredits = creditCost;
    b._upgradePaidAlloy = alloyCost;
    return true;
  }

  cancelYardUpgrade(team, buildingId = null) {
    const ts = this.teams[team];
    if (!ts) return false;
    const b =
      buildingId != null
        ? this.buildings.find(
            (item) => item && item.id === buildingId && item.team === team && item.type === 'yard' && item.hp > 0
          )
        : this.buildings.find(
            (item) => item && item.team === team && item.type === 'yard' && item.hp > 0 && (item.upgradingTier || 0) > 0
          );
    if (!b || !(b.upgradingTier > 0)) return false;
    const tierDef = YARD_TIERS[b.upgradingTier];
    const refundCredits = b._upgradePaidCredits ?? (tierDef?.cost || 0);
    const refundAlloy = b._upgradePaidAlloy ?? (tierDef?.alloyCost || 0);
    ts.credits += refundCredits;
    ts.alloy = (ts.alloy ?? 0) + refundAlloy;
    b.upgradingTier = 0;
    b.upgradeProgress = 0;
    b._upgradePaidCredits = 0;
    b._upgradePaidAlloy = 0;
    return true;
  }

  _getUnfairAiMult(team, field) {
    const ts = this.teams[team];
    if (!ts || ts.isHuman || ts.difficulty !== 'unfair') return 1.0;
    const cfg = AI_DIFFICULTIES.unfair;
    if (!cfg?.unfair) return 1.0;
    return cfg[field] ?? 1.4;
  }

  depositCredits(team, amount, worldX, worldZ) {
    const ts = this.teams[team];
    if (!ts || amount <= 0) return 0;
    const room = Math.max(0, ts.storageCap - ts.credits);
    const wanted = Math.round(amount);
    const added = Math.min(room, wanted);
    ts.credits += added;
    this.stats[team].earned += added;

    if (added > 0) {
      if (worldX !== undefined && worldZ !== undefined) {
        const wy = this.map.getHeightAtWorld(worldX, worldZ) + 3.2;
        this.popups.push({
          text: `+$${added}`,
          x: worldX,
          y: wy,
          z: worldZ,
          team,
          color: '#a8ff4a',
          life: 1.5,
          maxLife: 1.5,
        });
      }
      this.pushAudioEvent('unload', { x: worldX || 0, z: worldZ || 0, amount: added, team });
    }
    const lt = this.localTeam ?? 0;
    if (added < wanted && team === lt) {
      this.pushAlert('storage', 'Silos needed! Credit storage full.', worldX || 0, worldZ || 0, team);
    }
    if (this._simInitialized && team === lt && ts.credits >= ts.storageCap) {
      if (this.time - (this._announceCooldowns.silos_full ?? -999) >= 30.0) {
        this._announceCooldowns.silos_full = this.time;
        this._emitAudioEvent({
          kind: 'announce',
          cue: 'silos_full',
          faction: this._getTeamFactionId(team),
          wx: worldX || 0,
          wz: worldZ || 0,
          label: 'SILOS NEEDED',
        });
      }
    }
    return added;
  }

  depositAlloy(team, amount, { silent = false } = {}) {
    const ts = this.teams[team];
    if (!ts || !Number.isFinite(amount) || amount <= 0) return 0;
    const cap = ts.alloyStorageCap || BASE_ALLOY_STORAGE;
    const current = ts.alloy ?? 0;
    const room = Math.max(0, cap - current);
    const added = Math.min(room, amount);
    if (added > 0) {
      ts.alloy = current + added;
      if (this.stats[team]) {
        this.stats[team].alloyEarned = (this.stats[team].alloyEarned || 0) + added;
      }
    }
    if (
      added < amount - 1e-6 &&
      !silent &&
      team === (this.localTeam ?? 0) &&
      this.time - (ts._alloyAlertCooldown ?? -999) >= 20
    ) {
      ts._alloyAlertCooldown = this.time;
      this.pushAlert('alloy_storage', 'Alloy Vaults needed! Alloy storage full.', 0, 0, team);
    }
    return added;
  }

  _getTeamFactionId(team) {
    return this.teams[team]?.faction || 'ironbloom';
  }

  _emitAudioEvent(ev) {
    if (!ev || !this._audioEvents) return;
    if (this._audioEvents.length >= 64) {
      this._audioEvents.shift();
    }
    this._audioEvents.push(ev);
  }

  drainAudioEvents() {
    if (!this._audioEvents || this._audioEvents.length === 0) return [];
    const out = this._audioEvents.slice();
    this._audioEvents.length = 0;
    return out;
  }

  _emitInsufficientFunds(team) {
    const lt = this.localTeam ?? 0;
    if (!this._simInitialized || team !== lt) return;
    if (this.time - (this._announceCooldowns.insufficient_funds ?? -999) < 5.0) return;
    this._announceCooldowns.insufficient_funds = this.time;
    const yard = this.buildings.find((b) => b.team === lt && b.hp > 0);
    this._emitAudioEvent({
      kind: 'announce',
      cue: 'insufficient_funds',
      faction: this._getTeamFactionId(lt),
      wx: yard?.x ?? 0,
      wz: yard?.z ?? 0,
      label: 'INSUFFICIENT FUNDS',
    });
  }

  pushAlertPing(kind, x, z, label, cue = null, duration = 5.5) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const now = this.time;
    const dedupRadius = kind === 'enemy' ? 24 : 20;
    const dedupCooldown =
      kind === 'enemy'
        ? 14.0
        : kind === 'attack'
          ? 12.0
          : kind === 'unit_attack'
            ? 14.0
            : kind === 'blocked'
              ? 16.0
              : kind === 'superweapon'
                ? 10.0
                : 5.0;

    // Prune stale history records (> 45s old)
    for (let i = this._alertPingRecords.length - 1; i >= 0; i--) {
      if (now - this._alertPingRecords[i].time > 45.0) {
        this._alertPingRecords.splice(i, 1);
      }
    }

    // Deduplicate same kind within spatial+temporal window, and suppress unit_attack near recent base attack
    for (let i = 0; i < this._alertPingRecords.length; i++) {
      const r = this._alertPingRecords[i];
      const d = Math.hypot(r.x - x, r.z - z);
      if (r.kind === kind && d <= dedupRadius && now - r.time < dedupCooldown) {
        return null;
      }
      if (kind === 'unit_attack' && r.kind === 'attack' && d <= 16.0 && now - r.time < 12.0) {
        return null;
      }
    }

    this._alertPingRecords.push({ kind, x, z, time: now });
    const ping = {
      id: this._nextAlertPingId++,
      kind,
      x,
      z,
      label: label || String(kind).toUpperCase(),
      cue: cue || null,
      age: 0,
      life: duration,
      maxLife: duration,
      duration,
      time: now,
    };
    this.alertPings.push(ping);
    if (this.alertPings.length > 12) {
      this.alertPings.shift();
    }
    this._lastAlertPing = { x: ping.x, z: ping.z, kind: ping.kind, label: ping.label, cue: ping.cue, time: now };

    if (cue) {
      this._announceCooldowns[cue] = now;
      this._emitAudioEvent({
        kind: 'announce',
        cue,
        pingKind: kind,
        faction: this._getTeamFactionId(this.localTeam ?? 0),
        wx: x,
        wz: z,
        label: ping.label,
      });
    }
    return ping;
  }

  getLatestAlertPing() {
    if (this.alertPings.length > 0) {
      const p = this.alertPings[this.alertPings.length - 1];
      return { x: p.x, z: p.z, kind: p.kind, label: p.label };
    }
    if (this._lastAlertPing) {
      return {
        x: this._lastAlertPing.x,
        z: this._lastAlertPing.z,
        kind: this._lastAlertPing.kind,
        label: this._lastAlertPing.label,
      };
    }
    return null;
  }

  _updateAlertPings(dt) {
    if (!this.alertPings || this.alertPings.length === 0) return;
    for (let i = this.alertPings.length - 1; i >= 0; i--) {
      const p = this.alertPings[i];
      p.age += dt;
      p.life -= dt;
      if (p.life <= 0) {
        this.alertPings.splice(i, 1);
      }
    }
  }

  _checkLocalAlerts() {
    if (!this._simInitialized) return;
    const lt = this.localTeam ?? 0;
    const ts = this.teams[lt];
    if (!ts || ts.defeated) return;

    // Periodic Low Power reminder every 32s while power deficit persists
    if (ts.lowPower && this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0) {
      this._announceCooldowns.low_power = this.time;
      const yard = this.buildings.find((b) => b.team === lt && b.hp > 0);
      this._emitAudioEvent({
        kind: 'announce',
        cue: 'low_power',
        faction: this._getTeamFactionId(lt),
        wx: yard?.x ?? 0,
        wz: yard?.z ?? 0,
        label: 'LOW POWER',
      });
    }

    // Superweapon ready check
    const sw = this.buildings.find(
      (b) => b.team === lt && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'superweapon' && !b.poweredOff
    );
    const swReady = Boolean(sw && !ts.lowPower && (ts.powerCooldowns?.catalyst_strike || 0) <= 0);
    if (swReady && !this._prevLocalSuperweaponReady) {
      this._prevLocalSuperweaponReady = true;
      this.pushAlertPing('superweapon', sw.x, sw.z, 'CATALYST STRIKE READY', 'superweapon_ready');
    } else if (!swReady) {
      this._prevLocalSuperweaponReady = false;
    }
  }

  pushAudioEvent(type, data = {}) {
    this.audioEvents.push({
      seq: this.nextAudioSeq++,
      type,
      time: this.time,
      ...data,
    });
    if (this.audioEvents.length > 64) {
      this.audioEvents.splice(0, this.audioEvents.length - 64);
    }
  }

  pushAlert(type, message, x = 0, z = 0, team = 0) {
    const recent = this.alerts.find((a) => a.type === type && a.team === team && this.time - a.time < 4.0);
    if (recent) return;
    this.alerts.push({
      type,
      message,
      x,
      z,
      team,
      time: this.time,
      life: 4.0,
    });
    if (type === 'attack') {
      this.pushAudioEvent('attack_alert', { x, z, team, message });
    }
  }

  isInWallInfluence(team, tx, tz, w = 1, h = 1) {
    if (this.isInBuildInfluence(team, tx, tz, w, h)) return true;
    const cx = tx + w * 0.5;
    const cz = tz + h * 0.5;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team !== team || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (Math.hypot(cx - (b.tx + b.w * 0.5), cz - (b.tz + b.h * 0.5)) <= 28) {
        return true;
      }
    }
    return false;
  }

  getWallReplacementTarget(team, type, tx, tz) {
    if (type !== 'wallturret' && type !== 'wallgate') return null;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.hp > 0 && b.team === team && b.type === 'wall' && b.tx === tx && b.tz === tz) {
        return b;
      }
    }
    return null;
  }

  willBulldozeProps(tx, tz, w = 1, h = 1) {
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        if (!this.map.inBounds(cx, cz)) continue;
        if (this.pathfinder.propGrid[cz * MAP_SIZE + cx] !== 0) return true;
      }
    }
    return false;
  }

  hasExitApron(type) {
    const def = BUILDINGS[type];
    return Boolean(
      def && (def.trains || def.spawnsHarvester || def.spawnsSalvager || type === 'refinery' || type === 'extractor')
    );
  }

  getBuildingExitApron(type, tx, tz) {
    const def = BUILDINGS[type];
    if (!def || !this.hasExitApron(type)) return [];
    const out = [];
    const az = tz + def.h;
    for (let dx = 0; dx < def.w; dx++) {
      const ax = tx + dx;
      if (this.map.inBounds(ax, az)) {
        out.push({ tx: ax, tz: az });
      }
    }
    return out;
  }

  /**
   * @param {number} team
   * @param {string} type
   * @param {number} tx
   * @param {number} tz
   * @returns {import('./types.js').PlacementFailureReason | null}
   */
  getPlacementFailureReason(team, type, tx, tz) {
    const def = BUILDINGS[type];
    if (!def) return 'BLOCKED_TERRAIN';
    if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) {
      return 'BLOCKED_TERRAIN';
    }

    const inRange = def.isWall
      ? this.isInWallInfluence(team, tx, tz, def.w, def.h)
      : this.isInBuildInfluence(team, tx, tz, def.w, def.h);
    if (!inRange) {
      return 'OUT_OF_INFLUENCE';
    }

    const wallUpgradeTarget = this.getWallReplacementTarget(team, type, tx, tz);
    const salvageNodes = this.map.salvageNodes || [];
    let blockedByEntity = false;
    let blockedByExit = false;
    let blockedByTerrain = false;

    for (let dz = 0; dz < def.h; dz++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        const idx = cz * MAP_SIZE + cx;
        const biome = this.map.biomes[idx];
        const hasGate = this.pathfinder.gateTeamGrid ? this.pathfinder.gateTeamGrid[idx] >= 0 : false;
        const hasBuilding = this.pathfinder.buildingGrid[idx] !== 0 || hasGate;

        if (hasBuilding && (!wallUpgradeTarget || hasGate)) {
          blockedByEntity = true;
        }
        if (biome === BIOME.SEEP || biome === BIOME.WATER) {
          blockedByTerrain = true;
        } else if (
          !def.isWall &&
          biome === BIOME.CLIFF &&
          this.map.walkGrid[idx] === 0 &&
          this.pathfinder.propGrid[idx] === 0
        ) {
          blockedByTerrain = true;
        }
        if (!def.isWall) {
          for (let s = 0; s < salvageNodes.length; s++) {
            const sn = salvageNodes[s];
            if (Math.abs(cx - sn.tx) <= 1 && Math.abs(cz - sn.tz) <= 1) {
              blockedByEntity = true;
              break;
            }
          }
        }
      }
    }

    // Reserve south exit/dock apron of unit producers, refineries & smelters
    if (!blockedByEntity && !wallUpgradeTarget) {
      for (let bi = 0; bi < this.buildings.length && !blockedByExit; bi++) {
        const b = this.buildings[bi];
        if (!b || b.hp <= 0 || !this.hasExitApron(b.type)) continue;
        const az = b.tz + (b.h || 2);
        if (tz <= az && tz + def.h > az) {
          const bMinX = b.tx;
          const bMaxX = b.tx + (b.w || 2) - 1;
          if (tx + def.w - 1 >= bMinX && tx <= bMaxX) {
            blockedByExit = true;
          }
        }
      }
    }

    if (!blockedByEntity && !blockedByExit && this.hasExitApron(type)) {
      const ownApron = this.getBuildingExitApron(type, tx, tz);
      if (ownApron.length === 0) {
        blockedByExit = true;
      } else {
        let walkableExitCount = 0;
        for (let i = 0; i < ownApron.length; i++) {
          const { tx: ax, tz: az } = ownApron[i];
          const aIdx = az * MAP_SIZE + ax;
          const hasGate = this.pathfinder.gateTeamGrid ? this.pathfinder.gateTeamGrid[aIdx] >= 0 : false;
          const hasBuilding = this.pathfinder.buildingGrid[aIdx] !== 0 || hasGate;
          if (hasBuilding) {
            blockedByExit = true;
            break;
          }
          if (this.map.walkGrid[aIdx] === 1 || this.pathfinder.propGrid[aIdx] !== 0) {
            walkableExitCount++;
          }
        }
        if (walkableExitCount === 0) blockedByExit = true;
      }
    }

    if (def.requiresGeovent && this.hazards?.geoVents?.length > 0) {
      const bwx = (tx + def.w * 0.5) * TILE_SIZE;
      const bwz = (tz + def.h * 0.5) * TILE_SIZE;
      const onVent = this.hazards.geoVents.some(
        (v) => v && Math.hypot(v.x - bwx, v.z - bwz) <= (v.radius || 5.0) + 1.5
      );
      if (!onVent) blockedByTerrain = true;
    }

    if (blockedByEntity) return 'BLOCKED_ENTITY';
    if (blockedByExit) return 'BLOCKED_EXIT_ZONE';
    if (blockedByTerrain) return 'BLOCKED_TERRAIN';

    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0 || !this.isEnemyTeam(team, u.team) || u.flying) continue;
      if (u.x >= minX - u.radius && u.x <= maxX + u.radius && u.z >= minZ - u.radius && u.z <= maxZ + u.radius) {
        return 'BLOCKED_ENTITY';
      }
    }

    return null;
  }

  /**
   * @param {number} team
   * @param {string} type
   * @param {number} tx
   * @param {number} tz
   * @returns {boolean}
   */
  canPlaceBuilding(team, type, tx, tz) {
    return this.getPlacementFailureReason(team, type, tx, tz) === null;
  }

  clearCrystalsInArea(tx, tz, w, h) {
    if (!this.crystalSim) return false;
    const cs = this.crystalSim;
    let cleared = false;
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        if (!this.map.inBounds(cx, cz)) continue;
        const idx = cz * MAP_SIZE + cx;
        if (cs.amount[idx] > 0 || cs.roots[idx] > 0) {
          cs.amount[idx] = 0;
          cs.amountFrac[idx] = 0;
          cs.variant[idx] = CRYSTAL_NONE;
          cs.growthScale[idx] = 0;
          cs.roots[idx] = 0;
          cs.rootVariant[idx] = CRYSTAL_NONE;
          cleared = true;
        }
      }
    }
    if (cleared) {
      cs.rebuildRenderData();
    }
    return cleared;
  }

  placeBuilding(team, type, tx, tz, options = {}) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const ts = this.teams[team];
    const free = !!options.free;
    const fromReady = ts.readyBuilding === type;
    const fromAIReady = fromReady && Boolean(ts._readyFromAI);
    const instant = !!options.instant || (fromReady && !fromAIReady);

    const upgradeWall = this.getWallReplacementTarget(team, type, tx, tz);
    if (options.ignoreInfluence) {
      if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) return null;
    } else if (this.buildings.some((b) => b.team === team && b.hp > 0)) {
      if (!this.canPlaceBuilding(team, type, tx, tz)) return null;
    } else {
      if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) return null;
    }

    let paidCredits = 0;
    let paidAlloy = 0;
    const wallCreditRefund = upgradeWall && !free && !fromReady ? Math.max(0, upgradeWall._paidCredits || 0) : 0;
    if (!free && !fromReady) {
      if (!this.hasPrereqs(team, def.prereq)) return null;
      const effCost = this.getEffectiveCost(team, def.cost);
      const netCreditCost = Math.max(0, effCost - wallCreditRefund);
      const effAlloy = this.getEffectiveCost(team, def.alloyCost || 0);
      if (ts.credits < netCreditCost || (ts.alloy ?? 0) < effAlloy) {
        this._emitInsufficientFunds(team);
        return null;
      }
      ts.credits -= netCreditCost;
      ts.alloy = (ts.alloy ?? 0) - effAlloy;
      paidCredits = effCost;
      paidAlloy = effAlloy;
    }
    if (upgradeWall) {
      const wIdx = this.buildings.indexOf(upgradeWall);
      if (wIdx >= 0) {
        this.buildings.splice(wIdx, 1);
      }
      if (wallCreditRefund > 0) {
        this.popups.push({
          text: `UPGRADE -$${Math.max(0, paidCredits - wallCreditRefund)}`,
          x: (tx + 0.5) * TILE_SIZE,
          y: 2.4,
          z: (tz + 0.5) * TILE_SIZE,
          team,
          color: '#e8b339',
          life: 1.2,
          maxLife: 1.2,
        });
      }
    }
    if (fromReady) {
      paidCredits = ts._readyPaidCredits || 0;
      paidAlloy = ts._readyPaidAlloy || 0;
      ts.readyBuilding = null;
      ts.readyBuildingFree = false;
      ts._readyFromAI = false;
      ts._readyPaidCredits = 0;
      ts._readyPaidAlloy = 0;
    }

    // Auto-clear rubble, wreckage, tiny street furniture & level craters under new foundation
    const clearMinX = (tx - 0.4) * TILE_SIZE;
    const clearMaxX = (tx + def.w + 0.4) * TILE_SIZE;
    const clearMinZ = (tz - 0.4) * TILE_SIZE;
    const clearMaxZ = (tz + def.h + 0.4) * TILE_SIZE;

    let rubbleRemoved = false;
    for (let i = this.rubblePiles.length - 1; i >= 0; i--) {
      const r = this.rubblePiles[i];
      if (r.x >= clearMinX && r.x <= clearMaxX && r.z >= clearMinZ && r.z <= clearMaxZ) {
        this.rubblePiles.splice(i, 1);
        rubbleRemoved = true;
      }
    }
    if (rubbleRemoved) this.rubbleVersion++;

    let wreckRemoved = false;
    for (let i = this.wreckage.length - 1; i >= 0; i--) {
      const wItem = this.wreckage[i];
      if (wItem.x >= clearMinX && wItem.x <= clearMaxX && wItem.z >= clearMinZ && wItem.z <= clearMaxZ) {
        this.wreckage.splice(i, 1);
        wreckRemoved = true;
      }
    }
    if (wreckRemoved) this.wreckageVersion++;

    // Auto-bulldoze ALL obstructing props & city buildings inside footprint (walls & buildings alike)
    const fpTileSet = new Set();
    for (let dz = 0; dz < def.h; dz++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        if (!this.map.inBounds(cx, cz)) continue;
        const idx = cz * MAP_SIZE + cx;
        fpTileSet.add(idx);
        if (this.map.biomes[idx] !== BIOME.SEEP) {
          this.map.walkGrid[idx] = 1;
          this.map.buildGrid[idx] = 1;
        }
      }
    }

    const minPcx = Math.floor((clearMinX - 4) / PROP_HASH_CELL);
    const maxPcx = Math.floor((clearMaxX + 4) / PROP_HASH_CELL);
    const minPcz = Math.floor((clearMinZ - 4) / PROP_HASH_CELL);
    const maxPcz = Math.floor((clearMaxZ + 4) / PROP_HASH_CELL);
    let crushedAnyProp = false;
    let urbanSalvageCount = 0;
    for (let cz = minPcz; cz <= maxPcz; cz++) {
      for (let cx = minPcx; cx <= maxPcx; cx++) {
        const bucket = this._propHash.get(propBucketKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const p = bucket[i];
          if (!p || p.state !== 'intact') continue;
          const inWorldBox = p.x >= clearMinX && p.x <= clearMaxX && p.z >= clearMinZ && p.z <= clearMaxZ;
          const overlapsFootprintTile =
            Array.isArray(p.blockedTiles) && p.blockedTiles.some((tIdx) => fpTileSet.has(tIdx));
          if (!inWorldBox && !overlapsFootprintTile) continue;

          const wasUrbanBuilding = !CRUSHABLE_STREET_PROPS.has(p.type) && (p.maxHp || 0) >= 100;
          p.state = 'destroyed';
          p.hp = 0;
          p.scale = 0.0;
          p.blocksPath = false;
          this.pathfinder.clearPropTiles(p.blockedTiles);
          this._unlockDemolishedTiles(p.blockedTiles);
          crushedAnyProp = true;
          if (wasUrbanBuilding) {
            urbanSalvageCount++;
            this.pushEffect({
              type: 'dust_puff',
              x: p.x,
              y: p.y + 0.6,
              z: p.z,
              radius: 2.2,
              life: 0.45,
              maxLife: 0.45,
            });
          }
        }
      }
    }
    if (crushedAnyProp) {
      this.propsVersion++;
      this.propsDirty = true;
      if (urbanSalvageCount > 0 && ts) {
        const bonusAlloy = Math.min(45, urbanSalvageCount * 15);
        const addedAlloy = Math.round(this.depositAlloy(team, bonusAlloy, { silent: true }) * 10) / 10;
        if (addedAlloy > 0) {
          this.popups.push({
            text: `+${Math.round(addedAlloy)} ALLOY`,
            x: (tx + def.w * 0.5) * TILE_SIZE,
            y: 2.6,
            z: (tz + def.h * 0.5) * TILE_SIZE,
            team,
            color: '#7ef0ff',
            life: 1.3,
            maxLife: 1.3,
          });
        }
      }
    }

    // Auto-clear Vitrix crystals & roots inside footprint cleanly without detonation
    if (this.clearCrystalsInArea(tx, tz, def.w, def.h)) {
      this._recordNetEvent({ k: 'clearCrystal', tx, tz, w: def.w, h: def.h });
    }

    if (typeof this.map.flattenCraterArea === 'function') {
      const flatBounds = this.map.flattenCraterArea(tx, tz, def.w, def.h);
      if (flatBounds) {
        const bMinTx = flatBounds.minTx ?? flatBounds.minVx ?? tx;
        const bMaxTx = flatBounds.maxTx ?? flatBounds.maxVx ?? tx + def.w;
        const bMinTz = flatBounds.minTz ?? flatBounds.minVz ?? tz;
        const bMaxTz = flatBounds.maxTz ?? flatBounds.maxVz ?? tz + def.h;
        this._mergeTerrainDirtyBounds(bMinTx - 1, bMaxTx + 1, bMinTz - 1, bMaxTz + 1);
        this._recordNetEvent({ k: 'flat', tx, tz, w: def.w, h: def.h });
      }
    } else if (this.map.craterDepth) {
      let clearedCrater = false;
      for (let dz = 0; dz < def.h; dz++) {
        for (let dx = 0; dx < def.w; dx++) {
          const cIdx = (tz + dz) * MAP_SIZE + (tx + dx);
          if (this.map.craterDepth[cIdx] > 0) {
            this.map.craterDepth[cIdx] = 0;
            clearedCrater = true;
          }
        }
      }
      if (clearedCrater) {
        this._mergeTerrainDirtyBounds(tx - 1, tx + def.w + 1, tz - 1, tz + def.h + 1);
        this._recordNetEvent({ k: 'flat', tx, tz, w: def.w, h: def.h });
      }
    }

    const faction = this.getFaction(team);
    const maxHp = Math.round(def.hp * faction.hpMult);
    const wx = (tx + def.w * 0.5) * TILE_SIZE;
    const wz = (tz + def.h * 0.5) * TILE_SIZE;
    const wy = this.map.getHeightAtWorld(wx, wz);

    const padMinX = tx * TILE_SIZE - 0.5;
    const padMaxX = (tx + def.w) * TILE_SIZE + 0.5;
    const padMinZ = tz * TILE_SIZE - 0.5;
    const padMaxZ = (tz + def.h) * TILE_SIZE + 0.5;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0 || u.flying) continue;
      if (u.x >= padMinX && u.x <= padMaxX && u.z >= padMinZ && u.z <= padMaxZ) {
        u.z = clamp(padMaxZ + 0.8, 1, WORLD_SIZE - 1);
      }
    }

    const sightBonus = (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);
    const toCenterX = WORLD_SIZE * 0.5 - wx;
    const toCenterZ = WORLD_SIZE * 0.5 - wz;
    const toCenterLen = Math.hypot(toCenterX, toCenterZ) || 1;
    const defaultYaw =
      this.teams.length === 2 && (team === 0 || team === 1)
        ? team === 0
          ? Math.atan2(1, -1)
          : Math.atan2(-1, 1)
        : Math.atan2(toCenterX, toCenterZ);
    const rallyOffX =
      this.teams.length === 2 && (team === 0 || team === 1) ? (team === 0 ? 4 : -4) : (toCenterX / toCenterLen) * 5.2;
    const rallyOffZ =
      this.teams.length === 2 && (team === 0 || team === 1) ? (team === 0 ? -4 : 4) : (toCenterZ / toCenterLen) * 5.2;

    const buildSpeedMult =
      (faction.buildSpeedMult ?? 1.0) *
      (this.relics?.getTeamBonuses?.(team)?.buildSpeedMult ?? 1.0) *
      this._getUnfairAiMult(team, 'buildRateMult');
    const buildDuration = Number.isFinite(options.buildDuration)
      ? Math.max(0.2, options.buildDuration)
      : Math.max(1.5, (def.buildTime || 6) / buildSpeedMult);
    const initialProgress = instant ? 1.0 : 0.0;
    const initialHp = instant ? maxHp : Math.max(25, Math.round(maxHp * 0.15));
    const hasDrones = type === 'hive' || def.droneMax > 0;
    const droneMax = hasDrones ? (def.droneMax ?? 80) : 0;

    const building = {
      id: this.nextEntityId++,
      kind: 'building',
      type,
      team,
      allianceTeam: this._getAlliance(team),
      tx,
      tz,
      w: def.w,
      h: def.h,
      x: wx,
      y: wy,
      z: wz,
      hp: initialHp,
      maxHp,
      sight: def.sight + sightBonus,
      weapon: def.weapon ? { ...def.weapon } : null,
      requiresPower: !!def.requiresPower,
      poweredOff: false,
      turretYaw: defaultYaw,
      cooldown: 0,
      recoil: 0,
      charge: 0,
      hitFlash: 0,
      empTimer: 0,
      kills: 0,
      constructing: !instant,
      buildDuration,
      buildAnim: initialProgress,
      buildProgress: initialProgress,
      wallTier: def.isWall ? this.getWallTier(team) : 1,
      wallMask: 0,
      gateOpen: 0,
      yardTier: type === 'yard' ? clamp(options.yardTier || 1, 1, 4) : 1,
      upgradingTier: 0,
      upgradeProgress: 0,
      _baseMaxHp: type === 'yard' ? maxHp : undefined,
      _paidCredits: paidCredits,
      _paidAlloy: paidAlloy,
      droneMax,
      droneReserve: droneMax,
      droneDeployed: 0,
      droneRegenRate: hasDrones ? (def.droneRegenRate ?? 3.5) : 0,
      droneSortieSize: hasDrones ? (def.droneSortieSize ?? (type === 'repairbay' ? 1 : 18)) : 0,
      droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
      droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,
      repairing: false,
      selfRepairCooldown: 0,
      selfRepairActive: false,
      _prevHp: initialHp,
      dispatchCooldown: 0,
      unloading: false,
      sparkTimer: 0,
      animPhase: this.rng.range(0, Math.PI * 2),
      rallyPoint: def.trains
        ? {
            x: clamp(wx + rallyOffX, 2, WORLD_SIZE - 2),
            z: clamp(wz + rallyOffZ, 2, WORLD_SIZE - 2),
          }
        : null,
    };

    if (def.isWall) {
      const wTier = this.getWallTier(team);
      this._applyWallTierStats(building, wTier);
      building.hp = instant ? building.maxHp : Math.max(25, Math.round(building.maxHp * 0.15));
    }
    if (type === 'yard' && building.yardTier > 1) {
      this._applyYardTierStats(building, building.yardTier, { healDelta: true });
    }

    this.buildings.push(building);
    this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    if (def.isWall) {
      this._updateWallConnections();
    }
    if (instant && building.type === 'sleeper') {
      this.sleepers?.registerSleeper?.(building);
    }
    this.stats[team].buildingsBuilt++;
    this.recalculateEconomy();
    this._influenceVersion = (this._influenceVersion || 0) + 1;
    if (instant && team === this.localTeam) this._rebuildInfluenceField();

    if (instant && def.spawnsHarvester) {
      const dockTile = this.findExitTileNearBuilding(building) || { tx, tz: tz + def.h };
      const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
      this.spawnUnit(team, 'harvester', dockWorld.x, dockWorld.z, building.turretYaw);
    }
    if (instant && def.spawnsSalvager) {
      const dockTile = this.findExitTileNearBuilding(building) || { tx, tz: tz + def.h };
      const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
      this.spawnUnit(team, 'salvager', dockWorld.x, dockWorld.z, building.turretYaw);
    }

    if (instant && !free) {
      this.pushEffect({
        type: 'build_slam',
        x: wx,
        y: wy + 0.2,
        z: wz,
        radius: Math.max(def.w, def.h) * TILE_SIZE * 0.55,
        life: 0.45,
        maxLife: 0.45,
      });
    } else if (!instant && this._simInitialized) {
      this._emitAudioEvent({
        kind: 'build_start',
        faction: this._getTeamFactionId(team),
        wx,
        wz,
      });
    }

    return building;
  }

  findExitTileNearBuilding(b) {
    const candidates = [];
    for (let dx = 0; dx < b.w; dx++) candidates.push([b.tx + dx, b.tz + b.h]);
    for (let dx = 0; dx < b.w; dx++) candidates.push([b.tx + dx, b.tz - 1]);
    for (let dz = 0; dz < b.h; dz++) candidates.push([b.tx + b.w, b.tz + dz]);
    for (let dz = 0; dz < b.h; dz++) candidates.push([b.tx - 1, b.tz + dz]);

    const alliance = this._getAlliance(b.team);
    for (let i = 0; i < candidates.length; i++) {
      const [cx, cz] = candidates[i];
      if (this.pathfinder.isTileWalkable(cx, cz, alliance)) return { tx: cx, tz: cz };
    }
    return this.pathfinder.findNearestWalkable(b.tx + Math.floor(b.w / 2), b.tz + b.h, 6, b.tx, b.tz, alliance);
  }

  getOnlineTrainers(team, trainerType) {
    const out = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (
        b &&
        b.team === team &&
        b.hp > 0 &&
        (b.buildProgress ?? 1.0) >= 1.0 &&
        !b.poweredOff &&
        !b.packing &&
        b.type === trainerType
      ) {
        out.push(b);
      }
    }
    return out;
  }

  canQueueProduction(team, category, type) {
    const ts = this.teams[team];
    if (!ts) return false;

    if (category === 'building') {
      const def = BUILDINGS[type];
      if (!def || !def.buildable) return false;
      if (ts.readyBuilding || ts.queues.building.length > 0) return false;
      if (!this.hasPrereqs(team, def.prereq)) return false;
      if (ts.credits < this.getEffectiveCost(team, def.cost)) return false;
      if ((ts.alloy ?? 0) < this.getEffectiveCost(team, def.alloyCost || 0)) return false;
      return true;
    }

    const def = UNITS[type];
    if (!def || def.category !== category) return false;
    const trainerType = def.trainer || (category === 'droid' ? 'droidbay' : 'factory');
    const trainerCount = Math.max(1, this.getOnlineTrainers(team, trainerType).length);
    const maxQueue = Math.min(30, 5 * trainerCount);
    let laneCount = 0;
    const catQueue = ts.queues[category] || [];
    if (category === 'vehicle') {
      for (let i = 0; i < catQueue.length; i++) {
        const qTrainer = UNITS[catQueue[i].type]?.trainer || 'factory';
        if (qTrainer === trainerType) laneCount++;
      }
    } else {
      laneCount = catQueue.length;
    }
    if (laneCount >= maxQueue) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    const popCost = def.popCost ?? 1;
    const pop = this.getPopUsage(team);
    if (pop.used + pop.queued + popCost > pop.cap) return false;
    if (ts.credits < this.getEffectiveCost(team, def.cost)) return false;
    if ((ts.alloy ?? 0) < this.getEffectiveCost(team, def.alloyCost || 0)) return false;
    return true;
  }

  queueProduction(team, category, type) {
    if (!this.canQueueProduction(team, category, type)) {
      const tsCheck = this.teams[team];
      const defCheck = category === 'building' ? BUILDINGS[type] : UNITS[type];
      if (tsCheck && defCheck && team === (this.localTeam ?? 0) && this.hasPrereqs(team, defCheck.prereq)) {
        if (category !== 'building') {
          const popCost = defCheck.popCost ?? 1;
          const pop = this.getPopUsage(team);
          if (pop.used + pop.queued + popCost > pop.cap) {
            if (this._simInitialized && this.time - (this._popCapWarnAt ?? -999) >= 3.0) {
              this._popCapWarnAt = this.time;
              const yard = this.buildings.find((b) => b.team === team && b.type === 'yard' && b.hp > 0);
              this.popups.push({
                text: 'POP CAP — UPGRADE HQ!',
                x: yard?.x ?? 24,
                y: (yard?.y ?? 0) + 3.4,
                z: yard?.z ?? 24,
                team,
                color: '#ff6b4a',
                life: 1.6,
                maxLife: 1.6,
              });
              this.pushAlert(
                'popcap',
                'Population Cap reached — Upgrade Construction Yard!',
                yard?.x ?? 24,
                yard?.z ?? 24,
                team
              );
            }
            return false;
          }
        }
        if (
          tsCheck.credits < this.getEffectiveCost(team, defCheck.cost) ||
          (tsCheck.alloy ?? 0) < this.getEffectiveCost(team, defCheck.alloyCost || 0)
        ) {
          this._emitInsufficientFunds(team);
        }
      }
      return false;
    }
    const ts = this.teams[team];
    const def = category === 'building' ? BUILDINGS[type] : UNITS[type];
    const creditCost = this.getEffectiveCost(team, def.cost);
    const alloyCost = this.getEffectiveCost(team, def.alloyCost || 0);
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    // AI commanders place foundations directly on the ground to construct in place (no double build timer)
    if (category === 'building' && !ts.isHuman) {
      ts.readyBuilding = type;
      ts.readyBuildingFree = false;
      ts._readyFromAI = true;
      ts._readyPaidCredits = creditCost;
      ts._readyPaidAlloy = alloyCost;
      return true;
    }

    ts.queues[category].push({
      type,
      cost: creditCost,
      alloyCost,
      progress: 0,
      buildTime: def.buildTime,
    });
    return true;
  }

  cancelProduction(team, category, index = 0) {
    const ts = this.teams[team];
    if (!ts) return false;
    if (category === 'building' && ts.readyBuilding && ts.queues.building.length === 0) {
      const def = BUILDINGS[ts.readyBuilding];
      if (def && !ts.readyBuildingFree) {
        ts.credits += this.getEffectiveCost(team, def.cost);
        ts.alloy += this.getEffectiveCost(team, def.alloyCost || 0);
      }
      ts.readyBuilding = null;
      ts.readyBuildingFree = false;
      return true;
    }
    const q = ts.queues[category];
    if (!q || index < 0 || index >= q.length) return false;
    const [removed] = q.splice(index, 1);
    if (removed) {
      ts.credits += removed.cost;
      ts.alloy += removed.alloyCost || 0;
    }
    return true;
  }

  canQueueResearch(team, researchId) {
    const ts = this.teams[team];
    const def = RESEARCH[researchId];
    if (!ts || !def) return false;
    if (ts.research.has(researchId)) return false;
    if (ts.queues.research.some((r) => r.id === researchId || r.type === researchId)) return false;
    if (ts.queues.research.length >= 6) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    if (ts.credits < def.cost) return false;
    if ((ts.alloy ?? 0) < (def.alloyCost || 0)) return false;
    return true;
  }

  queueResearch(team, researchId) {
    if (!this.canQueueResearch(team, researchId)) {
      const tsCheck = this.teams[team];
      const defCheck = RESEARCH[researchId];
      if (
        tsCheck &&
        defCheck &&
        team === (this.localTeam ?? 0) &&
        !tsCheck.research.has(researchId) &&
        this.hasPrereqs(team, defCheck.prereq) &&
        (tsCheck.credits < defCheck.cost || (tsCheck.alloy ?? 0) < (defCheck.alloyCost || 0))
      ) {
        this._emitInsufficientFunds(team);
      }
      return false;
    }
    const ts = this.teams[team];
    const def = RESEARCH[researchId];
    const creditCost = def.cost;
    const alloyCost = def.alloyCost || 0;
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    ts.queues.research.push({
      id: researchId,
      type: researchId,
      cost: creditCost,
      alloyCost,
      progress: 0,
      buildTime: def.buildTime,
    });
    return true;
  }

  cancelResearch(team, index = 0) {
    const ts = this.teams[team];
    if (!ts) return false;
    const q = ts.queues.research;
    if (!q || index < 0 || index >= q.length) return false;
    const [removed] = q.splice(index, 1);
    if (removed) {
      ts.credits += removed.cost;
      ts.alloy += removed.alloyCost || 0;
    }
    return true;
  }

  _recalcUnitStats(u) {
    const def = UNITS[u.type];
    const ts = this.teams[u.team];
    if (!def || !ts) return;
    const faction = this.getFaction(u.team);
    const vet = VETERANCY[u.vetRank || 0] || VETERANCY[0];
    const armorMult = u.type !== 'harvester' && u.type !== 'salvager' && ts.research.has('upg_armor_hp') ? 1.2 : 1.0;

    const oldMax = u.maxHp || def.hp;
    const newMax = Math.round(def.hp * faction.hpMult * armorMult * vet.hpMult);
    if (newMax > oldMax) {
      u.hp = Math.min(newMax, u.hp + (newMax - oldMax));
    } else if (u.hp > newMax) {
      u.hp = newMax;
    }
    u.maxHp = newMax;

    u.sight = def.sight + (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);

    if (faction.vitrixImmune) {
      u.radResist = 1.0;
    } else if (u.category === 'droid' && ts.research.has('upg_rad_shield')) {
      u.radResist = Math.min(1.0, def.radResist + 0.75);
    } else {
      u.radResist = def.radResist;
    }

    if (u.type === 'harvester') {
      const harvBoost = ts.research.has('upg_harv_boost');
      u.harvestRate = def.harvestRate * (harvBoost ? 1.35 : 1.0);
      u.cargoCapacity = def.cargoCapacity + (harvBoost ? 15 : 0);
    }
  }

  _applyResearchBonuses(team, researchId) {
    const ts = this.teams[team];
    if (!ts) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u && u.team === team && u.hp > 0) {
        this._recalcUnitStats(u);
      }
    }

    if (researchId === 'upg_sensors' || researchId === 'upg_sat_optics') {
      const bonus = (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b && b.team === team && b.hp > 0) {
          const def = BUILDINGS[b.type];
          if (def) b.sight = def.sight + bonus;
        }
      }
      if (team === 0) this._updateFog();
    }

    if (researchId === 'upg_power_grid') {
      this.recalculateEconomy();
    }

    if (researchId === 'upg_wall_t2' || researchId === 'upg_wall_t3') {
      const newTier = this.getWallTier(team);
      let sampleBld = null;
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.team !== team || b.hp <= 0) continue;
        if (b.type === 'yard') sampleBld = b;
        if (BUILDINGS[b.type]?.isWall) {
          this._applyWallTierStats(b, newTier);
          if (!sampleBld) sampleBld = b;
        }
      }
      if (sampleBld && team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: newTier >= 3 ? 'CITADEL WALLS T3!' : 'WALLS TIER 2!',
          x: sampleBld.x,
          y: (sampleBld.y ?? 0) + 3.2,
          z: sampleBld.z,
          team,
          color: '#f5c438',
          life: 1.8,
          maxLife: 1.8,
        });
      }
    }
  }

  _checkVeterancy(unit) {
    if (!unit || unit.kind !== 'unit' || unit.hp <= 0) return;
    const kills = unit.kills || 0;
    let targetRank = 0;
    for (let i = VETERANCY.length - 1; i >= 0; i--) {
      if (kills >= VETERANCY[i].kills) {
        targetRank = VETERANCY[i].rank;
        break;
      }
    }
    if (targetRank > (unit.vetRank || 0)) {
      unit.vetRank = targetRank;
      this._recalcUnitStats(unit);
      this.popups.push({
        text: 'PROMOTED ★!',
        x: unit.x,
        y: (unit.y ?? 0) + 2.6,
        z: unit.z,
        team: unit.team,
        color: '#f5c438',
        life: 1.8,
        maxLife: 1.8,
      });
      this.pushAudioEvent('promote', {
        x: unit.x,
        z: unit.z,
        team: unit.team,
        rank: targetRank,
      });
    }
  }

  toggleBuildingPower(team, buildingId) {
    const b = this.buildings.find((item) => item.id === buildingId && item.team === team && item.hp > 0);
    if (!b) return false;
    b.poweredOff = !b.poweredOff;
    this.recalculateEconomy();
    return b.poweredOff;
  }

  castPower(team, powerId, wx, wz) {
    const ts = this.teams[team];
    const def = POWERS[powerId];
    if (!ts || !def) return false;
    if ((ts.powerCooldowns[powerId] || 0) > 0) return false;

    const gx = clamp(Number.isFinite(wx) ? wx : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);
    const gz = clamp(Number.isFinite(wz) ? wz : WORLD_SIZE * 0.5, 1.0, WORLD_SIZE - 1.0);

    if (powerId === 'recon_sweep') {
      const hasRadar = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'radar' && !b.poweredOff
      );
      if (!hasRadar) return false;

      const cd = ts.research.has('upg_sensors') ? def.reducedCooldown : def.cooldown;
      ts.powerCooldowns.recon_sweep = cd;
      const tile = this.map.worldToTile(gx, gz);
      this.reconZones.push({
        team,
        x: gx,
        z: gz,
        tx: tile.tx,
        tz: tile.tz,
        radiusTiles: def.radiusTiles,
        life: def.duration,
        maxLife: def.duration,
      });

      this.pushEffect({
        type: 'recon_ring',
        x: gx,
        y: this.map.getHeightAtWorld(gx, gz) + 0.5,
        z: gz,
        radius: def.radiusTiles * TILE_SIZE,
        life: 1.6,
        maxLife: 1.6,
      });
      this.pushAudioEvent('recon_sweep', { x: gx, z: gz, team });
      this.sleepers?.exposeInRadius?.(gx, gz, (def.radiusTiles || 13) * TILE_SIZE, def.duration || 12, team);
      if (team === 0) this._updateFog();
      return true;
    }

    if (powerId === 'emp_shockwave') {
      const hasEmpTower = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'emptower' && !b.poweredOff
      );
      if (!hasEmpTower) return false;

      const cd = ts.research.has('upg_swarm_ai') ? def.reducedCooldown : def.cooldown;
      ts.powerCooldowns.emp_shockwave = cd;
      const radius = def.radius || 10.5;
      const baseDmg = def.damage || 85;
      const empDur = def.empDuration || 5.0;
      const gy = this.map.getHeightAtWorld(gx, gz);

      const launcher = this.buildings.find(
        (b) => b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'emptower' && !b.poweredOff
      );

      const killedSwarms = this._interceptProjectilesInRadius(gx, gz, radius + 2.0, team);

      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(team, u.team)) continue;
        const d = Math.hypot(u.x - gx, u.z - gz);
        if (d <= radius + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
          const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
          const mult = u.flying ? 2.2 : u.category === 'droid' ? 1.5 : 1.0;
          this.damageUnit(u, baseDmg * mult * falloff, launcher);
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(team, b.team)) continue;
        const bRadius = Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - gx, b.z - gz);
        if (d <= radius + bRadius) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.8);
          const falloff = 1.0 - 0.35 * clamp(d / (radius + bRadius), 0, 1);
          this.damageBuilding(b, baseDmg * 0.55 * falloff, launcher);
        }
      }

      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: gx,
        y: gy + 0.35,
        z: gz,
        radius,
        shake: 0.45,
        life: 0.9,
        maxLife: 0.9,
      });
      this.lights.push({
        x: gx,
        y: gy + 3.0,
        z: gz,
        r: 0.32,
        g: 0.85,
        b: 1.0,
        intensity: 4.2,
        radius: radius * 1.4,
        life: 0.32,
        maxLife: 0.32,
      });
      if (killedSwarms > 0) {
        this.popups.push({
          text: `EMP INTERCEPT ×${killedSwarms}`,
          x: gx,
          y: gy + 2.6,
          z: gz,
          team,
          color: '#2cf6ff',
          life: 1.3,
          maxLife: 1.3,
        });
      }
      this.pushAudioEvent('emp_shockwave', { x: gx, z: gz, team, big: true });
      this.pushAlert('power', 'EMP SHOCKWAVE DEPLOYED!', gx, gz, team);
      return true;
    }

    if (powerId === 'catalyst_strike') {
      if (ts.lowPower) return false;
      const launcher = this.buildings.find(
        (b) =>
          b.team === team && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0 && b.type === 'superweapon' && !b.poweredOff
      );
      if (!launcher) return false;

      const catMult = this.relics?.getTeamBonuses?.(team)?.catalystCooldownMult ?? 1.0;
      ts.powerCooldowns.catalyst_strike = def.cooldown * catMult;
      const radius = def.radius;
      const baseDmg = def.damage;
      const gy = this.map.getHeightAtWorld(gx, gz);

      // Orbital Catalyst beam & light FX
      this.pushEffect({
        type: 'catalyst_beam',
        x: gx,
        y: gy,
        z: gz,
        radius,
        shake: 0.95,
        life: 1.4,
        maxLife: 1.4,
      });
      this.pushEffect({
        type: 'voltaic_burst',
        blastProfile: 'crystal_vitrix',
        x: gx,
        y: gy + 0.5,
        z: gz,
        radius,
        big: true,
        shake: 0.95,
        life: 0.9,
        maxLife: 0.9,
      });
      this.lights.push({
        x: gx,
        y: gy + 4.0,
        z: gz,
        r: 0.3,
        g: 0.98,
        b: 1.0,
        intensity: 5.0,
        radius: 18.0,
        life: 0.35,
        maxLife: 0.35,
      });
      this.pushAudioEvent('catalyst_strike', { x: gx, z: gz, team });
      this.pushAlert('power', 'CATALYST STRIKE INBOUND!', gx, gz, team);
      this.createCrater(gx, gz, 6.0, 1.55);
      this._damageNearbyProps(gx, gz, radius + 1.5, baseDmg * 1.15, launcher);
      this._damageGroundTrafficInRadius(gx, gz, radius + 2.0, baseDmg);
      this._alertCivilians(gx, gz, 26);

      // 420 AoE damage (r = 7.5) to enemy units & buildings
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(team, u.team)) continue;
        const d = Math.hypot(u.x - gx, u.z - gz);
        if (d <= radius + (u.radius || 0.5)) {
          const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
          this.damageUnit(u, baseDmg * falloff, launcher);
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(team, b.team)) continue;
        const bRadius = Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - gx, b.z - gz);
        if (d <= radius + bRadius) {
          const falloff = 1.0 - 0.35 * clamp(d / (radius + bRadius), 0, 1);
          this.damageBuilding(b, baseDmg * falloff, launcher);
        }
      }

      // Detonate existing Voltaic crystals inside strike radius
      const center = this.map.worldToTile(gx, gz);
      const rTiles = Math.ceil(radius / TILE_SIZE);
      for (let dz = -rTiles; dz <= rTiles; dz++) {
        for (let dx = -rTiles; dx <= rTiles; dx++) {
          const cx = center.tx + dx;
          const cz = center.tz + dz;
          if (!this.map.inBounds(cx, cz)) continue;
          const w = this.map.tileToWorld(cx, cz);
          if (Math.hypot(w.x - gx, w.z - gz) > radius) continue;
          const idx = cz * MAP_SIZE + cx;
          if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
            const detCount = detonateCrystal(cx, cz, 1.25, this);
            if (detCount > 0) {
              this.createCrater(w.x, w.z, 3.6, 0.52);
              this._damageNearbyProps(w.x, w.z, 5.2, 65, launcher);
            }
          }
        }
      }

      // Seed fresh volatile Voltaic crystals around impact
      let seeded = 0;
      const obstructGrid = this.crystalObstructGrid || (this.pathfinder ? this.pathfinder.propGrid : null);
      for (let dz = -2; dz <= 2 && seeded < 6; dz++) {
        for (let dx = -2; dx <= 2 && seeded < 6; dx++) {
          const cx = center.tx + dx;
          const cz = center.tz + dz;
          if (!this.crystalSim.canTileGrowCrystal(cx, cz, this.pathfinder.buildingGrid, obstructGrid, true)) continue;
          const idx = cz * MAP_SIZE + cx;
          this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.85);
          if (this.crystalSim.amount[idx] === 0) {
            this.crystalSim.amount[idx] = 28;
            this.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.rootVariant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.growthScale[idx] = 0.4;
            seeded++;
          }
        }
      }
      this.crystalSim.rebuildRenderData();
      return true;
    }

    return false;
  }

  sellBuilding(team, buildingId) {
    const idx = this.buildings.findIndex((b) => b.id === buildingId && b.team === team && b.hp > 0);
    if (idx < 0) return false;
    const b = this.buildings[idx];
    if (b.constructing || (b.buildProgress ?? 1.0) < 1.0) {
      return this.cancelConstruction(team, buildingId);
    }
    if (b.type === 'yard') {
      if (team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: 'USE MCV [U] TO RELOCATE',
          x: b.x,
          y: b.y + 3.2,
          z: b.z,
          team,
          color: '#f5c438',
          life: 1.6,
          maxLife: 1.6,
        });
      }
      return false;
    }
    const def = BUILDINGS[b.type];
    const refund = Math.round(this.getEffectiveCost(team, def?.cost || 400) * 0.5);
    this.teams[team].credits += refund;

    this.popups.push({
      text: `+$${refund}`,
      x: b.x,
      y: b.y + 3.0,
      z: b.z,
      team,
      color: '#e8b339',
      life: 1.4,
      maxLife: 1.4,
    });

    this.buildings.splice(idx, 1);
    this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    this._updateWallConnections();
    this.recalculateEconomy();
    if (team === this.localTeam) this._rebuildInfluenceField();
    this._checkVictory();
    return true;
  }

  startPackYard(team, buildingId) {
    const b = this.buildings.find(
      (item) => item.id === buildingId && item.team === team && item.type === 'yard' && item.hp > 0
    );
    if (!b || (b.buildProgress ?? 1.0) < 1.0) return false;
    if (b.packing) {
      b.packing = false;
      b.packProgress = 0;
      b.buildAnim = 1.0;
      return true;
    }
    if ((b.upgradingTier || 0) > 0) {
      this.cancelYardUpgrade(team, b.id);
    }
    b.packing = true;
    b.packProgress = 0;
    b.packDuration = 3.0;
    if (team === (this.localTeam ?? 0)) {
      this.popups.push({
        text: 'PACKING TO MCV...',
        x: b.x,
        y: b.y + 3.2,
        z: b.z,
        team,
        color: '#3ef7ff',
        life: 1.4,
        maxLife: 1.4,
      });
    }
    return true;
  }

  cancelPackYard(team, buildingId) {
    const b = this.buildings.find(
      (item) => item.id === buildingId && item.team === team && item.type === 'yard' && item.hp > 0
    );
    if (!b || !b.packing) return false;
    b.packing = false;
    b.packProgress = 0;
    b.buildAnim = 1.0;
    return true;
  }

  canDeployMcvAt(team, tx, tz, ignoreUnitId = null) {
    const def = BUILDINGS.yard;
    if (!def || !this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) {
      return false;
    }
    const salvageNodes = this.map.salvageNodes || [];
    for (let dz = 0; dz < def.h; dz++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        const idx = cz * MAP_SIZE + cx;
        const biome = this.map.biomes[idx];
        const hasGate = this.pathfinder.gateTeamGrid ? this.pathfinder.gateTeamGrid[idx] >= 0 : false;
        if (this.pathfinder.buildingGrid[idx] !== 0 || hasGate) return false;
        if (biome === BIOME.SEEP || biome === BIOME.WATER) return false;
        if (biome === BIOME.CLIFF && this.map.walkGrid[idx] === 0 && this.pathfinder.propGrid[idx] === 0) return false;
        for (let s = 0; s < salvageNodes.length; s++) {
          const sn = salvageNodes[s];
          if (Math.abs(cx - sn.tx) <= 1 && Math.abs(cz - sn.tz) <= 1) return false;
        }
      }
    }
    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.flying || u.id === ignoreUnitId) continue;
      if (
        this.isEnemyTeam(team, u.team) &&
        u.x >= minX - u.radius &&
        u.x <= maxX + u.radius &&
        u.z >= minZ - u.radius &&
        u.z <= maxZ + u.radius
      ) {
        return false;
      }
    }
    return true;
  }

  deployMcv(team, unitId) {
    const uIdx = this.units.findIndex(
      (u) => u && u.id === unitId && u.team === team && u.hp > 0 && (u.type === 'mcv' || UNITS[u.type]?.isMcv)
    );
    if (uIdx < 0) return null;
    const u = this.units[uIdx];
    const yardDef = BUILDINGS.yard || { w: 4, h: 4 };
    const yw = yardDef.w || 4;
    const yh = yardDef.h || 4;
    const baseTx = Math.round(u.x / TILE_SIZE - yw * 0.5);
    const baseTz = Math.round(u.z / TILE_SIZE - yh * 0.5);
    const candidates = [];
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        candidates.push([dx, dz, dx * dx + dz * dz]);
      }
    }
    candidates.sort((a, b) => a[2] - b[2] || Math.abs(a[0]) - Math.abs(b[0]) || Math.abs(a[1]) - Math.abs(b[1]));
    let spot = null;
    for (let i = 0; i < candidates.length; i++) {
      const candTx = baseTx + candidates[i][0];
      const candTz = baseTz + candidates[i][1];
      if (this.canDeployMcvAt(team, candTx, candTz, u.id)) {
        spot = { tx: candTx, tz: candTz };
        break;
      }
    }
    if (!spot) {
      if (team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: `CLEAR ${yw}x${yh} GROUND TO DEPLOY!`,
          x: u.x,
          y: u.y + 2.6,
          z: u.z,
          team,
          color: '#ff6b4a',
          life: 1.5,
          maxLife: 1.5,
        });
      }
      return null;
    }

    const hpRatio = clamp(u.hp / Math.max(1, u.maxHp), 0.1, 1.0);
    const preservedTier = clamp(u.yardTier || 1, 1, 4);
    u._deadHandled = true;
    this.units.splice(uIdx, 1);

    const yard = this.placeBuilding(team, 'yard', spot.tx, spot.tz, {
      free: true,
      instant: false,
      ignoreInfluence: true,
      buildDuration: 2.5,
      yardTier: preservedTier,
    });
    if (!yard) return null;
    yard.maxHp = Math.max(1, yard.maxHp);
    yard.hp = Math.max(25, Math.round(yard.maxHp * 0.15 * hpRatio));
    yard._deployHpRatio = hpRatio;

    if (team === (this.localTeam ?? 0)) {
      this.popups.push({
        text: 'YARD DEPLOYING!',
        x: yard.x,
        y: yard.y + 3.2,
        z: yard.z,
        team,
        color: '#8bff54',
        life: 1.6,
        maxLife: 1.6,
      });
    }
    this._selectionSwaps.push({ team, oldId: unitId, newId: yard.id });
    this._recordNetEvent({ k: 'selSwap', team, oldId: unitId, newId: yard.id });
    this.recalculateEconomy();
    if (team === (this.localTeam ?? 0)) this._rebuildInfluenceField();
    return yard;
  }

  setDayNightEnabled(enabled) {
    if (!this.dayNight) return;
    this.dayNight.enabled = Boolean(enabled);
  }

  setTimeOfDay(timeOfDay) {
    if (!this.dayNight || !Number.isFinite(timeOfDay)) return;
    this.dayNight.timeOfDay = ((timeOfDay % 1) + 1) % 1;
  }

  setWeatherEnabled(enabled) {
    if (!this.weather) return;
    this.weather.enabled = Boolean(enabled);
    if (!this.weather.enabled) {
      this.weather.targetType = 'clear';
      this.weather.type = 'clear';
    }
  }

  setWeather(type, { instant = false } = {}) {
    if (!this.weather) return;
    const valid = new Set(['clear', 'rain', 'downpour', 'snow', 'blizzard', 'windstorm']);
    const next = valid.has(type) ? type : 'clear';
    this.weather.targetType = next;
    this.weather.type = next;
    this.weather.transitionTimer = 72;
    if (next === 'windstorm' || next === 'blizzard') {
      this.weather.windAngle = (this.rng.next() * Math.PI * 2 + Math.PI * 2) % (Math.PI * 2);
    }
    if (instant) {
      this.weather.precipIntensity =
        next === 'downpour' || next === 'blizzard'
          ? 1.0
          : next === 'rain' || next === 'snow'
            ? 0.65
            : next === 'windstorm'
              ? 0.35
              : 0.0;
      this.weather.snowDepth = next === 'blizzard' ? 1.0 : next === 'snow' ? 0.72 : 0.0;
      this.weather.wetness = next === 'downpour' ? 1.0 : next === 'rain' ? 0.72 : 0.0;
      const targetWind =
        next === 'windstorm'
          ? 14.5
          : next === 'blizzard'
            ? 12.2
            : next === 'downpour'
              ? 7.8
              : next === 'snow'
                ? 3.8
                : next === 'rain'
                  ? 4.2
                  : 1.4;
      this.weather.windSpeed = targetWind;
      this.weather.windX = Math.cos(this.weather.windAngle) * targetWind;
      this.weather.windZ = Math.sin(this.weather.windAngle) * targetWind;
      this.weather.intensity = Math.max(this.weather.precipIntensity, next === 'windstorm' ? 0.85 : 0);
      if (this.weather.snowDepth < 0.02 && this.snowTrackGrid) {
        this.snowTrackGrid.fill(0);
        this.snowTrackVersion++;
      }
    }
  }

  _updateEnvironment(dt) {
    if (this.dayNight) {
      if (this.dayNight.enabled) {
        this.dayNight.timeOfDay =
          (this.dayNight.timeOfDay + dt / Math.max(30, this.dayNight.cycleDurationSec || 240)) % 1.0;
      } else {
        // Settle smoothly toward bright midday tactical lighting (0.28)
        let diff = 0.28 - this.dayNight.timeOfDay;
        if (diff > 0.5) diff -= 1.0;
        if (diff < -0.5) diff += 1.0;
        this.dayNight.timeOfDay = (((this.dayNight.timeOfDay + diff * Math.min(1, dt * 1.4)) % 1) + 1) % 1;
      }
    }

    const w = this.weather;
    if (!w) return;

    if (w.enabled) {
      w.transitionTimer -= dt;
      if (w.transitionTimer <= 0) {
        const prev = w.targetType || w.type;
        const pool = ['clear', 'clear', 'rain', 'downpour', 'snow', 'blizzard', 'windstorm'];
        let next = pool[this.rng.int(0, pool.length - 1)];
        if (next === prev) next = next === 'clear' ? 'rain' : 'clear';
        w.targetType = next;
        w.type = next;
        w.transitionTimer = 60 + this.rng.range(0, 35);
        w.windAngle = (w.windAngle + this.rng.range(-1.1, 1.1) + Math.PI * 2) % (Math.PI * 2);
      }
    } else {
      w.targetType = 'clear';
      w.type = 'clear';
    }

    const tgt = w.enabled ? w.targetType || 'clear' : 'clear';
    const targetPrecip =
      tgt === 'downpour' || tgt === 'blizzard'
        ? 1.0
        : tgt === 'rain' || tgt === 'snow'
          ? 0.65
          : tgt === 'windstorm'
            ? 0.32
            : 0.0;
    const targetSnow = tgt === 'blizzard' ? 1.0 : tgt === 'snow' ? 0.78 : 0.0;
    const targetWet = tgt === 'downpour' ? 1.0 : tgt === 'rain' ? 0.72 : 0.0;
    const targetWind =
      tgt === 'windstorm'
        ? 14.5
        : tgt === 'blizzard'
          ? 12.2
          : tgt === 'downpour'
            ? 7.8
            : tgt === 'rain'
              ? 4.2
              : tgt === 'snow'
                ? 3.8
                : 1.4;

    const rate = Math.min(1, dt * 0.45);
    w.precipIntensity = lerp(w.precipIntensity, targetPrecip, rate);
    w.intensity = Math.max(w.precipIntensity, tgt === 'windstorm' ? 0.85 : 0);

    // Snow accumulates noticeably but realistically and melts under rain/sun
    if (targetSnow > w.snowDepth) {
      w.snowDepth = Math.min(targetSnow, w.snowDepth + (tgt === 'blizzard' ? 0.065 : 0.04) * dt);
    } else {
      const meltSpeed = tgt === 'rain' || tgt === 'downpour' ? 0.09 : 0.045;
      w.snowDepth = Math.max(0, w.snowDepth - meltSpeed * dt);
    }

    if (targetWet > w.wetness) {
      w.wetness = Math.min(targetWet, w.wetness + (tgt === 'downpour' ? 0.14 : 0.08) * dt);
    } else {
      w.wetness = Math.max(0, w.wetness - 0.035 * dt);
    }

    w.gustPhase = (w.gustPhase || 0) + dt * (tgt === 'windstorm' || tgt === 'blizzard' ? 1.65 : 0.8);
    const gustMult = 1.0 + Math.sin(w.gustPhase) * (tgt === 'windstorm' || tgt === 'blizzard' ? 0.28 : 0.12);
    w.windSpeed = lerp(w.windSpeed, targetWind * gustMult, Math.min(1, dt * 0.85));
    w.windX = Math.cos(w.windAngle) * w.windSpeed;
    w.windZ = Math.sin(w.windAngle) * w.windSpeed;

    // Lightning flashes during downpours
    w.lightningFlash = Math.max(0, (w.lightningFlash || 0) - dt * 2.8);
    if (w.enabled && tgt === 'downpour') {
      w.lightningCooldown = (w.lightningCooldown || 0) - dt;
      if (w.lightningCooldown <= 0) {
        w.lightningCooldown = 5.5 + this.rng.range(0, 9.5);
        w.lightningFlash = 1.0;
      }
    }

    // Fill/clear snow tracks smoothly over time
    if (this.snowTrackGrid) {
      if (w.snowDepth < 0.02) {
        if (this._snowTrackHasAny) {
          this.snowTrackGrid.fill(0);
          this._snowTrackHasAny = false;
          this._snowTrackDirty = true;
        }
      } else if (tgt === 'snow' || tgt === 'blizzard') {
        this._snowTrackDecayAccum += dt;
        if (this._snowTrackDecayAccum >= 1.2) {
          this._snowTrackDecayAccum = 0;
          const decay = tgt === 'blizzard' ? 28 : 14;
          let changed = false;
          for (let i = 0; i < this.snowTrackGrid.length; i++) {
            const v = this.snowTrackGrid[i];
            if (v > 0) {
              this.snowTrackGrid[i] = Math.max(0, v - decay);
              changed = true;
            }
          }
          if (changed) this._snowTrackDirty = true;
        }
      }
      this._snowTrackUploadAccum += dt;
      if (this._snowTrackDirty && this._snowTrackUploadAccum >= 0.2) {
        this._snowTrackDirty = false;
        this._snowTrackUploadAccum = 0;
        this.snowTrackVersion++;
      }
    }
  }

  _stampSnowTrack(u) {
    if (!this.snowTrackGrid || !this.weather || this.weather.snowDepth <= 0.08 || u.flying) return;
    const sz = this.snowTrackSize || 256;
    const stampPoint = (wx, wz, val) => {
      const gx = clamp(Math.floor((wx / WORLD_SIZE) * sz), 0, sz - 1);
      const gz = clamp(Math.floor((wz / WORLD_SIZE) * sz), 0, sz - 1);
      const idx = gz * sz + gx;
      if (this.snowTrackGrid[idx] < val) {
        this.snowTrackGrid[idx] = val;
        this._snowTrackHasAny = true;
        this._snowTrackDirty = true;
      }
    };
    const rx = Math.cos(u.yaw || 0);
    const rz = -Math.sin(u.yaw || 0);
    if (u.category === 'droid') {
      stampPoint(u.x, u.z, 210);
    } else {
      const halfAxle = Math.max(0.28, (u.radius || 0.7) * 0.56);
      stampPoint(u.x - rx * halfAxle, u.z - rz * halfAxle, 255);
      stampPoint(u.x + rx * halfAxle, u.z + rz * halfAxle, 255);
    }
  }

  _applyWindToFlyingUnit(u, dt) {
    if (!u || !u.flying || u.hp <= 0) return;
    const w = this.weather;
    if (!w || !w.enabled || w.windSpeed < 5.5) {
      u.windRoll = (u.windRoll || 0) * Math.exp(-dt * 6);
      return;
    }
    const excess = Math.max(0, w.windSpeed - 5.2);
    const turb = 0.8 + 0.35 * Math.sin(this.time * 2.4 + u.id * 1.7);
    const pushScale = excess * 0.42 * turb;
    const dirLen = Math.hypot(w.windX, w.windZ) || 1;
    const ux = w.windX / dirLen;
    const uz = w.windZ / dirLen;
    const perpX = -uz;
    const perpZ = ux;
    const sway = Math.sin(this.time * 3.1 + u.id * 2.3) * excess * 0.14;

    const nx = clamp(u.x + (ux * pushScale + perpX * sway) * dt, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + (uz * pushScale + perpZ * sway) * dt, 1.0, WORLD_SIZE - 1.0);
    u.x = nx;
    u.z = nz;
    u.y = this.map.getHeightAtWorld(u.x, u.z) + (u.hoverHeight || 3.8);
    u.windRoll = clamp(Math.sin(this.time * 4.5 + u.id) * excess * 0.045, -0.35, 0.35);

    // Extreme windstorm / blizzard gusts can slam aircraft into tall megacity towers or base buildings
    if (w.windSpeed >= 10.5) {
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0) continue;
        const def = BUILDINGS[b.type];
        if (def?.isWall) continue; // Tall structures catch aircraft
        const hitR = Math.max(b.w || 2, b.h || 2) * TILE_SIZE * 0.42 + (u.radius || 0.7) * 0.5;
        if (Math.hypot(u.x - b.x, u.z - b.z) < hitR) {
          this.popups.push({
            text: 'WIND CRASH!',
            x: u.x,
            y: u.y + 1.4,
            z: u.z,
            team: u.team,
            color: '#ff5d6c',
            life: 1.5,
            maxLife: 1.5,
          });
          this.damageBuilding(b, 45, null);
          this.damageUnit(u, u.maxHp + 500, null);
          return;
        }
      }

      if (this._propHash) {
        const pcx = Math.floor(u.x / PROP_HASH_CELL);
        const pcz = Math.floor(u.z / PROP_HASH_CELL);
        for (let cz = pcz - 1; cz <= pcz + 1; cz++) {
          for (let cx = pcx - 1; cx <= pcx + 1; cx++) {
            const bucket = this._propHash.get(propBucketKey(cx, cz));
            if (!bucket) continue;
            for (let i = 0; i < bucket.length; i++) {
              const p = bucket[i];
              if (!p || p.state !== 'intact' || (p.maxHp || 0) < 250) continue;
              const hitR = (p.radius || 1.2) + (u.radius || 0.7) * 0.45;
              if (Math.hypot(u.x - p.x, u.z - p.z) < hitR) {
                this.popups.push({
                  text: 'WIND CRASH!',
                  x: u.x,
                  y: u.y + 1.4,
                  z: u.z,
                  team: u.team,
                  color: '#ff5d6c',
                  life: 1.5,
                  maxLife: 1.5,
                });
                this.damageProp(p, 55, null);
                this.damageUnit(u, u.maxHp + 500, null);
                return;
              }
            }
          }
        }
      }
    }
  }

  repairBuilding(team, buildingId) {
    const b = this.buildings.find((item) => item.id === buildingId && item.team === team && item.hp > 0);
    if (!b) return false;
    b.repairing = !b.repairing;
    return b.repairing;
  }

  spawnUnit(team, type, wx, wz, yaw = 0) {
    const def = UNITS[type];
    if (!def) return null;
    const faction = this.getFaction(team);
    const ts = this.teams[team];
    const flying = !!def.flying;
    const hoverHeight = def.hoverHeight || 0;
    const movementClass = def.movementClass || (flying ? 'air' : def.maglev ? 'hover' : 'ground');

    let sx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    let sz = clamp(wz, 1.0, WORLD_SIZE - 1.0);
    const alliance = this._getAlliance(team);
    if (!flying && !this.pathfinder.isWorldWalkable(sx, sz, { teamAlliance: alliance, movementClass })) {
      const t = this.map.worldToTile(sx, sz);
      const safe = this.pathfinder.findNearestWalkable(t.tx, t.tz, 8, t.tx, t.tz, alliance, movementClass);
      if (safe) {
        const w = this.map.tileToWorld(safe.tx, safe.tz);
        sx = w.x;
        sz = w.z;
      }
    }

    const sy = this.map.getHeightAtWorld(sx, sz) + hoverHeight;
    const armorMult = type !== 'harvester' && type !== 'salvager' && ts?.research?.has('upg_armor_hp') ? 1.2 : 1.0;
    const maxHp = Math.round(def.hp * faction.hpMult * armorMult);
    const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
    const radResist = faction.vitrixImmune
      ? 1.0
      : def.category === 'droid' && ts?.research?.has('upg_rad_shield')
        ? Math.min(1.0, def.radResist + 0.75)
        : def.radResist;
    const harvBoost = type === 'harvester' && ts?.research?.has('upg_harv_boost');
    const isSalvager = type === 'salvager' || !!def.isSalvager;

    const hasDrones = type === 'swarmer' || def.droneMax > 0;
    const droneMax = hasDrones ? (def.droneMax ?? 120) : 0;

    const unit = {
      id: this.nextEntityId++,
      kind: 'unit',
      type,
      category: def.category,
      team,
      flying,
      hoverHeight,
      movementClass,
      maglev: !!def.maglev,
      hoverOffset: def.hoverOffset || 0,
      isEngineer: !!def.isEngineer,
      x: sx,
      y: sy,
      z: sz,
      prevX: sx,
      prevZ: sz,
      vx: 0,
      vz: 0,
      yaw,
      prevYaw: yaw,
      turretYaw: yaw,
      roll: 0,
      windRoll: 0,
      snowCover: 0,
      hitFlash: 0,
      empTimer: 0,
      kills: 0,
      vetRank: 0,
      hp: maxHp,
      maxHp,
      speed: def.speed * faction.speedMult,
      turnRate: def.turnRate,
      radius: def.radius,
      sight: def.sight + sightBonus,
      radResist,
      weapon: def.weapon ? { ...def.weapon } : null,
      cooldown: 0,
      recoil: 0,
      walkPhase: this.rng.range(0, Math.PI * 2),
      takingRad: false,
      droneMax,
      droneReserve: droneMax,
      droneDeployed: 0,
      droneRegenRate: hasDrones ? (def.droneRegenRate ?? 4.5) : 0,
      droneSortieSize: hasDrones ? (def.droneSortieSize ?? 24) : 0,
      droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
      droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,

      // Orders, Stances, Waypoints & Patrol
      stance: 'aggressive',
      guardAnchor: null,
      state: type === 'harvester' ? HARV_STATE.SEEK_CRYSTAL : isSalvager ? SALVAGER_STATE.SEEK_SCRAP : 'IDLE',
      path: [],
      waypoints: [],
      patrolPoints: [],
      patrolIndex: 0,
      attackMove: false,
      attackTargetId: null,
      attackPropId: null,
      engineerTargetId: null,
      moveGoal: null,
      stuckTimer: 0,
      lastDistToWaypoint: Infinity,

      // Harvester & Salvager fields
      isSalvager,
      cargoCapacity: def.cargoCapacity ? def.cargoCapacity + (harvBoost ? 15 : 0) : def.cargoCap || 0,
      cargoCap: def.cargoCap ?? (def.cargoCapacity ? def.cargoCapacity + (harvBoost ? 15 : 0) : 0),
      harvestRate: def.harvestRate ? def.harvestRate * (harvBoost ? 1.35 : 1.0) : 0,
      gatherRate: def.gatherRate || 0,
      unloadTime: def.unloadTime || (isSalvager ? 2.8 : 1.6),
      selfRepair: def.selfRepair || 0,
      selfRepairCooldown: 0,
      selfRepairActive: false,
      _prevHp: maxHp,
      cargo: 0,
      cargoValue: 0,
      cargoViridian: 0,
      cargoVoltaic: 0,
      cargoVariant: 0,
      harvestAccum: 0,
      scoopPhase: 0,
      sparkTimer: 0,
      unloadTimer: 0,
      targetCrystal: null,
      targetRefineryId: null,
      badCrystalCooldown: new Map(),
      targetScrapId: null,
      targetSmelterId: null,
      badScrapCooldown: new Map(),
    };

    this.units.push(unit);
    this.stats[team].unitsBuilt++;
    return unit;
  }

  // --- Player & AI Command API ---

  _computePathForUnit(u, tx, tz) {
    if (u.flying) return [{ x: tx, z: tz }];
    const movementClass = u.movementClass || (u.maglev ? 'hover' : 'ground');
    const path = this.pathfinder.findPathWorld(u.x, u.z, tx, tz, {
      teamAlliance: this._getAlliance(u.team),
      movementClass,
    });
    return path.length > 0 ? path : [{ x: tx, z: tz }];
  }

  setUnitStance(unitIds, stance) {
    if (!VALID_STANCES.has(stance)) return false;
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    let changed = false;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u) continue;
      u.stance = stance;
      if (stance === 'guard') {
        u.guardAnchor = { x: u.x, z: u.z };
      } else {
        u.guardAnchor = null;
        if (stance === 'hold' && u.attackTargetId && u.weapon) {
          const tgt = this.findEntityById(u.attackTargetId);
          if (tgt) {
            const targetRadius = tgt.kind === 'building' ? Math.max(tgt.w, tgt.h) * 0.8 : tgt.radius || 0.5;
            if (Math.hypot(tgt.x - u.x, tgt.z - u.z) > u.weapon.range + targetRadius) {
              u.attackTargetId = null;
              u.path = [];
            }
          }
        }
      }
      changed = true;
    }
    return changed;
  }

  issueMove(unitIds, wx, wz, options = {}) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const attackMove = !!options.attackMove;
    const queue = !!options.queue;
    const gx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    const gz = clamp(wz, 1.0, WORLD_SIZE - 1.0);

    const unitsToOrder = [];
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (u) unitsToOrder.push(u);
    }
    if (unitsToOrder.length === 0) return;

    const cols = Math.ceil(Math.sqrt(unitsToOrder.length));
    const spacing = 1.9;

    for (let i = 0; i < unitsToOrder.length; i++) {
      const u = unitsToOrder[i];
      const row = Math.floor(i / cols);
      const col = i % cols;
      const offX = (col - (cols - 1) * 0.5) * spacing;
      const offZ = (row - (Math.ceil(unitsToOrder.length / cols) - 1) * 0.5) * spacing;
      const tx = clamp(gx + offX, 1.5, WORLD_SIZE - 1.5);
      const tz = clamp(gz + offZ, 1.5, WORLD_SIZE - 1.5);

      const isBusy = u.state === 'MOVING' || u.state === 'ATTACK_MOVE' || (u.waypoints && u.waypoints.length > 0);
      if (queue && isBusy) {
        u.waypoints.push({ x: tx, z: tz, attackMove });
        u.patrolPoints = [];
      } else {
        u.waypoints = [];
        u.patrolPoints = [];
        u.engineerTargetId = null;
        u.attackPropId = null;
        u.path = this._computePathForUnit(u, tx, tz);
        u.moveGoal = { x: tx, z: tz };
        u.attackMove = attackMove;
        u.attackTargetId = null;
        u.state = attackMove ? 'ATTACK_MOVE' : 'MOVING';
        u.guardAnchor = u.stance === 'guard' ? { x: tx, z: tz } : null;
        u.stuckTimer = 0;
      }
    }
  }

  issuePatrol(unitIds, ax, az, bx, bz) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const hasTwoPoints = bx !== undefined && bz !== undefined;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u || u.type === 'harvester' || u.isSalvager || u.type === 'salvager') continue;
      const p0x = clamp(hasTwoPoints ? ax : u.x, 1.5, WORLD_SIZE - 1.5);
      const p0z = clamp(hasTwoPoints ? az : u.z, 1.5, WORLD_SIZE - 1.5);
      const p1x = clamp(hasTwoPoints ? bx : ax, 1.5, WORLD_SIZE - 1.5);
      const p1z = clamp(hasTwoPoints ? bz : az, 1.5, WORLD_SIZE - 1.5);

      u.waypoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.patrolPoints = [
        { x: p0x, z: p0z },
        { x: p1x, z: p1z },
      ];
      u.patrolIndex = Math.hypot(u.x - p0x, u.z - p0z) < 1.5 ? 1 : 0;
      const goal = u.patrolPoints[u.patrolIndex];
      u.moveGoal = { x: goal.x, z: goal.z };
      u.path = this._computePathForUnit(u, goal.x, goal.z);
      u.attackMove = true;
      u.state = 'ATTACK_MOVE';
      u.stuckTimer = 0;
    }
  }

  issueEngineerAction(unitIds, targetBuildingId) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const target = this.buildings.find((b) => b.id === targetBuildingId && b.hp > 0);
    if (!target) return false;

    let assigned = false;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find(
        (item) => item.id === ids[i] && item.hp > 0 && (item.isEngineer || item.type === 'engineer')
      );
      if (!u) continue;
      u.engineerTargetId = target.id;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.waypoints = [];
      u.patrolPoints = [];
      u.moveGoal = { x: target.x, z: target.z };
      u.path = this._computePathForUnit(u, target.x, target.z);
      u.state = 'ENGINEER_ACTION';
      u.stuckTimer = 0;
      assigned = true;
    }
    return assigned;
  }

  issueAttack(unitIds, targetId) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const target = this.findEntityById(targetId);
    if (!target || target.hp <= 0) return;

    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u) continue;
      if (u.isEngineer && target.kind === 'building') {
        this.issueEngineerAction([u.id], target.id);
        continue;
      }
      if (!u.weapon) continue;
      if (target.flying && !u.weapon.canHitAir) continue;

      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackPropId = null;
      u.attackTargetId = target.id;
      u.attackMove = false;
      u.state = 'ATTACKING';
      u.path = this._computePathForUnit(u, target.x, target.z);
    }
  }

  issueHarvest(unitIds, tx, tz) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0 && item.type === 'harvester');
      if (!u) continue;
      if (this._isHarvestableCrystalTile(tx, tz)) {
        u.targetCrystal = { tx, tz };
        const w = this.map.tileToWorld(tx, tz);
        u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, { teamAlliance: this._getAlliance(u.team) });
        u.state = HARV_STATE.MOVE_TO_CRYSTAL;
      } else {
        u.state = HARV_STATE.SEEK_CRYSTAL;
      }
    }
  }

  issueReturnCargo(unitIds, refineryId = null) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const explicitRef =
      refineryId != null ? this.buildings.find((b) => b.id === refineryId && b.hp > 0 && b.type === 'refinery') : null;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find(
        (item) =>
          item.id === ids[i] &&
          item.hp > 0 &&
          (item.type === 'harvester' || item.type === 'salvager' || item.isSalvager)
      );
      if (!u) continue;
      if (u.type === 'salvager' || u.isSalvager) {
        this.issueReturnScrap([u.id], refineryId);
        continue;
      }
      u.targetRefineryId = explicitRef && explicitRef.team === u.team ? explicitRef.id : null;
      u.state = HARV_STATE.RETURN_REFINERY;
      u.path = [];
    }
  }

  issueSalvage(unitIds, scrapFieldIdOrTx, tz = null) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    let targetField = null;
    if (tz == null && scrapFieldIdOrTx != null) {
      targetField = (this.scrapFields || []).find((sf) => sf && sf.id === scrapFieldIdOrTx && sf.amount > 0) || null;
    }
    if (!targetField && Number.isFinite(scrapFieldIdOrTx) && Number.isFinite(tz)) {
      const w = this.map.tileToWorld(scrapFieldIdOrTx, tz);
      let bestDist = 12.0;
      for (let i = 0; i < (this.scrapFields || []).length; i++) {
        const sf = this.scrapFields[i];
        if (!sf || sf.amount <= 0) continue;
        const d = Math.hypot(sf.x - w.x, sf.z - w.z);
        if (d < bestDist) {
          bestDist = d;
          targetField = sf;
        }
      }
    }
    let ordered = false;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find(
        (item) => item.id === ids[i] && item.hp > 0 && (item.type === 'salvager' || item.isSalvager)
      );
      if (!u) continue;
      if (targetField) {
        u.targetScrapId = targetField.id;
        u.path = this._computePathForUnit(u, targetField.x, targetField.z);
        u.state = SALVAGER_STATE.MOVE_TO_SCRAP;
        u.stuckTimer = 0;
      } else {
        u.targetScrapId = null;
        u.state = SALVAGER_STATE.SEEK_SCRAP;
      }
      ordered = true;
    }
    return ordered;
  }

  issueReturnScrap(unitIds, buildingId = null) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const explicitDrop =
      buildingId != null
        ? this.buildings.find((b) => b.id === buildingId && b.hp > 0 && (b.type === 'extractor' || b.type === 'yard'))
        : null;
    let ordered = false;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find(
        (item) => item.id === ids[i] && item.hp > 0 && (item.type === 'salvager' || item.isSalvager)
      );
      if (!u) continue;
      u.targetSmelterId = explicitDrop && explicitDrop.team === u.team ? explicitDrop.id : null;
      u.state = SALVAGER_STATE.RETURN_SMELTER;
      u.path = [];
      ordered = true;
    }
    return ordered;
  }

  issueStop(unitIds) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u) continue;
      u.path = [];
      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.moveGoal = null;
      u.guardAnchor = u.stance === 'guard' ? { x: u.x, z: u.z } : null;
      u.state =
        u.type === 'harvester'
          ? HARV_STATE.SEEK_CRYSTAL
          : u.type === 'salvager' || u.isSalvager
            ? SALVAGER_STATE.SEEK_SCRAP
            : 'IDLE';
    }
  }

  setRallyPoint(buildingId, wx, wz) {
    const b = this.buildings.find((item) => item.id === buildingId && item.hp > 0);
    if (!b) return false;
    const pt = {
      x: clamp(wx, 1.5, WORLD_SIZE - 1.5),
      z: clamp(wz, 1.5, WORLD_SIZE - 1.5),
    };
    b.rallyPoint = { ...pt };
    b.rallyCustomized = true;
    for (let i = 0; i < this.buildings.length; i++) {
      const other = this.buildings[i];
      if (!other || other.id === b.id || other.hp <= 0 || other.team !== b.team || other.type !== b.type) continue;
      if (!other.rallyCustomized) {
        other.rallyPoint = { ...pt };
      }
    }
    return true;
  }

  findEntityById(id) {
    if (id == null) return null;
    if (typeof id === 'string') {
      if (id.startsWith('neutral:')) {
        const rawId = Number(id.slice(8));
        const n = this.caches?.neutralEntities?.find((e) => e && e.id === rawId);
        return n ? { ...n, id, _rawId: n.id, kind: 'neutral' } : null;
      }
      if (id.startsWith('garrison:')) {
        const rawId = Number(id.slice(9));
        const g = this.worldMechanics?.garrisons?.find((e) => e && e.id === rawId && !e.destroyed);
        return g ? { ...g, id, _rawId: g.id, kind: 'garrison' } : null;
      }
      if (id.startsWith('bridge:')) {
        const rawId = Number(id.slice(7));
        const b = this.worldMechanics?.bridges?.find((e) => e && e.id === rawId && e.state !== 'destroyed');
        return b ? { ...b, id, _rawId: b.id, kind: 'bridge' } : null;
      }
      if (id.startsWith('choke:')) {
        const rawId = Number(id.slice(6));
        const c = this.worldMechanics?.collapsibleChokes?.find((e) => e && e.id === rawId);
        return c ? { ...c, id, _rawId: c.id, kind: 'choke' } : null;
      }
      if (id === 'maglev:train') {
        const tr = this.worldMechanics?.maglev?.train;
        return tr && tr.hp > 0 ? { ...tr, id, _rawId: 'train', kind: 'maglev' } : null;
      }
    }
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].id === id) return this.units[i];
    }
    for (let i = 0; i < this.buildings.length; i++) {
      if (this.buildings[i].id === id) return this.buildings[i];
    }
    for (let i = 0; i < this.repairDrones.length; i++) {
      if (this.repairDrones[i].id === id) return this.repairDrones[i];
    }
    return null;
  }

  // --- Main Fixed-Timestep Loop ---

  update(frameDt) {
    if (!Number.isFinite(frameDt) || frameDt <= 0) return;
    this.accumulator += Math.min(frameDt, 0.25);
    while (this.accumulator >= SIM_DT) {
      this.step(SIM_DT);
      this.accumulator -= SIM_DT;
    }
  }

  step(dt = SIM_DT) {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : SIM_DT;
    if (this.gameOver) return;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      u.prevYaw = u.yaw;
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

    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d) continue;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevZ = d.z;
      d.hitFlash = Math.max(0, (d.hitFlash || 0) - stepDt * 6);
      d.empTimer = Math.max(0, (d.empTimer || 0) - stepDt);
    }

    this.tick++;
    this.time += stepDt;
    for (let t = 0; t < this.teams.length; t++) {
      if (this.teams[t]) this.teams[t].alloyDrain = 0;
    }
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

    this._rebuildUnitSpatialGrid();
    this._updateOrbitalSatellite(stepDt);
    this._updateSalvageAndAlloy(stepDt);
    this._updateProduction(stepDt);
    this._updateBuildings(stepDt);

    for (let i = 0; i < this.aiControllers.length; i++) {
      this.aiControllers[i].update(stepDt);
    }

    this._updateUnits(stepDt);
    this._updateProjectiles(stepDt);
    this._updateActiveSwarms(stepDt);
    this._updateRepairDrones(stepDt);
    this._updateCollapsingProps(stepDt);
    this._updateAmbientCity(stepDt);
    updateCrystalSim(this, stepDt);
    this.relics?.update(stepDt);
    this.caches?.update(stepDt);
    this.worldMechanics?.update(stepDt);
    this.disasters?.update(stepDt);
    this.sleepers?.update(stepDt);
    this.hazards?.update(stepDt);
    this.strategy?.update(stepDt);
    this._cleanupDead();
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);

    if (this.tick % 2 === 0 || this.tick === 1) {
      this._updateFog();
    }
    if (this.tick % 10 === 0) {
      this._checkLocalAlerts();
    }

    this._checkVictory();
  }

  _buildTeamOrbitalLanes(teamIndex) {
    const spawn = this.map?.spawns?.[teamIndex];
    const cx = WORLD_SIZE * 0.5;
    const cz = WORLD_SIZE * 0.5;
    const sx = spawn ? (spawn.tx + 0.5) * TILE_SIZE : 16;
    const sz = spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE - 16;
    const vx = cx - sx;
    const vz = cz - sz;
    const len = Math.hypot(vx, vz);
    const dirX = len > 1 ? vx / len : Math.SQRT1_2;
    const dirZ = len > 1 ? vz / len : -Math.SQRT1_2;
    const perpX = -dirZ;
    const perpZ = dirX;
    const cl = (v) => clamp(v, 16, WORLD_SIZE - 16);

    return [
      // Lane 0: starts just ahead of own base frontier and sweeps toward neutral center
      [cl(sx + dirX * 10), cl(sz + dirZ * 10), cl(cx + dirX * 24), cl(cz + dirZ * 24)],
      // Lane 1: left flank sweep across contested mid-map
      [
        cl(cx - perpX * 52 - dirX * 52),
        cl(cz - perpZ * 52 - dirZ * 52),
        cl(cx - perpX * 22 + dirX * 58),
        cl(cz - perpZ * 22 + dirZ * 58),
      ],
      // Lane 2: right flank sweep across contested mid-map
      [
        cl(cx + perpX * 52 - dirX * 52),
        cl(cz + perpZ * 52 - dirZ * 52),
        cl(cx + perpX * 22 + dirX * 58),
        cl(cz + perpZ * 22 + dirZ * 58),
      ],
      // Lane 3: deep recon sweep across far sector
      [
        cl(cx - perpX * 32 + dirX * 28),
        cl(cz - perpZ * 32 + dirZ * 28),
        cl(cx + perpX * 32 + dirX * 82),
        cl(cz + perpZ * 32 + dirZ * 82),
      ],
    ];
  }

  _createTeamOrbitalSat(teamIndex) {
    const lanes = this._buildTeamOrbitalLanes(teamIndex);
    const lane = lanes[0];
    const initProgress = 0.08;
    return {
      team: teamIndex,
      active: true,
      passIndex: 0,
      progress: initProgress,
      passDuration: 28,
      gapDuration: 16,
      gapTimer: 0,
      radiusTiles: 22,
      lanes,
      startX: lane[0],
      startZ: lane[1],
      endX: lane[2],
      endZ: lane[3],
      x: lerp(lane[0], lane[2], initProgress),
      z: lerp(lane[1], lane[3], initProgress),
    };
  }

  _updateOrbitalSatellite(dt) {
    const sats = this.orbitalSats;
    if (!sats || sats.length === 0) return;

    for (let t = 0; t < sats.length; t++) {
      const sat = sats[t];
      if (!sat) continue;
      const hasSatLink = this.teams[t]?.research?.has('upg_sat_optics');
      const lanes = sat.lanes && sat.lanes.length > 0 ? sat.lanes : this._buildTeamOrbitalLanes(t);

      if (sat.active) {
        sat.progress += dt / Math.max(4, sat.passDuration || 28);
        if (sat.progress >= 1.0) {
          sat.active = false;
          sat.progress = 0;
          sat.gapTimer = hasSatLink ? 8.0 : sat.gapDuration || 16;
        } else {
          sat.x = lerp(sat.startX, sat.endX, sat.progress);
          sat.z = lerp(sat.startZ, sat.endZ, sat.progress);
        }
      } else {
        sat.gapTimer = Math.max(0, sat.gapTimer - dt);
        if (sat.gapTimer <= 0) {
          sat.passIndex = (sat.passIndex + 1) % lanes.length;
          const lane = lanes[sat.passIndex];
          sat.startX = lane[0];
          sat.startZ = lane[1];
          sat.endX = lane[2];
          sat.endZ = lane[3];
          sat.x = sat.startX;
          sat.z = sat.startZ;
          sat.progress = 0;
          sat.active = true;
        }
      }
    }

    const lt = this.localTeam ?? 0;
    this.orbitalSat = sats[lt] || sats[0] || null;
  }

  _updateSalvageAndAlloy(dt) {
    // 1. Update neutral/contested Salvage Relay capture points across all 2..6 teams
    for (let i = 0; i < this.salvageNodes.length; i++) {
      const node = this.salvageNodes[i];
      node.animPhase = (node.animPhase || 0) + dt * 1.4;
      let soleTeam = -1;
      let contested = false;
      for (let ui = 0; ui < this.units.length; ui++) {
        const u = this.units[ui];
        if (!u || u.hp <= 0) continue;
        if (Math.hypot(u.x - node.x, u.z - node.z) <= 7.5) {
          if (soleTeam === -1) {
            soleTeam = u.team;
          } else if (soleTeam !== u.team) {
            contested = true;
            break;
          }
        }
      }

      if (!contested && soleTeam >= 0 && node.owner !== soleTeam) {
        if (node.captureTeam !== soleTeam) {
          node.captureTeam = soleTeam;
          node.captureProgress = 0;
        }
        node.captureProgress = Math.min(1, node.captureProgress + dt / 3.5);
        if (node.captureProgress >= 1) {
          const prevOwner = node.owner;
          node.owner = soleTeam;
          node.captureProgress = 0;
          node.captureTeam = -1;
          if (soleTeam === this.localTeam || prevOwner === this.localTeam) {
            this._rebuildInfluenceField();
          }
          if (soleTeam === 0) {
            this.popups.push({
              text: 'SALVAGE RELAY CAPTURED!',
              x: node.x,
              y: node.y + 3.4,
              z: node.z,
              team: 0,
              color: '#f5c438',
              life: 1.8,
              maxLife: 1.8,
            });
            this.pushAlert(
              'capture',
              `SALVAGE RELAY ONLINE (+${SALVAGE_RELAY_RATE} ALLOY/s, +${SALVAGE_RELAY_VTX_RATE} VTX/s)`,
              node.x,
              node.z,
              0
            );
            this.pushAudioEvent('relay_capture', { x: node.x, z: node.z, team: soleTeam });
            if (soleTeam === (this.localTeam ?? 0) && this._simInitialized) {
              this.pushAlertPing('capture', node.x, node.z, 'SALVAGE RELAY CAPTURED', 'relay_captured');
            }
          } else if (prevOwner === 0) {
            this.popups.push({
              text: 'RELAY LOST',
              x: node.x,
              y: node.y + 3.4,
              z: node.z,
              team: soleTeam,
              color: '#ff463d',
              life: 1.8,
              maxLife: 1.8,
            });
          }
          this._influenceVersion = (this._influenceVersion || 0) + 1;
        }
      } else if (soleTeam === -1 && node.captureProgress > 0) {
        node.captureProgress = Math.max(0, node.captureProgress - dt * 0.25);
        if (node.captureProgress <= 0) node.captureTeam = -1;
      }
    }

    // 2. Accumulate per-second Alloy & VTX income from Yard orbital tether, Alloy Smelters & Salvage Relays
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      if (!ts || ts.defeated) continue;
      let rate = 0;
      let vtxBuildingRate = 0;
      let relayCount = 0;
      let hasYard = false;
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team !== t || b.poweredOff || (b.buildProgress ?? 1.0) < 1.0) continue;
        if (b.type === 'yard') hasYard = true;
        const bDef = BUILDINGS[b.type];
        if (bDef?.alloyRate) {
          rate += bDef.alloyRate * (ts.lowPower ? 0.5 : 1.0);
        }
        if (bDef?.creditsPerSec) {
          vtxBuildingRate += bDef.creditsPerSec * (ts.lowPower ? 0.5 : 1.0);
        }
      }
      if (hasYard) rate += BASE_ALLOY_TRICKLE;
      for (let i = 0; i < this.salvageNodes.length; i++) {
        if (this.salvageNodes[i].owner === t) {
          rate += SALVAGE_RELAY_RATE;
          relayCount++;
        }
      }
      const docSalMult = this.strategy?.getDoctrineBonuses?.(t)?.salvageMult ?? 1.0;
      const logBoost = this.strategy?.getLogisticsBoost?.(t) ?? 1.0;
      const yieldMult =
        (this.relics?.getTeamBonuses?.(t)?.yieldMult ?? 1.0) * logBoost * this._getUnfairAiMult(t, 'incomeMult');
      ts.alloyIncome = rate * yieldMult * docSalMult;
      const gained = ts.alloyIncome * dt;
      this.depositAlloy(t, gained);

      const vtxRate = (relayCount * SALVAGE_RELAY_VTX_RATE + vtxBuildingRate) * yieldMult;
      ts.vtxRelayIncome = vtxRate;
      if (vtxRate > 0) {
        const capRoom = Math.max(0, (ts.storageCap || BASE_STORAGE) - ts.credits);
        const vtxGain = Math.min(capRoom, vtxRate * dt);
        if (vtxGain > 0) {
          ts.credits += vtxGain;
          if (this.stats[t]) this.stats[t].earned = (this.stats[t].earned || 0) + vtxGain;
        }
      }
    }
  }

  _updateProduction(dt) {
    for (let t = 0; t < this.teams.length; t++) {
      const ts = this.teams[t];
      if (!ts || ts.defeated) continue;
      const faction = this.getFaction(t);
      const docBonus = this.strategy?.getDoctrineBonuses?.(t);
      const dirBonus = this.strategy?.getDirectiveBonuses?.(t);
      const logBoost = this.strategy?.getLogisticsBoost?.(t) ?? 1.0;
      const buildSpeedMult =
        (faction.buildSpeedMult ?? 1.0) *
        (this.relics?.getTeamBonuses?.(t)?.buildSpeedMult ?? 1.0) *
        (docBonus?.buildSpeedMult ?? 1.0) *
        (dirBonus?.prodSpeedMult ?? 1.0) *
        logBoost *
        this._getUnfairAiMult(t, 'buildRateMult');
      const rate = dt * ts.powerFactor * buildSpeedMult;

      // Building queue
      if (!ts.readyBuilding && ts.queues.building.length > 0) {
        const item = ts.queues.building[0];
        item.progress += rate;
        if (item.progress >= item.buildTime) {
          ts.readyBuilding = item.type;
          ts.queues.building.shift();
          this.pushAudioEvent('build_complete', { type: item.type, team: t });
          if (t === 0) {
            const yard = this.buildings.find((b) => b.team === 0 && b.type === 'yard');
            this.pushAlert('ready', `${BUILDINGS[item.type].name} ready to place`, yard?.x || 24, yard?.z || 134, 0);
          }
        }
      }

      // Research queue
      if (ts.queues.research.length > 0) {
        const hasAnyBuilding = this.buildings.some((b) => b.team === t && b.hp > 0 && (b.buildProgress ?? 1.0) >= 1.0);
        if (hasAnyBuilding) {
          const item = ts.queues.research[0];
          item.progress += rate;
          if (item.progress >= item.buildTime) {
            ts.queues.research.shift();
            ts.research.add(item.id);
            this._applyResearchBonuses(t, item.id);
            this.pushAudioEvent('research_complete', { id: item.id, team: t });
            if (t === (this.localTeam ?? 0)) {
              const yard = this.buildings.find((b) => b.team === t && b.hp > 0);
              const rDef = RESEARCH[item.id];
              this.pushAlert('research', `${rDef?.name || item.id} complete!`, yard?.x || 24, yard?.z || 134, t);
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'research_complete',
                faction: this._getTeamFactionId(t),
                wx: yard?.x || 24,
                wz: yard?.z || 134,
                label: 'RESEARCH COMPLETE',
              });
            }
          }
        }
      }

      // Per-trainer-lane independent queues: multiple buildings multiply speed & spawn round-robin
      if (!ts._trainerRoundRobin) ts._trainerRoundRobin = {};
      const lanes = [
        ['droid', 'droidbay'],
        ['vehicle', 'factory'],
        ['vehicle', 'helipad'],
      ];
      for (let li = 0; li < lanes.length; li++) {
        const [cat, trainerType] = lanes[li];
        const q = ts.queues[cat];
        if (!q || q.length === 0) continue;

        let activeIdx = -1;
        for (let qi = 0; qi < q.length; qi++) {
          const uDef = UNITS[q[qi].type];
          const needTrainer = uDef?.trainer || (cat === 'droid' ? 'droidbay' : 'factory');
          if (needTrainer === trainerType) {
            activeIdx = qi;
            break;
          }
        }
        if (activeIdx < 0) continue;

        const trainers = this.getOnlineTrainers(t, trainerType).filter(
          (tr) => !this.strategy?.isBuildingSabotaged?.(tr)
        );
        if (trainers.length === 0) continue;

        let trainerSpeed = 0;
        for (let ti = 0; ti < trainers.length; ti++) {
          const adj = this.strategy?.getAdjacencyBonus?.(trainers[ti]);
          trainerSpeed += adj?.prodSpeedMult ?? 1.0;
        }
        const item = q[activeIdx];
        item.progress += rate * trainerSpeed;
        if (item.progress >= item.buildTime) {
          const uDef = UNITS[item.type];
          const popCost = uDef?.popCost ?? 1;
          const pop = this.getPopUsage(t);
          if (pop.used + popCost > pop.cap) {
            item.progress = item.buildTime;
            continue;
          }
          q.splice(activeIdx, 1);
          const rr = ts._trainerRoundRobin[trainerType] || 0;
          const activeTrainer = trainers[rr % trainers.length];
          ts._trainerRoundRobin[trainerType] = (rr + 1) % trainers.length;

          const exitTile = uDef?.flying ? null : this.findExitTileNearBuilding(activeTrainer);
          const exitWorld = exitTile
            ? this.map.tileToWorld(exitTile.tx, exitTile.tz)
            : { x: activeTrainer.x, z: activeTrainer.z + (uDef?.flying ? 0 : activeTrainer.h) };
          const unit = this.spawnUnit(t, item.type, exitWorld.x, exitWorld.z, activeTrainer.turretYaw);
          if (
            unit &&
            unit.type !== 'harvester' &&
            unit.type !== 'salvager' &&
            !unit.isSalvager &&
            activeTrainer.rallyPoint
          ) {
            this.issueMove([unit.id], activeTrainer.rallyPoint.x, activeTrainer.rallyPoint.z, { attackMove: true });
          }
          if (t === (this.localTeam ?? 0)) {
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'unit_ready',
              faction: this._getTeamFactionId(t),
              wx: unit?.x ?? exitWorld.x,
              wz: unit?.z ?? exitWorld.z,
              label: 'UNIT READY',
            });
          }
        }
      }
    }
  }

  _updateBuildings(dt) {
    const yardCounts = new Int32Array(this.teams.length);
    for (let yi = 0; yi < this.buildings.length; yi++) {
      const yb = this.buildings[yi];
      if (yb && yb.type === 'yard' && yb.hp > 0 && (yb.buildProgress ?? 1.0) >= 1.0 && !yb.poweredOff && !yb.packing) {
        if (yb.team >= 0 && yb.team < yardCounts.length) yardCounts[yb.team]++;
      }
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.hp <= 0) continue;

      const ts = this.teams[b.team];
      b.animPhase += dt;
      b.recoil *= Math.exp(-dt * 12);
      b.unloading = false;

      // Packing Construction Yard -> MCV
      if (b.packing && b.type === 'yard') {
        const pDur = Math.max(0.5, b.packDuration || 3.0);
        b.packProgress = Math.min(1.0, (b.packProgress || 0) + dt / pDur);
        b.buildAnim = clamp(1.0 - b.packProgress * 0.72, 0.28, 1.0);
        if (b.packProgress >= 1.0) {
          const hpRatio = clamp(b.hp / Math.max(1, b.maxHp), 0.1, 1.0);
          const teamId = b.team;
          const oldId = b.id;
          const bx = b.x;
          const by = b.y;
          const bz = b.z;
          this.buildings.splice(i, 1);
          i--;
          this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
          this.recalculateEconomy();
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          if (teamId === (this.localTeam ?? 0)) this._rebuildInfluenceField();

          const mcv = this.spawnUnit(teamId, 'mcv', bx, bz, 0);
          if (mcv) {
            mcv.yardTier = clamp(b.yardTier || 1, 1, 4);
            mcv.hp = Math.max(1, Math.round(mcv.maxHp * hpRatio));
            mcv._prevHp = mcv.hp;
            this._selectionSwaps.push({ team: teamId, oldId, newId: mcv.id });
            this._recordNetEvent({ k: 'selSwap', team: teamId, oldId, newId: mcv.id });
          }
          this.pushEffect({
            type: 'build_slam',
            x: bx,
            y: by + 0.3,
            z: bz,
            radius: 3.2,
            life: 0.45,
            maxLife: 0.45,
          });
          if (teamId === (this.localTeam ?? 0)) {
            this.popups.push({
              text: 'PACKED TO MCV!',
              x: bx,
              y: by + 2.8,
              z: bz,
              team: teamId,
              color: '#3ef7ff',
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }
        continue;
      }

      // On-ground foundation-first construction progress (multiple Yards boost construction up to 2x)
      const curProg = b.buildProgress ?? b.buildAnim ?? 1.0;
      if (curProg < 1.0) {
        const dur = Math.max(0.2, b.buildDuration || 6.0);
        const powerMult = b.type === 'yard' && Number.isFinite(b._deployHpRatio) ? 1.0 : ts?.lowPower ? 0.55 : 1.0;
        const yardCount = Math.max(1, yardCounts[b.team] || 0);
        const yardSpeedMult = Math.min(2.0, 1.0 + Math.max(0, yardCount - 1) * 0.25);
        let nextProg = Math.min(1.0, curProg + (dt / dur) * powerMult * yardSpeedMult);
        if (nextProg >= 0.9999) nextProg = 1.0;
        const deltaProg = nextProg - curProg;
        b.buildProgress = nextProg;
        b.buildAnim = nextProg;
        const hpCapRatio = Number.isFinite(b._deployHpRatio) ? clamp(b._deployHpRatio, 0.1, 1.0) : 1.0;
        const targetFinalHp = Math.max(25, Math.round(b.maxHp * hpCapRatio));
        if (deltaProg > 0) {
          b.hp = Math.min(targetFinalHp, b.hp + deltaProg * targetFinalHp * 0.85);
        }

        if (nextProg >= 1.0) {
          b.buildProgress = 1.0;
          b.buildAnim = 1.0;
          b.constructing = false;
          if (Number.isFinite(b._deployHpRatio)) {
            b.hp = Math.max(25, Math.round(b.maxHp * clamp(b._deployHpRatio, 0.1, 1.0)));
            delete b._deployHpRatio;
          }
          const def = BUILDINGS[b.type];
          if (b.type === 'sleeper') {
            this.sleepers?.registerSleeper?.(b);
          }
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.2,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.55,
            life: 0.45,
            maxLife: 0.45,
          });
          this.recalculateEconomy();
          this._influenceVersion = (this._influenceVersion || 0) + 1;
          if (b.team === this.localTeam) this._rebuildInfluenceField();
          this.pushAudioEvent('build_complete', { type: b.type, team: b.team, x: b.x, z: b.z });
          const bFaction = this._getTeamFactionId(b.team);
          this._emitAudioEvent({
            kind: 'build_complete',
            faction: bFaction,
            wx: b.x,
            wz: b.z,
          });
          if (b.team === (this.localTeam ?? 0)) {
            if (b.type === 'superweapon' && !ts?.lowPower && (ts?.powerCooldowns?.catalyst_strike || 0) <= 0) {
              this._prevLocalSuperweaponReady = true;
              this.pushAlertPing('superweapon', b.x, b.z, 'CATALYST STRIKE READY', 'superweapon_ready');
            } else {
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: bFaction,
                wx: b.x,
                wz: b.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
          if (def?.spawnsHarvester) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'harvester', dockWorld.x, dockWorld.z, b.turretYaw);
          }
          if (def?.spawnsSalvager) {
            const dockTile = this.findExitTileNearBuilding(b) || { tx: b.tx, tz: b.tz + b.h };
            const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
            this.spawnUnit(b.team, 'salvager', dockWorld.x, dockWorld.z, b.turretYaw);
          }
        } else {
          b.constructing = true;
          continue;
        }
      } else if (b.constructing) {
        b.constructing = false;
      }

      // 4-Tier Construction Yard Upgrade progress
      if (b.type === 'yard' && (b.upgradingTier || 0) >= 2 && (b.upgradingTier || 0) <= 4) {
        const nextTier = b.upgradingTier;
        const tierDef = YARD_TIERS[nextTier];
        const dur = Math.max(1.0, tierDef?.time || 20);
        const powerMult = ts?.lowPower ? 0.55 : 1.0;
        const buildSpeedMult =
          (this.getFaction(b.team).buildSpeedMult ?? 1.0) *
          (this.relics?.getTeamBonuses?.(b.team)?.buildSpeedMult ?? 1.0) *
          this._getUnfairAiMult(b.team, 'buildRateMult');
        b.upgradeProgress = Math.min(1.0, (b.upgradeProgress || 0) + (dt / dur) * powerMult * buildSpeedMult);
        if (b.upgradeProgress >= 1.0) {
          b.yardTier = nextTier;
          b.upgradingTier = 0;
          b.upgradeProgress = 0;
          b._upgradePaidCredits = 0;
          b._upgradePaidAlloy = 0;
          this._applyYardTierStats(b, nextTier, { healDelta: true });
          this.recalculateEconomy();
          this.pushEffect({
            type: 'build_slam',
            x: b.x,
            y: b.y + 0.3,
            z: b.z,
            radius: Math.max(b.w, b.h) * TILE_SIZE * 0.65,
            life: 0.55,
            maxLife: 0.55,
          });
          const bFaction = this._getTeamFactionId(b.team);
          this.pushAudioEvent('build_complete', { type: b.type, team: b.team, x: b.x, z: b.z, yardTier: nextTier });
          this._emitAudioEvent({
            kind: 'build_complete',
            faction: bFaction,
            wx: b.x,
            wz: b.z,
          });
          if (b.team === (this.localTeam ?? 0)) {
            this.popups.push({
              text: `${(tierDef?.name || `TIER ${nextTier}`).toUpperCase()} ONLINE (${tierDef?.popCap || 32} POP)!`,
              x: b.x,
              y: b.y + 3.6,
              z: b.z,
              team: b.team,
              color: '#f5c438',
              life: 2.0,
              maxLife: 2.0,
            });
            this.pushAlert(
              'ready',
              `${tierDef?.name || `HQ Tier ${nextTier}`} complete — Pop Cap ${tierDef?.popCap}`,
              b.x,
              b.z,
              b.team
            );
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'construction_complete',
              faction: bFaction,
              wx: b.x,
              wz: b.z,
              label: 'CONSTRUCTION COMPLETE',
            });
          }
        }
      }

      // Passive self-repair on Chitin Ramparts/Maw-Gates (+6 HP/s) & Citadel Tier 3 Walls (+14 HP/s)
      const wallDef = BUILDINGS[b.type];
      if (wallDef?.isWall && b.hp < b.maxHp) {
        const wallFactionId = this._getTeamFactionId(b.team);
        const wallRegenMult = this.relics?.getTeamBonuses?.(b.team)?.vitrixRegenMult ?? 1.0;
        const wallRegenRate = Math.min(
          28.0,
          ((wallFactionId === 'chitin' ? 6.0 : 0) + ((b.wallTier || 1) >= 3 ? 14.0 : 0)) * wallRegenMult
        );
        if (wallRegenRate > 0) {
          b.hp = Math.min(b.maxHp, b.hp + wallRegenRate * dt);
        }
      }

      // Fortress Gate automatic ally pass-through door animation
      if (wallDef?.isGate) {
        let allyNear = false;
        let enemyNear = false;
        for (let ui = 0; ui < this.units.length; ui++) {
          const u = this.units[ui];
          if (!u || u.hp <= 0 || u.flying) continue;
          const d = Math.hypot(u.x - b.x, u.z - b.z);
          if (this.isAllyTeam(b.team, u.team)) {
            if (d <= 4.8) allyNear = true;
          } else if (this.isEnemyTeam(b.team, u.team)) {
            if (d <= 4.2) enemyNear = true;
          }
        }
        const shouldOpen = allyNear && !enemyNear;
        b.gateOpen = clamp((b.gateOpen || 0) + (shouldOpen ? 1 : -1) * dt * 4.5, 0, 1);
      }

      // Regenerate ONLY destroyed drones in Hive Pod / Repair Depot magazines
      if (b.droneMax > 0 && !b.poweredOff && b.droneRegenRate > 0) {
        const deployed = b.droneDeployed || 0;
        const reserve = b.droneReserve || 0;
        const missing = Math.max(0, b.droneMax - reserve - deployed);
        if (missing > 0) {
          const pwrMult = b.requiresPower && ts.lowPower ? 0.5 : 1.0;
          const maxCap = Math.max(0, b.droneMax - deployed);
          b.droneReserve = Math.min(maxCap, reserve + Math.min(missing, b.droneRegenRate * pwrMult * dt));
        }
      }

      // Built-in self-repair micro-drones on structures & walls (after 4s out-of-combat delay, costs Alloy)
      if (b.hp < (b._prevHp ?? b.hp)) {
        b.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
        b.selfRepairActive = false;
      }
      b.selfRepairCooldown = Math.max(0, (b.selfRepairCooldown || 0) - dt);

      // Building self-repair (manual wrench toggle, uses credits)
      if (b.repairing && b.hp < b.maxHp) {
        const heal = Math.min(b.maxHp - b.hp, 25 * dt);
        if (ts.credits > 0) {
          const def = BUILDINGS[b.type];
          const repairCost = (heal / b.maxHp) * (def?.cost || 500) * 0.35;
          if (ts.credits >= repairCost) {
            ts.credits -= repairCost;
            b.hp += heal;
          } else {
            b.repairing = false;
          }
        } else {
          b.repairing = false;
        }
      } else if (b.hp >= b.maxHp) {
        b.repairing = false;
      }

      if (b.hp < b.maxHp && b.selfRepairCooldown <= 0) {
        const selfRate = wallDef?.isWall ? REPAIR_CONFIG.wallSelfRate : REPAIR_CONFIG.structureSelfRate;
        const wantHeal = Math.min(b.maxHp - b.hp, selfRate * dt);
        const actualHeal = this._consumeRepairAlloy(b.team, wantHeal, REPAIR_CONFIG.selfAlloyPerHp, dt);
        if (actualHeal > 0) {
          b.hp = Math.min(b.maxHp, b.hp + actualHeal);
          b.selfRepairActive = true;
        } else {
          b.selfRepairActive = false;
        }
      } else {
        b.selfRepairActive = false;
      }
      b._prevHp = b.hp;

      // Repair Depot dispatches autonomous destroyable repair drones across connected base area of influence
      if (b.type === 'repairbay') {
        b.dispatchCooldown = Math.max(0, (b.dispatchCooldown || 0) - dt);
        const online = !b.poweredOff && !ts.lowPower && (b.empTimer || 0) <= 1.5;
        const canFund = (ts.alloy ?? 0) > 0.25;
        if (online && canFund && Math.floor(b.droneReserve || 0) >= 1 && b.dispatchCooldown <= 0) {
          const target = this._findRepairDroneTarget(b, null);
          if (target) {
            const def = BUILDINGS.repairbay;
            const droneHp = def.droneHp || 65;
            const hoverH = def.droneHoverHeight || 2.4;
            b.droneReserve = Math.max(0, (b.droneReserve || 0) - 1);
            b.droneDeployed = (b.droneDeployed || 0) + 1;
            b.dispatchCooldown = 0.18;
            this.repairDrones.push({
              id: this.nextEntityId++,
              kind: 'repair_drone',
              team: b.team,
              depotId: b.id,
              targetId: target.id,
              targetKind: target.kind,
              x: b.x,
              y: b.y + hoverH,
              z: b.z,
              prevX: b.x,
              prevY: b.y + hoverH,
              prevZ: b.z,
              yaw: 0,
              hp: droneHp,
              maxHp: droneHp,
              speed: def.droneSpeed || 18,
              healRate: def.healRate || 26,
              hoverHeight: hoverH,
              radius: 0.45,
              flying: true,
              hitFlash: 0,
              empTimer: 0,
              phase: 'outbound',
              sparkTimer: 0,
              orbitPhase: this.rng.range(0, Math.PI * 2),
              beamActive: false,
              beamX: target.x,
              beamY: target.y + 0.8,
              beamZ: target.z,
            });
          }
        }
      }

      // Defensive structures (Turret, SAM, Hive Pod, EMP Pylon & Prism Obelisk)
      if (b.weapon) {
        if (b.poweredOff || (b.requiresPower && ts.lowPower)) {
          b.charge = Math.max(0, b.charge - dt * 1.5);
          continue;
        }

        const empRate = (b.empTimer || 0) > 0 ? 0.35 : 1.0;
        const obeliskMult = b.type === 'obelisk' && ts.research.has('upg_power_grid') ? 1.2 : 1.0;
        const aiRateMult = ts.research.has('upg_ai_telemetry') ? 1.2 : 1.0;
        const relicDefRate = this.relics?.getTeamBonuses?.(b.team)?.defenseFireRateMult ?? 1.0;
        const effectiveCd = b.weapon.cooldown / (obeliskMult * aiRateMult * relicDefRate);
        b.cooldown = Math.max(0, b.cooldown - dt * ts.powerFactor * empRate);
        if (b.requiresPower) {
          b.charge = clamp(1.0 - b.cooldown / effectiveCd, 0, 1);
        }

        if ((b.empTimer || 0) > 1.5) continue;

        const effRange = this._getEffectiveRange(b.team, b.weapon);
        const target = this._findBestTarget(b.x, b.z, b.team, effRange, b.weapon);

        // Active EMP Pylon also auto-pulses if hostile swarm/missile projectiles or active drone swarms enter range
        let incomingSwarm = null;
        if (!target && b.weapon.interceptsSwarms && b.cooldown <= 0) {
          incomingSwarm =
            this.activeSwarms.find(
              (s) => s && this.isEnemyTeam(b.team, s.team) && Math.hypot(s.x - b.x, s.z - b.z) <= effRange
            ) ||
            this.projectiles.find(
              (p) =>
                p && this.isEnemyTeam(b.team, p.team) && p.interceptable && Math.hypot(p.x - b.x, p.z - b.z) <= effRange
            );
        }

        if (target) {
          const targetYaw = Math.atan2(target.x - b.x, target.z - b.z);
          b.turretYaw = lerpAngle(b.turretYaw, targetYaw, clamp(6.0 * dt, 0, 1));
          const isOmni = b.weapon.projectile === 'emp_pulse' || b.weapon.projectile === 'swarm';
          if (b.cooldown <= 0 && (isOmni || Math.abs(angleDiff(b.turretYaw, targetYaw)) < 0.45)) {
            this._fireWeapon(b, b.weapon, target);
          }
        } else if (incomingSwarm) {
          this._fireWeapon(b, b.weapon, incomingSwarm);
        }
      }
    }
  }

  _updateUnits(dt) {
    const groundUnits = [];
    const flyingUnits = [];

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;

      u.cooldown = Math.max(0, u.cooldown - dt * ((u.empTimer || 0) > 0 ? 0.35 : 1.0));
      u.recoil *= Math.exp(-dt * 12);

      // Regenerate ONLY destroyed drones in Swarmer magazine
      if (u.droneMax > 0 && u.droneRegenRate > 0) {
        const deployed = u.droneDeployed || 0;
        const reserve = u.droneReserve || 0;
        const missing = Math.max(0, u.droneMax - reserve - deployed);
        if (missing > 0) {
          const maxCap = Math.max(0, u.droneMax - deployed);
          u.droneReserve = Math.min(maxCap, reserve + Math.min(missing, u.droneRegenRate * dt));
        }
      }

      // Harvester self-repair + Elite Veterancy regen
      if (u.hp < (u._prevHp ?? u.hp)) {
        u.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
        u.selfRepairActive = false;
      }
      u.selfRepairCooldown = Math.max(0, (u.selfRepairCooldown || 0) - dt);

      const unitRegenMult = this.relics?.getTeamBonuses?.(u.team)?.vitrixRegenMult ?? 1.0;
      if (u.selfRepair > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + u.selfRepair * unitRegenMult * dt);
      }
      const vetRegen = VETERANCY[u.vetRank || 0]?.regen || 0;
      if (vetRegen > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + vetRegen * unitRegenMult * dt);
      }

      // Built-in vehicle self-repair micro-drones (slow trickle out of combat, drains Alloy)
      if (u.category === 'vehicle' && u.hp < u.maxHp && u.selfRepairCooldown <= 0) {
        const wantHeal = Math.min(u.maxHp - u.hp, REPAIR_CONFIG.vehicleSelfRate * dt);
        const actualHeal = this._consumeRepairAlloy(u.team, wantHeal, REPAIR_CONFIG.selfAlloyPerHp, dt);
        if (actualHeal > 0) {
          u.hp = Math.min(u.maxHp, u.hp + actualHeal);
          u.selfRepairActive = true;
        } else {
          u.selfRepairActive = false;
        }
      } else {
        u.selfRepairActive = false;
      }
      u._prevHp = u.hp;

      if (u._pendingGarrisonId != null && this.worldMechanics) {
        if (this.worldMechanics.enterGarrison(u, u._pendingGarrisonId)) {
          delete u._pendingGarrisonId;
          continue;
        }
      }
      if (u.type === 'harvester') {
        this._updateHarvester(u, dt);
      } else if (u.type === 'salvager' || u.isSalvager) {
        this._updateSalvager(u, dt);
      } else if (u.isEngineer) {
        this._updateEngineer(u, dt);
      } else {
        this._updateCombatUnit(u, dt);
      }

      if (u.hp > 0 && u.flying) {
        this._applyWindToFlyingUnit(u, dt);
      }

      // Update per-unit snow accumulation & carve ground tracks in snow
      if (u.hp > 0) {
        const w = this.weather;
        const snowDepth = w?.snowDepth || 0;
        const movedDist = Math.hypot(u.x - (u.prevX ?? u.x), u.z - (u.prevZ ?? u.z));
        if (!u.flying && snowDepth > 0.08 && movedDist > 0.14) {
          this._stampSnowTrack(u);
        }
        if (snowDepth > 0.01 && !u.flying) {
          const moving = movedDist > 0.04;
          const targetSnow = moving ? snowDepth * 0.34 : snowDepth;
          const accel = moving ? 0.35 : 0.06;
          u.snowCover = lerp(u.snowCover || 0, targetSnow, Math.min(1, dt * accel));
        } else {
          u.snowCover = Math.max(0, (u.snowCover || 0) - dt * (u.flying ? 0.45 : 0.15));
        }
      }

      if (u.hp > 0) {
        if (u.flying) flyingUnits.push(u);
        else groundUnits.push(u);
      }
    }

    // Refresh spatial hash with post-movement positions for O(1) separation queries
    this._rebuildUnitSpatialGrid();

    // Apply gentle separation steering separately for ground and air units
    for (let i = 0; i < groundUnits.length; i++) {
      const u = groundUnits[i];
      if (
        u.state === HARV_STATE.UNLOADING ||
        u.state === HARV_STATE.HARVESTING ||
        u.state === SALVAGER_STATE.GATHER_SCRAP ||
        u.state === SALVAGER_STATE.UNLOAD_SCRAP
      )
        continue;
      const { sx, sz } = this._computeSeparationFast(u, false, 2.4);
      if (sx !== 0 || sz !== 0) {
        const nextX = clamp(u.x + sx * dt, 1.0, WORLD_SIZE - 1.0);
        const nextZ = clamp(u.z + sz * dt, 1.0, WORLD_SIZE - 1.0);
        const mCls = u.movementClass || (u.maglev ? 'hover' : 'ground');
        if (
          this.pathfinder.isWorldWalkable(nextX, nextZ, {
            teamAlliance: this._getAlliance(u.team),
            movementClass: mCls,
          })
        ) {
          u.x = nextX;
          u.z = nextZ;
          u.y = this.map.getHeightAtWorld(u.x, u.z) + (mCls === 'hover' ? u.hoverOffset || 0.35 : 0);
        }
      }
    }

    for (let i = 0; i < flyingUnits.length; i++) {
      const u = flyingUnits[i];
      const { sx, sz } = this._computeSeparationFast(u, true, 2.4);
      if (sx !== 0 || sz !== 0) {
        u.x = clamp(u.x + sx * dt, 1.0, WORLD_SIZE - 1.0);
        u.z = clamp(u.z + sz * dt, 1.0, WORLD_SIZE - 1.0);
        u.y = this.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
      }
    }
  }

  _advanceWaypointOrPatrol(u) {
    if (u.waypoints && u.waypoints.length > 0) {
      const nextWp = u.waypoints.shift();
      u.moveGoal = { x: nextWp.x, z: nextWp.z };
      u.attackMove = !!nextWp.attackMove;
      u.path = this._computePathForUnit(u, nextWp.x, nextWp.z);
      u.state = nextWp.attackMove ? 'ATTACK_MOVE' : 'MOVING';
      u.guardAnchor = u.stance === 'guard' ? { x: nextWp.x, z: nextWp.z } : null;
      u.stuckTimer = 0;
      return true;
    }

    if (u.patrolPoints && u.patrolPoints.length >= 2) {
      u.patrolIndex = (u.patrolIndex + 1) % u.patrolPoints.length;
      const goal = u.patrolPoints[u.patrolIndex];
      u.moveGoal = { x: goal.x, z: goal.z };
      u.attackMove = true;
      u.path = this._computePathForUnit(u, goal.x, goal.z);
      u.state = 'ATTACK_MOVE';
      u.stuckTimer = 0;
      return true;
    }

    u.state = 'IDLE';
    return false;
  }

  _updateEngineer(u, dt) {
    if (u.state === 'ENGINEER_ACTION') {
      const target = this.buildings.find((b) => b.id === u.engineerTargetId && b.hp > 0);
      if (!target) {
        u.engineerTargetId = null;
        u.state = 'IDLE';
        return;
      }

      const halfW = target.w * TILE_SIZE * 0.5;
      const halfH = target.h * TILE_SIZE * 0.5;
      const edgeDx = Math.max(0, Math.abs(u.x - target.x) - halfW);
      const edgeDz = Math.max(0, Math.abs(u.z - target.z) - halfH);
      const edgeDist = Math.hypot(edgeDx, edgeDz);

      if (edgeDist > 2.4) {
        if (u.path.length === 0 || this.tick % 15 === 0) {
          u.path = this._computePathForUnit(u, target.x, target.z);
        }
        this._followPath(u, dt);
        return;
      }

      // Within range 2.4 of target building edge
      u.path = [];
      u.vx = 0;
      u.vz = 0;
      const faceYaw = Math.atan2(target.x - u.x, target.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;

      if (this.isAllyTeam(u.team, target.team)) {
        // Friendly or allied building: repair continuously at 45 HP/s
        if (target.hp < target.maxHp) {
          target.hp = Math.min(target.maxHp, target.hp + 45 * dt);
          u.sparkTimer = Math.max(0, (u.sparkTimer || 0) - dt);
          if (u.sparkTimer <= 0) {
            u.sparkTimer = 0.35;
            this.pushEffect({
              type: 'repair_spark',
              x: target.x,
              y: target.y + 1.0,
              z: target.z,
              bx: u.x,
              bz: u.z,
              life: 0.3,
              maxLife: 0.3,
            });
          }
        } else {
          u.engineerTargetId = null;
          u.state = 'IDLE';
        }
      } else {
        const stolenRelics = this.relics?.infiltrateSocket?.(u, target);
        if (stolenRelics && stolenRelics.length > 0) {
          u.engineerTargetId = null;
          u.state = 'IDLE';
          return;
        }
        // Enemy building: CAPTURE!
        const prevTeam = target.team;
        target.team = u.team;
        target.repairing = false;
        target.poweredOff = false;
        target.cooldown = 0;
        u.engineerTargetId = null;

        this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
        this.recalculateEconomy();
        if (prevTeam === this.localTeam || u.team === this.localTeam) {
          this._rebuildInfluenceField();
        }

        // Consume Sapper Droid without combat-death penalty
        u.hp = 0;
        u._deadHandled = true;

        this.pushEffect({
          type: 'repair_spark',
          x: target.x,
          y: target.y + 1.4,
          z: target.z,
          bx: u.x,
          bz: u.z,
          life: 0.6,
          maxLife: 0.6,
        });
        this.popups.push({
          text: 'CAPTURED!',
          x: target.x,
          y: target.y + 3.2,
          z: target.z,
          team: u.team,
          color: '#3ef7ff',
          life: 1.8,
          maxLife: 1.8,
        });
        this.pushAlert('capture', 'STRUCTURE CAPTURED!', target.x, target.z, u.team);
        this.pushAudioEvent('capture', { x: target.x, z: target.z, team: u.team });
        if (u.team === 0) this._updateFog();
      }
      return;
    }

    if (u.state === 'MOVING' || u.state === 'ATTACK_MOVE') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        this._advanceWaypointOrPatrol(u);
      }
      return;
    }

    u.vx = 0;
    u.vz = 0;
    u.roll *= Math.exp(-dt * 8);
  }

  _clearWorkerPathBlocked(u) {
    if (!u) return;
    u.pathBlocked = false;
    u.pathBlockedReason = null;
    u._blockedSec = 0;
  }

  _reportWorkerPathBlocked(u, reasonText) {
    if (!u) return;
    u.pathBlocked = true;
    u.pathBlockedReason = reasonText;
    if (u.team === (this.localTeam ?? 0) && this.time >= (u._nextBlockedAlertAt || 0)) {
      u._nextBlockedAlertAt = this.time + 16.0;
      this.pushAlertPing('blocked', u.x, u.z, reasonText, 'path_blocked', 6.5);
      this.popups.push({
        text: 'PATH BLOCKED!',
        x: u.x,
        y: (u.y ?? this.map.getHeightAtWorld(u.x, u.z)) + 2.4,
        z: u.z,
        team: u.team,
        color: '#ff6b4a',
        life: 2.4,
        maxLife: 2.4,
      });
    }
  }

  _findReachableDropoffPath(u, building, preferredWorld = null) {
    if (!u || !building) return null;
    const teamAlliance = this._getAlliance(u.team);
    const moveClass = u.movementClass || 'ground';
    const tryDest = (wx, wz) => {
      const t = this.map.worldToTile(wx, wz);
      if (!this.pathfinder.isTileWalkable(t.tx, t.tz, teamAlliance, moveClass)) return null;
      const start = this.map.worldToTile(u.x, u.z);
      if (start.tx === t.tx && start.tz === t.tz) {
        return { path: [{ x: wx, z: wz }], dest: { x: wx, z: wz } };
      }
      const path = this.pathfinder.findPathWorld(u.x, u.z, wx, wz, {
        teamAlliance,
        movementClass: moveClass,
        allowPartial: false,
      });
      return path.length > 0 ? { path, dest: { x: wx, z: wz } } : null;
    };

    if (preferredWorld) {
      const hit = tryDest(preferredWorld.x, preferredWorld.z);
      if (hit) return hit;
    }

    const candidates = [];
    for (let dx = 0; dx < building.w; dx++) candidates.push([building.tx + dx, building.tz + building.h]);
    for (let dx = 0; dx < building.w; dx++) candidates.push([building.tx + dx, building.tz - 1]);
    for (let dz = 0; dz < building.h; dz++) candidates.push([building.tx + building.w, building.tz + dz]);
    for (let dz = 0; dz < building.h; dz++) candidates.push([building.tx - 1, building.tz + dz]);

    for (let i = 0; i < candidates.length; i++) {
      const [cx, cz] = candidates[i];
      if (!this.map.inBounds(cx, cz)) continue;
      const w = this.map.tileToWorld(cx, cz);
      const hit = tryDest(w.x, w.z);
      if (hit) return hit;
    }
    return null;
  }

  _updateHarvester(u, dt) {
    if (u.badCrystalCooldown.size > 0) {
      for (const [k, exp] of u.badCrystalCooldown.entries()) {
        if (this.time >= exp) u.badCrystalCooldown.delete(k);
      }
    }

    if (u.state === 'MOVING') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        if (!this._advanceWaypointOrPatrol(u)) {
          if (u.cargo >= u.cargoCapacity) {
            u.targetRefineryId = null;
            u.state = HARV_STATE.RETURN_REFINERY;
          } else {
            u.state = HARV_STATE.SEEK_CRYSTAL;
          }
        }
      }
      return;
    }

    if (u.state === HARV_STATE.SEEK_CRYSTAL) {
      if (u.cargo >= u.cargoCapacity) {
        u.targetRefineryId = null;
        u.state = HARV_STATE.RETURN_REFINERY;
        u.path = [];
        return;
      }
      const target = this._findBestCrystalForHarvester(u);
      if (target) {
        u.targetCrystal = target;
        const w = this.crystalSim.getTileCrystalWorldPos(target.tx, target.tz);
        const start = this.map.worldToTile(u.x, u.z);
        const dist = Math.hypot(w.x - u.x, w.z - u.z);
        if (dist <= 1.85 || (start.tx === target.tx && start.tz === target.tz)) {
          this._clearWorkerPathBlocked(u);
          u.path = [];
          u.state = HARV_STATE.HARVESTING;
          u.stuckTimer = 0;
          return;
        }
        const path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, {
          teamAlliance: this._getAlliance(u.team),
          allowPartial: false,
        });
        if (path.length > 0) {
          this._clearWorkerPathBlocked(u);
          u.path = path;
          u.state = HARV_STATE.MOVE_TO_CRYSTAL;
          u.stuckTimer = 0;
        } else {
          u.badCrystalCooldown.set(target.tz * MAP_SIZE + target.tx, this.time + 5.0);
          u._blockedSec = (u._blockedSec || 0) + dt;
          if (u._blockedSec >= 1.2) {
            this._reportWorkerPathBlocked(u, 'HARVESTER TRAPPED — CANNOT REACH VITRIX');
          }
        }
      } else if (u.badCrystalCooldown.size > 0) {
        u._blockedSec = (u._blockedSec || 0) + dt;
        if (u._blockedSec >= 1.2) {
          this._reportWorkerPathBlocked(u, 'HARVESTER TRAPPED — CANNOT REACH VITRIX');
        }
      } else {
        this._clearWorkerPathBlocked(u);
      }
      return;
    }

    if (u.state === HARV_STATE.MOVE_TO_CRYSTAL) {
      if (!u.targetCrystal) {
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      const { tx, tz } = u.targetCrystal;
      if (!this._isHarvestableCrystalTile(tx, tz)) {
        u.targetCrystal = null;
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      const w = this.crystalSim.getTileCrystalWorldPos(tx, tz);
      const dist = Math.hypot(w.x - u.x, w.z - u.z);
      if (dist <= 1.65) {
        u.path = [];
        u.state = HARV_STATE.HARVESTING;
        u.stuckTimer = 0;
        return;
      }
      const arrived = this._followPath(u, dt);
      if (arrived || u.stuckTimer > 3.5) {
        if (Math.hypot(w.x - u.x, w.z - u.z) <= 2.15) {
          u.state = HARV_STATE.HARVESTING;
        } else {
          u.badCrystalCooldown.set(tz * MAP_SIZE + tx, this.time + 5.0);
          u.state = HARV_STATE.SEEK_CRYSTAL;
        }
      }
      return;
    }

    if (u.state === HARV_STATE.HARVESTING) {
      if (u.cargo >= u.cargoCapacity) {
        u.targetRefineryId = null;
        u.state = HARV_STATE.RETURN_REFINERY;
        u.path = [];
        return;
      }

      let tc = u.targetCrystal;
      if (!tc || !this._isHarvestableCrystalTile(tc.tx, tc.tz)) {
        const adj = this._findAdjacentCrystal(u);
        if (adj) {
          u.targetCrystal = adj;
          const w = this.crystalSim.getTileCrystalWorldPos(adj.tx, adj.tz);
          if (Math.hypot(w.x - u.x, w.z - u.z) > 2.15) {
            u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, { teamAlliance: this._getAlliance(u.team) });
            u.state = HARV_STATE.MOVE_TO_CRYSTAL;
            return;
          }
          tc = adj;
        } else {
          if (u.cargo >= u.cargoCapacity * 0.7) {
            u.targetRefineryId = null;
            u.state = HARV_STATE.RETURN_REFINERY;
          } else {
            u.state = HARV_STATE.SEEK_CRYSTAL;
          }
          u.path = [];
          return;
        }
      }

      const w = this.crystalSim.getTileCrystalWorldPos(tc.tx, tc.tz);
      if (Math.hypot(w.x - u.x, w.z - u.z) > 2.25) {
        u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, { teamAlliance: this._getAlliance(u.team) });
        u.state = u.path.length > 0 ? HARV_STATE.MOVE_TO_CRYSTAL : HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      const faceYaw = Math.atan2(w.x - u.x, w.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;

      u.scoopPhase += dt * 4.5 * Math.PI * 2;
      const faction = this.getFaction(u.team);
      const harvestMult = faction.harvestMult ?? faction.harvestRateMult ?? 1.0;
      u.harvestAccum += u.harvestRate * harvestMult * dt;

      if (u.harvestAccum >= 1.0) {
        const want = Math.min(Math.floor(u.harvestAccum), u.cargoCapacity - u.cargo);
        u.harvestAccum -= want;
        if (want > 0) {
          const res = this.crystalSim.harvestTile(tc.tx, tc.tz, want);
          if (res.harvested > 0) {
            u.cargo += res.harvested;
            u.cargoValue += res.value;
            if (res.variant === CRYSTAL_STARFIRE) u.cargoStarfire = (u.cargoStarfire || 0) + res.harvested;
            else if (res.variant === CRYSTAL_VOLTAIC) u.cargoVoltaic += res.harvested;
            else u.cargoViridian += res.harvested;
            u.cargoVariant =
              (u.cargoStarfire || 0) > 0
                ? CRYSTAL_STARFIRE
                : u.cargoVoltaic >= u.cargoViridian
                  ? CRYSTAL_VOLTAIC
                  : CRYSTAL_VIRIDIAN;
            this.stats[u.team].harvested += res.harvested;
          }
        }
      }

      u.sparkTimer += dt;
      if (u.sparkTimer >= 0.35) {
        u.sparkTimer = 0;
        this.pushEffect({
          type: 'harvest_spark',
          x: w.x,
          y: w.y + 0.5,
          z: w.z,
          tx: u.x,
          tz: u.z,
          variant: this.crystalSim.variant[tc.tz * MAP_SIZE + tc.tx] || CRYSTAL_VIRIDIAN,
          life: 0.3,
          maxLife: 0.3,
        });
        this.pushAudioEvent('harvest_spark', { x: w.x, z: w.z, team: u.team });
      }

      if (u.cargo >= u.cargoCapacity) {
        u.targetRefineryId = null;
        u.state = HARV_STATE.RETURN_REFINERY;
        u.path = [];
      }
      return;
    }

    if (u.state === HARV_STATE.RETURN_REFINERY) {
      let ref =
        (u.targetRefineryId != null
          ? this.buildings.find(
              (b) =>
                b.id === u.targetRefineryId &&
                b.team === u.team &&
                b.hp > 0 &&
                (b.buildProgress ?? 1.0) >= 1.0 &&
                b.type === 'refinery'
            )
          : null) || this._findNearestRefinery(u);
      if (!ref) return;
      u.targetRefineryId = ref.id;

      const dockX = clamp(ref.x + 1.38, 1.5, WORLD_SIZE - 1.5);
      const dockZ = clamp(ref.z + ref.h * TILE_SIZE * 0.5 + 1.0, 1.5, WORLD_SIZE - 1.5);
      const dist = Math.hypot(dockX - u.x, dockZ - u.z);
      const dxEdge = Math.max(0, Math.abs(u.x - ref.x) - ref.w * TILE_SIZE * 0.5);
      const dzEdge = Math.max(0, Math.abs(u.z - ref.z) - ref.h * TILE_SIZE * 0.5);
      const harvAlliance = this._getAlliance(u.team);
      const dockWalkable = this.pathfinder.isWorldWalkable(dockX, dockZ, harvAlliance);
      const southAdjacent = u.z >= ref.z - 0.4 && Math.hypot(dxEdge, dzEdge) <= 2.25;
      if (dist <= 1.25 || (southAdjacent && (!dockWalkable || (u.stuckTimer || 0) > 1.2))) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
        return;
      }

      if (u.path.length === 0) {
        let route = this._findReachableDropoffPath(u, ref, { x: dockX, z: dockZ });
        if (!route) {
          const altRef = this.buildings.find(
            (b) =>
              b &&
              b.id !== ref.id &&
              b.team === u.team &&
              b.hp > 0 &&
              (b.buildProgress ?? 1.0) >= 1.0 &&
              b.type === 'refinery' &&
              this._findReachableDropoffPath(u, b)
          );
          if (altRef) {
            ref = altRef;
            u.targetRefineryId = altRef.id;
            route = this._findReachableDropoffPath(u, altRef);
          }
        }
        if (route) {
          this._clearWorkerPathBlocked(u);
          u.path = route.path;
        } else {
          u._blockedSec = (u._blockedSec || 0) + dt;
          if (u._blockedSec >= 1.2) {
            this._reportWorkerPathBlocked(u, 'HARVESTER BLOCKED — CANNOT REACH REFINERY');
          }
          return;
        }
      }
      const arrived = this._followPath(u, dt);
      const postDist = Math.hypot(dockX - u.x, dockZ - u.z);
      const postDx = Math.max(0, Math.abs(u.x - ref.x) - ref.w * TILE_SIZE * 0.5);
      const postDz = Math.max(0, Math.abs(u.z - ref.z) - ref.h * TILE_SIZE * 0.5);
      const postSouthAdj = u.z >= ref.z - 0.4 && Math.hypot(postDx, postDz) <= 2.35;
      if (
        postDist <= 1.25 ||
        (arrived && postDist <= 2.2) ||
        (postSouthAdj && (!dockWalkable || (u.stuckTimer || 0) > 1.2))
      ) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
      } else if (arrived || u.stuckTimer > 3.5) {
        const route = this._findReachableDropoffPath(u, ref, { x: dockX, z: dockZ });
        if (route) {
          this._clearWorkerPathBlocked(u);
          u.path = route.path;
        } else {
          u.path = [];
          this._reportWorkerPathBlocked(u, 'HARVESTER BLOCKED — CANNOT REACH REFINERY');
        }
        u.stuckTimer = 0;
      }
      return;
    }

    if (u.state === HARV_STATE.UNLOADING) {
      const ref = this.buildings.find((b) => b.id === u.targetRefineryId && b.hp > 0) || this._findNearestRefinery(u);
      if (!ref) {
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }

      ref.unloading = true;
      u.yaw = lerpAngle(u.yaw, Math.PI, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;
      u.unloadTimer += dt;

      if (u.unloadTimer >= u.unloadTime) {
        const payout = Math.round(
          (u.cargoValue || 0) *
            (this.relics?.getTeamBonuses?.(u.team)?.yieldMult ?? 1.0) *
            this._getUnfairAiMult(u.team, 'incomeMult')
        );
        u.cargo = 0;
        u.cargoValue = 0;
        u.cargoViridian = 0;
        u.cargoVoltaic = 0;
        u.cargoStarfire = 0;
        u.cargoVariant = 0;
        u.unloadTimer = 0;
        if (payout > 0) {
          this.depositCredits(u.team, payout, ref.x, ref.z);
        }
        u.state = HARV_STATE.SEEK_CRYSTAL;
      }
    }
  }

  _findBestCrystalForHarvester(u) {
    const ref = this._findNearestRefinery(u);
    const rx = ref ? ref.x : u.x;
    const rz = ref ? ref.z : u.z;

    let best = null;
    let bestScore = Infinity;

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const amt = this.crystalSim.amount[idx];
        if (amt <= 0) continue;
        if (!this._isHarvestableCrystalTile(tx, tz)) continue;
        if (u.badCrystalCooldown.has(idx)) continue;

        const wx = (tx + 0.5) * TILE_SIZE;
        const wz = (tz + 0.5) * TILE_SIZE;
        const dUnit = Math.hypot(wx - u.x, wz - u.z);
        const dRef = Math.hypot(wx - rx, wz - rz);
        const isVoltaic = this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC;
        const score = dUnit * 0.7 + dRef * 0.55 - (isVoltaic ? 6.0 : 0) - amt * 0.05;
        if (score < bestScore) {
          bestScore = score;
          best = { tx, tz };
        }
      }
    }
    return best;
  }

  _findAdjacentCrystal(u) {
    const { tx: cx, tz: cz } = this.map.worldToTile(u.x, u.z);
    let best = null;
    let bestDist = Infinity;
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (!this._isHarvestableCrystalTile(tx, tz)) continue;
        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          best = { tx, tz };
        }
      }
    }
    return best;
  }

  _findNearestRefinery(u) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.team !== u.team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || b.type !== 'refinery') continue;
      const d = Math.hypot(b.x - u.x, b.z - u.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  _updateSalvager(u, dt) {
    if (!u.badScrapCooldown) u.badScrapCooldown = new Map();
    if (u.badScrapCooldown.size > 0) {
      for (const [k, exp] of u.badScrapCooldown.entries()) {
        if (this.time >= exp) u.badScrapCooldown.delete(k);
      }
    }
    const cap = u.cargoCap || u.cargoCapacity || 32;
    u.cargoCap = cap;
    u.cargoCapacity = cap;

    if (u.state === 'MOVING') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        if (!this._advanceWaypointOrPatrol(u)) {
          if (u.cargo >= cap) {
            u.targetSmelterId = null;
            u.state = SALVAGER_STATE.RETURN_SMELTER;
          } else {
            u.state = SALVAGER_STATE.SEEK_SCRAP;
          }
        }
      }
      return;
    }

    if (u.state === SALVAGER_STATE.SEEK_SCRAP) {
      if (u.cargo >= cap) {
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
        return;
      }
      const target = this._findBestScrapForSalvager(u);
      if (target) {
        u.targetScrapId = target.id;
        const path = this.pathfinder.findPathWorld(u.x, u.z, target.x, target.z, {
          teamAlliance: this._getAlliance(u.team),
          movementClass: u.movementClass || 'ground',
          allowPartial: false,
        });
        if (path.length > 0 || Math.hypot(target.x - u.x, target.z - u.z) <= 2.5) {
          this._clearWorkerPathBlocked(u);
          u.path = path;
          u.state = SALVAGER_STATE.MOVE_TO_SCRAP;
          u.stuckTimer = 0;
        } else {
          u.badScrapCooldown.set(target.id, this.time + 5.0);
          u._blockedSec = (u._blockedSec || 0) + dt;
          if (u._blockedSec >= 1.2) {
            this._reportWorkerPathBlocked(u, 'SALVAGER TRAPPED — CANNOT REACH SCRAP');
          }
        }
      } else if (u.cargo > 0) {
        this._clearWorkerPathBlocked(u);
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
      } else if (u.badScrapCooldown.size > 0) {
        u._blockedSec = (u._blockedSec || 0) + dt;
        if (u._blockedSec >= 1.2) {
          this._reportWorkerPathBlocked(u, 'SALVAGER TRAPPED — CANNOT REACH SCRAP');
        }
      } else {
        this._clearWorkerPathBlocked(u);
      }
      return;
    }

    if (u.state === SALVAGER_STATE.MOVE_TO_SCRAP) {
      const field = (this.scrapFields || []).find((sf) => sf && sf.id === u.targetScrapId && sf.amount > 0);
      if (!field) {
        u.targetScrapId = null;
        u.state = SALVAGER_STATE.SEEK_SCRAP;
        return;
      }
      const dist = Math.hypot(field.x - u.x, field.z - u.z);
      if (dist <= 2.4) {
        u.path = [];
        u.state = SALVAGER_STATE.GATHER_SCRAP;
        u.stuckTimer = 0;
        return;
      }
      if (u.path.length === 0) {
        u.path = this._computePathForUnit(u, field.x, field.z);
      }
      const arrived = this._followPath(u, dt);
      if (arrived || u.stuckTimer > 3.5) {
        if (Math.hypot(field.x - u.x, field.z - u.z) <= 3.2) {
          u.path = [];
          u.state = SALVAGER_STATE.GATHER_SCRAP;
        } else {
          u.badScrapCooldown.set(field.id, this.time + 5.0);
          u.targetScrapId = null;
          u.state = SALVAGER_STATE.SEEK_SCRAP;
        }
      }
      return;
    }

    if (u.state === SALVAGER_STATE.GATHER_SCRAP) {
      if (u.cargo >= cap) {
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
        return;
      }
      const fieldIdx = (this.scrapFields || []).findIndex((sf) => sf && sf.id === u.targetScrapId && sf.amount > 0);
      const field = fieldIdx >= 0 ? this.scrapFields[fieldIdx] : null;
      if (!field) {
        u.targetScrapId = null;
        if (u.cargo >= cap * 0.5) {
          u.targetSmelterId = null;
          u.state = SALVAGER_STATE.RETURN_SMELTER;
        } else {
          u.state = SALVAGER_STATE.SEEK_SCRAP;
        }
        u.path = [];
        return;
      }
      const dist = Math.hypot(field.x - u.x, field.z - u.z);
      if (dist > 3.2) {
        u.path = this._computePathForUnit(u, field.x, field.z);
        u.state = u.path.length > 0 ? SALVAGER_STATE.MOVE_TO_SCRAP : SALVAGER_STATE.SEEK_SCRAP;
        return;
      }

      const faceYaw = Math.atan2(field.x - u.x, field.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;
      u.scoopPhase += dt * 4.5 * Math.PI * 2;

      const gatherRate = u.gatherRate || UNITS.salvager?.gatherRate || 4.0;
      u.harvestAccum += gatherRate * dt;
      if (u.harvestAccum >= 1.0) {
        const want = Math.min(Math.floor(u.harvestAccum), cap - u.cargo, Math.floor(field.amount));
        if (want > 0) {
          u.harvestAccum -= want;
          u.cargo += want;
          field.amount = Math.max(0, field.amount - want);
          if (field.amount <= 0 && field.isWreckagePile) {
            this.scrapFields.splice(fieldIdx, 1);
            u.targetScrapId = null;
          }
        }
      }

      u.sparkTimer += dt;
      if (u.sparkTimer >= 0.4) {
        u.sparkTimer = 0;
        this.pushEffect({
          type: 'repair_spark',
          x: field.x,
          y: (field.y ?? this.map.getHeightAtWorld(field.x, field.z)) + 0.5,
          z: field.z,
          bx: u.x,
          bz: u.z,
          life: 0.3,
          maxLife: 0.3,
        });
      }

      if (u.cargo >= cap) {
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
      }
      return;
    }

    if (u.state === SALVAGER_STATE.RETURN_SMELTER) {
      let drop =
        (u.targetSmelterId != null
          ? this.buildings.find(
              (b) =>
                b.id === u.targetSmelterId &&
                b.team === u.team &&
                b.hp > 0 &&
                (b.buildProgress ?? 1.0) >= 1.0 &&
                (b.type === 'extractor' || b.type === 'yard')
            )
          : null) || this._findNearestAlloyDropoff(u);
      if (!drop) return;
      u.targetSmelterId = drop.id;

      const dxEdge = Math.max(0, Math.abs(u.x - drop.x) - drop.w * TILE_SIZE * 0.5);
      const dzEdge = Math.max(0, Math.abs(u.z - drop.z) - drop.h * TILE_SIZE * 0.5);
      const edgeDist = Math.hypot(dxEdge, dzEdge);
      if (edgeDist <= 2.3) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = SALVAGER_STATE.UNLOAD_SCRAP;
        u.unloadTimer = 0;
        return;
      }

      if (u.path.length === 0) {
        let route = this._findReachableDropoffPath(u, drop);
        if (!route) {
          const altDrop = this.buildings.find(
            (b) =>
              b &&
              b.id !== drop.id &&
              b.team === u.team &&
              b.hp > 0 &&
              (b.buildProgress ?? 1.0) >= 1.0 &&
              (b.type === 'extractor' || b.type === 'yard') &&
              this._findReachableDropoffPath(u, b)
          );
          if (altDrop) {
            drop = altDrop;
            u.targetSmelterId = altDrop.id;
            route = this._findReachableDropoffPath(u, altDrop);
          }
        }
        if (route) {
          this._clearWorkerPathBlocked(u);
          u.path = route.path;
        } else {
          u._blockedSec = (u._blockedSec || 0) + dt;
          if (u._blockedSec >= 1.2) {
            this._reportWorkerPathBlocked(u, 'SALVAGER BLOCKED — CANNOT REACH SMELTER');
          }
          return;
        }
      }
      const arrived = this._followPath(u, dt);
      const postDx = Math.max(0, Math.abs(u.x - drop.x) - drop.w * TILE_SIZE * 0.5);
      const postDz = Math.max(0, Math.abs(u.z - drop.z) - drop.h * TILE_SIZE * 0.5);
      if (Math.hypot(postDx, postDz) <= 2.5) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = SALVAGER_STATE.UNLOAD_SCRAP;
        u.unloadTimer = 0;
      } else if (arrived || u.stuckTimer > 3.5) {
        const route = this._findReachableDropoffPath(u, drop);
        if (route) {
          this._clearWorkerPathBlocked(u);
          u.path = route.path;
        } else {
          u.path = [];
          this._reportWorkerPathBlocked(u, 'SALVAGER BLOCKED — CANNOT REACH SMELTER');
        }
        u.stuckTimer = 0;
      }
      return;
    }

    if (u.state === SALVAGER_STATE.UNLOAD_SCRAP) {
      const drop =
        (u.targetSmelterId != null
          ? this.buildings.find((b) => b.id === u.targetSmelterId && b.team === u.team && b.hp > 0)
          : null) || this._findNearestAlloyDropoff(u);
      if (!drop) {
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        return;
      }

      drop.unloading = true;
      const faceYaw = Math.atan2(drop.x - u.x, drop.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;
      u.unloadTimer += dt;

      if (u.unloadTimer >= (u.unloadTime || 2.8)) {
        const faction = this.getFaction(u.team);
        const docSalMult = this.strategy?.getDoctrineBonuses?.(u.team)?.salvageMult ?? 1.0;
        const yieldMult = this.relics?.getTeamBonuses?.(u.team)?.yieldMult ?? 1.0;
        const payout = Math.round(
          (u.cargo || 0) *
            yieldMult *
            docSalMult *
            (faction.salvageMult ?? 1.0) *
            this._getUnfairAiMult(u.team, 'incomeMult')
        );
        u.cargo = 0;
        u.unloadTimer = 0;
        u.targetSmelterId = null;
        if (payout > 0) {
          const added = Math.round(this.depositAlloy(u.team, payout));
          if (added > 0) {
            this.popups.push({
              text: `+${added} ALLOY`,
              x: drop.x,
              y: (drop.y ?? this.map.getHeightAtWorld(drop.x, drop.z)) + 3.2,
              z: drop.z,
              team: u.team,
              color: '#f5a623',
              life: 1.5,
              maxLife: 1.5,
            });
          }
        }
        u.state = SALVAGER_STATE.SEEK_SCRAP;
      }
    }
  }

  _findBestScrapForSalvager(u) {
    const drop = this._findNearestAlloyDropoff(u);
    const rx = drop ? drop.x : u.x;
    const rz = drop ? drop.z : u.z;
    let best = null;
    let bestScore = Infinity;
    const fields = this.scrapFields || [];
    for (let i = 0; i < fields.length; i++) {
      const sf = fields[i];
      if (!sf || sf.amount <= 0) continue;
      if (u.badScrapCooldown?.has(sf.id)) continue;
      const dUnit = Math.hypot(sf.x - u.x, sf.z - u.z);
      const dDrop = Math.hypot(sf.x - rx, sf.z - rz);
      const score = dUnit * 0.7 + dDrop * 0.65 - (sf.isWreckagePile ? 4.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = sf;
      }
    }
    return best;
  }

  _findNearestAlloyDropoff(u) {
    let bestSmelter = null;
    let bestSmelterDist = Infinity;
    let bestYard = null;
    let bestYardDist = Infinity;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.team !== u.team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || b.packing) continue;
      const d = Math.hypot(b.x - u.x, b.z - u.z);
      if (b.type === 'extractor' && d < bestSmelterDist) {
        bestSmelterDist = d;
        bestSmelter = b;
      } else if (b.type === 'yard' && d < bestYardDist) {
        bestYardDist = d;
        bestYard = b;
      }
    }
    return bestSmelter || bestYard;
  }

  _dropWreckageScrap(wx, wz, alloyAmount) {
    const amt = Math.round(alloyAmount || 0);
    if (amt <= 0) return null;
    for (let i = 0; i < (this.scrapFields || []).length; i++) {
      const sf = this.scrapFields[i];
      if (!sf || sf.amount <= 0) continue;
      if (Math.hypot(sf.x - wx, sf.z - wz) <= 4.5) {
        sf.amount += amt;
        sf.maxAmount = Math.max(sf.maxAmount || sf.amount, sf.amount);
        return sf;
      }
    }
    if (!this.scrapFields) this.scrapFields = [];
    if (this.scrapFields.length >= 64) return null;
    const { tx, tz } = this.map.worldToTile(wx, wz);
    if (!this.pathfinder.isTileWalkable(tx, tz)) return null;
    const x = clamp(wx, 2.0, WORLD_SIZE - 2.0);
    const z = clamp(wz, 2.0, WORLD_SIZE - 2.0);
    const pile = {
      id: this._nextScrapFieldId++,
      tx,
      tz,
      x,
      y: this.map.getHeightAtWorld(x, z),
      z,
      amount: amt,
      maxAmount: amt,
      isStarter: false,
      isWreckagePile: true,
    };
    this.scrapFields.push(pile);
    return pile;
  }

  _updateCombatUnit(u, dt) {
    const weapon = u.weapon;
    const stance = u.stance || 'aggressive';

    // 0. Explicit force-fire order against a destructible city building/prop
    if (u.state === 'ATTACK_PROP' && weapon) {
      const prop = u.attackPropId != null ? this._propById.get(u.attackPropId) : null;
      if (!prop || prop.state !== 'intact') {
        u.attackPropId = null;
        u.state = 'IDLE';
        u.path = [];
        return;
      }
      const dist = Math.hypot(prop.x - u.x, prop.z - u.z);
      const propRad = prop.radius || 1.2;
      const effRange = this._getEffectiveRange(u.team, weapon, u) + propRad;
      const targetYaw = Math.atan2(prop.x - u.x, prop.z - u.z);

      if (dist > effRange) {
        if (u.path.length === 0 || this.tick % 10 === 0) {
          u.path = this._computePathForUnit(u, prop.x, prop.z);
        }
        this._followPath(u, dt);
        u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.0 * dt, 0, 1));
      } else {
        u.path = [];
        u.vx = 0;
        u.vz = 0;
        u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(u.turnRate * 2.2 * dt, 0, 1));
        u.yaw = lerpAngle(u.yaw, targetYaw, clamp(u.turnRate * dt, 0, 1));
        if ((u.empTimer || 0) <= 1.5 && u.cooldown <= 0 && Math.abs(angleDiff(u.turretYaw, targetYaw)) < 0.45) {
          const propTarget = {
            id: null,
            kind: 'prop',
            propId: prop.propId,
            x: prop.x,
            y: prop.y + 0.8,
            z: prop.z,
            hp: prop.hp,
            radius: propRad,
            flying: false,
            _propRef: prop,
          };
          this._fireWeapon(u, weapon, propTarget);
        }
      }
      return;
    }

    // 1. Validate explicit attack target
    let target = u.attackTargetId ? this.findEntityById(u.attackTargetId) : null;
    if (target && (target.hp <= 0 || (target.flying && !weapon?.canHitAir))) {
      u.attackTargetId = null;
      target = null;
    }

    // 2. Auto-acquire enemy when IDLE or ATTACK_MOVE based on stance
    const effWeaponRange = weapon ? this._getEffectiveRange(u.team, weapon, u) : 0;
    if (!target && weapon && (u.state === 'IDLE' || u.state === 'ATTACK_MOVE')) {
      let scanRange;
      if (stance === 'hold') {
        scanRange = effWeaponRange;
      } else if (stance === 'guard') {
        scanRange = effWeaponRange * 1.4;
      } else {
        // aggressive: actively engages threats in sight
        scanRange = Math.max(u.sight || 8, effWeaponRange + 4.0);
      }

      if (stance === 'guard' && u.guardAnchor && u.state === 'IDLE') {
        target = this._findBestTarget(u.guardAnchor.x, u.guardAnchor.z, u.team, scanRange, weapon);
      } else {
        target = this._findBestTarget(u.x, u.z, u.team, scanRange, weapon);
      }
    }

    // 3. Pure MOVING (ignores chasing, fires opportunistically within range)
    if (u.state === 'MOVING') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        this._advanceWaypointOrPatrol(u);
      }
      if (weapon) {
        const opp = this._findBestTarget(u.x, u.z, u.team, effWeaponRange, weapon);
        if (opp) this._aimAndFire(u, opp, dt);
        else u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
    }

    // 4. Stance target leash enforcement
    if (target && weapon) {
      const dist = Math.hypot(target.x - u.x, target.z - u.z);
      const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : target.radius || 0.5;
      const effectiveRange = effWeaponRange + targetRadius;

      if (stance === 'hold' && dist > effectiveRange) {
        // 'hold' never chases out of weapon range
        u.attackTargetId = null;
        target = null;
        if (u.state === 'ATTACKING') u.state = 'IDLE';
      } else if (stance === 'guard' && u.guardAnchor && dist > effectiveRange && u.state !== 'ATTACKING') {
        const anchorDist = Math.hypot(target.x - u.guardAnchor.x, target.z - u.guardAnchor.z);
        if (anchorDist > effWeaponRange * 1.4 + targetRadius) {
          target = null;
        }
      }
    }

    // 5. Engage or chase acquired target
    if (target && weapon) {
      const dist = Math.hypot(target.x - u.x, target.z - u.z);
      const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : target.radius || 0.5;
      const effectiveRange = effWeaponRange + targetRadius;

      if (dist > effectiveRange) {
        if (stance === 'guard' && !u.guardAnchor) {
          u.guardAnchor = { x: u.x, z: u.z };
        }
        if (u.path.length === 0 || this.tick % 10 === 0) {
          u.path = this._computePathForUnit(u, target.x, target.z);
        }
        this._followPath(u, dt);
        this._aimAndFire(u, target, dt, false);
      } else {
        if (u.state === 'ATTACKING') u.path = [];
        this._aimAndFire(u, target, dt, true);
      }
      return;
    }

    // 6. Resume ATTACK_MOVE / patrol / waypoints if target cleared
    if (u.state === 'ATTACK_MOVE') {
      if (u.path.length === 0 && u.moveGoal) {
        const dGoal = Math.hypot(u.moveGoal.x - u.x, u.moveGoal.z - u.z);
        if (dGoal > 1.2) {
          u.path = this._computePathForUnit(u, u.moveGoal.x, u.moveGoal.z);
        }
      }
      const arrived = this._followPath(u, dt);
      if (arrived) {
        this._advanceWaypointOrPatrol(u);
      }
      if (weapon) {
        u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
    }

    // 7. Guard stance returns to anchor after chasing
    if (stance === 'guard' && u.guardAnchor) {
      const dHome = Math.hypot(u.guardAnchor.x - u.x, u.guardAnchor.z - u.z);
      if (dHome > 1.2) {
        if (u.path.length === 0 || this.tick % 20 === 0) {
          u.path = this._computePathForUnit(u, u.guardAnchor.x, u.guardAnchor.z);
        }
        this._followPath(u, dt);
        return;
      }
    }

    if (u.state === 'ATTACKING') {
      u.state = 'IDLE';
    }

    // IDLE
    u.vx = 0;
    u.vz = 0;
    u.roll *= Math.exp(-dt * 8);
    if (weapon) {
      u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
    }
  }

  _aimAndFire(u, target, dt, canFire = true) {
    if (!u.weapon || !target || target.hp <= 0) return;
    const targetYaw = Math.atan2(target.x - u.x, target.z - u.z);
    const slewRate = u.weapon.projectile === 'shell' ? u.turnRate * 1.8 : u.turnRate * 2.2;
    u.turretYaw = lerpAngle(u.turretYaw, targetYaw, clamp(slewRate * dt, 0, 1));
    if (u.state !== 'MOVING' && u.state !== 'ATTACK_MOVE') {
      u.yaw = lerpAngle(u.yaw, targetYaw, clamp(u.turnRate * dt, 0, 1));
    }

    if (!canFire || (u.empTimer || 0) > 1.5) return;
    const dist = Math.hypot(target.x - u.x, target.z - u.z);
    const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : target.radius || 0.5;
    const effRange = this._getEffectiveRange(u.team, u.weapon, u);
    if (dist <= effRange + targetRadius && u.cooldown <= 0 && Math.abs(angleDiff(u.turretYaw, targetYaw)) < 0.4) {
      this._fireWeapon(u, u.weapon, target);
    }
  }

  _followPath(u, dt) {
    if (!u.path || u.path.length === 0) {
      u.vx = 0;
      u.vz = 0;
      u.roll *= Math.exp(-dt * 8);
      return true;
    }

    const wp = u.path[0];
    const dx = wp.x - u.x;
    const dz = wp.z - u.z;
    const dist = Math.hypot(dx, dz);

    if (dist < (u.flying ? 0.65 : 0.45)) {
      u.path.shift();
      u.stuckTimer = 0;
      u.lastDistToWaypoint = Infinity;
      return u.path.length === 0;
    }

    if (dist >= u.lastDistToWaypoint - 0.02) {
      u.stuckTimer += dt;
    } else {
      u.stuckTimer = Math.max(0, u.stuckTimer - dt);
    }
    u.lastDistToWaypoint = dist;

    const desiredYaw = Math.atan2(dx, dz);
    const prevYaw = u.yaw;
    u.yaw = lerpAngle(u.yaw, desiredYaw, clamp(u.turnRate * dt, 0, 1));
    const angVel = angleDiff(prevYaw, u.yaw) / dt;
    u.roll = clamp(angVel * 0.15, -0.18, 0.18);

    const empSpeedMult = (u.empTimer || 0) > 0 ? 0.35 : 1.0;
    let craterSpeedMult = 1.0;
    if (!u.flying && this.map.craterDepth) {
      const cTile = this.map.worldToTile(u.x, u.z);
      const craterVal = this.map.craterDepth[cTile.tz * MAP_SIZE + cTile.tx] || 0;
      if (craterVal > 0.12) {
        craterSpeedMult = clamp(1.0 - craterVal * 0.45, 0.52, 1.0);
      }
    }
    const disasterSpeedMult = this.disasters?.getUnitSpeedMult?.(u) ?? 1.0;
    const terrainSpeedMult = this.hazards?.getTerrainSpeedMult?.(u) ?? 1.0;
    const docSpeedMult = this.strategy?.getDoctrineBonuses?.(u.team)?.speedMult ?? 1.0;
    const dirSpeedMult = this.strategy?.getDirectiveBonuses?.(u.team)?.speedMult ?? 1.0;
    const stepDist = Math.min(
      dist,
      u.speed * empSpeedMult * craterSpeedMult * disasterSpeedMult * terrainSpeedMult * docSpeedMult * dirSpeedMult * dt
    );
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const nx = clamp(u.x + dirX * stepDist, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + dirZ * stepDist, 1.0, WORLD_SIZE - 1.0);

    const alliance = this._getAlliance(u.team);
    const movementClass = u.movementClass || (u.flying ? 'air' : u.maglev ? 'hover' : 'ground');
    const moveOpts = { teamAlliance: alliance, movementClass };
    const hoverLift = movementClass === 'hover' ? u.hoverOffset || 0.35 : 0;
    if (u.flying) {
      // Flying Gunships soar smoothly over rivers, cliffs, and structures
      u.vx = (nx - u.x) / dt;
      u.vz = (nz - u.z) / dt;
      u.x = nx;
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
    } else if (this.pathfinder.isWorldWalkable(nx, nz, moveOpts)) {
      u.vx = (nx - u.x) / dt;
      u.vz = (nz - u.z) / dt;
      u.x = nx;
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z) + hoverLift;
    } else if (this.pathfinder.isWorldWalkable(nx, u.z, moveOpts)) {
      u.x = nx;
      u.y = this.map.getHeightAtWorld(u.x, u.z) + hoverLift;
    } else if (this.pathfinder.isWorldWalkable(u.x, nz, moveOpts)) {
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z) + hoverLift;
    } else {
      u.stuckTimer += dt * 2;
    }

    u.walkPhase += stepDist * 2.2;
    return false;
  }

  _findBestTarget(x, z, team, maxRange, weapon = null) {
    const canHitAir = Boolean(weapon?.canHitAir);
    let best = null;
    let bestScore = Infinity;

    // Use pre-allocated O(1) unit spatial hash when populated this tick
    if (this._unitGridBuiltTick !== this.tick && this.units.length > 0) {
      this._rebuildUnitSpatialGrid();
    }
    const invCell = 1.0 / this._unitGridCellSize;
    const dim = this._unitGridDim;
    const maxC = dim - 1;
    const searchR = maxRange + 1.5;
    const minCx = clamp(Math.floor((x - searchR) * invCell), 0, maxC);
    const maxCx = clamp(Math.floor((x + searchR) * invCell), 0, maxC);
    const minCz = clamp(Math.floor((z - searchR) * invCell), 0, maxC);
    const maxCz = clamp(Math.floor((z + searchR) * invCell), 0, maxC);
    const allCells = this._unitGridCells;

    for (let cz = minCz; cz <= maxCz; cz++) {
      const rowOff = cz * dim;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cell = allCells[rowOff + cx];
        for (let i = 0; i < cell.length; i++) {
          const u = cell[i];
          if (!u || u.hp <= 0 || !this.isEnemyTeam(team, u.team)) continue;
          if (u.flying && !canHitAir) continue;
          if (this.hazards?.isUnitConcealed?.(u, team)) continue;
          const dx = u.x - x;
          const dz = u.z - z;
          const lim = maxRange + (u.radius || 0.5);
          const d2 = dx * dx + dz * dz;
          if (d2 <= lim * lim) {
            const d = Math.sqrt(d2);
            const airBonus = u.flying && weapon?.bonusVsAir ? -2.0 : 0;
            const score = d + (u.type === 'harvester' ? 2.0 : 0) + airBonus;
            if (score < bestScore) {
              bestScore = score;
              best = u;
            }
          }
        }
      }
    }

    if (best) return best;

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || !this.isEnemyTeam(team, b.team)) continue;
      if (b.type === 'sleeper' && this.sleepers && !this.sleepers.isVisibleToTeam(b, team)) continue;
      const bRadius = Math.max(b.w, b.h) * 0.8;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d <= maxRange + bRadius) {
        const score = d + (b.weapon ? -1.5 : 3.0);
        if (score < bestScore) {
          bestScore = score;
          best = b;
        }
      }
    }

    if (canHitAir && this.repairDrones && this.repairDrones.length > 0) {
      for (let i = 0; i < this.repairDrones.length; i++) {
        const d = this.repairDrones[i];
        if (!d || d.hp <= 0 || !this.isEnemyTeam(team, d.team)) continue;
        const dist = Math.hypot(d.x - x, d.z - z);
        if (dist <= maxRange + (d.radius || 0.45)) {
          const score = dist + 3.0;
          if (score < bestScore) {
            bestScore = score;
            best = d;
          }
        }
      }
    }

    if (!best && this.worldMechanics?.garrisons) {
      for (let i = 0; i < this.worldMechanics.garrisons.length; i++) {
        const g = this.worldMechanics.garrisons[i];
        if (!g || g.destroyed || !g.occupants?.length || g.owner < 0 || !this.isEnemyTeam(team, g.owner)) continue;
        const dist = Math.hypot(g.x - x, g.z - z);
        if (dist <= maxRange + (g.radius || 2.2) && dist < bestScore) {
          bestScore = dist;
          best = { ...g, id: 'garrison:' + g.id, _rawId: g.id, kind: 'garrison' };
        }
      }
    }

    if (!best && this.caches) {
      const nt = this.caches.getNearestNeutralTarget(x, z, maxRange);
      if (nt && (!nt.flying || canHitAir)) {
        best = { ...nt, id: 'neutral:' + nt.id, _rawId: nt.id, kind: 'neutral' };
      }
    }

    return best;
  }

  isUnitBehindFriendlyWall(unit) {
    if (!unit || unit.flying) return false;
    const ux = unit.x;
    const uz = unit.z;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (!BUILDINGS[b.type]?.isWall) continue;
      if (!this.isAllyTeam(unit.team, b.team)) continue;
      const dx = ux - b.x;
      const dz = uz - b.z;
      if (dx * dx + dz * dz <= 20.25) return true; // <= 4.5 world units (~2.25 tiles)
    }
    return false;
  }

  _getEffectiveRange(team, weapon, unit = null) {
    if (!weapon) return 0;
    const ts = this.teams[team];
    const docRangeMult = this.strategy?.getDoctrineBonuses?.(team)?.rangeMult ?? 1.0;
    let r = weapon.range * (ts?.research?.has('upg_sat_optics') ? 1.2 : 1.0) * docRangeMult;
    if (unit && this.isUnitBehindFriendlyWall(unit)) {
      r *= 1.15;
    }
    if (weapon?.projectile === 'swarm' && this.disasters) {
      r *= this.disasters.getSortieRangeMult(unit || attackerFallbackPos(this, team));
    }
    return r;
  }

  _interceptProjectilesInRadius(wx, wz, radius, friendlyTeam) {
    let killed = 0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p || !this.isEnemyTeam(friendlyTeam, p.team) || !p.interceptable) continue;
      if (Math.hypot(p.x - wx, p.z - wz) <= radius) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: p.x,
          y: p.y ?? 1.5,
          z: p.z,
          radius: 1.1,
          life: 0.35,
          maxLife: 0.35,
        });
        this.projectiles.splice(i, 1);
        killed++;
      }
    }
    for (let i = this.activeSwarms.length - 1; i >= 0; i--) {
      const s = this.activeSwarms[i];
      if (!s || !this.isEnemyTeam(friendlyTeam, s.team)) continue;
      if (Math.hypot(s.x - wx, s.z - wz) <= radius + 1.2) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: s.x,
          y: s.y ?? 1.8,
          z: s.z,
          radius: 1.6,
          life: 0.42,
          maxLife: 0.42,
        });
        const launcher = this.findEntityById(s.launcherId);
        if (launcher && launcher.hp > 0) {
          launcher.droneDeployed = Math.max(0, (launcher.droneDeployed || 0) - (s.maxCount || s.count || 0));
        }
        this.activeSwarms.splice(i, 1);
        killed++;
      }
    }
    for (let i = this.repairDrones.length - 1; i >= 0; i--) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0 || !this.isEnemyTeam(friendlyTeam, d.team)) continue;
      if (Math.hypot(d.x - wx, d.z - wz) <= radius + 1.0) {
        this.damageRepairDrone(d, 120, null);
        killed++;
      }
    }
    return killed;
  }

  _fireWeapon(attacker, weapon, target) {
    // Finite drone magazine check BEFORE triggering cooldown or muzzle flash
    if (weapon.projectile === 'swarm') {
      const avail = Math.floor(attacker.droneReserve || 0);
      if (avail < 6) {
        attacker.cooldown = 0.25;
        return;
      }
    }

    const ts = this.teams[attacker.team];
    const relicBonuses = this.relics?.getTeamBonuses?.(attacker.team);
    const stratDir = this.strategy?.getDirectiveBonuses?.(attacker.team);
    const stratDoc = this.strategy?.getDoctrineBonuses?.(attacker.team);
    const stratAdj = attacker.kind === 'building' ? this.strategy?.getAdjacencyBonus?.(attacker) : null;
    const obeliskRateMult =
      attacker.kind === 'building' && attacker.type === 'obelisk' && ts?.research?.has('upg_power_grid') ? 1.2 : 1.0;
    const aiRateMult = ts?.research?.has('upg_ai_telemetry') ? 1.2 : 1.0;
    const relicDefRateMult = attacker.kind === 'building' ? (relicBonuses?.defenseFireRateMult ?? 1.0) : 1.0;
    const stratRateMult = (stratDir?.rofMult ?? 1.0) * (stratAdj?.bastionFireRateMult ?? 1.0);
    attacker.cooldown = weapon.cooldown / (obeliskRateMult * aiRateMult * relicDefRateMult * stratRateMult);
    attacker.recoil = -0.35;
    if (attacker.kind === 'unit') attacker.firingRevealTimer = 2.0;

    const faction = this.getFaction(attacker.team);
    const ammoMult = ts?.research?.has('upg_voltaic_ammo') ? 1.25 : 1.0;
    const vetDmgMult = attacker.kind === 'unit' ? VETERANCY[attacker.vetRank || 0]?.dmgMult || 1.0 : 1.0;
    const hgBonus = this.worldMechanics?.getHighGroundBonus?.(attacker, target);
    const relicDefDmgMult = attacker.kind === 'building' ? (relicBonuses?.defenseDamageMult ?? 1.0) : 1.0;
    const leviAura = attacker.kind === 'unit' ? (this.strategy?.getLeviathanAura?.(attacker)?.damageMult ?? 1.0) : 1.0;
    const blueprintMult = this.strategy?.getBlueprintBuff?.(attacker.team)?.damageMult ?? 1.0;
    const hazAccMult = this.hazards?.getAccuracyMult?.(attacker) ?? 1.0;
    const dmg =
      weapon.damage *
      faction.damageMult *
      ammoMult *
      vetDmgMult *
      (hgBonus?.dmgMult ?? 1.0) *
      relicDefDmgMult *
      (stratDoc?.damageMult ?? 1.0) *
      leviAura *
      blueprintMult *
      hazAccMult;

    const muzzleDist = attacker.kind === 'building' ? 0.9 : (attacker.radius || 0.5) + 0.5;
    const muzzleY = attacker.y + (attacker.kind === 'building' ? 2.6 : attacker.flying ? 0.2 : 1.1);
    const mx = attacker.x + Math.sin(attacker.turretYaw) * muzzleDist;
    const mz = attacker.z + Math.cos(attacker.turretYaw) * muzzleDist;

    this.pushEffect({
      type: 'muzzle',
      x: mx,
      y: muzzleY,
      z: mz,
      yaw: attacker.turretYaw,
      projectile: weapon.projectile,
      life: 0.12,
      maxLife: 0.12,
    });
    if (weapon.projectile !== 'swarm') {
      this._emitAudioEvent({
        kind: 'weapon',
        weaponType: weapon.projectile,
        faction: this._getTeamFactionId(attacker.team),
        wx: mx,
        wz: mz,
      });
    }

    // Aegis EMP Pylon microwave dome: intercepts hostile swarms/missiles & EMP-stuns machines in radius
    if (weapon.projectile === 'emp_pulse') {
      const pulseR = this._getEffectiveRange(attacker.team, weapon);
      const gy = this.map.getHeightAtWorld(attacker.x, attacker.z);
      const killed = this._interceptProjectilesInRadius(attacker.x, attacker.z, pulseR, attacker.team);

      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(attacker.team, u.team)) continue;
        const d = Math.hypot(u.x - attacker.x, u.z - attacker.z);
        if (d <= pulseR + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, weapon.empDuration || 3.5);
          this._applyWeaponDamage(u, dmg, weapon, attacker);
        }
      }

      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: attacker.x,
        y: gy + 0.35,
        z: attacker.z,
        radius: pulseR,
        shake: 0.22,
        life: 0.65,
        maxLife: 0.65,
      });
      this.lights.push({
        x: attacker.x,
        y: attacker.y + 3.0,
        z: attacker.z,
        r: 0.28,
        g: 0.88,
        b: 1.0,
        intensity: 3.4,
        radius: pulseR * 1.2,
        life: 0.24,
        maxLife: 0.24,
      });
      if (killed > 0) {
        this.popups.push({
          text: `SWARM DOWN ×${killed}`,
          x: attacker.x,
          y: attacker.y + 3.4,
          z: attacker.z,
          team: attacker.team,
          color: '#2cf6ff',
          life: 1.2,
          maxLife: 1.2,
        });
      }
      this.pushAudioEvent('emp_pulse', { x: attacker.x, z: attacker.z, team: attacker.team, big: false });
      return;
    }

    // Maglev Rail-Tank hypersonic rail beam
    if (weapon.projectile === 'rail') {
      const ty = target.y + (target.flying ? 0.1 : 0.8);
      const railBeam = {
        kind: 'rail',
        x0: mx,
        y0: muzzleY + 0.15,
        z0: mz,
        x1: target.x,
        y1: ty,
        z1: target.z,
        team: attacker.team,
        life: 0.36,
        maxLife: 0.36,
      };
      this.beams.push(railBeam);
      this._recordNetEvent({ k: 'beam', ...railBeam });
      this.lights.push({
        x: mx,
        y: muzzleY + 0.5,
        z: mz,
        r: 0.35,
        g: 0.96,
        b: 1.0,
        intensity: 3.2,
        radius: 10.0,
        life: 0.16,
        maxLife: 0.16,
      });
      this._applyWeaponDamage(target, dmg, weapon, attacker);
      const railChain = this.relics?.getChainTarget?.(attacker, target);
      if (railChain) {
        const cBeam = {
          kind: 'rail',
          x0: target.x,
          y0: ty,
          z0: target.z,
          x1: railChain.x,
          y1: railChain.y + (railChain.flying ? 0.1 : 0.8),
          z1: railChain.z,
          team: attacker.team,
          life: 0.3,
          maxLife: 0.3,
        };
        this.beams.push(cBeam);
        this._recordNetEvent({ k: 'beam', ...cBeam });
        this._applyWeaponDamage(railChain, dmg * 0.65, weapon, attacker);
      }
      this.createCrater(target.x, target.z, 2.0, 0.45);
      this._damageNearbyProps(target.x, target.z, Math.max(1.8, weapon.splash || 1.4), dmg * 0.75, attacker);
      if (weapon.splash > 0) {
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.55, attacker, target.id, weapon);
        const tile = this.map.worldToTile(target.x, target.z);
        const rTiles = Math.ceil(weapon.splash / TILE_SIZE);
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const cx = tile.tx + dx;
            const cz = tile.tz + dz;
            if (!this.map.inBounds(cx, cz)) continue;
            const idx = cz * MAP_SIZE + cx;
            if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
              const detCount = detonateCrystal(cx, cz, 1.15, this);
              if (detCount > 0) {
                const cw = this.map.tileToWorld(cx, cz);
                this.createCrater(cw.x, cw.z, 3.6, 0.52);
                this._damageNearbyProps(cw.x, cw.z, 5.2, 65, attacker);
              }
            }
          }
        }
      }
      this.pushAudioEvent('rail', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    if (weapon.projectile === 'prism') {
      const ty = target.y + 1.0;
      const prismBeam = {
        kind: 'prism',
        x0: mx,
        y0: muzzleY + 1.1,
        z0: mz,
        x1: target.x,
        y1: ty,
        z1: target.z,
        team: attacker.team,
        life: 0.3,
        maxLife: 0.3,
      };
      this.beams.push(prismBeam);
      this._recordNetEvent({ k: 'beam', ...prismBeam });
      this.lights.push({
        x: mx,
        y: muzzleY + 1.2,
        z: mz,
        r: 0.2,
        g: 0.95,
        b: 1.0,
        intensity: 3.0,
        radius: 9.0,
        life: 0.15,
        maxLife: 0.15,
      });
      this._applyWeaponDamage(target, dmg, weapon, attacker);
      const prismChain = this.relics?.getChainTarget?.(attacker, target);
      if (prismChain) {
        const pChain = {
          kind: 'prism',
          x0: target.x,
          y0: ty,
          z0: target.z,
          x1: prismChain.x,
          y1: prismChain.y + (prismChain.flying ? 0.1 : 0.9),
          z1: prismChain.z,
          team: attacker.team,
          life: 0.28,
          maxLife: 0.28,
        };
        this.beams.push(pChain);
        this._recordNetEvent({ k: 'beam', ...pChain });
        this._applyWeaponDamage(prismChain, dmg * 0.65, weapon, attacker);
      }
      this._damageNearbyProps(target.x, target.z, Math.max(1.6, weapon.splash || 1.0), dmg * 0.7, attacker);
      if (weapon.splash > 0) {
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.5, attacker, target.id, weapon);
      }
      this.pushAudioEvent('prism', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    // Returning Autonomous Micro-Drone Swarm Sortie (outbound -> attacking -> returning -> redock)
    if (weapon.projectile === 'swarm') {
      const hasSwarmUpgrade = Boolean(ts?.research?.has('upg_swarm_ai'));
      const baseSortie = attacker.droneSortieSize || (attacker.kind === 'building' ? 18 : 24);
      const desiredCount = baseSortie + (hasSwarmUpgrade ? 6 : 0);
      const count = Math.min(desiredCount, Math.floor(attacker.droneReserve || 0));
      if (count < 6) {
        attacker.cooldown = 0.25;
        return;
      }
      attacker.droneReserve = Math.max(0, (attacker.droneReserve || 0) - count);
      attacker.droneDeployed = (attacker.droneDeployed || 0) + count;

      const swarmSpeed = (weapon.speed || 20) * (hasSwarmUpgrade ? 1.3 : 1.0);
      const swarmSplash = (weapon.splash || 1.25) * (hasSwarmUpgrade ? 1.3 : 1.0);
      const totalDmg = dmg * (weapon.salvoCount || 8) * (count / baseSortie);
      const startY = muzzleY + 0.6;
      const targetY = (target.y ?? this.map.getHeightAtWorld(target.x, target.z)) + (target.flying ? 0.2 : 0.9);

      this.activeSwarms.push({
        id: this._nextSwarmId++,
        launcherId: attacker.id,
        launcherIsBuilding: attacker.kind === 'building',
        team: attacker.team,
        faction: this.teams[attacker.team]?.faction || 'ironbloom',
        x: mx,
        y: startY,
        z: mz,
        prevX: mx,
        prevY: startY,
        prevZ: mz,
        launchX: mx,
        launchY: startY,
        launchZ: mz,
        targetId: target.id ?? null,
        targetPropId: target.kind === 'prop' ? target.propId : null,
        targetIsBuilding: target.kind === 'building',
        targetX: target.x,
        targetY,
        targetZ: target.z,
        count,
        maxCount: count,
        phase: 'outbound',
        timer: 0,
        attackDuration: 0.65,
        speed: swarmSpeed,
        splash: swarmSplash,
        totalDmg,
        dmgApplied: 0,
        lossMin: attacker.droneLossMin ?? 0.22,
        lossMax: attacker.droneLossMax ?? 0.35,
        targetLost: 0,
        lostSoFar: 0,
        sparkTimer: 0,
        weaveSeed: this.rng.range(0, Math.PI * 2),
        canHitAir: !!weapon.canHitAir,
        bonusVsAir: weapon.bonusVsAir || 1.0,
        bonusVsVehicle: weapon.bonusVsVehicle || 1.0,
        bonusVsDroid: weapon.bonusVsDroid || 1.0,
        bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
      });

      this.pushAudioEvent('swarm', { x: mx, z: mz, team: attacker.team });
      this._emitAudioEvent({
        kind: 'drone_launch',
        faction: this._getTeamFactionId(attacker.team),
        wx: mx,
        wz: mz,
      });
      return;
    }

    this.pushAudioEvent('muzzle', { x: mx, z: mz, projectile: weapon.projectile, team: attacker.team });

    const dx = target.x - mx;
    const dz = target.z - mz;
    const dist = Math.hypot(dx, dz) || 1;
    const travelTime = dist / (weapon.speed || 25);

    this.projectiles.push({
      type: weapon.projectile,
      team: attacker.team,
      attackerId: attacker.id,
      fromPurge: attacker.kind === 'unit' && attacker.type === 'purge',
      interceptable: weapon.projectile === 'missile',
      targetId: target.id,
      targetPropId: target.kind === 'prop' ? target.propId : null,
      x: mx,
      y: muzzleY,
      z: mz,
      prevX: mx,
      prevY: muzzleY,
      prevZ: mz,
      startX: mx,
      startY: muzzleY,
      startZ: mz,
      tx: target.x,
      ty: target.y + (target.flying ? 0.1 : 0.6),
      tz: target.z,
      speed: weapon.speed || 25,
      progress: 0,
      duration: Math.max(0.05, travelTime),
      damage: dmg,
      splash:
        (weapon.splash || 0) +
        (weapon.splash > 0 &&
        (weapon.projectile === 'mortar' || weapon.projectile === 'shell' || attacker.type === 'siege')
          ? (relicBonuses?.siegeSplashBonus ?? 0)
          : 0),
      empDuration: weapon.empDuration || 0,
      canHitAir: !!weapon.canHitAir,
      bonusVsAir: weapon.bonusVsAir || 1.0,
      bonusVsVehicle: weapon.bonusVsVehicle || 1.0,
      bonusVsDroid: weapon.bonusVsDroid || 1.0,
      bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
    });
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      if (p.type !== 'mortar' && p.targetId) {
        const tgt = this.findEntityById(p.targetId);
        if (tgt && tgt.hp > 0) {
          p.tx = tgt.x;
          p.ty = tgt.y + (tgt.flying ? 0.1 : 0.6);
          p.tz = tgt.z;
        }
      }

      p.progress += dt / p.duration;
      const t = clamp(p.progress, 0, 1);
      if (p.type === 'swarm') {
        const dx = p.tx - p.startX;
        const dz = p.tz - p.startZ;
        const len = Math.hypot(dx, dz) || 1;
        const px = -dz / len;
        const pz = dx / len;
        const env = Math.sin(t * Math.PI);
        const weave = Math.sin(t * Math.PI * 3.0 + (p.weavePhase || 0)) * (p.weaveAmp || 1.4) * env;
        p.x = p.startX + dx * t + px * weave;
        p.z = p.startZ + dz * t + pz * weave;
        p.y = p.startY + (p.ty - p.startY) * t + env * (p.liftHeight || 2.6);
      } else {
        p.x = p.startX + (p.tx - p.startX) * t;
        p.z = p.startZ + (p.tz - p.startZ) * t;
        const arc =
          p.type === 'mortar'
            ? Math.sin(t * Math.PI) * 5.5
            : p.type === 'shell'
              ? Math.sin(t * Math.PI) * 0.7
              : p.type === 'missile'
                ? Math.sin(t * Math.PI) * 0.55
                : 0;
        p.y = p.startY + (p.ty - p.startY) * t + arc;
      }

      if (p.progress >= 1.0) {
        this._detonateProjectile(p);
        // Check bounds because _detonateProjectile on EMP can splice projectiles
        if (i < this.projectiles.length && this.projectiles[i] === p) {
          this.projectiles.splice(i, 1);
        } else {
          const idx = this.projectiles.indexOf(p);
          if (idx >= 0) this.projectiles.splice(idx, 1);
        }
      }
    }
  }

  _updateActiveSwarms(dt) {
    if (!this.activeSwarms || this.activeSwarms.length === 0) return;
    for (let i = this.activeSwarms.length - 1; i >= 0; i--) {
      const s = this.activeSwarms[i];
      if (!s) {
        this.activeSwarms.splice(i, 1);
        continue;
      }
      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;
      s.timer += dt;
      s.sparkTimer = Math.max(0, (s.sparkTimer || 0) - dt);

      const launcher = s.launcherId != null ? this.findEntityById(s.launcherId) : null;

      if (s.phase === 'outbound') {
        const tgt = s.targetId != null ? this.findEntityById(s.targetId) : null;
        const prop = s.targetPropId != null ? this._propById.get(s.targetPropId) : null;
        if (tgt && tgt.hp > 0) {
          s.targetX = tgt.x;
          s.targetY = (tgt.y ?? this.map.getHeightAtWorld(tgt.x, tgt.z)) + (tgt.flying ? 0.2 : 0.9);
          s.targetZ = tgt.z;
        } else if (prop && prop.state === 'intact') {
          s.targetX = prop.x;
          s.targetY = (prop.y ?? 0) + 1.0;
          s.targetZ = prop.z;
        }

        const dx = s.targetX - s.x;
        const dz = s.targetZ - s.z;
        const dist = Math.hypot(dx, dz);
        const step = Math.min(dist, (s.speed || 20) * dt);
        if (dist > 0.001) {
          s.x += (dx / dist) * step;
          s.z += (dz / dist) * step;
        }
        const totalDist = Math.max(1.0, Math.hypot(s.targetX - (s.launchX ?? s.x), s.targetZ - (s.launchZ ?? s.z)));
        const frac = clamp(1.0 - dist / totalDist, 0, 1);
        const groundY = this.map.getHeightAtWorld(s.x, s.z);
        const arcLift = Math.sin(frac * Math.PI) * 2.6 + 1.4;
        s.y = Math.max(groundY + 1.2, lerp(s.launchY ?? groundY + 1.8, s.targetY, frac) + arcLift);

        if (dist <= 1.6 || s.timer > 6.0) {
          s.phase = 'attacking';
          s.timer = 0;
          s.dmgApplied = 0;
          s.lostSoFar = 0;
          const lossMin = s.lossMin ?? 0.22;
          const lossMax = s.lossMax ?? 0.35;
          const lossFrac = lossMin + this.rng.next() * Math.max(0, lossMax - lossMin);
          s.targetLost = Math.max(1, Math.min(s.maxCount - 1, Math.round(s.maxCount * lossFrac)));
        }
        continue;
      }

      if (s.phase === 'attacking') {
        const tgt = s.targetId != null ? this.findEntityById(s.targetId) : null;
        const prop = s.targetPropId != null ? this._propById.get(s.targetPropId) : null;
        if (tgt && tgt.hp > 0) {
          s.targetX = tgt.x;
          s.targetY = (tgt.y ?? this.map.getHeightAtWorld(tgt.x, tgt.z)) + (tgt.flying ? 0.2 : 0.9);
          s.targetZ = tgt.z;
        } else if (prop && prop.state === 'intact') {
          s.targetX = prop.x;
          s.targetY = (prop.y ?? 0) + 1.0;
          s.targetZ = prop.z;
        }

        const orbitAng = s.timer * 10.5 + (s.weaveSeed || 0);
        s.x = s.targetX + Math.cos(orbitAng) * 0.65;
        s.z = s.targetZ + Math.sin(orbitAng) * 0.65;
        s.y = s.targetY + 0.9 + Math.sin(s.timer * 22.0 + (s.weaveSeed || 0)) * 0.3;

        const dur = s.attackDuration || 0.65;
        const frac = clamp(s.timer / dur, 0, 1);
        const wantedDmg = s.totalDmg * frac;
        const stepDmg = wantedDmg - (s.dmgApplied || 0);
        if (stepDmg > 0) {
          s.dmgApplied = wantedDmg;
          const attackerRef =
            launcher && launcher.hp > 0 ? launcher : { team: s.team, kind: s.launcherIsBuilding ? 'building' : 'unit' };
          if (tgt && tgt.hp > 0) {
            this._applyWeaponDamage(tgt, stepDmg, s, attackerRef);
            if ((s.splash || 0) > 0) {
              this._applySplash(s.targetX, s.targetZ, s.splash, stepDmg * 0.35, attackerRef, tgt.id, s);
            }
          } else if (prop && prop.state === 'intact') {
            this.damageProp(prop, stepDmg * (s.bonusVsBuilding || 1.0), attackerRef);
          } else if ((s.splash || 0) > 0) {
            this._applySplash(s.targetX, s.targetZ, s.splash, stepDmg * 0.55, attackerRef, null, s);
          }
        }

        // Progressive partial attrition (only 22%–35% of sortie lost in crisp micro-sparks)
        const wantedLost = Math.floor((s.targetLost || 0) * frac);
        if (wantedLost > (s.lostSoFar || 0)) {
          s.lostSoFar = wantedLost;
          s.count = Math.max(1, s.maxCount - s.lostSoFar);
          if (s.sparkTimer <= 0) {
            s.sparkTimer = 0.11;
            this.pushEffect({
              type: 'impact',
              blastProfile: 'cyber_droid',
              x: s.x + (this.rng.next() - 0.5) * 0.9,
              y: s.y,
              z: s.z + (this.rng.next() - 0.5) * 0.9,
              radius: 0.65,
              life: 0.22,
              maxLife: 0.22,
            });
          }
        }

        if (s.timer >= dur) {
          s.count = Math.max(1, s.maxCount - (s.targetLost || 0));
          s.phase = 'returning';
          s.timer = 0;
        }
        continue;
      }

      // phase === 'returning': surviving 65–78% fly back to parent launcher & redock!
      if (!launcher || launcher.hp <= 0 || launcher._deadHandled) {
        this.pushEffect({
          type: 'emp_zap',
          blastProfile: 'emp_plasma',
          x: s.x,
          y: s.y,
          z: s.z,
          radius: 1.5,
          life: 0.4,
          maxLife: 0.4,
        });
        this.activeSwarms.splice(i, 1);
        continue;
      }

      const dockY =
        (launcher.y ?? this.map.getHeightAtWorld(launcher.x, launcher.z)) + (launcher.kind === 'building' ? 2.4 : 1.1);
      const dx = launcher.x - s.x;
      const dz = launcher.z - s.z;
      const dist = Math.hypot(dx, dz);
      const retSpeed = (s.speed || 20) * 1.15;
      const step = Math.min(dist, retSpeed * dt);
      if (dist > 0.001) {
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
      }
      const groundY = this.map.getHeightAtWorld(s.x, s.z);
      const desiredY = Math.max(groundY + 1.1, dockY + Math.min(2.2, dist * 0.18));
      s.y = lerp(s.y, desiredY, clamp(dt * 8.0, 0, 1));

      if (dist < 1.6 || s.timer > 8.0) {
        launcher.droneDeployed = Math.max(0, (launcher.droneDeployed || 0) - s.maxCount);
        const cap = Math.max(0, (launcher.droneMax || 120) - launcher.droneDeployed);
        launcher.droneReserve = Math.min(cap, (launcher.droneReserve || 0) + s.count);
        this._emitAudioEvent({
          kind: 'drone_return',
          faction: this._getTeamFactionId(launcher.team),
          wx: launcher.x,
          wz: launcher.z,
        });
        this.activeSwarms.splice(i, 1);
      }
    }
  }

  _consumeRepairAlloy(team, hpToHeal, alloyPerHp, dt) {
    if (!Number.isFinite(hpToHeal) || hpToHeal <= 0) return 0;
    const ts = this.teams[team];
    if (!ts || (ts.alloy ?? 0) <= 0) return 0;
    const ratePerHp = alloyPerHp > 0 ? alloyPerHp : 0;
    if (ratePerHp <= 0) return hpToHeal;
    const fullCost = hpToHeal * ratePerHp;
    let actualHeal = hpToHeal;
    let cost = fullCost;
    if (ts.alloy < fullCost) {
      actualHeal = ts.alloy / ratePerHp;
      cost = ts.alloy;
    }
    ts.alloy = Math.max(0, ts.alloy - cost);
    ts.alloyDrain = (ts.alloyDrain || 0) + cost / Math.max(dt, 0.001);
    return actualHeal;
  }

  _getDepotInfluenceSources(depot) {
    if (!depot) return [];
    const curVer = this._influenceVersion || 0;
    if (depot._infSources && depot._infVer === curVer && this.tick - (depot._infTick || -999) < 20) {
      return depot._infSources;
    }
    const all = this.getInfluenceSources(depot.team);
    const seedRadius = Math.max(depot.w || 2, depot.h || 2) * TILE_SIZE * 0.5;
    const visited = new Uint8Array(all.length);
    const queue = [];
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      if (Math.hypot(s.x - depot.x, s.z - depot.z) <= s.radiusWorld + seedRadius + 1.0) {
        visited[i] = 1;
        queue.push(s);
      }
    }
    const connected = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      connected.push(cur);
      for (let i = 0; i < all.length; i++) {
        if (visited[i]) continue;
        const cand = all[i];
        if (Math.hypot(cand.x - cur.x, cand.z - cur.z) <= cur.radiusWorld + cand.radiusWorld + 2.0) {
          visited[i] = 1;
          queue.push(cand);
        }
      }
    }
    depot._infSources = connected;
    depot._infTick = this.tick;
    depot._infVer = curVer;
    return connected;
  }

  isEntityInDepotInfluence(depot, entity) {
    if (!depot || !entity) return false;
    const healR = BUILDINGS.repairbay?.healRadius || 28.0;
    if (Math.hypot(entity.x - depot.x, entity.z - depot.z) <= healR) return true;
    const pad =
      entity.kind === 'building' ? Math.max(entity.w || 1, entity.h || 1) * TILE_SIZE * 0.5 : entity.radius || 0.6;
    const sources = this._getDepotInfluenceSources(depot);
    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      if (Math.hypot(entity.x - src.x, entity.z - src.z) <= src.radiusWorld + pad) {
        return true;
      }
    }
    return false;
  }

  _findRepairDroneTarget(depot, nearEntity = null) {
    if (!depot) return null;
    const counts = new Map();
    for (let i = 0; i < this.repairDrones.length; i++) {
      const rd = this.repairDrones[i];
      if (!rd || rd.hp <= 0 || rd.phase === 'returning' || rd.targetId == null) continue;
      counts.set(rd.targetId, (counts.get(rd.targetId) || 0) + 1);
    }

    const refX = nearEntity ? nearEntity.x : depot.x;
    const refZ = nearEntity ? nearEntity.z : depot.z;
    const maxDist = nearEntity ? 35.0 : Infinity;

    let bestUnserved = null;
    let bestUnservedScore = Infinity;
    let bestSecond = null;
    let bestSecondScore = Infinity;

    const consider = (ent) => {
      if (!ent || ent.hp <= 0 || ent.hp >= ent.maxHp) return;
      if (!this.isAllyTeam(depot.team, ent.team)) return;
      if (ent.kind === 'building' && (ent.buildProgress ?? 1.0) < 1.0) return;
      const dist = Math.hypot(ent.x - refX, ent.z - refZ);
      if (dist > maxDist) return;
      if (!this.isEntityInDepotInfluence(depot, ent)) return;

      const assigned = counts.get(ent.id) || 0;
      const hpFrac = ent.hp / Math.max(1, ent.maxHp);
      if (assigned >= 2) return;
      if (assigned === 1 && hpFrac >= 0.75) return;

      const kindBias = ent.kind === 'unit' ? (ent.category === 'vehicle' ? -6.0 : -2.0) : -3.5;
      const score = dist * 0.6 + hpFrac * 24.0 + kindBias;
      if (assigned === 0) {
        if (score < bestUnservedScore) {
          bestUnservedScore = score;
          bestUnserved = ent;
        }
      } else if (score < bestSecondScore) {
        bestSecondScore = score;
        bestSecond = ent;
      }
    };

    for (let i = 0; i < this.units.length; i++) consider(this.units[i]);
    for (let i = 0; i < this.buildings.length; i++) consider(this.buildings[i]);
    return bestUnserved || bestSecond;
  }

  damageRepairDrone(drone, amount, attacker = null) {
    if (!drone || drone.hp <= 0 || amount <= 0) return;
    drone.hp -= amount;
    drone.hitFlash = 1.0;
    if (drone.hp <= 0) {
      drone.hp = 0;
      this.killRepairDrone(drone, attacker);
    }
  }

  killRepairDrone(drone, attacker = null) {
    if (!drone || drone._deadHandled) return;
    drone._deadHandled = true;
    drone.hp = 0;
    const depot = this.buildings.find((b) => b.id === drone.depotId && b.hp > 0);
    if (depot) {
      // Do NOT refund droneReserve on destruction so the depot must slowly regenerate lost drones
      depot.droneDeployed = Math.max(0, (depot.droneDeployed || 0) - 1);
    }
    this.pushEffect({
      type: 'impact',
      blastProfile: 'cyber_droid',
      x: drone.x,
      y: drone.y,
      z: drone.z,
      radius: 1.0,
      life: 0.35,
      maxLife: 0.35,
    });
    if (attacker && attacker.team !== undefined && this.isEnemyTeam(attacker.team, drone.team)) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker);
      }
    }
  }

  _updateRepairDrones(dt) {
    if (!this.repairDrones || this.repairDrones.length === 0) return;
    const def = BUILDINGS.repairbay || {};
    const depotMap = new Map();
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b && b.hp > 0 && b.type === 'repairbay') depotMap.set(b.id, b);
    }

    for (let i = this.repairDrones.length - 1; i >= 0; i--) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0 || d._deadHandled) {
        this.repairDrones.splice(i, 1);
        continue;
      }
      const depot = depotMap.get(d.depotId);
      if (!depot) {
        this.killRepairDrone(d, null);
        this.repairDrones.splice(i, 1);
        continue;
      }

      const ts = this.teams[d.team];
      const depotOnline = !depot.poweredOff && !ts?.lowPower && (depot.empTimer || 0) <= 1.5;
      const canFund = (ts?.alloy ?? 0) > 0.01;
      if (!depotOnline || !canFund) {
        d.phase = 'returning';
        d.beamActive = false;
      }

      d.sparkTimer = Math.max(0, (d.sparkTimer || 0) - dt);
      const empSpeedMult = (d.empTimer || 0) > 0 ? 0.35 : 1.0;

      if (d.phase !== 'returning') {
        let tgt = d.targetId != null ? this.findEntityById(d.targetId) : null;
        const tgtValid =
          tgt &&
          tgt.hp > 0 &&
          tgt.hp < tgt.maxHp &&
          this.isAllyTeam(d.team, tgt.team) &&
          (tgt.kind !== 'building' || (tgt.buildProgress ?? 1.0) >= 1.0) &&
          this.isEntityInDepotInfluence(depot, tgt);

        if (!tgtValid) {
          const nextTgt = this._findRepairDroneTarget(depot, { x: d.x, z: d.z });
          if (nextTgt) {
            tgt = nextTgt;
            d.targetId = nextTgt.id;
            d.targetKind = nextTgt.kind;
            d.phase = 'outbound';
          } else {
            d.phase = 'returning';
            d.beamActive = false;
            tgt = null;
          }
        }

        if (tgt) {
          const baseDesiredR =
            tgt.kind === 'building'
              ? Math.max(tgt.w || 1, tgt.h || 1) * TILE_SIZE * 0.45 + 0.9
              : (tgt.radius || 0.7) + 0.9;
          const dx = tgt.x - d.x;
          const dz = tgt.z - d.z;
          const dist = Math.hypot(dx, dz);
          const hoverH = d.hoverHeight || def.droneHoverHeight || 2.4;
          const tgtGround = tgt.y ?? this.map.getHeightAtWorld(tgt.x, tgt.z);

          if (dist <= baseDesiredR + 1.6) {
            d.phase = 'repairing';
            d.orbitPhase = (d.orbitPhase || 0) + dt * 2.1;
            const ox = tgt.x + Math.cos(d.orbitPhase) * baseDesiredR;
            const oz = tgt.z + Math.sin(d.orbitPhase) * baseDesiredR;
            const stepMax = (d.speed || 18) * empSpeedMult * dt;
            const odx = ox - d.x;
            const odz = oz - d.z;
            const odist = Math.hypot(odx, odz);
            if (odist > 0.001) {
              const s = Math.min(odist, stepMax);
              d.x += (odx / odist) * s;
              d.z += (odz / odist) * s;
              d.yaw = Math.atan2(tgt.x - d.x, tgt.z - d.z);
            }
            const desiredY = tgtGround + hoverH + Math.sin(d.orbitPhase * 1.7) * 0.16;
            d.y = lerp(d.y, desiredY, clamp(dt * 8.0, 0, 1));

            if ((d.empTimer || 0) <= 1.5) {
              const healRate = d.healRate || def.healRate || 26;
              const wantHeal = Math.min(tgt.maxHp - tgt.hp, healRate * dt);
              const healed = this._consumeRepairAlloy(d.team, wantHeal, REPAIR_CONFIG.depotAlloyPerHp, dt);
              if (healed > 0) {
                tgt.hp = Math.min(tgt.maxHp, tgt.hp + healed);
                d.beamActive = true;
                d.beamX = tgt.x;
                d.beamY = tgtGround + (tgt.kind === 'building' ? 1.15 : 0.65);
                d.beamZ = tgt.z;
                if (d.sparkTimer <= 0) {
                  d.sparkTimer = 0.32;
                  this.pushEffect({
                    type: 'repair_spark',
                    x: d.x,
                    y: d.y,
                    z: d.z,
                    tx: d.beamX,
                    ty: d.beamY,
                    tz: d.beamZ,
                    life: 0.28,
                    maxLife: 0.28,
                  });
                }
              } else {
                d.beamActive = false;
                d.phase = 'returning';
              }
            } else {
              d.beamActive = false;
            }
          } else {
            d.phase = 'outbound';
            d.beamActive = false;
            const step = Math.min(dist, (d.speed || 18) * empSpeedMult * dt);
            if (dist > 0.001) {
              d.x += (dx / dist) * step;
              d.z += (dz / dist) * step;
              d.yaw = Math.atan2(dx, dz);
            }
            const gY = this.map.getHeightAtWorld(d.x, d.z);
            const desiredY = Math.max(gY, tgtGround) + hoverH;
            d.y = lerp(d.y, desiredY, clamp(dt * 8.0, 0, 1));
          }
          continue;
        }
      }

      // phase === 'returning': return to parent Repair Depot & redock (+1 reserve)
      d.beamActive = false;
      const dx = depot.x - d.x;
      const dz = depot.z - d.z;
      const dist = Math.hypot(dx, dz);
      const step = Math.min(dist, (d.speed || 18) * empSpeedMult * dt);
      if (dist > 0.001) {
        d.x += (dx / dist) * step;
        d.z += (dz / dist) * step;
        d.yaw = Math.atan2(dx, dz);
      }
      const groundY = this.map.getHeightAtWorld(d.x, d.z);
      const desiredY = Math.max(groundY, depot.y) + (d.hoverHeight || def.droneHoverHeight || 2.4);
      d.y = lerp(d.y, desiredY, clamp(dt * 8.0, 0, 1));

      if (dist < 1.5) {
        depot.droneDeployed = Math.max(0, (depot.droneDeployed || 0) - 1);
        const cap = Math.max(0, (depot.droneMax || 6) - depot.droneDeployed);
        depot.droneReserve = Math.min(cap, (depot.droneReserve || 0) + 1);
        this.repairDrones.splice(i, 1);
      }
    }
  }

  _detonateProjectile(p) {
    const attacker = this.findEntityById(p.attackerId);
    const target = this.findEntityById(p.targetId);

    if (p.targetPropId != null) {
      const prop = this._propById.get(p.targetPropId);
      if (prop && prop.state === 'intact') {
        const mult = p.bonusVsBuilding || 1.0;
        this.damageProp(prop, p.damage * mult, attacker);
      }
    }

    if (target && target.hp > 0) {
      const d = Math.hypot(target.x - p.tx, target.z - p.tz);
      if (d <= 2.2) {
        this._applyWeaponDamage(target, p.damage, p, attacker);
        if (p.empDuration > 0 && target.kind === 'unit') {
          target.empTimer = Math.max(target.empTimer || 0, p.empDuration);
        }
      }
    }

    if (p.type === 'emp') {
      const empR = Math.max(2.6, p.splash || 3.2);
      const empDur = p.empDuration || 3.0;
      this._interceptProjectilesInRadius(p.tx, p.tz, empR + 1.5, p.team);
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(p.team, u.team)) continue;
        if (Math.hypot(u.x - p.tx, u.z - p.tz) <= empR + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
        }
      }
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(p.team, b.team)) continue;
        if (Math.hypot(b.x - p.tx, b.z - p.tz) <= empR + Math.max(b.w, b.h) * 0.6) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.7);
        }
      }
      this.pushEffect({
        type: 'emp_dome',
        blastProfile: 'emp_plasma',
        x: p.tx,
        y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.35,
        z: p.tz,
        radius: empR,
        shake: 0.25,
        life: 0.48,
        maxLife: 0.48,
      });
      this.pushAudioEvent('emp_pulse', { x: p.tx, z: p.tz, team: p.team, big: false });
    }

    // Heavy direct ordnance damages nearby destructible city props & craters ground
    if (p.type === 'mortar') {
      this.createCrater(p.tx, p.tz, 2.6, 0.65);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.8, p.splash || 3.0), p.damage * 0.55, attacker);
      this._alertCivilians(p.tx, p.tz, 18);
    } else if (p.type === 'shell') {
      this.createCrater(p.tx, p.tz, 1.8, 0.38);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.5, p.splash || 1.2), p.damage * 0.55, attacker);
    } else if (p.type === 'missile') {
      this.createCrater(p.tx, p.tz, 1.5, 0.38);
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.4, p.splash || 1.2), p.damage * 0.5, attacker);
    } else if (p.type === 'flame') {
      this._damageNearbyProps(p.tx, p.tz, Math.max(1.4, p.splash || 1.2), p.damage * 0.5, attacker);
    }

    if (p.splash > 0) {
      this._applySplash(p.tx, p.tz, p.splash, p.damage * 0.75, attacker, target?.id, p);

      // Heavy explosive shells & mortars detonate Voltaic crystals
      if (p.type === 'shell' || p.type === 'mortar') {
        const tile = this.map.worldToTile(p.tx, p.tz);
        const rTiles = Math.ceil(p.splash / TILE_SIZE);
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const cx = tile.tx + dx;
            const cz = tile.tz + dz;
            if (!this.map.inBounds(cx, cz)) continue;
            const idx = cz * MAP_SIZE + cx;
            if (this.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && this.crystalSim.amount[idx] > 0) {
              const detCount = detonateCrystal(cx, cz, p.type === 'mortar' ? 1.25 : 1.0, this);
              if (detCount > 0) {
                const cw = this.map.tileToWorld(cx, cz);
                this.createCrater(cw.x, cw.z, 3.6, 0.52);
                this._damageNearbyProps(cw.x, cw.z, 5.2, 65, attacker);
                this._alertCivilians(cw.x, cw.z, 18);
              }
            }
          }
        }
      }
    }

    if (p.type === 'flame' || p.type === 'mortar') {
      this.hazards?.triggerFlashBoil?.(p.tx, p.tz, Math.max(2.0, p.splash || 2.0));
    }

    // Purge Droid chem splash slightly reduces crystal density without detonating Voltaic
    if (p.type === 'chem' && (p.fromPurge || attacker?.type === 'purge')) {
      const tile = this.map.worldToTile(p.tx, p.tz);
      const rTiles = Math.max(0, Math.floor((p.splash || 0) / TILE_SIZE));
      let changed = false;
      for (let dz = -rTiles; dz <= rTiles; dz++) {
        for (let dx = -rTiles; dx <= rTiles; dx++) {
          const cx = tile.tx + dx;
          const cz = tile.tz + dz;
          if (!this.map.inBounds(cx, cz)) continue;
          const idx = cz * MAP_SIZE + cx;
          const amt = this.crystalSim.amount[idx];
          if (amt > 0) {
            this.crystalSim.amount[idx] = Math.max(0, amt - 4);
            if (this.crystalSim.amount[idx] === 0) {
              this.crystalSim.variant[idx] = 0;
              this.crystalSim.growthScale[idx] = 0;
            }
            changed = true;
          }
        }
      }
      if (changed) this.crystalSim.rebuildRenderData();
    }

    const isExplosion = p.type === 'mortar' || p.type === 'shell' || p.type === 'missile' || p.type === 'swarm';
    const fxRadius = Math.max(0.8, p.splash || 0.8);
    const fxProfile =
      p.type === 'mortar' || p.type === 'shell'
        ? 'heavy_armor'
        : p.type === 'flame'
          ? 'fuel_thermobaric'
          : p.type === 'emp'
            ? 'emp_plasma'
            : p.type === 'missile' || p.type === 'swarm'
              ? 'heavy_armor'
              : undefined;
    const fxShake = p.type === 'mortar' ? 0.42 : p.type === 'shell' ? 0.16 : 0;
    this.pushEffect({
      type: isExplosion
        ? 'explosion'
        : p.type === 'emp'
          ? 'emp_zap'
          : p.type === 'chem'
            ? 'chem_splash'
            : p.type === 'flame'
              ? 'flame_burst'
              : 'impact',
      blastProfile: fxProfile,
      toxic: p.type === 'chem',
      x: p.tx,
      y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
      z: p.tz,
      radius: fxRadius,
      big: p.type === 'mortar',
      shake: fxShake,
      life: isExplosion ? 0.5 : 0.25,
      maxLife: isExplosion ? 0.5 : 0.25,
    });
    if (isExplosion) {
      this.pushAudioEvent('explosion', { x: p.tx, z: p.tz, radius: fxRadius, big: p.type === 'mortar' });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: fxProfile || 'heavy_armor',
        size: p.type === 'mortar' ? 'large' : 'small',
        faction: this._getTeamFactionId(p.team),
        wx: p.tx,
        wz: p.tz,
      });
    }
  }

  _applyWeaponDamage(target, baseDmg, weaponInfo, attacker) {
    if (!target) return;
    if (target.kind === 'neutral') {
      this.caches?.damageNeutralEntity(target._rawId ?? target.id, baseDmg, attacker);
      return;
    }
    if (target.kind === 'garrison') {
      this.worldMechanics?.damageGarrison(target._rawId ?? target.id, baseDmg, attacker, weaponInfo);
      return;
    }
    if (target.kind === 'bridge') {
      this.worldMechanics?.damageBridge(target._rawId ?? target.id, baseDmg, weaponInfo);
      return;
    }
    if (target.kind === 'choke') {
      this.worldMechanics?.damageChoke(target._rawId ?? target.id, baseDmg, attacker);
      return;
    }
    if (target.kind === 'maglev') {
      this.worldMechanics?.damageTrain(baseDmg, {
        isEmp: weaponInfo?.projectile === 'emp' || weaponInfo?.projectile === 'emp_pulse',
      });
      return;
    }
    if (target.kind === 'prop') {
      const prop = target._propRef || this._propById.get(target.propId);
      if (prop && prop.state === 'intact') {
        const mult = weaponInfo?.bonusVsBuilding || 1.0;
        this.damageProp(prop, baseDmg * mult, attacker);
      }
      return;
    }
    if (target.kind === 'repair_drone') {
      const mult = weaponInfo?.bonusVsAir || 1.0;
      this.damageRepairDrone(target, baseDmg * mult, attacker);
      return;
    }
    let mult = 1.0;
    if (target.kind === 'unit') {
      if (target.flying && weaponInfo?.bonusVsAir) {
        mult *= weaponInfo.bonusVsAir;
      } else if (target.category === 'vehicle' && weaponInfo?.bonusVsVehicle) {
        mult *= weaponInfo.bonusVsVehicle;
      } else if (target.category === 'droid' && weaponInfo?.bonusVsDroid) {
        mult *= weaponInfo.bonusVsDroid;
      }
    } else if (target.kind === 'building' && weaponInfo?.bonusVsBuilding) {
      mult *= weaponInfo.bonusVsBuilding;
    }
    if (target.kind === 'building') {
      mult *= this.strategy?.getDirectiveBonuses?.(attacker?.team)?.siegeDmgMult ?? 1.0;
    }
    const dmg = baseDmg * mult;
    if (target.kind === 'unit') {
      this.damageUnit(target, dmg, attacker);
    } else {
      this.damageBuilding(target, dmg, attacker, { projectile: weaponInfo?.projectile });
    }
  }

  _applySplash(wx, wz, radius, splashDmg, attacker, excludeId = null, weaponInfo = null) {
    const attackerTeam = attacker ? attacker.team : -1;
    const canHitAir = Boolean(weaponInfo?.canHitAir);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.id === excludeId) continue;
      if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, u.team)) continue;
      if (u.flying && !canHitAir) continue;
      const d = Math.hypot(u.x - wx, u.z - wz);
      if (d <= radius + u.radius) {
        const falloff = 1.0 - 0.5 * clamp(d / (radius + u.radius), 0, 1);
        this._applyWeaponDamage(u, splashDmg * falloff, weaponInfo, attacker);
      }
    }
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.id === excludeId) continue;
      if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, b.team)) continue;
      const d = Math.hypot(b.x - wx, b.z - wz);
      if (d <= radius + Math.max(b.w, b.h)) {
        const falloff = 1.0 - 0.5 * clamp(d / (radius + Math.max(b.w, b.h)), 0, 1);
        this._applyWeaponDamage(b, splashDmg * falloff, weaponInfo, attacker);
      }
    }
    if (canHitAir && this.repairDrones && this.repairDrones.length > 0) {
      for (let i = 0; i < this.repairDrones.length; i++) {
        const dr = this.repairDrones[i];
        if (!dr || dr.hp <= 0 || dr.id === excludeId) continue;
        if (attackerTeam >= 0 && !this.isEnemyTeam(attackerTeam, dr.team)) continue;
        const d = Math.hypot(dr.x - wx, dr.z - wz);
        if (d <= radius + (dr.radius || 0.45)) {
          const falloff = 1.0 - 0.5 * clamp(d / (radius + (dr.radius || 0.45)), 0, 1);
          this._applyWeaponDamage(dr, splashDmg * falloff, weaponInfo, attacker);
        }
      }
    }
    this._damageNearbyProps(wx, wz, radius + 0.6, splashDmg * 0.9, attacker);
    this._damageGroundTrafficInRadius(wx, wz, radius + 1.0, splashDmg);
    this.caches?.damageNeutralEntitiesInRadius?.(wx, wz, radius, splashDmg, attacker);
    if (this.worldMechanics) {
      for (let i = 0; i < this.worldMechanics.garrisons.length; i++) {
        const g = this.worldMechanics.garrisons[i];
        if (!g || g.destroyed || !g.occupants?.length) continue;
        if (attackerTeam >= 0 && g.owner >= 0 && !this.isEnemyTeam(attackerTeam, g.owner)) continue;
        const d = Math.hypot(g.x - wx, g.z - wz);
        if (d <= radius + (g.radius || 2.2)) {
          this.worldMechanics.damageGarrison(
            g.id,
            splashDmg * (1.0 - 0.4 * clamp(d / (radius + 2.2), 0, 1)),
            attacker,
            weaponInfo
          );
        }
      }
      for (let i = 0; i < this.worldMechanics.bridges.length; i++) {
        const b = this.worldMechanics.bridges[i];
        if (!b || b.state === 'destroyed') continue;
        const d = Math.hypot(b.x - wx, b.z - wz);
        if (d <= radius + 3.2) {
          this.worldMechanics.damageBridge(b.id, splashDmg * 0.55, weaponInfo);
        }
      }
      for (let i = 0; i < this.worldMechanics.collapsibleChokes.length; i++) {
        const c = this.worldMechanics.collapsibleChokes[i];
        if (!c || c.state !== 'intact') continue;
        const d = Math.hypot(c.x - wx, c.z - wz);
        if (d <= radius + 2.8) {
          this.worldMechanics.damageChoke(c.id, splashDmg * 0.85, attacker);
        }
      }
    }
    if (this.hazards?.streetTransformers) {
      for (let i = 0; i < this.hazards.streetTransformers.length; i++) {
        const st = this.hazards.streetTransformers[i];
        if (!st || st.destroyed || st.hp <= 0) continue;
        if (Math.hypot(st.x - wx, st.z - wz) <= radius + 1.6) {
          this.hazards.damageTransformer(st.id, splashDmg, attacker);
        }
      }
    }
    if (splashDmg >= 15) {
      this._alertCivilians(wx, wz, 18);
    }
  }

  damageUnit(unit, amount, attacker = null, meta = {}) {
    if (!unit || unit.hp <= 0 || amount <= 0) return;
    let finalAmount = amount;
    if (!meta.isRadiation && this.isUnitBehindFriendlyWall(unit)) {
      finalAmount *= 0.7; // -30% damage behind friendly fortress walls/gates
    }
    const armorMult =
      (this.relics?.getTeamBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getDoctrineBonuses?.(unit.team)?.armorMult ?? 1.0) *
      (this.strategy?.getLeviathanAura?.(unit)?.armorMult ?? 1.0);
    if (armorMult > 1.0 && !meta.isRadiation) {
      finalAmount /= armorMult;
    }
    if (!meta.isRadiation && this.strategy?.absorbDomeDamage) {
      finalAmount = this.strategy.absorbDomeDamage(unit, finalAmount).remainingDmg;
      if (finalAmount <= 0) return;
    }
    unit.hp -= finalAmount;
    unit.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
    unit.selfRepairActive = false;
    if (!meta.isRadiation) {
      unit.hitFlash = 1.0;
    }
    const lt = this.localTeam ?? 0;
    if (unit.team === lt && !meta.isRadiation) {
      this.pushAlert('attack', 'UNDER ATTACK!', unit.x, unit.z, lt);
      if (this._simInitialized) {
        if (unit.type === 'harvester') {
          this.pushAlertPing('unit_attack', unit.x, unit.z, 'HARVESTER UNDER ATTACK', 'harvester_under_attack');
        } else {
          this.pushAlertPing('unit_attack', unit.x, unit.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
        }
      }
    }
    if (unit.hp <= 0) {
      unit.hp = 0;
      this.killUnit(unit, attacker);
    }
  }

  damageBuilding(building, amount, attacker = null, meta = null) {
    if (!building || building.hp <= 0 || amount <= 0) return;
    let finalAmount = amount;
    if (BUILDINGS[building.type]?.isWall) {
      const proj = meta?.projectile || attacker?.weapon?.projectile || '';
      const attackerType = attacker?.type || '';
      const isSiegeHit =
        proj === 'artillery' ||
        proj === 'rail' ||
        proj === 'catalyst' ||
        attackerType === 'siege' ||
        attackerType === 'railgun';
      const isLightHit = proj === 'tracer' || proj === 'chem' || proj === 'swarm' || proj === 'laser';
      const armorMult = isSiegeHit ? 1.15 : isLightHit ? 0.45 : 0.7;
      const tier = building.wallTier || 1;
      const tierMult = tier >= 3 ? 0.68 : tier === 2 ? 0.8 : 1.0;
      finalAmount *= armorMult * tierMult;
    }
    if (this.strategy?.isBuildingLockedDown?.(building)) {
      finalAmount *= 0.4;
    }
    const bastionArmor = this.strategy?.getAdjacencyBonus?.(building)?.bastionArmorMult ?? 1.0;
    if (bastionArmor > 1.0) {
      finalAmount /= bastionArmor;
    }
    if (this.strategy?.absorbDomeDamage) {
      finalAmount = this.strategy.absorbDomeDamage(building, finalAmount).remainingDmg;
      if (finalAmount <= 0) return;
    }
    building.hp -= finalAmount;
    building.selfRepairCooldown = REPAIR_CONFIG.combatDelay;
    building.selfRepairActive = false;
    building.hitFlash = 1.0;
    const lt = this.localTeam ?? 0;
    if (building.team === lt) {
      this.pushAlert('attack', 'BASE UNDER ATTACK!', building.x, building.z, lt);
      if (this._simInitialized) {
        this.pushAlertPing('attack', building.x, building.z, 'BASE UNDER ATTACK', 'under_attack');
      }
    }
    if (building.hp <= 0) {
      building.hp = 0;
      this.killBuilding(building, attacker);
    }
  }

  killUnit(unit, attacker = null) {
    if (unit._deadHandled) return;
    unit._deadHandled = true;
    unit.hp = 0;
    this.stats[unit.team].unitsLost++;
    if (attacker && attacker.team !== undefined && this.isEnemyTeam(attacker.team, unit.team)) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker);
      }
    }

    const blastProfile = this._getBlastProfile(unit);
    const isVehicle = unit.category === 'vehicle';
    const isHeavyVehicle =
      unit.type === 'tank' ||
      unit.type === 'siege' ||
      unit.type === 'railgun' ||
      unit.type === 'swarmer' ||
      unit.type === 'harvester';
    const isEmpWalker = unit.type === 'empwalker' || unit.type === 'emp_walker';
    const big = isHeavyVehicle || unit.type === 'flamer' || isEmpWalker;
    const fxRadius = isVehicle ? (big ? 3.0 : 2.4) : 1.3;
    const fxLife = isVehicle ? 0.72 : 0.42;
    const fxShake = isVehicle ? (big ? 0.52 : 0.32) : 0.08;

    this.pushEffect({
      type: 'explosion',
      blastProfile,
      toxic: unit.type === 'purge',
      x: unit.x,
      y: unit.y + 0.6,
      z: unit.z,
      radius: fxRadius,
      big,
      shake: fxShake,
      life: fxLife,
      maxLife: fxLife,
    });

    if (isVehicle) {
      if (
        attacker &&
        attacker.team !== undefined &&
        this.isEnemyTeam(attacker.team, unit.team) &&
        this.teams[attacker.team]
      ) {
        const wreckAlloy = unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'mcv' ? 35 : 18;
        const addedWreck = Math.round(this.depositAlloy(attacker.team, wreckAlloy, { silent: true }));
        if (addedWreck > 0) {
          this.popups.push({
            text: `+${addedWreck} ALLOY`,
            x: unit.x,
            y: unit.y + 2.0,
            z: unit.z,
            team: attacker.team,
            color: '#f5c438',
            life: 1.1,
            maxLife: 1.1,
          });
        }
      }
      this.pushAudioEvent('explosion', { x: unit.x, z: unit.z, radius: fxRadius, big });
      this._emitAudioEvent({
        kind: 'explosion',
        blastKind: blastProfile,
        size: big ? 'large' : isVehicle ? 'medium' : 'small',
        faction: this._getTeamFactionId(unit.team),
        wx: unit.x,
        wz: unit.z,
      });
      this.lights.push({
        x: unit.x,
        y: unit.y + 1.5,
        z: unit.z,
        r: blastProfile === 'emp_plasma' ? 0.35 : blastProfile === 'crystal_vitrix' ? 0.45 : 1.0,
        g: blastProfile === 'emp_plasma' ? 0.85 : blastProfile === 'crystal_vitrix' ? 1.0 : 0.55,
        b: blastProfile === 'emp_plasma' ? 1.0 : blastProfile === 'crystal_vitrix' ? 0.4 : 0.2,
        intensity: big ? 3.2 : 2.5,
        radius: big ? 10.0 : 8.0,
        life: 0.14,
        maxLife: 0.14,
      });

      // Punch real visible craters & spawn 1-2 persistent unit wreckage hulls on vehicle/gunship kills
      const craterDepth = isHeavyVehicle ? 0.85 : unit.type === 'flamer' || isEmpWalker ? 0.72 : 0.58;
      const craterRadius = isHeavyVehicle ? 2.4 : unit.type === 'flamer' || isEmpWalker ? 2.1 : 1.7;
      this.createCrater(unit.x, unit.z, craterRadius, craterDepth);

      const wreckColor = this.teams[unit.team]?.colorIndex ?? unit.team;
      const wreckScale = isHeavyVehicle ? 1.12 : unit.type === 'scout' ? 0.82 : 0.96;
      this._pushWreckage(unit.x, unit.z, wreckScale, wreckColor, unit.yaw);
      if (unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'harvester') {
        const ang = this.rng.range(0, Math.PI * 2);
        this._pushWreckage(
          unit.x + Math.cos(ang) * 0.95,
          unit.z + Math.sin(ang) * 0.95,
          wreckScale * 0.72,
          wreckColor,
          ang
        );
      }
      this._alertCivilians(unit.x, unit.z, 18);

      // Material-specific collateral death AoE + urban prop destruction
      if (unit.type === 'flamer') {
        this._applyCollateralAoE(unit.x, unit.z, 4.2, 45, attacker, unit.id);
        this._damageNearbyProps(unit.x, unit.z, 4.2, 65, attacker);
      } else if (isEmpWalker) {
        this._applyCollateralAoE(unit.x, unit.z, 4.5, 25, attacker, unit.id, 2.5);
        this._damageNearbyProps(unit.x, unit.z, 4.5, 45, attacker);
      } else if (isHeavyVehicle) {
        this._applyCollateralAoE(unit.x, unit.z, 3.6, 35, attacker, unit.id);
        this._damageNearbyProps(unit.x, unit.z, 3.6, 55, attacker);
      } else {
        this._damageNearbyProps(unit.x, unit.z, 2.8, 30, attacker);
      }
    }

    if (unit.type === 'harvester' && unit.cargo > 0) {
      this._scatterCrystalBurst(unit.x, unit.z, unit.cargoVariant || CRYSTAL_VIRIDIAN, 4, 38);
    }
    const uAlloyCost = UNITS[unit.type]?.alloyCost || 0;
    if (isVehicle && uAlloyCost > 0) {
      this._dropWreckageScrap(unit.x, unit.z, Math.max(8, Math.round(uAlloyCost * 0.15)));
    }
    this.relics?.onUnitDeath?.(unit);
    if (this.strategy?.getDirectiveBonuses?.(unit.team)?.volatileWrecks) {
      this._applyCollateralAoE(unit.x, unit.z, 3.2, 65, unit, unit.id);
    }
  }

  killBuilding(building, attacker = null) {
    if (building._deadHandled) return;
    building._deadHandled = true;
    if (attacker && attacker.team !== undefined && this.isEnemyTeam(attacker.team, building.team)) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker);
      }
    }

    const blastProfile = this._getBlastProfile(building);
    const expRadius = Math.max(building.w, building.h) * 1.6;
    this.pushEffect({
      type: 'explosion',
      blastProfile,
      toxic: false,
      x: building.x,
      y: building.y + 1.4,
      z: building.z,
      radius: expRadius,
      big: true,
      shake: 0.78,
      life: 0.95,
      maxLife: 0.95,
    });
    this.pushAudioEvent('explosion', { x: building.x, z: building.z, radius: expRadius, big: true });
    this._emitAudioEvent({
      kind: 'explosion',
      blastKind: blastProfile,
      size: 'large',
      faction: this._getTeamFactionId(building.team),
      wx: building.x,
      wz: building.z,
    });
    this.lights.push({
      x: building.x,
      y: building.y + 2.2,
      z: building.z,
      r: blastProfile === 'emp_plasma' ? 0.35 : blastProfile === 'crystal_vitrix' ? 0.45 : 1.0,
      g: blastProfile === 'emp_plasma' ? 0.85 : blastProfile === 'crystal_vitrix' ? 1.0 : 0.5,
      b: blastProfile === 'emp_plasma' ? 1.0 : blastProfile === 'crystal_vitrix' ? 0.4 : 0.15,
      intensity: 3.8,
      radius: 13.0,
      life: 0.2,
      maxLife: 0.2,
    });

    const bCraterR = clamp(Math.max(building.w, building.h) * 1.35, 3.0, 3.8);
    this.createCrater(building.x, building.z, bCraterR, 1.45);
    this._pushRubble(building.x, building.z, clamp(Math.max(building.w, building.h) * 0.45, 0.85, 1.38));
    this._applyCollateralAoE(building.x, building.z, 4.8, 50, attacker, building.id);
    this._damageNearbyProps(building.x, building.z, 5.2, 90, attacker);
    this._alertCivilians(building.x, building.z, 22);
    if (building.team === this.localTeam) {
      this._rebuildInfluenceField();
    }

    const def = BUILDINGS[building.type];
    if (
      attacker &&
      attacker.team !== undefined &&
      this.isEnemyTeam(attacker.team, building.team) &&
      this.teams[attacker.team]
    ) {
      const salvageAlloy = def?.tier >= 3 ? 45 : 25;
      const addedSalvage = Math.round(this.depositAlloy(attacker.team, salvageAlloy, { silent: true }));
      if (addedSalvage > 0) {
        this.popups.push({
          text: `+${addedSalvage} ALLOY`,
          x: building.x,
          y: building.y + 3.0,
          z: building.z,
          team: attacker.team,
          color: '#f5c438',
          life: 1.3,
          maxLife: 1.3,
        });
      }
    }
    if (def?.volatileOnDeath) {
      this._scatterCrystalBurst(building.x, building.z, CRYSTAL_VOLTAIC, 5, 45);
    }
    if ((def?.alloyCost || 0) > 0) {
      this._dropWreckageScrap(building.x, building.z, Math.max(12, Math.round(def.alloyCost * 0.15)));
    }
    this.relics?.releaseFromBuilding?.(building, 'destroyed');
    if (attacker && building.type === 'yard' && this.isEnemyTeam(attacker.team, building.team)) {
      this.strategy?.awardBounty?.(building.team, attacker.team);
    }
  }

  _scatterCrystalBurst(wx, wz, variant, count, blastDamage) {
    const center = this.map.worldToTile(wx, wz);
    const radius = 4.5;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.flying) continue;
      const d = Math.hypot(u.x - wx, u.z - wz);
      if (d <= radius) {
        this.damageUnit(u, blastDamage * (1 - 0.5 * (d / radius)), null, { isCrystalBlast: true });
      }
    }

    this.createCrater(wx, wz, 3.4, 0.95);
    this._damageNearbyProps(wx, wz, radius, blastDamage * 1.4, null);
    this._damageGroundTrafficInRadius(wx, wz, radius + 1.0, blastDamage);
    this._alertCivilians(wx, wz, 18);

    let placed = 0;
    const obstructGrid = this.crystalObstructGrid || (this.pathfinder ? this.pathfinder.propGrid : null);
    for (let dz = -2; dz <= 2 && placed < count; dz++) {
      for (let dx = -2; dx <= 2 && placed < count; dx++) {
        const tx = center.tx + dx;
        const tz = center.tz + dz;
        if (!this.crystalSim.canTileGrowCrystal(tx, tz, this.pathfinder.buildingGrid, obstructGrid, true)) continue;
        const idx = tz * MAP_SIZE + tx;
        this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.65);
        if (this.crystalSim.amount[idx] === 0) {
          this.crystalSim.amount[idx] = 14;
          this.crystalSim.variant[idx] = variant;
          this.crystalSim.rootVariant[idx] = variant;
          this.crystalSim.growthScale[idx] = 0.4;
          placed++;
        }
      }
    }

    this.pushEffect({
      type: 'voltaic_burst',
      blastProfile: 'crystal_vitrix',
      x: wx,
      y: this.map.getHeightAtWorld(wx, wz) + 0.5,
      z: wz,
      radius,
      big: true,
      shake: 0.55,
      life: 0.65,
      maxLife: 0.65,
    });
    this.pushAudioEvent('voltaic_burst', { x: wx, z: wz, radius });
  }

  _cleanupDead() {
    let buildingsRemoved = false;
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      if (this.buildings[i].hp <= 0) {
        if (!this.buildings[i]._deadHandled) this.killBuilding(this.buildings[i]);
        this.buildings.splice(i, 1);
        buildingsRemoved = true;
      }
    }
    if (buildingsRemoved) {
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
      this.recalculateEconomy();
      this._influenceVersion = (this._influenceVersion || 0) + 1;
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i].hp <= 0) {
        if (!this.units[i]._deadHandled) this.killUnit(this.units[i]);
        this.units.splice(i, 1);
      }
    }
  }

  _updateVisualQueues(dt) {
    // Ensure externally pushed effects (e.g. crystalSim voltaic_burst) carry monotonic IDs & profiles
    for (let i = 0; i < this.effects.length; i++) {
      const fx = this.effects[i];
      if (fx && fx.id == null) {
        fx.id = this._fxSeq++;
        if (fx.type === 'voltaic_burst' && !fx.blastProfile) {
          fx.blastProfile = 'crystal_vitrix';
          fx.shake = fx.shake ?? 0.48;
        }
      }
    }
    for (const arr of [this.beams, this.effects, this.popups, this.alerts, this.lights]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].life -= dt;
        if (arr[i].life <= 0) {
          arr.splice(i, 1);
        }
      }
    }
    for (let i = 0; i < this.popups.length; i++) {
      this.popups[i].y += dt * 1.4;
    }
  }

  /**
   * @returns {Record<string, unknown>}
   */
  serializeState() {
    const encodeBytes = (u8) => {
      if (typeof Buffer !== 'undefined') {
        return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
      }
      let bin = '';
      for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
      return btoa(bin);
    };

    const teams = this.teams.map((t, idx) => ({
      id: t.id,
      faction: t.faction,
      colorIndex: t.colorIndex,
      allianceTeam: t.allianceTeam,
      isHuman: Boolean(t.isHuman),
      isAI: !t.isHuman,
      difficulty: t.difficulty,
      aiDifficulty: t.difficulty,
      credits: t.credits,
      alloy: t.alloy,
      baseStorage: t.baseStorage || BASE_STORAGE,
      baseAlloyStorage: t.baseAlloyStorage || BASE_ALLOY_STORAGE,
      defeated: Boolean(t.defeated),
      surrendered: Boolean(t.surrendered),
      research: Array.from(t.research || []),
      readyBuilding: t.readyBuilding || null,
      readyBuildingFree: Boolean(t.readyBuildingFree),
      activeBuild: t.queues?.building?.[0] ? { ...t.queues.building[0] } : null,
      queues: {
        building: (t.queues?.building || []).map((q) => ({ ...q })),
        droid: (t.queues?.droid || []).map((q) => ({ ...q })),
        vehicle: (t.queues?.vehicle || []).map((q) => ({ ...q })),
        research: (t.queues?.research || []).map((q) => ({ ...q })),
      },
      powerCooldowns: { ...(t.powerCooldowns || {}) },
      stats: { ...(this.stats[idx] || {}) },
    }));

    const buildings = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      buildings.push({
        id: b.id,
        type: b.type,
        team: b.team,
        tx: b.tx,
        tz: b.tz,
        hp: b.hp,
        maxHp: b.maxHp,
        constructing: Boolean(b.constructing),
        buildDuration: b.buildDuration || 6,
        buildProgress: b.buildProgress ?? b.buildAnim ?? 1.0,
        paidCredits: b._paidCredits ?? null,
        paidAlloy: b._paidAlloy ?? null,
        droneMax: b.droneMax || 0,
        droneReserve: b.droneReserve || 0,
        droneDeployed: b.droneDeployed || 0,
        poweredOff: Boolean(b.poweredOff),
        repairing: Boolean(b.repairing),
        selfRepairCooldown: b.selfRepairCooldown || 0,
        selfRepairActive: Boolean(b.selfRepairActive),
        dispatchCooldown: b.dispatchCooldown || 0,
        rallyPoint: b.rallyPoint ? { x: b.rallyPoint.x, z: b.rallyPoint.z } : null,
        queue: null,
        trainingProgress: 0,
        turretYaw: b.turretYaw ?? 0,
        kills: b.kills || 0,
        wallTier: b.wallTier || 1,
        wallMask: b.wallMask || 0,
        gateOpen: b.gateOpen || 0,
        yardTier: b.yardTier || 1,
        upgradingTier: b.upgradingTier || 0,
        upgradeProgress: b.upgradeProgress || 0,
        upgradePaidCredits: b._upgradePaidCredits || 0,
        upgradePaidAlloy: b._upgradePaidAlloy || 0,
        baseMaxHp: b._baseMaxHp || null,
        packing: Boolean(b.packing),
        packProgress: b.packProgress || 0,
        packDuration: b.packDuration || 3.0,
        rallyCustomized: Boolean(b.rallyCustomized),
      });
    }

    const units = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
      units.push({
        id: u.id,
        type: u.type,
        team: u.team,
        x: u.x,
        y: u.y,
        z: u.z,
        yaw: u.yaw,
        turretYaw: u.turretYaw ?? u.yaw,
        hp: u.hp,
        maxHp: u.maxHp,
        droneMax: u.droneMax || 0,
        droneReserve: u.droneReserve || 0,
        droneDeployed: u.droneDeployed || 0,
        selfRepairCooldown: u.selfRepairCooldown || 0,
        selfRepairActive: Boolean(u.selfRepairActive),
        cargo: u.cargo || 0,
        cargoValue: u.cargoValue || 0,
        cargoViridian: u.cargoViridian || 0,
        cargoVoltaic: u.cargoVoltaic || 0,
        cargoVariant: u.cargoVariant || 0,
        kills: u.kills || 0,
        veterancy: u.vetRank || 0,
        stance: u.stance || 'aggressive',
        state: u.state,
        targetScrapId: u.targetScrapId ?? null,
        targetSmelterId: u.targetSmelterId ?? null,
        yardTier: u.yardTier || 1,
        moveTarget: u.moveGoal ? { x: u.moveGoal.x, z: u.moveGoal.z } : null,
      });
    }

    const salvageNodes = this.salvageNodes.map((n) => ({
      id: n.id,
      owner: n.owner,
      captureTeam: n.captureTeam,
      captureProgress: n.captureProgress,
    }));

    const destroyedPropIds = [];
    for (let i = 0; i < this.destructibleProps.length; i++) {
      const p = this.destructibleProps[i];
      if (p && p.state !== 'intact') {
        destroyedPropIds.push(p.propId);
      }
    }

    const crystals = [];
    const amtArr = this.crystalSim.amount;
    const varArr = this.crystalSim.variant;
    for (let idx = 0; idx < amtArr.length; idx++) {
      if (amtArr[idx] > 0) {
        crystals.push(idx, amtArr[idx], varArr[idx] || CRYSTAL_VIRIDIAN);
      }
    }

    const exploredBytes = new Uint8Array(this.fog.grid.length);
    for (let i = 0; i < this.fog.grid.length; i++) {
      exploredBytes[i] = this.fog.grid[i] > 0 ? 1 : 0;
    }

    return {
      v: 1,
      time: this.time,
      tick: this.tick,
      nextEntityId: this.nextEntityId,
      winner: this.winner,
      gameOver: this.gameOver,
      teams,
      buildings,
      units,
      activeSwarms: this.activeSwarms.map((s) => ({ ...s })),
      repairDrones: this.repairDrones.map((d) => ({ ...d })),
      salvageNodes,
      scrapFields: (this.scrapFields || []).map((sf) => ({ ...sf })),
      nextScrapFieldId: this._nextScrapFieldId || 1,
      seepReserves: (this.map?.seepNodes || []).map((n) => n.reserve ?? 0),
      destroyedPropIds,
      rubblePiles: this.rubblePiles.map((r) => ({ ...r })),
      wreckage: this.wreckage.map((w) => ({ ...w })),
      craters: (this._craterHistory || []).map((c) => ({ ...c })),
      crystals,
      orbitalSats: (this.orbitalSats || []).map(({ lanes: _lanes, ...rest }) => ({ ...rest })),
      dayNight: this.dayNight ? { ...this.dayNight } : null,
      weather: this.weather ? { ...this.weather } : null,
      explored: encodeBytes(exploredBytes),
      mutators: this.mutators ? { ...this.mutators } : null,
      victoryReason: this.victoryReason || null,
      relics: this.relics?.serialize?.() || null,
      caches: this.caches?.serialize?.() || null,
      worldMechanics: this.worldMechanics?.serialize?.() || null,
      disasters: this.disasters?.serialize?.() || null,
      sleepers: this.sleepers?.serialize?.() || null,
      hazards: this.hazards?.serialize?.() || null,
      strategy: this.strategy?.serialize?.() || null,
    };
  }

  /**
   * @param {Record<string, unknown>} snap
   * @returns {boolean}
   */
  restoreState(snap) {
    if (!snap || snap.v !== 1) return false;

    const decodeBytes = (b64) => {
      if (typeof b64 !== 'string' || b64.length === 0) return null;
      if (typeof Buffer !== 'undefined') {
        const buf = Buffer.from(b64, 'base64');
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      }
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };

    this.time = Number.isFinite(snap.time) ? snap.time : 0;
    this.tick = Number.isFinite(snap.tick) ? snap.tick : 0;
    this.winner = snap.winner ?? null;
    this.gameOver = Boolean(snap.gameOver);

    // 1. Restore teams & stats
    if (Array.isArray(snap.teams) && snap.teams.length > 0) {
      this.teams = snap.teams.map((st, idx) => {
        const ts = createTeamState(st.id ?? idx, st.faction, {
          allianceTeam: st.allianceTeam,
          colorIndex: st.colorIndex,
          difficulty: st.aiDifficulty || st.difficulty || 'normal',
          isHuman: st.isHuman !== undefined ? Boolean(st.isHuman) : !st.isAI,
          startingCredits: st.credits,
          baseStorage: st.baseStorage || BASE_STORAGE,
        });
        ts.credits = Number.isFinite(st.credits) ? st.credits : ts.credits;
        ts.alloy = Number.isFinite(st.alloy) ? st.alloy : ts.alloy;
        ts.baseAlloyStorage = Number.isFinite(st.baseAlloyStorage) ? st.baseAlloyStorage : BASE_ALLOY_STORAGE;
        ts.defeated = Boolean(st.defeated);
        ts.surrendered = Boolean(st.surrendered);
        ts.research = new Set(Array.isArray(st.research) ? st.research : []);
        ts.readyBuilding = st.readyBuilding || null;
        ts.readyBuildingFree = Boolean(st.readyBuildingFree);
        if (st.queues) {
          ts.queues = {
            building: (st.queues.building || []).map((q) => ({ ...q })),
            droid: (st.queues.droid || []).map((q) => ({ ...q })),
            vehicle: (st.queues.vehicle || []).map((q) => ({ ...q })),
            research: (st.queues.research || []).map((q) => ({ ...q })),
          };
        } else if (st.activeBuild) {
          ts.queues.building = [{ ...st.activeBuild }];
        }
        if (st.powerCooldowns) {
          ts.powerCooldowns = {
            recon_sweep: st.powerCooldowns.recon_sweep || 0,
            emp_shockwave: st.powerCooldowns.emp_shockwave || 0,
            catalyst_strike: st.powerCooldowns.catalyst_strike || 0,
          };
        }
        return ts;
      });
      this.stats = snap.teams.map((st) => ({
        harvested: st.stats?.harvested || 0,
        earned: st.stats?.earned || 0,
        alloyEarned: st.stats?.alloyEarned || 0,
        unitsBuilt: st.stats?.unitsBuilt || 0,
        unitsLost: st.stats?.unitsLost || 0,
        buildingsBuilt: st.stats?.buildingsBuilt || 0,
        kills: st.stats?.kills || 0,
      }));
    }

    // 2. Clear live entities & transient queues
    this.buildings.length = 0;
    this.units.length = 0;
    this.projectiles.length = 0;
    this.activeSwarms.length = 0;
    this.repairDrones.length = 0;
    this.beams.length = 0;
    this.effects.length = 0;
    this.popups.length = 0;
    this.alerts.length = 0;
    this.alertPings.length = 0;
    this._alertPingRecords.length = 0;
    this._lastAlertPing = null;
    this._audioEvents.length = 0;
    this.lights.length = 0;
    this.reconZones.length = 0;
    this._collapsingProps.length = 0;
    this.pathfinder.buildingGrid.fill(0);

    // 3. Restore destroyed city props
    const destroyedSet = new Set(Array.isArray(snap.destroyedPropIds) ? snap.destroyedPropIds : []);
    for (let i = 0; i < this.destructibleProps.length; i++) {
      const p = this.destructibleProps[i];
      if (!p) continue;
      if (destroyedSet.has(p.propId)) {
        p.state = 'destroyed';
        p.collapsed = true;
        p.collapseT = 1.0;
        p.collapseProgress = 1.0;
        p.hp = 0;
        p.scale = 0.0;
        p.blocksPath = false;
        this._unlockDemolishedTiles(p.blockedTiles);
      } else {
        p.state = 'intact';
        p.collapsed = false;
        p.collapseT = 0;
        p.collapseProgress = 0;
        p.hp = p.maxHp;
        p.scale = p.baseScale;
        p.y = p.baseY;
        p.yaw = p.baseYaw ?? p.yaw;
        p.blocksPath = true;
      }
    }
    this.pathfinder.updatePropObstacles(this.destructibleProps);
    this._rebuildCrystalObstructGrid();
    this._scrubObstructedCrystals();
    this.propsVersion++;
    this.propsDirty = true;

    // 4. Reset terrain to baseCornerHeights (if available) and re-apply crater history
    if (this.map.baseCornerHeights && this.map.cornerHeights) {
      this.map.cornerHeights.set(this.map.baseCornerHeights);
    }
    if (this.map.craterDepth) {
      this.map.craterDepth.fill(0);
    }
    this.craters.length = 0;
    this._craterHistory = [];
    if (Array.isArray(snap.craters)) {
      for (let i = 0; i < snap.craters.length; i++) {
        const c = snap.craters[i];
        if (!c) continue;
        this.createCrater(c.wx ?? c.x, c.wz ?? c.z, c.radius, c.depth);
      }
    }

    // 5. Restore Salvage Relays, Scrap Fields & Seep Reserves
    if (Array.isArray(snap.salvageNodes)) {
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const sn = snap.salvageNodes[i];
        const target = this.salvageNodes.find((n) => n.id === sn.id) || this.salvageNodes[i];
        if (target) {
          target.owner = sn.owner ?? -1;
          target.captureTeam = sn.captureTeam ?? -1;
          target.captureProgress = sn.captureProgress ?? 0;
        }
      }
    }
    if (Array.isArray(snap.scrapFields)) {
      this.scrapFields = snap.scrapFields.map((sf) => ({ ...sf }));
      this._nextScrapFieldId = Math.max(
        snap.nextScrapFieldId || 1,
        this.scrapFields.reduce((m, sf) => Math.max(m, sf.id || 0), 0) + 1
      );
    }
    if (Array.isArray(snap.seepReserves) && Array.isArray(this.map?.seepNodes)) {
      for (let i = 0; i < this.map.seepNodes.length && i < snap.seepReserves.length; i++) {
        const rVal = snap.seepReserves[i];
        if (Number.isFinite(rVal)) {
          this.map.seepNodes[i].reserve = rVal;
          if (this.crystalSim?.seepReserves) this.crystalSim.seepReserves[i] = rVal;
        }
      }
    }

    // 6. Recreate exact buildings & flatten their foundations
    let maxId = Number.isFinite(snap.nextEntityId) ? snap.nextEntityId : 1;
    if (Array.isArray(snap.buildings)) {
      for (let i = 0; i < snap.buildings.length; i++) {
        const sb = snap.buildings[i];
        const def = BUILDINGS[sb.type];
        if (!def) continue;
        if (typeof this.map.flattenCraterArea === 'function') {
          this.map.flattenCraterArea(sb.tx, sb.tz, def.w, def.h);
        }
        const wx = (sb.tx + def.w * 0.5) * TILE_SIZE;
        const wz = (sb.tz + def.h * 0.5) * TILE_SIZE;
        const wy = this.map.getHeightAtWorld(wx, wz);
        const ts = this.teams[sb.team];
        const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
        const prog = Number.isFinite(sb.buildProgress) ? sb.buildProgress : 1.0;
        const hasDrones = sb.type === 'hive' || def.droneMax > 0;
        const droneMax = sb.droneMax || (hasDrones ? (def.droneMax ?? 80) : 0);
        const building = {
          id: sb.id,
          kind: 'building',
          type: sb.type,
          team: sb.team,
          tx: sb.tx,
          tz: sb.tz,
          w: def.w,
          h: def.h,
          x: wx,
          y: wy,
          z: wz,
          hp: sb.hp,
          maxHp: sb.maxHp || def.hp,
          sight: def.sight + sightBonus,
          weapon: def.weapon ? { ...def.weapon } : null,
          requiresPower: !!def.requiresPower,
          poweredOff: Boolean(sb.poweredOff),
          turretYaw: Number.isFinite(sb.turretYaw) ? sb.turretYaw : 0,
          cooldown: 0,
          recoil: 0,
          charge: 0,
          hitFlash: 0,
          empTimer: 0,
          kills: sb.kills || 0,
          constructing: sb.constructing !== undefined ? Boolean(sb.constructing) : prog < 1.0,
          buildDuration: sb.buildDuration || Math.max(1.5, def.buildTime || 6),
          buildAnim: prog,
          buildProgress: prog,
          wallTier: sb.wallTier || (def.isWall ? this.getWallTier(sb.team) : 1),
          wallMask: sb.wallMask || 0,
          gateOpen: sb.gateOpen || 0,
          yardTier: sb.yardTier || 1,
          upgradingTier: sb.upgradingTier || 0,
          upgradeProgress: sb.upgradeProgress || 0,
          _upgradePaidCredits: sb.upgradePaidCredits || 0,
          _upgradePaidAlloy: sb.upgradePaidAlloy || 0,
          _baseMaxHp:
            sb.baseMaxHp ||
            (sb.type === 'yard' ? Math.round((def.hp || 1800) * (this.getFaction(sb.team)?.hpMult ?? 1.0)) : undefined),
          allianceTeam: this._getAlliance(sb.team),
          _paidCredits: sb.paidCredits ?? null,
          _paidAlloy: sb.paidAlloy ?? null,
          droneMax,
          droneReserve: sb.droneReserve !== undefined ? sb.droneReserve : droneMax,
          droneDeployed: sb.droneDeployed || 0,
          droneRegenRate: hasDrones ? (def.droneRegenRate ?? 3.5) : 0,
          droneSortieSize: hasDrones ? (def.droneSortieSize ?? (sb.type === 'repairbay' ? 1 : 18)) : 0,
          droneLossMin: hasDrones ? (def.droneLossMin ?? 0.22) : 0,
          droneLossMax: hasDrones ? (def.droneLossMax ?? 0.35) : 0,
          repairing: Boolean(sb.repairing),
          selfRepairCooldown: sb.selfRepairCooldown || 0,
          selfRepairActive: Boolean(sb.selfRepairActive),
          _prevHp: sb.hp,
          dispatchCooldown: sb.dispatchCooldown || 0,
          unloading: false,
          sparkTimer: 0,
          animPhase: (sb.id * 0.73) % (Math.PI * 2),
          rallyPoint: sb.rallyPoint ? { x: sb.rallyPoint.x, z: sb.rallyPoint.z } : null,
          rallyCustomized: Boolean(sb.rallyCustomized),
          packing: Boolean(sb.packing),
          packProgress: sb.packProgress || 0,
          packDuration: sb.packDuration || 3.0,
        };
        this.buildings.push(building);
        if (sb.id >= maxId) maxId = sb.id + 1;
      }
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
    }

    // 7. Recreate exact units
    if (Array.isArray(snap.units)) {
      for (let i = 0; i < snap.units.length; i++) {
        const su = snap.units[i];
        const u = this.spawnUnit(su.team, su.type, su.x, su.z, su.yaw || 0);
        if (!u) continue;
        // Compensate spawnUnit's stats increment since we restored stats directly
        if (this.stats[su.team]) this.stats[su.team].unitsBuilt = Math.max(0, this.stats[su.team].unitsBuilt - 1);
        u.id = su.id;
        u.x = su.x;
        u.z = su.z;
        u.y = this.map.getHeightAtWorld(su.x, su.z) + (u.hoverHeight || 0);
        u.prevX = u.x;
        u.prevZ = u.z;
        u.yaw = su.yaw || 0;
        u.prevYaw = u.yaw;
        u.turretYaw = su.turretYaw ?? u.yaw;
        u.kills = su.kills || 0;
        u.vetRank = su.veterancy || 0;
        this._recalcUnitStats(u);
        u.maxHp = su.maxHp || u.maxHp;
        u.hp = clamp(su.hp, 1, u.maxHp);
        if (su.droneMax > 0) u.droneMax = su.droneMax;
        if (su.droneReserve !== undefined) u.droneReserve = su.droneReserve;
        if (su.droneDeployed !== undefined) u.droneDeployed = su.droneDeployed;
        u.selfRepairCooldown = su.selfRepairCooldown || 0;
        u.selfRepairActive = Boolean(su.selfRepairActive);
        u._prevHp = u.hp;
        u.cargo = su.cargo || 0;
        u.cargoValue = su.cargoValue || 0;
        u.cargoViridian = su.cargoViridian || 0;
        u.cargoVoltaic = su.cargoVoltaic || 0;
        u.cargoVariant = su.cargoVariant || 0;
        u.stance = VALID_STANCES.has(su.stance) ? su.stance : 'aggressive';
        u.state =
          su.state ||
          (u.type === 'harvester'
            ? HARV_STATE.SEEK_CRYSTAL
            : u.type === 'salvager' || u.isSalvager
              ? SALVAGER_STATE.SEEK_SCRAP
              : 'IDLE');
        if (su.targetScrapId !== undefined) u.targetScrapId = su.targetScrapId;
        if (su.targetSmelterId !== undefined) u.targetSmelterId = su.targetSmelterId;
        if (su.yardTier !== undefined) u.yardTier = su.yardTier;
        if (su.moveTarget && Number.isFinite(su.moveTarget.x) && Number.isFinite(su.moveTarget.z)) {
          u.moveGoal = { x: su.moveTarget.x, z: su.moveTarget.z };
          u.path = this._computePathForUnit(u, u.moveGoal.x, u.moveGoal.z);
        }
        if (su.id >= maxId) maxId = su.id + 1;
      }
    }
    this.nextEntityId = maxId;

    // 7b. Restore active returning drone swarms & repair drones
    if (Array.isArray(snap.activeSwarms)) {
      let maxSwarmId = this._nextSwarmId || 1;
      for (let i = 0; i < snap.activeSwarms.length; i++) {
        const ss = snap.activeSwarms[i];
        if (!ss) continue;
        this.activeSwarms.push({ ...ss });
        if ((ss.id || 0) >= maxSwarmId) maxSwarmId = ss.id + 1;
      }
      this._nextSwarmId = maxSwarmId;
    }
    if (Array.isArray(snap.repairDrones)) {
      for (let i = 0; i < snap.repairDrones.length; i++) {
        const rd = snap.repairDrones[i];
        if (!rd) continue;
        this.repairDrones.push({ ...rd });
        if ((rd.id || 0) >= this.nextEntityId) this.nextEntityId = rd.id + 1;
      }
    }
    this._influenceVersion = (this._influenceVersion || 0) + 1;

    // 8. Restore persistent rubble & wreckage
    this.rubblePiles = Array.isArray(snap.rubblePiles) ? snap.rubblePiles.map((r) => ({ ...r })) : [];
    this.wreckage = Array.isArray(snap.wreckage) ? snap.wreckage.map((w) => ({ ...w })) : [];
    this.rubbleVersion++;
    this.wreckageVersion++;

    // 9. Restore crystals
    if (Array.isArray(snap.crystals)) {
      this.crystalSim.amount.fill(0);
      this.crystalSim.variant.fill(0);
      this.crystalSim.growthScale.fill(0);
      const step = snap.crystals.length % 3 === 0 ? 3 : 2;
      for (let i = 0; i + step - 1 < snap.crystals.length; i += step) {
        const idx = snap.crystals[i];
        const amt = snap.crystals[i + 1];
        const variant = step === 3 ? snap.crystals[i + 2] || CRYSTAL_VIRIDIAN : CRYSTAL_VIRIDIAN;
        if (idx >= 0 && idx < this.crystalSim.amount.length && amt > 0) {
          this.crystalSim.amount[idx] = clamp(Math.round(amt), 1, CRYSTAL_CONFIG.maxAmount);
          this.crystalSim.variant[idx] = variant;
          this.crystalSim.rootVariant[idx] = variant;
          this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.85);
          this.crystalSim.growthScale[idx] = 1.0;
        }
      }
      this.crystalSim.rebuildRenderData();
    }

    // 10. Restore per-team orbital radar satellites, explored Fog of War & refresh live vision
    if (Array.isArray(snap.orbitalSats) && snap.orbitalSats.length > 0) {
      this.orbitalSats = this.teams.map((_, ti) => {
        const base = this._createTeamOrbitalSat(ti);
        const saved = snap.orbitalSats[ti];
        return saved ? { ...base, ...saved, team: ti, lanes: base.lanes } : base;
      });
    } else {
      this.orbitalSats = this.teams.map((_, ti) => this._createTeamOrbitalSat(ti));
    }
    this.orbitalSat = this.orbitalSats[this.localTeam ?? 0] || this.orbitalSats[0] || null;

    this.fog.reset();
    const expBytes = decodeBytes(snap.explored);
    if (expBytes && expBytes.length === this.fog.grid.length) {
      for (let i = 0; i < expBytes.length; i++) {
        if (expBytes[i]) this.fog.grid[i] = 1; // FOG_EXPLORED
      }
    }
    this._updateFog();

    // 11. Rebuild AI controllers if active, economy, influence, spatial hash & terrain dirty flags
    if (this.aiControllers && this.aiControllers.length > 0) {
      this.aiControllers = [];
      for (let i = 0; i < this.teams.length; i++) {
        if (!this.teams[i].isHuman) {
          this.aiControllers.push(new AIController(this, i, { difficulty: this.teams[i].difficulty }));
        }
      }
      this.ai = this.aiControllers[0] || null;
    }

    if (snap.dayNight && this.dayNight) {
      Object.assign(this.dayNight, snap.dayNight);
    }
    if (snap.weather && this.weather) {
      Object.assign(this.weather, snap.weather);
    }

    if (snap.mutators) {
      this.mutators = { ...MUTATOR_DEFAULTS, ...snap.mutators };
    }
    this.victoryReason = snap.victoryReason || null;
    if (snap.relics) this.relics?.restore?.(snap.relics);
    if (snap.caches) this.caches?.restore?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.restore?.(snap.worldMechanics);
    if (snap.disasters) this.disasters?.restore?.(snap.disasters);
    if (snap.sleepers) this.sleepers?.restore?.(snap.sleepers);
    if (snap.hazards) this.hazards?.restore?.(snap.hazards);
    if (snap.strategy) this.strategy?.restore?.(snap.strategy);

    this.terrainFullDirty = true;
    this._mergeTerrainDirtyBounds(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
    this._updateWallConnections();
    this.recalculateEconomy();
    this._rebuildInfluenceField();
    this._rebuildUnitSpatialGrid();
    this._checkVictory();
    return true;
  }

  // =========================================================================
  // P2P Multiplayer Command Dispatcher, Snapshot Packer & Guest Client Step
  // =========================================================================

  /**
   * @param {number} team
   * @param {import('./types.js').NetCommandName | string} cmd
   * @param {Record<string, unknown>} [payload]
   * @returns {boolean}
   */
  executeNetCommand(team, cmd, payload = {}) {
    if (team === undefined || team === null || team < 0 || team >= this.teams.length) return false;
    if (this.teams[team]?.defeated) return false;
    const p = payload && typeof payload === 'object' ? payload : {};

    const ownUnitIds = (rawIds) => {
      const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
      const out = [];
      for (let i = 0; i < arr.length; i++) {
        const id = arr[i];
        const u = this.units.find((item) => item && item.id === id && item.hp > 0 && item.team === team);
        if (u) out.push(u.id);
      }
      return out;
    };

    const ownBuilding = (buildingId) => {
      if (buildingId == null) return null;
      return this.buildings.find((b) => b && b.id === buildingId && b.hp > 0 && b.team === team) || null;
    };

    switch (cmd) {
      case 'move': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (ids.length === 0 || !Number.isFinite(wx) || !Number.isFinite(wz)) return false;
        if (p.patrol) {
          this.issuePatrol(ids, p.ax ?? wx, p.az ?? wz, p.bx, p.bz);
        } else {
          this.issueMove(ids, wx, wz, { attackMove: Boolean(p.attackMove), queue: Boolean(p.queue) });
        }
        return true;
      }

      case 'attackTarget': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const targetId = p.targetId ?? p.id;
        if (ids.length === 0 || targetId == null) return false;
        this.issueAttack(ids, targetId);
        return true;
      }

      case 'attackProp': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const propId = p.propId ?? p.id;
        if (ids.length === 0 || propId == null) return false;
        return this.issueAttackProp(ids, propId);
      }

      case 'stop': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        this.issueStop(ids);
        return true;
      }

      case 'harvest': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        if (p.returnCargo || p.refineryId != null) {
          const ref = p.refineryId != null ? ownBuilding(p.refineryId) : null;
          this.issueReturnCargo(ids, ref ? ref.id : null);
          return true;
        }
        let tx = p.tx;
        let tz = p.tz;
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) {
          const wx = p.x ?? p.wx;
          const wz = p.z ?? p.wz;
          if (Number.isFinite(wx) && Number.isFinite(wz)) {
            const tile = this.map.worldToTile(wx, wz);
            tx = tile.tx;
            tz = tile.tz;
          }
        }
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) return false;
        this.issueHarvest(ids, tx, tz);
        return true;
      }

      case 'placeBuilding': {
        const type = p.type ?? p.buildingType;
        const tx = p.tx;
        const tz = p.tz;
        if (!type || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
        return Boolean(this.placeBuilding(team, type, tx, tz));
      }

      case 'queueBuilding': {
        const type = p.type ?? p.buildingType;
        if (!type) return false;
        return this.queueProduction(team, 'building', type);
      }

      case 'cancelBuild': {
        return this.cancelProduction(team, 'building', p.index ?? 0);
      }

      case 'cancelConstruction': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        return this.cancelConstruction(team, b.id);
      }

      case 'trainUnit': {
        const type = p.type ?? p.unitType;
        if (!type) return false;
        const category = p.category || UNITS[type]?.category || 'vehicle';
        return this.queueProduction(team, category, type);
      }

      case 'cancelTrain': {
        const category = p.category || (p.type ? UNITS[p.type]?.category : null) || 'droid';
        return this.cancelProduction(team, category, p.index ?? 0);
      }

      case 'research': {
        if (p.cancel) {
          return this.cancelResearch(team, p.index ?? 0);
        }
        const researchId = p.researchId ?? p.id ?? p.type;
        if (!researchId) return false;
        return this.queueResearch(team, researchId);
      }

      case 'usePower': {
        const powerId = p.powerId ?? p.id ?? p.type;
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (!powerId) return false;
        return this.castPower(team, powerId, wx, wz);
      }

      case 'setRally': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
        const ids =
          Array.isArray(p.buildingIds) && p.buildingIds.length > 0
            ? p.buildingIds
            : p.buildingId != null || p.id != null
              ? [p.buildingId ?? p.id]
              : [];
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          const b = ownBuilding(ids[i]);
          if (b && this.setRallyPoint(b.id, wx, wz)) {
            any = true;
          }
        }
        return any;
      }

      case 'packYard': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || b.type !== 'yard') return false;
        return this.startPackYard(team, b.id);
      }

      case 'deployMcv': {
        const ids = ownUnitIds(p.unitIds ?? (p.unitId != null || p.id != null ? [p.unitId ?? p.id] : []));
        if (ids.length === 0) return false;
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          if (this.deployMcv(team, ids[i])) any = true;
        }
        return any;
      }

      case 'upgradeYard': {
        const b =
          ownBuilding(p.buildingId ?? p.id) ||
          this.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0);
        if (!b || b.type !== 'yard') return false;
        return this.upgradeYard(team, b.id);
      }

      case 'cancelYardUpgrade': {
        const b =
          ownBuilding(p.buildingId ?? p.id) ||
          this.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0);
        if (!b || b.type !== 'yard') return false;
        return this.cancelYardUpgrade(team, b.id);
      }

      case 'salvage': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        if (p.returnCargo || p.buildingId != null) {
          const drop = p.buildingId != null ? ownBuilding(p.buildingId) : null;
          return this.issueReturnScrap(ids, drop ? drop.id : null);
        }
        if (p.scrapFieldId != null || p.id != null) {
          return this.issueSalvage(ids, p.scrapFieldId ?? p.id);
        }
        let tx = p.tx;
        let tz = p.tz;
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) {
          const wx = p.x ?? p.wx;
          const wz = p.z ?? p.wz;
          if (Number.isFinite(wx) && Number.isFinite(wz)) {
            const tile = this.map.worldToTile(wx, wz);
            tx = tile.tx;
            tz = tile.tz;
          }
        }
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) return false;
        return this.issueSalvage(ids, tx, tz);
      }

      case 'surrender': {
        return this.surrenderTeam(team);
      }

      case 'sellBuilding': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        return this.sellBuilding(team, b.id);
      }

      case 'repairBuilding': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        if (p.togglePower) {
          this.toggleBuildingPower(team, b.id);
          return true;
        }
        this.repairBuilding(team, b.id);
        return true;
      }

      case 'setStance': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !p.stance) return false;
        return this.setUnitStance(ids, p.stance);
      }

      case 'pickupRelic': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.relics) return false;
        const r = this.relics.relics?.find(
          (item) =>
            item &&
            (p.relicId == null || item.id === p.relicId) &&
            item.carrierId === null &&
            item.socketBuildingId === null
        );
        if (!r) return false;
        this.issueMove(ids, r.x, r.z, { attackMove: false });
        for (let i = 0; i < ids.length; i++) {
          const u = this.units.find((item) => item.id === ids[i]);
          if (u) this.relics.tryPickup(u, r.id);
        }
        return true;
      }

      case 'dropRelic': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (!this.relics) return false;
        let dropped = false;
        for (let i = 0; i < ids.length; i++) {
          if (this.relics.dropFromCarrier(ids[i], 'manual')) dropped = true;
        }
        return dropped;
      }

      case 'garrison': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.worldMechanics) return false;
        const sp = this.worldMechanics.garrisons?.find(
          (g) => g && !g.destroyed && (p.strongpointId == null || g.id === p.strongpointId)
        );
        if (!sp) return false;
        let anyImmediate = false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.units.find((item) => item.id === ids[i]);
          if (u && this.worldMechanics.enterGarrison(u, sp.id)) anyImmediate = true;
        }
        if (!anyImmediate) {
          this.issueMove(ids, sp.x, sp.z, { attackMove: false });
          for (let i = 0; i < ids.length; i++) {
            const u = this.units.find((item) => item.id === ids[i]);
            if (u) u._pendingGarrisonId = sp.id;
          }
        }
        return true;
      }

      case 'ungarrison': {
        const spId = p.strongpointId ?? p.id;
        if (spId == null || !this.worldMechanics) return false;
        const out = this.worldMechanics.ejectGarrison(team, spId);
        return Array.isArray(out) && out.length > 0;
      }

      case 'hackBridge': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.worldMechanics) return false;
        const br = this.worldMechanics.bridges?.find(
          (b) => b && b.state === 'destroyed' && (p.bridgeId == null || b.id === p.bridgeId)
        );
        if (!br) return false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.units.find((item) => item.id === ids[i]);
          if (!u) continue;
          if (!this.worldMechanics.hackBridge(u, br.id)) {
            this.issueMove([u.id], br.kioskX ?? br.x, br.kioskZ ?? br.z, { attackMove: false });
          }
        }
        return true;
      }

      case 'captureLandmark': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.worldMechanics) return false;
        const lm = this.worldMechanics.techLandmarks?.find((l) => l && (p.landmarkId == null || l.id === p.landmarkId));
        if (!lm) return false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.units.find((item) => item.id === ids[i]);
          if (!u) continue;
          if (!this.worldMechanics.captureLandmark(u, lm.id)) {
            this.issueMove([u.id], lm.x, lm.z, { attackMove: false });
          }
        }
        return true;
      }

      case 'triggerDropPod': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (!Number.isFinite(wx) || !Number.isFinite(wz) || !this.worldMechanics) return false;
        return Boolean(this.worldMechanics.triggerDropPod(team, wx, wz));
      }

      case 'triggerDropBunker': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (!Number.isFinite(wx) || !Number.isFinite(wz) || !this.relics) return false;
        return Boolean(this.relics.triggerDropBunker(team, wx, wz));
      }

      case 'triggerDisaster': {
        if (this.isNetClient) return false;
        return Boolean(this.disasters?.triggerDisaster?.(p.type || 'orbital_crash', p));
      }

      case 'springSleeper': {
        const sId = p.sleeperId ?? p.buildingId ?? p.id;
        return Boolean(this.sleepers?.springSleeper?.(team, sId));
      }

      case 'setDirective': {
        return Boolean(this.strategy?.activateDirective?.(team, p.edictId ?? p.directiveId ?? p.id));
      }

      case 'chooseDoctrine': {
        return Boolean(this.strategy?.chooseDoctrine?.(team, p.doctrineId ?? p.id));
      }

      case 'tradeMarket': {
        const amt = Number(p.amount ?? p.vtxOrAlloyAmount ?? 100);
        return Boolean(this.strategy?.tradeMarket?.(team, p.action || 'buy_alloy', amt));
      }

      case 'triggerLockdown': {
        const bId = p.buildingId ?? p.id;
        return Boolean(this.strategy?.triggerLockdown?.(team, bId));
      }

      case 'setDiplomacy': {
        return Boolean(this.strategy?.setDiplomacy?.(team, p.targetTeam, p.stance, p));
      }

      case 'postBounty': {
        return Boolean(this.strategy?.postBounty?.(team, p.targetTeam, p.amount ?? 300));
      }

      case 'advanceWonder': {
        const wId = p.buildingId ?? p.id;
        return Boolean(this.strategy?.advanceWonder?.(team, wId));
      }

      case 'towTarget': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.rigId != null ? [p.rigId] : []));
        const rig = this.units.find((u) => ids.includes(u.id) && (u.type === 'towrig' || UNITS[u.type]?.isTowRig));
        if (!rig || !this.strategy) return false;
        return Boolean(this.strategy.towTarget(rig, p.targetId));
      }

      case 'sabotageFactory': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.sapperId != null ? [p.sapperId] : []));
        const sapper = this.units.find((u) => ids.includes(u.id) && (u.type === 'engineer' || u.isEngineer));
        const bTarget = this.buildings.find((b) => b && b.id === (p.buildingId ?? p.targetId));
        if (!sapper || !bTarget || !this.strategy) return false;
        return Boolean(this.strategy.sabotageFactory(sapper, bTarget));
      }

      default:
        return false;
    }
  }

  /**
   * @param {number} [lastEventSeq]
   * @returns {import('./types.js').NetSnapshot}
   */
  packNetSnapshot(lastEventSeq = 0) {
    const r1 = (n) => Math.round((n || 0) * 10) / 10;
    const r2 = (n) => Math.round((n || 0) * 100) / 100;

    const teams = this.teams.map((t, idx) => ({
      id: t.id,
      faction: t.faction,
      colorIndex: t.colorIndex,
      allianceTeam: t.allianceTeam,
      isHuman: Boolean(t.isHuman),
      defeated: Boolean(t.defeated),
      surrendered: Boolean(t.surrendered),
      credits: Math.round(t.credits),
      alloy: Math.round(t.alloy),
      alloyIncome: r1(t.alloyIncome),
      alloyDrain: r1(t.alloyDrain),
      vtxRelayIncome: r1(t.vtxRelayIncome),
      storageCap: t.storageCap,
      alloyStorageCap: t.alloyStorageCap || BASE_ALLOY_STORAGE,
      powerProduced: t.powerProduced,
      powerConsumed: t.powerConsumed,
      lowPower: Boolean(t.lowPower),
      readyBuilding: t.readyBuilding || null,
      research: Array.from(t.research || []),
      queues: {
        building: (t.queues?.building || []).map((q) => ({
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
        droid: (t.queues?.droid || []).map((q) => ({ type: q.type, progress: r2(q.progress), buildTime: q.buildTime })),
        vehicle: (t.queues?.vehicle || []).map((q) => ({
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
        research: (t.queues?.research || []).map((q) => ({
          id: q.id,
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
      },
      powerCooldowns: {
        recon_sweep: r1(t.powerCooldowns?.recon_sweep),
        emp_shockwave: r1(t.powerCooldowns?.emp_shockwave),
        catalyst_strike: r1(t.powerCooldowns?.catalyst_strike),
      },
      stats: { ...(this.stats[idx] || {}) },
    }));

    const units = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
      units.push([
        u.id,
        u.type,
        u.team,
        r2(u.x),
        r2(u.y),
        r2(u.z),
        r2(u.yaw),
        Math.round(u.hp),
        Math.round(u.maxHp),
        u.state,
        Math.round(u.cargo || 0),
        u.kills || 0,
        r2(u.turretYaw ?? u.yaw),
        u.vetRank || 0,
        r1(u.empTimer || 0),
        Math.round(u.droneReserve || 0),
        u.droneMax || 0,
        u.selfRepairActive ? 1 : 0,
      ]);
    }

    const buildings = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      let trainProg = 0;
      let qLen = 0;
      if (def?.trains) {
        const q = this.teams[b.team]?.queues?.[def.trains];
        if (q && q.length > 0) {
          if (def.trains === 'vehicle') {
            let first = null;
            for (let qi = 0; qi < q.length; qi++) {
              const item = q[qi];
              const trainer = UNITS[item.type]?.trainer || 'factory';
              if (trainer === b.type) {
                if (!first) first = item;
                qLen++;
              }
            }
            if (first) {
              trainProg = first.buildTime > 0 ? clamp(first.progress / first.buildTime, 0, 1) : 0;
            }
          } else {
            qLen = q.length;
            trainProg = q[0].buildTime > 0 ? clamp(q[0].progress / q[0].buildTime, 0, 1) : 0;
          }
        }
      }
      buildings.push([
        b.id,
        b.type,
        b.team,
        b.tx,
        b.tz,
        Math.round(b.hp),
        Math.round(b.maxHp),
        r2(b.buildProgress ?? b.buildAnim ?? 1.0),
        r2(b.turretYaw ?? 0),
        r2(trainProg),
        qLen,
        b.poweredOff ? 1 : 0,
        b.repairing ? 1 : 0,
        Math.round(b.droneReserve || 0),
        b.droneMax || 0,
        b.wallTier || 1,
        b.wallMask || 0,
        Math.round((b.gateOpen || 0) * 100) / 100,
        b.selfRepairActive ? 1 : 0,
        b.packing ? 1 : 0,
        r2(b.packProgress || 0),
        b.rallyPoint ? r2(b.rallyPoint.x) : null,
        b.rallyPoint ? r2(b.rallyPoint.z) : null,
        b.yardTier || 1,
        b.upgradingTier || 0,
        r2(b.upgradeProgress || 0),
      ]);
    }

    const activeSwarms = [];
    for (let i = 0; i < this.activeSwarms.length; i++) {
      const s = this.activeSwarms[i];
      if (!s) continue;
      activeSwarms.push([
        s.id,
        s.team,
        s.faction || 'ironbloom',
        r2(s.x),
        r2(s.y),
        r2(s.z),
        r2(s.targetX),
        r2(s.targetZ),
        s.count,
        s.maxCount,
        s.phase,
        s.launcherId ?? null,
      ]);
    }

    const repairDrones = [];
    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0) continue;
      repairDrones.push([
        d.id,
        d.team,
        d.depotId,
        r2(d.x),
        r2(d.y),
        r2(d.z),
        r2(d.yaw),
        Math.round(d.hp),
        Math.round(d.maxHp),
        d.phase,
        d.beamActive ? 1 : 0,
        r2(d.beamX),
        r2(d.beamY),
        r2(d.beamZ),
      ]);
    }

    const salvageNodes = this.salvageNodes.map((n) => [n.id, n.owner, n.captureTeam, r2(n.captureProgress)]);
    const scrapFields = (this.scrapFields || []).map((sf) => [
      sf.id,
      sf.tx,
      sf.tz,
      r2(sf.x),
      r2(sf.y),
      r2(sf.z),
      Math.round(sf.amount || 0),
      Math.round(sf.maxAmount || 0),
      sf.isStarter ? 1 : 0,
      sf.isWreckagePile ? 1 : 0,
    ]);
    const orbitalSats = (this.orbitalSats || []).map((sat, ti) => ({
      team: sat.team ?? ti,
      active: Boolean(sat.active),
      x: r1(sat.x),
      z: r1(sat.z),
      startX: r1(sat.startX),
      startZ: r1(sat.startZ),
      endX: r1(sat.endX),
      endZ: r1(sat.endZ),
      progress: r2(sat.progress),
      passIndex: sat.passIndex ?? 0,
      gapTimer: r1(sat.gapTimer ?? 0),
      radiusTiles: sat.radiusTiles ?? 22,
    }));
    const orbitalSat =
      orbitalSats[0] ||
      (this.orbitalSat
        ? {
            active: Boolean(this.orbitalSat.active),
            x: r1(this.orbitalSat.x),
            z: r1(this.orbitalSat.z),
            progress: r2(this.orbitalSat.progress),
            radiusTiles: this.orbitalSat.radiusTiles,
          }
        : null);
    const reconZones = this.reconZones.map((rz) => ({
      team: rz.team,
      x: r1(rz.x),
      z: r1(rz.z),
      tx: rz.tx,
      tz: rz.tz,
      radiusTiles: rz.radiusTiles,
      life: r1(rz.life),
      maxLife: rz.maxLife,
    }));

    const events = [];
    for (let i = 0; i < this._netEvents.length; i++) {
      const ev = this._netEvents[i];
      if (ev.seq > lastEventSeq) events.push(ev);
    }

    return {
      eventSeq: this._netEventSeq,
      tick: this.tick,
      time: r2(this.time),
      winner: this.winner,
      gameOver: Boolean(this.gameOver),
      teams,
      units,
      buildings,
      activeSwarms,
      repairDrones,
      salvageNodes,
      scrapFields,
      orbitalSats,
      orbitalSat,
      reconZones,
      dayNight: this.dayNight ? { enabled: this.dayNight.enabled, timeOfDay: r2(this.dayNight.timeOfDay) } : null,
      weather: this.weather ? { ...this.weather } : null,
      victoryReason: this.victoryReason || null,
      relics: this.relics?.packNet?.() || null,
      caches: this.caches?.packNet?.() || null,
      worldMechanics: this.worldMechanics?.packNet?.() || null,
      disasters: this.disasters?.packNet?.() || null,
      sleepers: this.sleepers?.packNet?.() || null,
      hazards: this.hazards?.packNet?.() || null,
      strategy: this.strategy?.packNet?.() || null,
      events,
    };
  }

  /**
   * @param {import('./types.js').NetSnapshot} snap
   * @returns {boolean}
   */
  applyNetSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return false;

    if (Number.isFinite(snap.time)) this.time = snap.time;
    if (Number.isFinite(snap.tick)) this.tick = snap.tick;
    if (snap.winner !== undefined) this.winner = snap.winner;
    if (snap.gameOver !== undefined) this.gameOver = Boolean(snap.gameOver);

    // 1. Sync team state & stats
    const lt = this.localTeam ?? 0;
    if (Array.isArray(snap.teams)) {
      for (let i = 0; i < snap.teams.length; i++) {
        const st = snap.teams[i];
        const ts = this.teams[i];
        if (!ts || !st) continue;
        const prevLow = Boolean(ts.lowPower);
        ts.credits = st.credits ?? ts.credits;
        ts.alloy = st.alloy ?? ts.alloy;
        ts.alloyIncome = st.alloyIncome ?? ts.alloyIncome;
        ts.alloyDrain = st.alloyDrain ?? 0;
        ts.vtxRelayIncome = st.vtxRelayIncome ?? 0;
        ts.storageCap = st.storageCap ?? ts.storageCap;
        ts.alloyStorageCap = st.alloyStorageCap ?? ts.alloyStorageCap ?? BASE_ALLOY_STORAGE;
        ts.powerProduced = st.powerProduced ?? ts.powerProduced;
        ts.powerConsumed = st.powerConsumed ?? ts.powerConsumed;
        ts.lowPower = Boolean(st.lowPower);
        ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
        if (i === lt && this._simInitialized) {
          if (ts.lowPower && (!prevLow || this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0)) {
            this._announceCooldowns.low_power = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'low_power',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'LOW POWER',
            });
          }
          if (ts.credits >= ts.storageCap && this.time - (this._announceCooldowns.silos_full ?? -999) >= 30.0) {
            this._announceCooldowns.silos_full = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'silos_full',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'SILOS NEEDED',
            });
          }
        }
        ts.readyBuilding = st.readyBuilding || null;
        ts.defeated = Boolean(st.defeated);
        ts.surrendered = Boolean(st.surrendered);
        ts.isHuman = st.isHuman !== undefined ? Boolean(st.isHuman) : ts.isHuman;
        ts.isAI = !ts.isHuman;
        if (Array.isArray(st.research)) {
          ts.research = new Set(st.research);
        }
        if (st.queues) {
          ts.queues = {
            building: (st.queues.building || []).map((q) => ({ ...q })),
            droid: (st.queues.droid || []).map((q) => ({ ...q })),
            vehicle: (st.queues.vehicle || []).map((q) => ({ ...q })),
            research: (st.queues.research || []).map((q) => ({ ...q })),
          };
        }
        if (st.powerCooldowns) {
          ts.powerCooldowns.recon_sweep = st.powerCooldowns.recon_sweep || 0;
          ts.powerCooldowns.emp_shockwave = st.powerCooldowns.emp_shockwave || 0;
          ts.powerCooldowns.catalyst_strike = st.powerCooldowns.catalyst_strike || 0;
        }
        if (st.stats && this.stats[i]) {
          Object.assign(this.stats[i], st.stats);
        }
      }
    }

    // 2. Reconcile units by ID (updating interpolation targets)
    if (Array.isArray(snap.units)) {
      const existingById = new Map();
      for (let i = 0; i < this.units.length; i++) {
        existingById.set(this.units[i].id, this.units[i]);
      }
      const seenUnitIds = new Set();

      for (let i = 0; i < snap.units.length; i++) {
        const row = snap.units[i];
        const id = row[0];
        const type = row[1];
        const team = row[2];
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const yaw = row[6];
        const hp = row[7];
        const maxHp = row[8];
        const state = row[9];
        const cargo = row[10] || 0;
        const kills = row[11] || 0;
        const turretYaw = row[12] ?? yaw;
        const vetRank = row[13] || 0;
        const empTimer = row[14] || 0;
        const droneReserve = row[15];
        const droneMax = row[16];
        const selfRepairActive = Boolean(row[17]);

        seenUnitIds.add(id);
        let u = existingById.get(id);
        if (u) {
          if (hp < u.hp) {
            u.hitFlash = 1.0;
            if (u.team === lt && this._simInitialized) {
              this.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
            }
          }
          u.hp = hp;
          u.maxHp = maxHp;
          u.state = state;
          u.cargo = cargo;
          u.kills = kills;
          u.vetRank = vetRank;
          u.empTimer = empTimer;
          u.selfRepairActive = selfRepairActive;
          if (droneReserve !== undefined) u.droneReserve = droneReserve;
          if (droneMax !== undefined) u.droneMax = droneMax;
          u._netX = x;
          u._netY = y;
          u._netZ = z;
          u._netYaw = yaw;
          u._netTurretYaw = turretYaw;
        } else {
          u = this.spawnUnit(team, type, x, z, yaw);
          if (u) {
            u.id = id;
            u.x = x;
            u.y = y;
            u.z = z;
            u.prevX = x;
            u.prevZ = z;
            u.yaw = yaw;
            u.prevYaw = yaw;
            u.turretYaw = turretYaw;
            u.hp = hp;
            u.maxHp = maxHp;
            u.state = state;
            u.cargo = cargo;
            u.kills = kills;
            u.vetRank = vetRank;
            u.empTimer = empTimer;
            u.selfRepairActive = selfRepairActive;
            if (droneReserve !== undefined) u.droneReserve = droneReserve;
            if (droneMax !== undefined) u.droneMax = droneMax;
            u._netX = x;
            u._netY = y;
            u._netZ = z;
            u._netYaw = yaw;
            u._netTurretYaw = turretYaw;
          }
        }
      }

      for (let i = this.units.length - 1; i >= 0; i--) {
        if (!seenUnitIds.has(this.units[i].id)) {
          this.units.splice(i, 1);
        }
      }
    }

    // 3. Reconcile buildings by ID
    let buildingsChanged = false;
    let localInfluenceChanged = false;
    if (Array.isArray(snap.buildings)) {
      const existingBld = new Map();
      for (let i = 0; i < this.buildings.length; i++) {
        existingBld.set(this.buildings[i].id, this.buildings[i]);
      }
      const seenBldIds = new Set();

      for (let i = 0; i < snap.buildings.length; i++) {
        const row = snap.buildings[i];
        const id = row[0];
        const type = row[1];
        const team = row[2];
        const tx = row[3];
        const tz = row[4];
        const hp = row[5];
        const maxHp = row[6];
        const buildProgress = row[7] ?? 1.0;
        const turretYaw = row[8] ?? 0;
        const poweredOff = Boolean(row[11]);
        const repairing = Boolean(row[12]);
        const droneReserve = row[13];
        const droneMax = row[14];
        const wallTier = row[15] || 1;
        const wallMask = row[16] || 0;
        const gateOpen = row[17] || 0;
        const selfRepairActive = Boolean(row[18]);
        const packing = Boolean(row[19]);
        const packProgress = row[20] || 0;
        const rallyX = row[21];
        const rallyZ = row[22];
        const yardTier = row[23] || 1;
        const upgradingTier = row[24] || 0;
        const upgradeProgress = row[25] || 0;

        seenBldIds.add(id);
        const existing = existingBld.get(id);
        if (existing) {
          if (hp < existing.hp) {
            existing.hitFlash = 1.0;
            if (existing.team === lt && this._simInitialized) {
              this.pushAlertPing('attack', existing.x, existing.z, 'BASE UNDER ATTACK', 'under_attack');
            }
          }
          if (existing.team !== team) {
            if (existing.team === this.localTeam || team === this.localTeam) {
              localInfluenceChanged = true;
            }
            existing.team = team;
          }
          const wasConstructing = (existing.buildProgress ?? 1.0) < 1.0;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.constructing = buildProgress < 1.0;
          existing.buildAnim = buildProgress;
          existing.buildProgress = buildProgress;
          existing.turretYaw = turretYaw;
          existing.poweredOff = poweredOff;
          existing.repairing = repairing;
          existing.selfRepairActive = selfRepairActive;
          existing.packing = packing;
          existing.packProgress = packProgress;
          existing.packDuration = 3.0;
          if (row.length > 21) {
            existing.rallyPoint = Number.isFinite(rallyX) && Number.isFinite(rallyZ) ? { x: rallyX, z: rallyZ } : null;
          }
          existing.wallTier = wallTier;
          existing.wallMask = wallMask;
          existing.gateOpen = gateOpen;
          existing.yardTier = yardTier;
          existing.upgradingTier = upgradingTier;
          existing.upgradeProgress = upgradeProgress;
          if (droneReserve !== undefined) existing.droneReserve = droneReserve;
          if (droneMax !== undefined) existing.droneMax = droneMax;
          if (wasConstructing && buildProgress >= 1.0 && team === this.localTeam) {
            localInfluenceChanged = true;
            if (this._simInitialized) {
              this._emitAudioEvent({
                kind: 'build_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
              });
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
        } else {
          const def = BUILDINGS[type];
          if (!def) continue;
          const wx = (tx + def.w * 0.5) * TILE_SIZE;
          const wz = (tz + def.h * 0.5) * TILE_SIZE;
          const wy = this.map.getHeightAtWorld(wx, wz);
          const ts = this.teams[team];
          const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
          this.buildings.push({
            id,
            kind: 'building',
            type,
            team,
            tx,
            tz,
            w: def.w,
            h: def.h,
            x: wx,
            y: wy,
            z: wz,
            hp,
            maxHp,
            sight: def.sight + sightBonus,
            weapon: def.weapon ? { ...def.weapon } : null,
            requiresPower: !!def.requiresPower,
            poweredOff,
            turretYaw,
            cooldown: 0,
            recoil: 0,
            charge: 0,
            hitFlash: 0,
            empTimer: 0,
            kills: 0,
            constructing: buildProgress < 1.0,
            buildAnim: buildProgress,
            buildProgress,
            wallTier,
            wallMask,
            gateOpen,
            yardTier,
            upgradingTier,
            upgradeProgress,
            allianceTeam: this._getAlliance(team),
            droneMax: droneMax ?? (def.droneMax || 0),
            droneReserve: droneReserve ?? (def.droneMax || 0),
            droneDeployed: 0,
            repairing,
            selfRepairActive,
            packing,
            packProgress,
            packDuration: 3.0,
            unloading: false,
            sparkTimer: 0,
            animPhase: (id * 0.73) % (Math.PI * 2),
            rallyPoint: Number.isFinite(rallyX) && Number.isFinite(rallyZ) ? { x: rallyX, z: rallyZ } : null,
          });
          buildingsChanged = true;
          if (team === this.localTeam && buildProgress >= 1.0) localInfluenceChanged = true;
        }
      }

      for (let i = this.buildings.length - 1; i >= 0; i--) {
        if (!seenBldIds.has(this.buildings[i].id)) {
          if (this.buildings[i].team === this.localTeam) localInfluenceChanged = true;
          this.buildings.splice(i, 1);
          buildingsChanged = true;
        }
      }
    }

    if (buildingsChanged) {
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
    }

    // 3b. Reconcile live returning drone swarms by ID
    if (Array.isArray(snap.activeSwarms)) {
      const existingSwarms = new Map();
      for (let i = 0; i < this.activeSwarms.length; i++) {
        existingSwarms.set(this.activeSwarms[i].id, this.activeSwarms[i]);
      }
      const nextSwarms = [];
      for (let i = 0; i < snap.activeSwarms.length; i++) {
        const row = snap.activeSwarms[i];
        const id = row[0];
        const team = row[1];
        const faction = row[2] || 'ironbloom';
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const targetX = row[6];
        const targetZ = row[7];
        const count = row[8];
        const maxCount = row[9];
        const phase = row[10] || 'outbound';
        const launcherId = row[11] ?? null;

        const existing = existingSwarms.get(id);
        if (existing) {
          existing.team = team;
          existing.faction = faction;
          existing.targetX = targetX;
          existing.targetZ = targetZ;
          existing.count = count;
          existing.maxCount = maxCount;
          existing.phase = phase;
          existing.launcherId = launcherId;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          nextSwarms.push(existing);
        } else {
          nextSwarms.push({
            id,
            team,
            faction,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            targetX,
            targetZ,
            count,
            maxCount,
            phase,
            launcherId,
            timer: 0,
            weaveSeed: (id * 1.73) % (Math.PI * 2),
            _netX: x,
            _netY: y,
            _netZ: z,
          });
        }
      }
      this.activeSwarms = nextSwarms;
    }

    // 3c. Reconcile active repair drones by ID
    if (Array.isArray(snap.repairDrones)) {
      const existingDrones = new Map();
      for (let i = 0; i < this.repairDrones.length; i++) {
        existingDrones.set(this.repairDrones[i].id, this.repairDrones[i]);
      }
      const nextDrones = [];
      for (let i = 0; i < snap.repairDrones.length; i++) {
        const row = snap.repairDrones[i];
        const id = row[0];
        const team = row[1];
        const depotId = row[2];
        const x = row[3];
        const y = row[4];
        const z = row[5];
        const yaw = row[6] ?? 0;
        const hp = row[7];
        const maxHp = row[8];
        const phase = row[9] || 'outbound';
        const beamActive = Boolean(row[10]);
        const beamX = row[11] ?? x;
        const beamY = row[12] ?? y;
        const beamZ = row[13] ?? z;
        const existing = existingDrones.get(id);
        if (existing) {
          existing.team = team;
          existing.depotId = depotId;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.phase = phase;
          existing.beamActive = beamActive;
          existing.beamX = beamX;
          existing.beamY = beamY;
          existing.beamZ = beamZ;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          existing._netYaw = yaw;
          nextDrones.push(existing);
        } else {
          nextDrones.push({
            id,
            kind: 'repair_drone',
            team,
            depotId,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            yaw,
            hp,
            maxHp,
            radius: 0.45,
            flying: true,
            phase,
            beamActive,
            beamX,
            beamY,
            beamZ,
            hitFlash: 0,
            _netX: x,
            _netY: y,
            _netZ: z,
            _netYaw: yaw,
          });
        }
      }
      this.repairDrones = nextDrones;
    }

    // 4. Sync Salvage Relays, Orbital Satellite & Recon Zones
    if (Array.isArray(snap.salvageNodes)) {
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const row = snap.salvageNodes[i];
        const sn = this.salvageNodes.find((n) => n.id === row[0]) || this.salvageNodes[i];
        if (!sn) continue;
        if (sn.owner !== row[1]) {
          if (sn.owner === this.localTeam || row[1] === this.localTeam) {
            localInfluenceChanged = true;
          }
          sn.owner = row[1];
        }
        sn.captureTeam = row[2];
        sn.captureProgress = row[3];
      }
    }
    if (Array.isArray(snap.scrapFields)) {
      const nextScrap = [];
      let maxScrapId = this._nextScrapFieldId || 1;
      for (let i = 0; i < snap.scrapFields.length; i++) {
        const row = snap.scrapFields[i];
        const sf = {
          id: row[0],
          tx: row[1],
          tz: row[2],
          x: row[3],
          y: row[4],
          z: row[5],
          amount: row[6],
          maxAmount: row[7],
          isStarter: Boolean(row[8]),
          isWreckagePile: Boolean(row[9]),
        };
        nextScrap.push(sf);
        if ((sf.id || 0) >= maxScrapId) maxScrapId = sf.id + 1;
      }
      this.scrapFields = nextScrap;
      this._nextScrapFieldId = maxScrapId;
    }

    if (localInfluenceChanged) {
      this._rebuildInfluenceField();
    }

    if (Array.isArray(snap.orbitalSats) && this.orbitalSats) {
      for (let t = 0; t < snap.orbitalSats.length; t++) {
        const srcSat = snap.orbitalSats[t];
        const dstSat = this.orbitalSats[t];
        if (!srcSat || !dstSat) continue;
        dstSat.active = Boolean(srcSat.active);
        dstSat.x = srcSat.x;
        dstSat.z = srcSat.z;
        if (Number.isFinite(srcSat.startX)) dstSat.startX = srcSat.startX;
        if (Number.isFinite(srcSat.startZ)) dstSat.startZ = srcSat.startZ;
        if (Number.isFinite(srcSat.endX)) dstSat.endX = srcSat.endX;
        if (Number.isFinite(srcSat.endZ)) dstSat.endZ = srcSat.endZ;
        if (Number.isFinite(srcSat.progress)) dstSat.progress = srcSat.progress;
        if (Number.isFinite(srcSat.passIndex)) dstSat.passIndex = srcSat.passIndex;
        if (Number.isFinite(srcSat.gapTimer)) dstSat.gapTimer = srcSat.gapTimer;
        if (Number.isFinite(srcSat.radiusTiles)) dstSat.radiusTiles = srcSat.radiusTiles;
      }
      this.orbitalSat = this.orbitalSats[lt] || this.orbitalSats[0] || this.orbitalSat;
    } else if (snap.orbitalSat && this.orbitalSat && lt === 0) {
      this.orbitalSat.active = Boolean(snap.orbitalSat.active);
      this.orbitalSat.x = snap.orbitalSat.x;
      this.orbitalSat.z = snap.orbitalSat.z;
      this.orbitalSat.progress = snap.orbitalSat.progress;
    }

    if (snap.dayNight && this.dayNight) {
      if (snap.dayNight.enabled !== undefined) this.dayNight.enabled = Boolean(snap.dayNight.enabled);
      if (Number.isFinite(snap.dayNight.timeOfDay)) this.dayNight.timeOfDay = snap.dayNight.timeOfDay;
    }
    if (snap.weather && this.weather) {
      Object.assign(this.weather, snap.weather);
    }
    if (snap.sleepers) this.sleepers?.applyNet?.(snap.sleepers);
    if (snap.hazards) this.hazards?.applyNet?.(snap.hazards);
    if (snap.strategy) this.strategy?.applyNet?.(snap.strategy);

    if (Array.isArray(snap.reconZones)) {
      this.reconZones = snap.reconZones.map((rz) => ({ ...rz }));
    }
    if (snap.victoryReason !== undefined) this.victoryReason = snap.victoryReason;
    if (snap.relics) this.relics?.applyNet?.(snap.relics);
    if (snap.caches) this.caches?.applyNet?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.applyNet?.(snap.worldMechanics);
    if (snap.disasters) this.disasters?.applyNet?.(snap.disasters);

    // 5. Replay incremental combat / destruction / terrain events (deduplicated by seq)
    if (Array.isArray(snap.events)) {
      for (let i = 0; i < snap.events.length; i++) {
        const ev = snap.events[i];
        if (!ev || (ev.seq != null && ev.seq <= this._lastAppliedEventSeq)) continue;
        if (ev.seq != null) this._lastAppliedEventSeq = ev.seq;

        if (ev.k === 'fx' && ev.fx) {
          this.pushEffect({ ...ev.fx });
        } else if (ev.k === 'beam') {
          this.beams.push({
            kind: ev.kind,
            x0: ev.x0,
            y0: ev.y0,
            z0: ev.z0,
            x1: ev.x1,
            y1: ev.y1,
            z1: ev.z1,
            team: ev.team,
            life: ev.life || 0.3,
            maxLife: ev.maxLife || ev.life || 0.3,
          });
        } else if (ev.k === 'prop') {
          const prop = this._propById.get(ev.propId);
          if (prop && prop.state === 'intact') {
            prop.state = 'collapsing';
            prop.hp = 0;
            prop.collapseProgress = 0;
            this._collapsingProps.push(prop);
            this.propsVersion++;
            this._alertCivilians(prop.x, prop.z, 20);
          }
        } else if (ev.k === 'crater') {
          this.createCrater(ev.wx, ev.wz, ev.radius, ev.depth);
        } else if (ev.k === 'clearCrystal') {
          this.clearCrystalsInArea(ev.tx, ev.tz, ev.w, ev.h);
        } else if (ev.k === 'flat') {
          if (typeof this.map.flattenCraterArea === 'function') {
            const fb = this.map.flattenCraterArea(ev.tx, ev.tz, ev.w, ev.h);
            if (fb) {
              this._mergeTerrainDirtyBounds(
                (fb.minTx ?? ev.tx) - 1,
                (fb.maxTx ?? ev.tx + ev.w) + 1,
                (fb.minTz ?? ev.tz) - 1,
                (fb.maxTz ?? ev.tz + ev.h) + 1
              );
            }
          }
          const cMinX = (ev.tx - 0.4) * TILE_SIZE;
          const cMaxX = (ev.tx + ev.w + 0.4) * TILE_SIZE;
          const cMinZ = (ev.tz - 0.4) * TILE_SIZE;
          const cMaxZ = (ev.tz + ev.h + 0.4) * TILE_SIZE;
          for (let ri = this.rubblePiles.length - 1; ri >= 0; ri--) {
            const r = this.rubblePiles[ri];
            if (r.x >= cMinX && r.x <= cMaxX && r.z >= cMinZ && r.z <= cMaxZ) {
              this.rubblePiles.splice(ri, 1);
              this.rubbleVersion++;
            }
          }
          for (let wi = this.wreckage.length - 1; wi >= 0; wi--) {
            const w = this.wreckage[wi];
            if (w.x >= cMinX && w.x <= cMaxX && w.z >= cMinZ && w.z <= cMaxZ) {
              this.wreckage.splice(wi, 1);
              this.wreckageVersion++;
            }
          }
        } else if (ev.k === 'rubble') {
          if (!this.rubblePiles.some((r) => r.id === ev.id)) {
            this.rubblePiles.push({
              id: ev.id,
              x: ev.x,
              y: this.map.getHeightAtWorld(ev.x, ev.z),
              z: ev.z,
              yaw: ev.yaw,
              scale: ev.scale,
              kind: 'building',
              bornAt: this.time,
              smokeUntil: this.time + 26,
              tx: ev.tx,
              tz: ev.tz,
            });
            if (this.rubblePiles.length > MAX_RUBBLE_PILES) this.rubblePiles.shift();
            this.rubbleVersion++;
          }
        } else if (ev.k === 'wreck') {
          if (!this.wreckage.some((w) => w.id === ev.id)) {
            this.wreckage.push({
              id: ev.id,
              x: ev.x,
              y: this.map.getHeightAtWorld(ev.x, ev.z),
              z: ev.z,
              yaw: ev.yaw,
              scale: ev.scale,
              colorStyle: ev.colorStyle ?? 0,
              bornAt: this.time,
              smokeUntil: this.time + 18,
            });
            if (this.wreckage.length > MAX_WRECKAGE) this.wreckage.shift();
            this.wreckageVersion++;
          }
        } else if (ev.k === 'selSwap') {
          this._selectionSwaps.push({ team: ev.team, oldId: ev.oldId, newId: ev.newId });
        }
      }
    }

    this._rebuildUnitSpatialGrid();
    return true;
  }

  stepNetClient(dt = SIM_DT) {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : SIM_DT;
    const alpha = Math.min(1.0, stepDt * 14.0);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      u.prevYaw = u.yaw;
      if (Number.isFinite(u._netX) && Number.isFinite(u._netZ)) {
        const dx = u._netX - u.x;
        const dz = u._netZ - u.z;
        if (dx * dx + dz * dz > 100) {
          u.x = u._netX;
          u.z = u._netZ;
        } else {
          u.x += dx * alpha;
          u.z += dz * alpha;
        }
        u.y = lerp(u.y, u._netY ?? u.y, alpha);
        u.yaw = lerpAngle(u.yaw, u._netYaw ?? u.yaw, alpha);
        u.turretYaw = lerpAngle(u.turretYaw, u._netTurretYaw ?? u.yaw, alpha);
        const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
        u.walkPhase += moved * 2.2;
      }
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b) continue;
      b.animPhase = (b.animPhase || 0) + stepDt;
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - stepDt * 6);
    }

    for (let i = 0; i < this.activeSwarms.length; i++) {
      const s = this.activeSwarms[i];
      if (!s) continue;
      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;
      s.timer = (s.timer || 0) + stepDt;
      if (Number.isFinite(s._netX) && Number.isFinite(s._netZ)) {
        s.x = lerp(s.x, s._netX, alpha);
        s.y = lerp(s.y, s._netY ?? s.y, alpha);
        s.z = lerp(s.z, s._netZ, alpha);
      }
    }

    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d) continue;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevZ = d.z;
      d.hitFlash = Math.max(0, (d.hitFlash || 0) - stepDt * 6);
      if (Number.isFinite(d._netX) && Number.isFinite(d._netZ)) {
        d.x = lerp(d.x, d._netX, alpha);
        d.y = lerp(d.y, d._netY ?? d.y, alpha);
        d.z = lerp(d.z, d._netZ, alpha);
        d.yaw = lerpAngle(d.yaw || 0, d._netYaw ?? d.yaw ?? 0, alpha);
      }
    }

    this._updateCollapsingProps(stepDt);
    this._updateAmbientCity(stepDt);
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);

    this._netFogAccum = (this._netFogAccum || 0) + stepDt;
    if (this._netFogAccum >= 0.1) {
      this._netFogAccum = 0;
      this._updateFog();
      this._checkLocalAlerts();
    }
  }

  _scuttleDefeatedTeam(team) {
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

  surrenderTeam(team) {
    const ts = this.teams[team];
    if (!ts || ts.defeated || this.gameOver) return false;
    ts.surrendered = true;
    ts.defeated = true;
    this._scuttleDefeatedTeam(team);
    this._checkVictory();
    return true;
  }

  _checkVictory() {
    if (this.gameOver) return;
    const teamCount = this.teams.length;
    const CORE_PROD = new Set(['yard', 'droidbay', 'factory', 'helipad', 'superweapon']);
    const essentialCount = new Int32Array(teamCount);
    const coreProdCount = new Int32Array(teamCount);
    const totalUnits = new Int32Array(teamCount);
    const mcvCount = new Int32Array(teamCount);
    const combatUnits = new Int32Array(teamCount);

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team < 0 || b.team >= teamCount) continue;
      const def = BUILDINGS[b.type];
      if (!def || def.nonEssentialForVictory) continue;
      essentialCount[b.team]++;
      if (CORE_PROD.has(b.type)) coreProdCount[b.team]++;
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.team < 0 || u.team >= teamCount) continue;
      totalUnits[u.team]++;
      if (u.type === 'mcv' || UNITS[u.type]?.isMcv) mcvCount[u.team]++;
      else if (u.type !== 'harvester') combatUnits[u.team]++;
    }

    const capable = new Uint8Array(teamCount);
    for (let t = 0; t < teamCount; t++) {
      if (this.teams[t] && !this.teams[t].defeated) {
        if (coreProdCount[t] > 0 || mcvCount[t] > 0 || combatUnits[t] > 0) capable[t] = 1;
      }
    }

    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      const wasDefeated = Boolean(ts.defeated);
      if (ts.surrendered) {
        ts.defeated = true;
      } else if (
        essentialCount[t] === 0 &&
        mcvCount[t] === 0 &&
        (totalUnits[t] === 0 || combatUnits[t] === 0 || (this.stats[t]?.buildingsBuilt || 0) > 0)
      ) {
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
      if (ts.defeated && !wasDefeated) {
        this._scuttleDefeatedTeam(t);
      }
    }

    const lt = this.localTeam ?? 0;
    let humanCount = 0;
    let anyAlive = false;
    let firstAlive = null;
    let anyAliveEnemy = false;
    let firstAliveEnemy = null;
    const aliveAlliances = new Set();

    for (let t = 0; t < teamCount; t++) {
      const ts = this.teams[t];
      if (!ts) continue;
      if (ts.isHuman) humanCount++;
      if (ts.defeated) continue;
      anyAlive = true;
      if (!firstAlive) firstAlive = ts;
      aliveAlliances.add(ts.allianceTeam ?? t + 1);
      if (t !== lt && !this.isAllyTeam(lt, t)) {
        anyAliveEnemy = true;
        if (!firstAliveEnemy) firstAliveEnemy = ts;
      }
    }

    if (!anyAlive) {
      this.gameOver = true;
      this.winner = -1;
    } else if (aliveAlliances.size === 1) {
      this.gameOver = true;
      if (this.isAllyTeam(lt, firstAlive.id)) {
        this.winner = lt;
      } else {
        this.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
      }
    } else if (humanCount <= 1 && this.teams[lt]?.defeated) {
      this.gameOver = true;
      if (firstAliveEnemy) {
        this.winner = teamCount === 2 ? firstAliveEnemy.id : (firstAliveEnemy.allianceTeam ?? firstAliveEnemy.id);
      } else {
        this.winner = teamCount === 2 ? firstAlive.id : (firstAlive.allianceTeam ?? firstAlive.id);
      }
    } else if (!anyAliveEnemy) {
      this.gameOver = true;
      this.winner = lt;
    }
  }
}

function attackerFallbackPos(sim, team) {
  const b = sim?.buildings?.find((x) => x && x.team === team && x.hp > 0);
  return b || { x: WORLD_SIZE * 0.5, z: WORLD_SIZE * 0.5 };
}
