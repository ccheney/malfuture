/**
 * Authoritative 20 Hz Deterministic RTS Simulation Engine for POSTFLESH.
 * Pure ES module with zero DOM/WebGL dependencies.
 */

import {
  TILE_SIZE,
  MAP_SIZE,
  WORLD_SIZE,
  clamp,
  lerp,
  angleDiff,
  lerpAngle,
  SeededRNG,
} from '../engine/math.js';
import {
  SIM_DT,
  STARTING_CREDITS,
  STARTING_ALLOY,
  BASE_STORAGE,
  BUILD_RADIUS_TILES,
  BASE_ALLOY_TRICKLE,
  SALVAGE_RELAY_RATE,
  FACTIONS,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  VETERANCY,
  CRYSTAL_CONFIG,
} from './config.js';
import { generateMap } from './mapGen.js';
import {
  createCrystalSim,
  updateCrystalSim,
  detonateCrystal,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
} from './crystalSim.js';
import { Pathfinder, computeSeparation } from './pathfinding.js';
import { FogOfWar } from './fogOfWar.js';
import { AICommander } from './ai.js';

export const HARV_STATE = {
  SEEK_CRYSTAL: 'SEEK_CRYSTAL',
  MOVE_TO_CRYSTAL: 'MOVE_TO_CRYSTAL',
  HARVESTING: 'HARVESTING',
  RETURN_REFINERY: 'RETURN_REFINERY',
  UNLOADING: 'UNLOADING',
};

const VALID_STANCES = new Set(['aggressive', 'guard', 'hold']);

function createTeamState(id, factionId) {
  const faction = FACTIONS[factionId] ? factionId : id === 0 ? 'ironbloom' : 'glassbone';
  return {
    id,
    faction,
    credits: STARTING_CREDITS,
    alloy: STARTING_ALLOY,
    alloyIncome: BASE_ALLOY_TRICKLE,
    storageCap: BASE_STORAGE,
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
  constructor(options = {}) {
    const {
      mapId = 'rustbasin',
      playerFaction = 'ironbloom',
      aiFaction = playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom',
      difficulty = 'normal',
      seed = 1337,
      enableAI = true,
      devMode = false,
    } = options;

    this.devMode = Boolean(devMode);
    this.seed = seed >>> 0;
    this.rng = new SeededRNG(this.seed);
    this.tick = 0;
    this.time = 0;
    this.accumulator = 0;
    this.nextEntityId = 1;

    this.map = generateMap(mapId, this.seed);
    this.crystalSim = createCrystalSim(this.map, this.rng);
    this.pathfinder = new Pathfinder(this.map);
    this.fog = new FogOfWar(this.map.size);

    this.teams = [
      createTeamState(0, playerFaction),
      createTeamState(1, aiFaction),
    ];

    this.buildings = [];
    this.units = [];
    this.projectiles = [];
    this.beams = [];
    this.effects = [];
    this.popups = [];
    this.alerts = [];
    this.lights = [];
    this.reconZones = [];
    this.audioEvents = [];
    this.nextAudioSeq = 1;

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

    // Orbiting LEO Space Infrastructure Sweep (clears Fog of War on periodic orbital passes)
    this.orbitalSat = {
      active: true,
      passIndex: 0,
      progress: 0.14,
      passDuration: 28,
      gapDuration: 16,
      gapTimer: 0,
      radiusTiles: 22,
      startX: 16,
      startZ: WORLD_SIZE - 16,
      endX: WORLD_SIZE - 16,
      endZ: 16,
      x: lerp(16, WORLD_SIZE - 16, 0.14),
      z: lerp(WORLD_SIZE - 16, 16, 0.14),
    };

    this.stats = [
      { harvested: 0, earned: 0, alloyEarned: 0, unitsBuilt: 0, unitsLost: 0, buildingsBuilt: 0, kills: 0 },
      { harvested: 0, earned: 0, alloyEarned: 0, unitsBuilt: 0, unitsLost: 0, buildingsBuilt: 0, kills: 0 },
    ];

    this.winner = null;
    this.gameOver = false;

    this._initStartingForces();
    this.recalculateEconomy();
    this._revealOpeningVista();

    this.ai = enableAI ? new AICommander(this, 1, difficulty) : null;
  }

  _initStartingForces() {
    for (let team = 0; team < 2; team++) {
      const spawn = this.map.spawns[team];
      // Construction Yard (3x3) centered at spawn
      const yardTx = spawn.tx - 1;
      const yardTz = spawn.tz - 1;
      this.placeBuilding(team, 'yard', yardTx, yardTz, { free: true, instant: true });

      // Starting Refinery (3x2) adjacent on base plateau
      const refTx = team === 0 ? spawn.tx + 4 : spawn.tx - 6;
      const refTz = team === 0 ? spawn.tz - 1 : spawn.tz;
      this.placeBuilding(team, 'refinery', refTx, refTz, { free: true, instant: true });

      // Starting escort units (2 Enforcer Droids + 1 Recon Buggy) for immediate skirmishing
      const dir = team === 0 ? 1 : -1;
      const fx = (spawn.tx + dir * 3.5) * TILE_SIZE;
      const fz = (spawn.tz - dir * 4.5) * TILE_SIZE;
      const yaw = team === 0 ? Math.atan2(1, -1) : Math.atan2(-1, 1);

      this.spawnUnit(team, 'droid', fx - 1.4, fz, yaw);
      this.spawnUnit(team, 'droid', fx + 1.4, fz + 0.8, yaw);
      this.spawnUnit(team, 'scout', fx + dir * 2.2, fz - dir * 1.5, yaw);
    }
  }

  _revealOpeningVista() {
    this.fog.update(this, 0);
    const spawn0 = this.map.spawns?.[0];
    if (spawn0) {
      // Reveal 20-tile radius around Team 0's spawn
      this.fog.revealCircle(spawn0.tx + 0.5, spawn0.tz + 0.5, 20);

      // Reveal nearest bio-mineral Vitrix field
      let bestCrystal = null;
      let bestDist = Infinity;
      for (let i = 0; i < this.map.initialCrystals.length; i++) {
        const c = this.map.initialCrystals[i];
        const d = Math.hypot(c.tx - spawn0.tx, c.tz - spawn0.tz);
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
        const d = Math.hypot(s.tx - spawn0.tx, s.tz - spawn0.tz);
        if (d < bestSalvageDist) {
          bestSalvageDist = d;
          bestSalvage = s;
        }
      }
      if (bestSalvage) {
        this.fog.revealCircle(bestSalvage.tx + 0.5, bestSalvage.tz + 0.5, 9);
      }

      if (this.orbitalSat?.active) {
        this.fog.revealCircle(this.orbitalSat.x / TILE_SIZE, this.orbitalSat.z / TILE_SIZE, this.orbitalSat.radiusTiles);
      }

      this.fog.syncTexData();
      this.fog.version++;
    }
  }

  _updateFog() {
    this.fog.update(this, 0);
    let extraReveal = false;

    if (this.orbitalSat?.active) {
      const satR = this.teams[0]?.research?.has('upg_sat_optics') ? 30 : (this.orbitalSat.radiusTiles || 22);
      this.fog.revealCircle(this.orbitalSat.x / TILE_SIZE, this.orbitalSat.z / TILE_SIZE, satR);
      extraReveal = true;
    }

    if (this.reconZones.length > 0) {
      for (let i = 0; i < this.reconZones.length; i++) {
        const rz = this.reconZones[i];
        if (rz.team !== 0 || rz.life <= 0) continue;
        this.fog.revealCircle(rz.tx + 0.5, rz.tz + 0.5, rz.radiusTiles);
        extraReveal = true;
      }
    }

    if (extraReveal) {
      this.fog.syncTexData();
      this.fog.version++;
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
    for (let i = 0; i < prereqs.length; i++) {
      const req = prereqs[i];
      const has = this.buildings.some((b) => b.team === team && b.hp > 0 && b.type === req);
      if (!has) return false;
    }
    return true;
  }

  recalculateEconomy() {
    for (let t = 0; t < 2; t++) {
      const ts = this.teams[t];
      const hasGridUpgrade = ts.research.has('upg_power_grid');
      let produced = 0;
      let consumed = 0;
      let storage = BASE_STORAGE;

      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b.team !== t || b.hp <= 0) continue;
        const def = BUILDINGS[b.type];
        if (!def) continue;
        if (b.poweredOff) continue;
        if (def.storage) storage += def.storage;

        if (def.power > 0) {
          const gridMult = hasGridUpgrade && (b.type === 'yard' || b.type === 'power') ? 1.3 : 1.0;
          produced += Math.round(def.power * gridMult);
        } else if (def.power < 0) {
          consumed += -def.power;
        }
      }

      ts.powerProduced = produced;
      ts.powerConsumed = consumed;
      ts.lowPower = consumed > produced;
      ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
      ts.storageCap = storage;
    }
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
    if (added < wanted && team === 0) {
      this.pushAlert('storage', 'Silos needed! Credit storage full.', worldX || 0, worldZ || 0, team);
    }
    return added;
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
    const recent = this.alerts.find(
      (a) => a.type === type && a.team === team && this.time - a.time < 4.0
    );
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

  canPlaceBuilding(team, type, tx, tz) {
    const def = BUILDINGS[type];
    if (!def) return false;
    if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) {
      return false;
    }

    for (let dz = 0; dz < def.h; dz++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        const idx = cz * MAP_SIZE + cx;
        if (this.map.buildGrid[idx] !== 1) return false;
        if (this.pathfinder.buildingGrid[idx] !== 0) return false;
        if (this.crystalSim.amount[idx] > 0) return false;
      }
    }

    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0 || u.team === team || u.flying) continue;
      if (u.x >= minX - u.radius && u.x <= maxX + u.radius && u.z >= minZ - u.radius && u.z <= maxZ + u.radius) {
        return false;
      }
    }

    const friendlyBuildings = this.buildings.filter((b) => b.team === team && b.hp > 0);
    if (friendlyBuildings.length > 0) {
      let inRadius = false;
      const newCx = tx + def.w * 0.5;
      const newCz = tz + def.h * 0.5;
      for (let i = 0; i < friendlyBuildings.length; i++) {
        const b = friendlyBuildings[i];
        const bCx = b.tx + b.w * 0.5;
        const bCz = b.tz + b.h * 0.5;
        const dist = Math.hypot(newCx - bCx, newCz - bCz);
        if (dist <= BUILD_RADIUS_TILES) {
          inRadius = true;
          break;
        }
      }
      if (!inRadius) return false;
    }

    return true;
  }

  setDevMode(enabled) {
    this.devMode = Boolean(enabled);
  }

  isFreeBuild(team) {
    return this.devMode && team === 0;
  }

  placeBuilding(team, type, tx, tz, options = {}) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const ts = this.teams[team];
    const free = !!options.free;
    const instant = !!options.instant || this.isFreeBuild(team);

    if (this.buildings.some((b) => b.team === team && b.hp > 0)) {
      if (!this.canPlaceBuilding(team, type, tx, tz)) return null;
    } else {
      if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) return null;
    }

    const fromReady = ts.readyBuilding === type;
    if (!free && !fromReady) {
      if (!this.hasPrereqs(team, def.prereq)) return null;
      if (!this.isFreeBuild(team)) {
        if (ts.credits < def.cost) return null;
        ts.credits -= def.cost;
      }
    }
    if (fromReady) {
      ts.readyBuilding = null;
      ts.readyBuildingFree = false;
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

    const building = {
      id: this.nextEntityId++,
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
      hp: maxHp,
      maxHp,
      sight: def.sight + sightBonus,
      weapon: def.weapon ? { ...def.weapon } : null,
      requiresPower: !!def.requiresPower,
      poweredOff: false,
      turretYaw: team === 0 ? Math.atan2(1, -1) : Math.atan2(-1, 1),
      cooldown: 0,
      recoil: 0,
      charge: 0,
      hitFlash: 0,
      empTimer: 0,
      kills: 0,
      buildAnim: instant ? 1.0 : 0.05,
      buildProgress: instant ? 1.0 : 0.05,
      repairing: false,
      unloading: false,
      sparkTimer: 0,
      animPhase: this.rng.range(0, Math.PI * 2),
      rallyPoint: def.trains
        ? {
            x: clamp(wx + (team === 0 ? 4 : -4), 2, WORLD_SIZE - 2),
            z: clamp(wz + (team === 0 ? -4 : 4), 2, WORLD_SIZE - 2),
          }
        : null,
    };

    this.buildings.push(building);
    this.pathfinder.setBuildingFootprint(tx, tz, def.w, def.h, 1);
    this.stats[team].buildingsBuilt++;
    this.recalculateEconomy();

    if (def.spawnsHarvester) {
      const dockTile = this.findExitTileNearBuilding(building) || { tx, tz: tz + def.h };
      const dockWorld = this.map.tileToWorld(dockTile.tx, dockTile.tz);
      this.spawnUnit(team, 'harvester', dockWorld.x, dockWorld.z, building.turretYaw);
    }

    if (!instant) {
      this.effects.push({
        type: 'build_slam',
        x: wx,
        y: wy + 0.2,
        z: wz,
        radius: Math.max(def.w, def.h) * TILE_SIZE * 0.55,
        life: 0.45,
        maxLife: 0.45,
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

    for (let i = 0; i < candidates.length; i++) {
      const [cx, cz] = candidates[i];
      if (this.pathfinder.isTileWalkable(cx, cz)) return { tx: cx, tz: cz };
    }
    return this.pathfinder.findNearestWalkable(b.tx + Math.floor(b.w / 2), b.tz + b.h, 6);
  }

  canQueueProduction(team, category, type) {
    const ts = this.teams[team];
    if (!ts) return false;
    const freeBuild = this.isFreeBuild(team);

    if (category === 'building') {
      const def = BUILDINGS[type];
      if (!def || !def.buildable) return false;
      if (ts.readyBuilding || ts.queues.building.length > 0) return false;
      if (!this.hasPrereqs(team, def.prereq)) return false;
      if (!freeBuild) {
        if (ts.credits < def.cost) return false;
        if ((ts.alloy ?? 0) < (def.alloyCost || 0)) return false;
      }
      return true;
    }

    const def = UNITS[type];
    if (!def || def.category !== category) return false;
    if (ts.queues[category].length >= 5) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    if (!freeBuild) {
      if (ts.credits < def.cost) return false;
      if ((ts.alloy ?? 0) < (def.alloyCost || 0)) return false;
    }
    return true;
  }

  queueProduction(team, category, type) {
    if (!this.canQueueProduction(team, category, type)) return false;
    const ts = this.teams[team];
    const def = category === 'building' ? BUILDINGS[type] : UNITS[type];
    const freeBuild = this.isFreeBuild(team);
    const creditCost = freeBuild ? 0 : def.cost;
    const alloyCost = freeBuild ? 0 : (def.alloyCost || 0);
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    if (freeBuild) {
      if (category === 'building') {
        ts.readyBuilding = type;
        ts.readyBuildingFree = true;
        this.pushAudioEvent('build_complete', { type, team });
        return true;
      }
      const trainerType = def?.trainer || (category === 'droid' ? 'droidbay' : 'factory');
      const trainer =
        this.buildings.find((b) => b.team === team && b.hp > 0 && !b.poweredOff && b.type === trainerType)
        || this.buildings.find((b) => b.team === team && b.hp > 0 && b.type === trainerType);
      if (trainer) {
        const exitTile = def?.flying ? null : this.findExitTileNearBuilding(trainer);
        const exitWorld = exitTile
          ? this.map.tileToWorld(exitTile.tx, exitTile.tz)
          : { x: trainer.x, z: trainer.z + (def?.flying ? 0 : trainer.h) };
        const unit = this.spawnUnit(team, type, exitWorld.x, exitWorld.z, trainer.turretYaw);
        if (unit && unit.type !== 'harvester' && trainer.rallyPoint) {
          this.issueMove([unit.id], trainer.rallyPoint.x, trainer.rallyPoint.z, { attackMove: true });
        }
        this.pushAudioEvent('unit_ready', { type, team });
        return true;
      }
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
      if (def && !ts.readyBuildingFree && !this.isFreeBuild(team)) {
        ts.credits += def.cost;
        ts.alloy += def.alloyCost || 0;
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
    if (!this.isFreeBuild(team)) {
      if (ts.credits < def.cost) return false;
      if ((ts.alloy ?? 0) < (def.alloyCost || 0)) return false;
    }
    return true;
  }

  queueResearch(team, researchId) {
    if (!this.canQueueResearch(team, researchId)) return false;
    const ts = this.teams[team];
    const def = RESEARCH[researchId];
    const freeBuild = this.isFreeBuild(team);
    const creditCost = freeBuild ? 0 : def.cost;
    const alloyCost = freeBuild ? 0 : (def.alloyCost || 0);
    ts.credits -= creditCost;
    ts.alloy -= alloyCost;

    if (freeBuild) {
      ts.research.add(researchId);
      this._applyResearchBonuses(team, researchId);
      this.pushAudioEvent('research_complete', { id: researchId, team });
      if (team === 0) {
        const yard = this.buildings.find((b) => b.team === 0 && b.hp > 0);
        this.pushAlert('research', `${def?.name || researchId} complete!`, yard?.x || 24, yard?.z || 134, 0);
      }
      return true;
    }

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
    const armorMult = u.type !== 'harvester' && ts.research.has('upg_armor_hp') ? 1.2 : 1.0;

    const oldMax = u.maxHp || def.hp;
    const newMax = Math.round(def.hp * faction.hpMult * armorMult * vet.hpMult);
    if (newMax > oldMax) {
      u.hp = Math.min(newMax, u.hp + (newMax - oldMax));
    } else if (u.hp > newMax) {
      u.hp = newMax;
    }
    u.maxHp = newMax;

    u.sight = def.sight + (ts.research.has('upg_sensors') ? 3 : 0) + (ts.research.has('upg_sat_optics') ? 4 : 0);

    if (u.category === 'droid' && ts.research.has('upg_rad_shield')) {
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
        (b) => b.team === team && b.hp > 0 && b.type === 'radar' && !b.poweredOff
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

      this.effects.push({
        type: 'recon_ring',
        x: gx,
        y: this.map.getHeightAtWorld(gx, gz) + 0.5,
        z: gz,
        radius: def.radiusTiles * TILE_SIZE,
        life: 1.6,
        maxLife: 1.6,
      });
      this.pushAudioEvent('recon_sweep', { x: gx, z: gz, team });
      if (team === 0) this._updateFog();
      return true;
    }

    if (powerId === 'emp_shockwave') {
      const hasEmpTower = this.buildings.some(
        (b) => b.team === team && b.hp > 0 && b.type === 'emptower' && !b.poweredOff
      );
      if (!hasEmpTower) return false;

      const cd = ts.research.has('upg_swarm_ai') ? def.reducedCooldown : def.cooldown;
      ts.powerCooldowns.emp_shockwave = cd;
      const radius = def.radius || 10.5;
      const baseDmg = def.damage || 85;
      const empDur = def.empDuration || 5.0;
      const gy = this.map.getHeightAtWorld(gx, gz);

      const launcher = this.buildings.find(
        (b) => b.team === team && b.hp > 0 && b.type === 'emptower' && !b.poweredOff
      );

      const killedSwarms = this._interceptProjectilesInRadius(gx, gz, radius + 2.0, team);

      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || u.team === team) continue;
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
        if (!b || b.hp <= 0 || b.team === team) continue;
        const bRadius = Math.max(b.w, b.h) * 0.8;
        const d = Math.hypot(b.x - gx, b.z - gz);
        if (d <= radius + bRadius) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.8);
          const falloff = 1.0 - 0.35 * clamp(d / (radius + bRadius), 0, 1);
          this.damageBuilding(b, baseDmg * 0.55 * falloff, launcher);
        }
      }

      this.effects.push({
        type: 'emp_dome',
        x: gx,
        y: gy + 0.35,
        z: gz,
        radius,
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
        (b) => b.team === team && b.hp > 0 && b.type === 'superweapon' && !b.poweredOff
      );
      if (!launcher) return false;

      ts.powerCooldowns.catalyst_strike = def.cooldown;
      const radius = def.radius;
      const baseDmg = def.damage;
      const gy = this.map.getHeightAtWorld(gx, gz);

      // Orbital Catalyst beam & light FX
      this.effects.push({
        type: 'catalyst_beam',
        x: gx,
        y: gy,
        z: gz,
        radius,
        life: 1.4,
        maxLife: 1.4,
      });
      this.effects.push({
        type: 'voltaic_burst',
        x: gx,
        y: gy + 0.5,
        z: gz,
        radius,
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

      // 420 AoE damage (r = 7.5) to enemy units & buildings
      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || u.team === team) continue;
        const d = Math.hypot(u.x - gx, u.z - gz);
        if (d <= radius + (u.radius || 0.5)) {
          const falloff = 1.0 - 0.35 * clamp(d / radius, 0, 1);
          this.damageUnit(u, baseDmg * falloff, launcher);
        }
      }
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team === team) continue;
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
            detonateCrystal(cx, cz, 1.25, this);
          }
        }
      }

      // Seed fresh volatile Voltaic crystals around impact
      let seeded = 0;
      for (let dz = -2; dz <= 2 && seeded < 6; dz++) {
        for (let dx = -2; dx <= 2 && seeded < 6; dx++) {
          const cx = center.tx + dx;
          const cz = center.tz + dz;
          if (!this.crystalSim.canTileGrowCrystal(cx, cz, this.pathfinder.buildingGrid)) continue;
          const idx = cz * MAP_SIZE + cx;
          this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.85);
          if (this.crystalSim.amount[idx] === 0) {
            this.crystalSim.amount[idx] = 28;
            this.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.rootVariant[idx] = CRYSTAL_VOLTAIC;
            this.crystalSim.growthScale[idx] = 0.2;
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
    const def = BUILDINGS[b.type];
    const refund = Math.round((def?.cost || 400) * 0.5);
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
    this.pathfinder.updateBuildingObstacles(this.buildings);
    this.recalculateEconomy();
    this._checkVictory();
    return true;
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

    let sx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    let sz = clamp(wz, 1.0, WORLD_SIZE - 1.0);
    if (!flying && !this.pathfinder.isWorldWalkable(sx, sz)) {
      const t = this.map.worldToTile(sx, sz);
      const safe = this.pathfinder.findNearestWalkable(t.tx, t.tz, 8);
      if (safe) {
        const w = this.map.tileToWorld(safe.tx, safe.tz);
        sx = w.x;
        sz = w.z;
      }
    }

    const sy = this.map.getHeightAtWorld(sx, sz) + hoverHeight;
    const armorMult = type !== 'harvester' && ts?.research?.has('upg_armor_hp') ? 1.2 : 1.0;
    const maxHp = Math.round(def.hp * faction.hpMult * armorMult);
    const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
    const radResist = def.category === 'droid' && ts?.research?.has('upg_rad_shield')
      ? Math.min(1.0, def.radResist + 0.75)
      : def.radResist;
    const harvBoost = type === 'harvester' && ts?.research?.has('upg_harv_boost');

    const unit = {
      id: this.nextEntityId++,
      kind: 'unit',
      type,
      category: def.category,
      team,
      flying,
      hoverHeight,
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

      // Orders, Stances, Waypoints & Patrol
      stance: 'aggressive',
      guardAnchor: null,
      state: type === 'harvester' ? HARV_STATE.SEEK_CRYSTAL : 'IDLE',
      path: [],
      waypoints: [],
      patrolPoints: [],
      patrolIndex: 0,
      attackMove: false,
      attackTargetId: null,
      engineerTargetId: null,
      moveGoal: null,
      stuckTimer: 0,
      lastDistToWaypoint: Infinity,

      // Harvester fields
      cargoCapacity: def.cargoCapacity ? def.cargoCapacity + (harvBoost ? 15 : 0) : 0,
      harvestRate: def.harvestRate ? def.harvestRate * (harvBoost ? 1.35 : 1.0) : 0,
      unloadTime: def.unloadTime || 1.6,
      selfRepair: def.selfRepair || 0,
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
    };

    this.units.push(unit);
    this.stats[team].unitsBuilt++;
    return unit;
  }

  // --- Player & AI Command API ---

  _computePathForUnit(u, tx, tz) {
    if (u.flying) return [{ x: tx, z: tz }];
    const path = this.pathfinder.findPathWorld(u.x, u.z, tx, tz);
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
            const targetRadius = tgt.kind === 'building' ? Math.max(tgt.w, tgt.h) * 0.8 : (tgt.radius || 0.5);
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
      if (!u || u.type === 'harvester') continue;
      const p0x = clamp(hasTwoPoints ? ax : u.x, 1.5, WORLD_SIZE - 1.5);
      const p0z = clamp(hasTwoPoints ? az : u.z, 1.5, WORLD_SIZE - 1.5);
      const p1x = clamp(hasTwoPoints ? bx : ax, 1.5, WORLD_SIZE - 1.5);
      const p1z = clamp(hasTwoPoints ? bz : az, 1.5, WORLD_SIZE - 1.5);

      u.waypoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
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
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0 && (item.isEngineer || item.type === 'engineer'));
      if (!u) continue;
      u.engineerTargetId = target.id;
      u.attackTargetId = null;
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
      if (target.kind === 'unit' && target.flying && !u.weapon.canHitAir) continue;

      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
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
      if (this.map.inBounds(tx, tz) && this.crystalSim.amount[tz * MAP_SIZE + tx] > 0) {
        u.targetCrystal = { tx, tz };
        const w = this.map.tileToWorld(tx, tz);
        u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z);
        u.state = HARV_STATE.MOVE_TO_CRYSTAL;
      } else {
        u.state = HARV_STATE.SEEK_CRYSTAL;
      }
    }
  }

  issueReturnCargo(unitIds, refineryId = null) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const explicitRef = refineryId != null
      ? this.buildings.find((b) => b.id === refineryId && b.hp > 0 && b.type === 'refinery')
      : null;
    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0 && item.type === 'harvester');
      if (!u) continue;
      u.targetRefineryId = explicitRef && explicitRef.team === u.team ? explicitRef.id : null;
      u.state = HARV_STATE.RETURN_REFINERY;
      u.path = [];
    }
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
      u.attackMove = false;
      u.moveGoal = null;
      u.guardAnchor = u.stance === 'guard' ? { x: u.x, z: u.z } : null;
      u.state = u.type === 'harvester' ? HARV_STATE.SEEK_CRYSTAL : 'IDLE';
    }
  }

  setRallyPoint(buildingId, wx, wz) {
    const b = this.buildings.find((item) => item.id === buildingId && item.hp > 0);
    if (!b) return false;
    b.rallyPoint = {
      x: clamp(wx, 1.5, WORLD_SIZE - 1.5),
      z: clamp(wz, 1.5, WORLD_SIZE - 1.5),
    };
    return true;
  }

  findEntityById(id) {
    if (id == null) return null;
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].id === id) return this.units[i];
    }
    for (let i = 0; i < this.buildings.length; i++) {
      if (this.buildings[i].id === id) return this.buildings[i];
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
      b.buildProgress = b.buildAnim ?? 1.0;
    }

    this.tick++;
    this.time += stepDt;

    // Tick commander power cooldowns and active recon zones
    for (let t = 0; t < 2; t++) {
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

    this._updateOrbitalSatellite(stepDt);
    this._updateSalvageAndAlloy(stepDt);
    this._updateProduction(stepDt);
    this._updateBuildings(stepDt);

    if (this.ai) {
      this.ai.update(stepDt);
    }

    this._updateUnits(stepDt);
    this._updateProjectiles(stepDt);
    updateCrystalSim(this, stepDt);
    this._cleanupDead();
    this._updateVisualQueues(stepDt);

    if (this.tick % 2 === 0 || this.tick === 1) {
      this._updateFog();
    }

    this._checkVictory();
  }

  _updateOrbitalSatellite(dt) {
    const sat = this.orbitalSat;
    if (!sat) return;
    const hasSatLink = this.teams[0]?.research?.has('upg_sat_optics');
    const lanes = [
      [16, WORLD_SIZE - 16, WORLD_SIZE - 16, 16],
      [WORLD_SIZE * 0.14, WORLD_SIZE * 0.62, WORLD_SIZE * 0.68, WORLD_SIZE * 0.10],
      [WORLD_SIZE * 0.34, WORLD_SIZE * 0.90, WORLD_SIZE * 0.88, WORLD_SIZE * 0.36],
    ];

    if (sat.active) {
      sat.progress += dt / Math.max(4, sat.passDuration);
      if (sat.progress >= 1.0) {
        sat.active = false;
        sat.progress = 0;
        sat.gapTimer = hasSatLink ? 8.0 : sat.gapDuration;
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

  _updateSalvageAndAlloy(dt) {
    // 1. Update neutral/contested Salvage Relay capture points
    for (let i = 0; i < this.salvageNodes.length; i++) {
      const node = this.salvageNodes[i];
      node.animPhase = (node.animPhase || 0) + dt * 1.4;
      let t0Count = 0;
      let t1Count = 0;
      for (let ui = 0; ui < this.units.length; ui++) {
        const u = this.units[ui];
        if (!u || u.hp <= 0) continue;
        if (Math.hypot(u.x - node.x, u.z - node.z) <= 7.5) {
          if (u.team === 0) t0Count++;
          else if (u.team === 1) t1Count++;
        }
      }

      if (t0Count > 0 && t1Count === 0 && node.owner !== 0) {
        if (node.captureTeam !== 0) {
          node.captureTeam = 0;
          node.captureProgress = 0;
        }
        node.captureProgress = Math.min(1, node.captureProgress + dt / 3.5);
        if (node.captureProgress >= 1) {
          node.owner = 0;
          node.captureProgress = 0;
          node.captureTeam = -1;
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
          this.pushAlert('capture', 'SALVAGE RELAY ONLINE (+8 ALLOY/s)', node.x, node.z, 0);
          this.pushAudioEvent('capture', { x: node.x, z: node.z, team: 0 });
        }
      } else if (t1Count > 0 && t0Count === 0 && node.owner !== 1) {
        if (node.captureTeam !== 1) {
          node.captureTeam = 1;
          node.captureProgress = 0;
        }
        node.captureProgress = Math.min(1, node.captureProgress + dt / 3.5);
        if (node.captureProgress >= 1) {
          node.owner = 1;
          node.captureProgress = 0;
          node.captureTeam = -1;
          this.popups.push({
            text: 'RELAY LOST',
            x: node.x,
            y: node.y + 3.4,
            z: node.z,
            team: 1,
            color: '#ff463d',
            life: 1.8,
            maxLife: 1.8,
          });
        }
      } else if (t0Count === 0 && t1Count === 0 && node.captureProgress > 0) {
        node.captureProgress = Math.max(0, node.captureProgress - dt * 0.25);
        if (node.captureProgress <= 0) node.captureTeam = -1;
      }
    }

    // 2. Accumulate per-second Alloy income from Yard orbital tether, Alloy Smelters & Salvage Relays
    for (let t = 0; t < 2; t++) {
      const ts = this.teams[t];
      let rate = 0;
      let hasYard = false;
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team !== t || b.poweredOff) continue;
        if (b.type === 'yard') hasYard = true;
        const bDef = BUILDINGS[b.type];
        if (bDef?.alloyRate) {
          rate += bDef.alloyRate * (ts.lowPower ? 0.5 : 1.0);
        }
      }
      if (hasYard) rate += BASE_ALLOY_TRICKLE;
      for (let i = 0; i < this.salvageNodes.length; i++) {
        if (this.salvageNodes[i].owner === t) {
          rate += SALVAGE_RELAY_RATE;
        }
      }
      ts.alloyIncome = rate;
      const gained = rate * dt;
      ts.alloy = (ts.alloy ?? 0) + gained;
      if (this.stats[t]) this.stats[t].alloyEarned = (this.stats[t].alloyEarned || 0) + gained;
    }
  }

  _updateProduction(dt) {
    for (let t = 0; t < 2; t++) {
      const ts = this.teams[t];
      const rate = dt * ts.powerFactor;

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
        const hasAnyBuilding = this.buildings.some((b) => b.team === t && b.hp > 0);
        if (hasAnyBuilding) {
          const item = ts.queues.research[0];
          item.progress += rate;
          if (item.progress >= item.buildTime) {
            ts.queues.research.shift();
            ts.research.add(item.id);
            this._applyResearchBonuses(t, item.id);
            this.pushAudioEvent('research_complete', { id: item.id, team: t });
            if (t === 0) {
              const yard = this.buildings.find((b) => b.team === 0 && b.hp > 0);
              const rDef = RESEARCH[item.id];
              this.pushAlert('research', `${rDef?.name || item.id} complete!`, yard?.x || 24, yard?.z || 134, 0);
            }
          }
        }
      }

      // Droid & Vehicle queues (vehicle queue routes gunships to helipad, others to factory)
      for (const cat of ['droid', 'vehicle']) {
        const q = ts.queues[cat];
        if (q.length === 0) continue;

        let activeIdx = -1;
        let activeTrainer = null;
        for (let qi = 0; qi < q.length; qi++) {
          const uDef = UNITS[q[qi].type];
          const trainerType = uDef?.trainer || (cat === 'droid' ? 'droidbay' : 'factory');
          const trainer = this.buildings.find(
            (b) => b.team === t && b.hp > 0 && !b.poweredOff && b.type === trainerType
          );
          if (trainer) {
            activeIdx = qi;
            activeTrainer = trainer;
            break;
          }
        }
        if (activeIdx < 0 || !activeTrainer) continue;

        const item = q[activeIdx];
        item.progress += rate;
        if (item.progress >= item.buildTime) {
          q.splice(activeIdx, 1);
          const uDef = UNITS[item.type];
          const exitTile = uDef?.flying ? null : this.findExitTileNearBuilding(activeTrainer);
          const exitWorld = exitTile
            ? this.map.tileToWorld(exitTile.tx, exitTile.tz)
            : { x: activeTrainer.x, z: activeTrainer.z + (uDef?.flying ? 0 : activeTrainer.h) };
          const unit = this.spawnUnit(t, item.type, exitWorld.x, exitWorld.z, activeTrainer.turretYaw);
          if (unit && unit.type !== 'harvester' && activeTrainer.rallyPoint) {
            this.issueMove([unit.id], activeTrainer.rallyPoint.x, activeTrainer.rallyPoint.z, { attackMove: true });
          }
        }
      }
    }
  }

  _updateBuildings(dt) {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.hp <= 0) continue;

      if (b.buildAnim < 1.0) {
        b.buildAnim = Math.min(1.0, b.buildAnim + dt / 1.0);
      }
      b.buildProgress = b.buildAnim ?? 1.0;

      b.animPhase += dt;
      b.recoil *= Math.exp(-dt * 12);
      b.unloading = false;

      // Building self-repair
      if (b.repairing && b.hp < b.maxHp) {
        const ts = this.teams[b.team];
        const heal = Math.min(b.maxHp - b.hp, 25 * dt);
        if (this.isFreeBuild(b.team)) {
          b.hp += heal;
        } else if (ts.credits > 0) {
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

      const ts = this.teams[b.team];

      // Repair Depot auto-heals friendly damaged units within 4.8 world units at 24 HP/s when powered
      if (b.type === 'repairbay') {
        b.sparkTimer = Math.max(0, (b.sparkTimer || 0) - dt);
        const online = !b.poweredOff && !ts.lowPower;
        if (online) {
          const def = BUILDINGS.repairbay;
          const healR = def.healRadius || 4.8;
          const healRate = def.healRate || 24;
          let healedAny = false;
          let sparkTarget = null;
          for (let ui = 0; ui < this.units.length; ui++) {
            const u = this.units[ui];
            if (!u || u.hp <= 0 || u.team !== b.team || u.hp >= u.maxHp) continue;
            if (Math.hypot(u.x - b.x, u.z - b.z) <= healR) {
              u.hp = Math.min(u.maxHp, u.hp + healRate * dt);
              healedAny = true;
              if (!sparkTarget) sparkTarget = u;
            }
          }
          if (healedAny && b.sparkTimer <= 0 && sparkTarget) {
            b.sparkTimer = 0.35;
            this.effects.push({
              type: 'repair_spark',
              x: sparkTarget.x,
              y: sparkTarget.y + 0.8,
              z: sparkTarget.z,
              bx: b.x,
              bz: b.z,
              life: 0.3,
              maxLife: 0.3,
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
        const effectiveCd = b.weapon.cooldown / (obeliskMult * aiRateMult);
        b.cooldown = Math.max(0, b.cooldown - dt * ts.powerFactor * empRate);
        if (b.requiresPower) {
          b.charge = clamp(1.0 - b.cooldown / effectiveCd, 0, 1);
        }

        if ((b.empTimer || 0) > 1.5) continue;

        const effRange = this._getEffectiveRange(b.team, b.weapon);
        const target = this._findBestTarget(b.x, b.z, b.team, effRange, b.weapon);

        // Active EMP Pylon also auto-pulses if hostile swarm/missile projectiles enter range
        let incomingSwarm = null;
        if (!target && b.weapon.interceptsSwarms && b.cooldown <= 0) {
          incomingSwarm = this.projectiles.find(
            (p) =>
              p &&
              p.team !== b.team &&
              p.interceptable &&
              Math.hypot(p.x - b.x, p.z - b.z) <= effRange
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

      // Harvester self-repair + Elite Veterancy regen
      if (u.selfRepair > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + u.selfRepair * dt);
      }
      const vetRegen = VETERANCY[u.vetRank || 0]?.regen || 0;
      if (vetRegen > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + vetRegen * dt);
      }

      if (u.type === 'harvester') {
        this._updateHarvester(u, dt);
      } else if (u.isEngineer) {
        this._updateEngineer(u, dt);
      } else {
        this._updateCombatUnit(u, dt);
      }

      if (u.hp > 0) {
        if (u.flying) flyingUnits.push(u);
        else groundUnits.push(u);
      }
    }

    // Apply gentle separation steering separately for ground and air units
    for (let i = 0; i < groundUnits.length; i++) {
      const u = groundUnits[i];
      if (u.state === HARV_STATE.UNLOADING || u.state === HARV_STATE.HARVESTING) continue;
      const { sx, sz } = computeSeparation(u, groundUnits, 2.4);
      if (sx !== 0 || sz !== 0) {
        const nextX = clamp(u.x + sx * dt, 1.0, WORLD_SIZE - 1.0);
        const nextZ = clamp(u.z + sz * dt, 1.0, WORLD_SIZE - 1.0);
        if (this.pathfinder.isWorldWalkable(nextX, nextZ)) {
          u.x = nextX;
          u.z = nextZ;
          u.y = this.map.getHeightAtWorld(u.x, u.z);
        }
      }
    }

    for (let i = 0; i < flyingUnits.length; i++) {
      const u = flyingUnits[i];
      const { sx, sz } = computeSeparation(u, flyingUnits, 2.4);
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

      if (target.team === u.team) {
        // Friendly building: repair continuously at 45 HP/s
        if (target.hp < target.maxHp) {
          target.hp = Math.min(target.maxHp, target.hp + 45 * dt);
          u.sparkTimer = Math.max(0, (u.sparkTimer || 0) - dt);
          if (u.sparkTimer <= 0) {
            u.sparkTimer = 0.35;
            this.effects.push({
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
        // Enemy building: CAPTURE!
        target.team = u.team;
        target.repairing = false;
        target.poweredOff = false;
        target.cooldown = 0;
        u.engineerTargetId = null;

        this.pathfinder.updateBuildingObstacles(this.buildings);
        this.recalculateEconomy();

        // Consume Sapper Droid without combat-death penalty
        u.hp = 0;
        u._deadHandled = true;

        this.effects.push({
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
        const w = this.map.tileToWorld(target.tx, target.tz);
        const path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z);
        if (path.length > 0) {
          u.path = path;
          u.state = HARV_STATE.MOVE_TO_CRYSTAL;
          u.stuckTimer = 0;
        } else {
          u.badCrystalCooldown.set(target.tz * MAP_SIZE + target.tx, this.time + 5.0);
        }
      }
      return;
    }

    if (u.state === HARV_STATE.MOVE_TO_CRYSTAL) {
      if (!u.targetCrystal) {
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      const { tx, tz } = u.targetCrystal;
      if (this.crystalSim.amount[tz * MAP_SIZE + tx] <= 0) {
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      const w = this.map.tileToWorld(tx, tz);
      const dist = Math.hypot(w.x - u.x, w.z - u.z);
      if (dist <= 1.75) {
        u.path = [];
        u.state = HARV_STATE.HARVESTING;
        u.stuckTimer = 0;
        return;
      }
      const arrived = this._followPath(u, dt);
      if (arrived || u.stuckTimer > 3.5) {
        if (Math.hypot(w.x - u.x, w.z - u.z) <= 2.4) {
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
      if (!tc || this.crystalSim.amount[tc.tz * MAP_SIZE + tc.tx] <= 0) {
        const adj = this._findAdjacentCrystal(u);
        if (adj) {
          u.targetCrystal = adj;
          const w = this.map.tileToWorld(adj.tx, adj.tz);
          if (Math.hypot(w.x - u.x, w.z - u.z) > 2.4) {
            u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z);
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

      const w = this.map.tileToWorld(tc.tx, tc.tz);
      const faceYaw = Math.atan2(w.x - u.x, w.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;

      u.scoopPhase += dt * 4.5 * Math.PI * 2;
      const faction = this.getFaction(u.team);
      u.harvestAccum += u.harvestRate * faction.harvestRateMult * dt;

      if (u.harvestAccum >= 1.0) {
        const want = Math.min(Math.floor(u.harvestAccum), u.cargoCapacity - u.cargo);
        u.harvestAccum -= want;
        if (want > 0) {
          const res = this.crystalSim.harvestTile(tc.tx, tc.tz, want);
          if (res.harvested > 0) {
            u.cargo += res.harvested;
            u.cargoValue += res.value;
            if (res.variant === CRYSTAL_VOLTAIC) u.cargoVoltaic += res.harvested;
            else u.cargoViridian += res.harvested;
            u.cargoVariant = u.cargoVoltaic >= u.cargoViridian ? CRYSTAL_VOLTAIC : CRYSTAL_VIRIDIAN;
            this.stats[u.team].harvested += res.harvested;
          }
        }
      }

      u.sparkTimer += dt;
      if (u.sparkTimer >= 0.35) {
        u.sparkTimer = 0;
        this.effects.push({
          type: 'harvest_spark',
          x: w.x,
          y: this.map.getHeightAtWorld(w.x, w.z) + 0.5,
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
      const ref = (u.targetRefineryId != null
        ? this.buildings.find((b) => b.id === u.targetRefineryId && b.team === u.team && b.hp > 0 && b.type === 'refinery')
        : null) || this._findNearestRefinery(u);
      if (!ref) return;
      u.targetRefineryId = ref.id;

      const dockX = clamp(ref.x + 1.38, 1.5, WORLD_SIZE - 1.5);
      const dockZ = clamp(ref.z + (ref.h * TILE_SIZE) * 0.5 + 1.0, 1.5, WORLD_SIZE - 1.5);
      const dist = Math.hypot(dockX - u.x, dockZ - u.z);
      if (dist <= 1.25) {
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
        return;
      }

      if (u.path.length === 0) {
        u.path = this.pathfinder.findPathWorld(u.x, u.z, dockX, dockZ);
      }
      const arrived = this._followPath(u, dt);
      const postDist = Math.hypot(dockX - u.x, dockZ - u.z);
      if (postDist <= 1.25 || (arrived && postDist <= 2.2)) {
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
      } else if (arrived && this.pathfinder.isWorldWalkable(dockX, dockZ)) {
        u.path = [{ x: dockX, z: dockZ }];
      } else if (u.stuckTimer > 3.5) {
        u.path = this.pathfinder.findPathWorld(u.x, u.z, dockX, dockZ);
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
        const payout = u.cargoValue;
        u.cargo = 0;
        u.cargoValue = 0;
        u.cargoViridian = 0;
        u.cargoVoltaic = 0;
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
        if (!this.map.inBounds(tx, tz)) continue;
        if (this.crystalSim.amount[tz * MAP_SIZE + tx] > 0) {
          const d = Math.hypot(dx, dz);
          if (d < bestDist) {
            bestDist = d;
            best = { tx, tz };
          }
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
      if (b.team !== u.team || b.hp <= 0 || b.type !== 'refinery') continue;
      const d = Math.hypot(b.x - u.x, b.z - u.z);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  _updateCombatUnit(u, dt) {
    const weapon = u.weapon;
    const stance = u.stance || 'aggressive';

    // 1. Validate explicit attack target
    let target = u.attackTargetId ? this.findEntityById(u.attackTargetId) : null;
    if (target && (target.hp <= 0 || (target.kind === 'unit' && target.flying && !weapon?.canHitAir))) {
      u.attackTargetId = null;
      target = null;
    }

    // 2. Auto-acquire enemy when IDLE or ATTACK_MOVE based on stance
    const effWeaponRange = weapon ? this._getEffectiveRange(u.team, weapon) : 0;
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
      const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : (target.radius || 0.5);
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
      const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : (target.radius || 0.5);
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
    const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : (target.radius || 0.5);
    const effRange = this._getEffectiveRange(u.team, u.weapon);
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
    const stepDist = Math.min(dist, u.speed * empSpeedMult * dt);
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const nx = clamp(u.x + dirX * stepDist, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + dirZ * stepDist, 1.0, WORLD_SIZE - 1.0);

    if (u.flying) {
      // Flying Gunships soar smoothly over rivers, cliffs, and structures
      u.vx = (nx - u.x) / dt;
      u.vz = (nz - u.z) / dt;
      u.x = nx;
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
    } else if (this.pathfinder.isWorldWalkable(nx, nz)) {
      u.vx = (nx - u.x) / dt;
      u.vz = (nz - u.z) / dt;
      u.x = nx;
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z);
    } else if (this.pathfinder.isWorldWalkable(nx, u.z)) {
      u.x = nx;
      u.y = this.map.getHeightAtWorld(u.x, u.z);
    } else if (this.pathfinder.isWorldWalkable(u.x, nz)) {
      u.z = nz;
      u.y = this.map.getHeightAtWorld(u.x, u.z);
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

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.team === team) continue;
      if (u.flying && !canHitAir) continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d <= maxRange + (u.radius || 0.5)) {
        const airBonus = u.flying && weapon?.bonusVsAir ? -2.0 : 0;
        const score = d + (u.type === 'harvester' ? 2.0 : 0) + airBonus;
        if (score < bestScore) {
          bestScore = score;
          best = u;
        }
      }
    }

    if (best) return best;

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.team === team) continue;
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

    return best;
  }

  _getEffectiveRange(team, weapon) {
    if (!weapon) return 0;
    const ts = this.teams[team];
    return weapon.range * (ts?.research?.has('upg_sat_optics') ? 1.2 : 1.0);
  }

  _interceptProjectilesInRadius(wx, wz, radius, friendlyTeam) {
    let killed = 0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p || p.team === friendlyTeam || !p.interceptable) continue;
      if (Math.hypot(p.x - wx, p.z - wz) <= radius) {
        this.effects.push({
          type: 'emp_zap',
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
    return killed;
  }

  _fireWeapon(attacker, weapon, target) {
    const ts = this.teams[attacker.team];
    const obeliskRateMult =
      attacker.kind === 'building' && attacker.type === 'obelisk' && ts?.research?.has('upg_power_grid')
        ? 1.2
        : 1.0;
    const aiRateMult = ts?.research?.has('upg_ai_telemetry') ? 1.2 : 1.0;
    attacker.cooldown = weapon.cooldown / (obeliskRateMult * aiRateMult);
    attacker.recoil = -0.35;

    const faction = this.getFaction(attacker.team);
    const ammoMult = ts?.research?.has('upg_voltaic_ammo') ? 1.25 : 1.0;
    const vetDmgMult = attacker.kind === 'unit' ? (VETERANCY[attacker.vetRank || 0]?.dmgMult || 1.0) : 1.0;
    const dmg = weapon.damage * faction.damageMult * ammoMult * vetDmgMult;

    const muzzleDist = attacker.kind === 'building' ? 0.9 : (attacker.radius || 0.5) + 0.5;
    const muzzleY = attacker.y + (attacker.kind === 'building' ? 2.6 : attacker.flying ? 0.2 : 1.1);
    const mx = attacker.x + Math.sin(attacker.turretYaw) * muzzleDist;
    const mz = attacker.z + Math.cos(attacker.turretYaw) * muzzleDist;

    this.effects.push({
      type: 'muzzle',
      x: mx,
      y: muzzleY,
      z: mz,
      yaw: attacker.turretYaw,
      projectile: weapon.projectile,
      life: 0.12,
      maxLife: 0.12,
    });

    // Aegis EMP Pylon microwave dome: intercepts hostile swarms/missiles & EMP-stuns machines in radius
    if (weapon.projectile === 'emp_pulse') {
      const pulseR = this._getEffectiveRange(attacker.team, weapon);
      const gy = this.map.getHeightAtWorld(attacker.x, attacker.z);
      const killed = this._interceptProjectilesInRadius(attacker.x, attacker.z, pulseR, attacker.team);

      for (let i = this.units.length - 1; i >= 0; i--) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || u.team === attacker.team) continue;
        const d = Math.hypot(u.x - attacker.x, u.z - attacker.z);
        if (d <= pulseR + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, weapon.empDuration || 3.5);
          this._applyWeaponDamage(u, dmg, weapon, attacker);
        }
      }

      this.effects.push({
        type: 'emp_dome',
        x: attacker.x,
        y: gy + 0.35,
        z: attacker.z,
        radius: pulseR,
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
      this.beams.push({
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
      });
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
              detonateCrystal(cx, cz, 1.15, this);
            }
          }
        }
      }
      this.pushAudioEvent('rail', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    if (weapon.projectile === 'prism') {
      const ty = target.y + 1.0;
      this.beams.push({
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
      });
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
      if (weapon.splash > 0) {
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.5, attacker, target.id, weapon);
      }
      this.pushAudioEvent('prism', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
      return;
    }

    // Autonomous Loitering Drone Swarm Salvo (massive swarming cloud)
    if (weapon.projectile === 'swarm') {
      const hasSwarmUpgrade = Boolean(ts?.research?.has('upg_swarm_ai'));
      const count = (weapon.salvoCount || 8) + (hasSwarmUpgrade ? 4 : 0);
      const swarmSpeed = (weapon.speed || 20) * (hasSwarmUpgrade ? 1.3 : 1.0);
      const swarmSplash = (weapon.splash || 1.25) * (hasSwarmUpgrade ? 1.3 : 1.0);
      this.pushAudioEvent('swarm', { x: mx, z: mz, team: attacker.team });

      for (let s = 0; s < count; s++) {
        const ringAng = (s / count) * Math.PI * 2;
        const jx = Math.cos(ringAng) * (0.45 + (s % 3) * 0.25);
        const jz = Math.sin(ringAng) * (0.45 + (s % 2) * 0.25);
        const startX = clamp(mx + jx, 0.5, WORLD_SIZE - 0.5);
        const startZ = clamp(mz + jz, 0.5, WORLD_SIZE - 0.5);
        const startY = muzzleY + 0.45 + (s % 4) * 0.22;
        const dx = target.x - startX;
        const dz = target.z - startZ;
        const dist = Math.hypot(dx, dz) || 1;
        const travelTime = Math.max(0.22, dist / swarmSpeed) + (s % 5) * 0.055;

        this.projectiles.push({
          type: 'swarm',
          team: attacker.team,
          attackerId: attacker.id,
          fromPurge: false,
          interceptable: true,
          targetId: target.id,
          x: startX,
          y: startY,
          z: startZ,
          prevX: startX,
          prevY: startY,
          prevZ: startZ,
          startX,
          startY,
          startZ,
          tx: target.x,
          ty: target.y + (target.flying ? 0.1 : 0.6),
          tz: target.z,
          speed: swarmSpeed,
          progress: 0,
          duration: travelTime,
          weavePhase: s * 1.37 + this.rng.range(0, 1.5),
          weaveAmp: 1.7 + (s % 3) * 0.65,
          liftHeight: 2.5 + (s % 4) * 0.55,
          damage: dmg,
          splash: swarmSplash,
          canHitAir: !!weapon.canHitAir,
          bonusVsAir: weapon.bonusVsAir || 1.0,
          bonusVsVehicle: weapon.bonusVsVehicle || 1.0,
          bonusVsDroid: weapon.bonusVsDroid || 1.0,
          bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
        });
      }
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
      splash: weapon.splash || 0,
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

  _detonateProjectile(p) {
    const attacker = this.findEntityById(p.attackerId);
    const target = this.findEntityById(p.targetId);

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
        if (!u || u.hp <= 0 || u.team === p.team) continue;
        if (Math.hypot(u.x - p.tx, u.z - p.tz) <= empR + (u.radius || 0.5)) {
          u.empTimer = Math.max(u.empTimer || 0, empDur);
        }
      }
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.team === p.team) continue;
        if (Math.hypot(b.x - p.tx, b.z - p.tz) <= empR + Math.max(b.w, b.h) * 0.6) {
          b.empTimer = Math.max(b.empTimer || 0, empDur * 0.7);
        }
      }
      this.effects.push({
        type: 'emp_dome',
        x: p.tx,
        y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.35,
        z: p.tz,
        radius: empR,
        life: 0.48,
        maxLife: 0.48,
      });
      this.pushAudioEvent('emp_pulse', { x: p.tx, z: p.tz, team: p.team, big: false });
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
              detonateCrystal(cx, cz, p.type === 'mortar' ? 1.25 : 1.0, this);
            }
          }
        }
      }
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
    this.effects.push({
      type: isExplosion
        ? 'explosion'
        : p.type === 'emp'
        ? 'emp_zap'
        : p.type === 'chem'
        ? 'chem_splash'
        : p.type === 'flame'
        ? 'flame_burst'
        : 'impact',
      x: p.tx,
      y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
      z: p.tz,
      radius: fxRadius,
      life: isExplosion ? 0.5 : 0.25,
      maxLife: isExplosion ? 0.5 : 0.25,
    });
    if (isExplosion) {
      this.pushAudioEvent('explosion', { x: p.tx, z: p.tz, radius: fxRadius, big: p.type === 'mortar' });
    }
  }

  _applyWeaponDamage(target, baseDmg, weaponInfo, attacker) {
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
    const dmg = baseDmg * mult;
    if (target.kind === 'unit') {
      this.damageUnit(target, dmg, attacker);
    } else {
      this.damageBuilding(target, dmg, attacker);
    }
  }

  _applySplash(wx, wz, radius, splashDmg, attacker, excludeId = null, weaponInfo = null) {
    const attackerTeam = attacker ? attacker.team : -1;
    const canHitAir = Boolean(weaponInfo?.canHitAir);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.id === excludeId || u.team === attackerTeam) continue;
      if (u.flying && !canHitAir) continue;
      const d = Math.hypot(u.x - wx, u.z - wz);
      if (d <= radius + u.radius) {
        const falloff = 1.0 - 0.5 * clamp(d / (radius + u.radius), 0, 1);
        this._applyWeaponDamage(u, splashDmg * falloff, weaponInfo, attacker);
      }
    }
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0 || b.id === excludeId || b.team === attackerTeam) continue;
      const d = Math.hypot(b.x - wx, b.z - wz);
      if (d <= radius + Math.max(b.w, b.h)) {
        const falloff = 1.0 - 0.5 * clamp(d / (radius + Math.max(b.w, b.h)), 0, 1);
        this._applyWeaponDamage(b, splashDmg * falloff, weaponInfo, attacker);
      }
    }
  }

  damageUnit(unit, amount, attacker = null, meta = {}) {
    if (!unit || unit.hp <= 0 || amount <= 0) return;
    unit.hp -= amount;
    if (!meta.isRadiation) {
      unit.hitFlash = 1.0;
    }
    if (unit.team === 0 && !meta.isRadiation) {
      this.pushAlert('attack', 'UNDER ATTACK!', unit.x, unit.z, 0);
    }
    if (unit.hp <= 0) {
      unit.hp = 0;
      this.killUnit(unit, attacker);
    }
  }

  damageBuilding(building, amount, attacker = null) {
    if (!building || building.hp <= 0 || amount <= 0) return;
    building.hp -= amount;
    building.hitFlash = 1.0;
    if (building.team === 0) {
      this.pushAlert('attack', 'BASE UNDER ATTACK!', building.x, building.z, 0);
    }
    if (building.hp <= 0) {
      building.hp = 0;
      this.killBuilding(building, attacker);
    }
  }

  killUnit(unit, attacker = null) {
    if (unit._deadHandled) return;
    unit._deadHandled = true;
    this.stats[unit.team].unitsLost++;
    if (attacker && attacker.team !== undefined && attacker.team !== unit.team) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker);
      }
    }

    this.effects.push({
      type: unit.category === 'vehicle' ? 'explosion' : 'impact',
      x: unit.x,
      y: unit.y + 0.6,
      z: unit.z,
      radius: unit.category === 'vehicle' ? 2.4 : 1.0,
      life: unit.category === 'vehicle' ? 0.65 : 0.35,
      maxLife: unit.category === 'vehicle' ? 0.65 : 0.35,
    });

    if (unit.category === 'vehicle') {
      if (attacker && attacker.team !== undefined && attacker.team !== unit.team && this.teams[attacker.team]) {
        const wreckAlloy = unit.type === 'siege' || unit.type === 'railgun' ? 35 : 18;
        this.teams[attacker.team].alloy = (this.teams[attacker.team].alloy ?? 0) + wreckAlloy;
        this.popups.push({
          text: `+${wreckAlloy} ALLOY`,
          x: unit.x,
          y: unit.y + 2.0,
          z: unit.z,
          team: attacker.team,
          color: '#f5c438',
          life: 1.1,
          maxLife: 1.1,
        });
      }
      this.pushAudioEvent('explosion', { x: unit.x, z: unit.z, radius: 2.4, big: false });
      this.lights.push({
        x: unit.x,
        y: unit.y + 1.5,
        z: unit.z,
        r: 1.0,
        g: 0.55,
        b: 0.2,
        intensity: 2.5,
        radius: 8.0,
        life: 0.12,
        maxLife: 0.12,
      });
    }

    if (unit.type === 'harvester' && unit.cargo > 0) {
      this._scatterCrystalBurst(unit.x, unit.z, unit.cargoVariant || CRYSTAL_VIRIDIAN, 4, 38);
    }
  }

  killBuilding(building, attacker = null) {
    if (building._deadHandled) return;
    building._deadHandled = true;
    if (attacker && attacker.team !== undefined && attacker.team !== building.team) {
      this.stats[attacker.team].kills++;
      attacker.kills = (attacker.kills || 0) + 1;
      if (attacker.kind === 'unit') {
        this._checkVeterancy(attacker);
      }
    }

    const expRadius = Math.max(building.w, building.h) * 1.6;
    this.effects.push({
      type: 'explosion',
      x: building.x,
      y: building.y + 1.4,
      z: building.z,
      radius: expRadius,
      life: 0.9,
      maxLife: 0.9,
    });
    this.pushAudioEvent('explosion', { x: building.x, z: building.z, radius: expRadius, big: true });
    this.lights.push({
      x: building.x,
      y: building.y + 2.2,
      z: building.z,
      r: 1.0,
      g: 0.5,
      b: 0.15,
      intensity: 3.5,
      radius: 12.0,
      life: 0.18,
      maxLife: 0.18,
    });

    const def = BUILDINGS[building.type];
    if (attacker && attacker.team !== undefined && attacker.team !== building.team && this.teams[attacker.team]) {
      const salvageAlloy = def?.tier >= 3 ? 45 : 25;
      this.teams[attacker.team].alloy = (this.teams[attacker.team].alloy ?? 0) + salvageAlloy;
      this.popups.push({
        text: `+${salvageAlloy} ALLOY`,
        x: building.x,
        y: building.y + 3.0,
        z: building.z,
        team: attacker.team,
        color: '#f5c438',
        life: 1.3,
        maxLife: 1.3,
      });
    }
    if (def?.volatileOnDeath) {
      this._scatterCrystalBurst(building.x, building.z, CRYSTAL_VOLTAIC, 5, 45);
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

    let placed = 0;
    for (let dz = -2; dz <= 2 && placed < count; dz++) {
      for (let dx = -2; dx <= 2 && placed < count; dx++) {
        const tx = center.tx + dx;
        const tz = center.tz + dz;
        if (!this.crystalSim.canTileGrowCrystal(tx, tz, this.pathfinder.buildingGrid)) continue;
        const idx = tz * MAP_SIZE + tx;
        this.crystalSim.roots[idx] = Math.max(this.crystalSim.roots[idx], 0.65);
        if (this.crystalSim.amount[idx] === 0) {
          this.crystalSim.amount[idx] = 14;
          this.crystalSim.variant[idx] = variant;
          this.crystalSim.rootVariant[idx] = variant;
          this.crystalSim.growthScale[idx] = 0.15;
          placed++;
        }
      }
    }

    this.effects.push({
      type: 'voltaic_burst',
      x: wx,
      y: this.map.getHeightAtWorld(wx, wz) + 0.5,
      z: wz,
      radius,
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
      this.pathfinder.updateBuildingObstacles(this.buildings);
      this.recalculateEconomy();
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      if (this.units[i].hp <= 0) {
        if (!this.units[i]._deadHandled) this.killUnit(this.units[i]);
        this.units.splice(i, 1);
      }
    }
  }

  _updateVisualQueues(dt) {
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

  _checkVictory() {
    if (this.gameOver) return;
    let t0Buildings = 0;
    let t1Buildings = 0;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.hp <= 0) continue;
      if (b.team === 0) t0Buildings++;
      else if (b.team === 1) t1Buildings++;
    }

    if (t1Buildings === 0 && t0Buildings > 0) {
      this.gameOver = true;
      this.winner = 0;
    } else if (t0Buildings === 0 && t1Buildings > 0) {
      this.gameOver = true;
      this.winner = 1;
    } else if (t0Buildings === 0 && t1Buildings === 0) {
      this.gameOver = true;
      this.winner = -1;
    }
  }
}
