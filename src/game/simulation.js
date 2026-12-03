/**
 * Authoritative 20 Hz Deterministic RTS Simulation Engine for POSTFLESH.
 * Pure ES module with zero DOM/WebGL dependencies.
 */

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
} from './config.js';
import { generateMap } from './mapGen.js';
import { createCrystalSim, updateCrystalSim } from './crystalSim.js';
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
export { HARV_STATE, SALVAGER_STATE } from './sim/harvesters.js';
import { MAX_EFFECTS, propsAndCratersMethods } from './sim/propsAndCraters.js';
import { cityAmbientMethods } from './sim/cityAmbient.js';
import { environmentAndFogMethods } from './sim/environmentAndFog.js';
import { createTeamState, economyMethods } from './sim/economy.js';
import { placementMethods } from './sim/placement.js';
import { productionMethods } from './sim/production.js';
import { buildingsAndPowersMethods } from './sim/buildingsAndPowers.js';
import { harvesterMethods } from './sim/harvesters.js';
import { combatMethods } from './sim/combat.js';
import { weaponsAndProjectilesMethods } from './sim/weaponsAndProjectiles.js';
import { repairDronesMethods } from './sim/repairDrones.js';
import { combatDamageMethods } from './sim/combatDamage.js';
import { commandsMethods } from './sim/commands.js';
import { serializationMethods } from './sim/serialization.js';
import { netCommandsMethods } from './sim/netCommands.js';
import { netSnapshotApplyMethods } from './sim/netSnapshotApply.js';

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

  _getAlliance(team) {
    return this.teams?.[team]?.allianceTeam ?? team ?? -1;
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
  netSnapshotApplyMethods
);
