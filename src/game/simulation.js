/**
 * Authoritative 20 Hz Deterministic RTS Simulation Engine for POSTFLESH.
 * Pure ES module with zero DOM/WebGL dependencies.
 */

import {
  TILE_SIZE,
  MAP_SIZE,
  WORLD_SIZE,
  clamp,
  angleDiff,
  lerpAngle,
  SeededRNG,
} from '../engine/math.js';
import {
  SIM_DT,
  STARTING_CREDITS,
  BASE_STORAGE,
  BUILD_RADIUS_TILES,
  FACTIONS,
  BUILDINGS,
  UNITS,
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

function createTeamState(id, factionId) {
  const faction = FACTIONS[factionId] ? factionId : id === 0 ? 'ironbloom' : 'glassbone';
  return {
    id,
    faction,
    credits: STARTING_CREDITS,
    storageCap: BASE_STORAGE,
    powerProduced: 0,
    powerConsumed: 0,
    lowPower: false,
    powerFactor: 1.0,
    readyBuilding: null,
    queues: {
      building: [],
      droid: [],
      vehicle: [],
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
    } = options;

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
    this.audioEvents = [];
    this.nextAudioSeq = 1;

    this.stats = [
      { harvested: 0, earned: 0, unitsBuilt: 0, unitsLost: 0, buildingsBuilt: 0, kills: 0 },
      { harvested: 0, earned: 0, unitsBuilt: 0, unitsLost: 0, buildingsBuilt: 0, kills: 0 },
    ];

    this.winner = null;
    this.gameOver = false;

    this._initStartingForces();
    this.recalculateEconomy();
    this.fog.update(this, 0);

    this.ai = enableAI ? new AICommander(this, 1, difficulty) : null;
  }

  _initStartingForces() {
    for (let team = 0; team < 2; team++) {
      const spawn = this.map.spawns[team];
      // Construction Yard (3x3) centered at spawn
      const yardTx = spawn.tx - 1;
      const yardTz = spawn.tz - 1;
      this.placeBuilding(team, 'yard', yardTx, yardTz, { free: true, instant: true });

      // Starting Refinery (3x2) adjacent on concrete plateau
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
      let produced = 0;
      let consumed = 0;
      let storage = BASE_STORAGE;

      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (b.team !== t || b.hp <= 0) continue;
        const def = BUILDINGS[b.type];
        if (!def) continue;
        if (def.power > 0) produced += def.power;
        else if (def.power < 0) consumed += -def.power;
        if (def.storage) storage += def.storage;
      }

      ts.powerProduced = produced;
      ts.powerConsumed = consumed;
      ts.lowPower = consumed > produced;
      ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
      ts.storageCap = storage;
      if (ts.credits > ts.storageCap) {
        // Keep starting/existing above cap? Better not burn player starting money if they lose a silo,
        // only cap new deposits! That's classic RTS friendly UX.
      }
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
    // Avoid spamming identical alert within 4 seconds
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

    // Check terrain buildGrid, existing buildings, and dense crystals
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

    // Must not overlap enemy units
    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0 || u.team === team) continue;
      if (u.x >= minX - u.radius && u.x <= maxX + u.radius && u.z >= minZ - u.radius && u.z <= maxZ + u.radius) {
        return false;
      }
    }

    // Build radius check (14 tiles from any friendly building) unless placing first yard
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

  placeBuilding(team, type, tx, tz, options = {}) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const ts = this.teams[team];
    const free = !!options.free;
    const instant = !!options.instant;

    // For initial placement (`free`), skip buildRadius if first building, otherwise validate tiles
    if (this.buildings.some((b) => b.team === team && b.hp > 0)) {
      if (!this.canPlaceBuilding(team, type, tx, tz)) return null;
    } else {
      if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)) return null;
    }

    const fromReady = ts.readyBuilding === type;
    if (!free && !fromReady) {
      if (!this.hasPrereqs(team, def.prereq)) return null;
      if (ts.credits < def.cost) return null;
      ts.credits -= def.cost;
    }
    if (fromReady) {
      ts.readyBuilding = null;
    }

    const faction = this.getFaction(team);
    const maxHp = Math.round(def.hp * faction.hpMult);
    const wx = (tx + def.w * 0.5) * TILE_SIZE;
    const wz = (tz + def.h * 0.5) * TILE_SIZE;
    const wy = this.map.getHeightAtWorld(wx, wz);

    // Push any friendly units out of the footprint gently
    const padMinX = tx * TILE_SIZE - 0.5;
    const padMaxX = (tx + def.w) * TILE_SIZE + 0.5;
    const padMinZ = tz * TILE_SIZE - 0.5;
    const padMaxZ = (tz + def.h) * TILE_SIZE + 0.5;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.hp <= 0) continue;
      if (u.x >= padMinX && u.x <= padMaxX && u.z >= padMinZ && u.z <= padMaxZ) {
        u.z = clamp(padMaxZ + 0.8, 1, WORLD_SIZE - 1);
      }
    }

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
      sight: def.sight,
      weapon: def.weapon ? { ...def.weapon } : null,
      requiresPower: !!def.requiresPower,
      turretYaw: team === 0 ? Math.atan2(1, -1) : Math.atan2(-1, 1),
      cooldown: 0,
      recoil: 0,
      charge: 0,
      hitFlash: 0,
      kills: 0,
      buildAnim: instant ? 1.0 : 0.05,
      buildProgress: instant ? 1.0 : 0.05,
      repairing: false,
      unloading: false,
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

    // Refinery includes 1 free Bulk Harvester!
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
    // Prefer South/front side first so Refinery dock & Foundry doors align nicely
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

    if (category === 'building') {
      const def = BUILDINGS[type];
      if (!def || !def.buildable) return false;
      if (ts.readyBuilding || ts.queues.building.length > 0) return false;
      if (!this.hasPrereqs(team, def.prereq)) return false;
      if (ts.credits < def.cost) return false;
      return true;
    }

    const def = UNITS[type];
    if (!def || def.category !== category) return false;
    if (ts.queues[category].length >= 5) return false;
    if (!this.hasPrereqs(team, def.prereq)) return false;
    if (ts.credits < def.cost) return false;
    return true;
  }

  queueProduction(team, category, type) {
    if (!this.canQueueProduction(team, category, type)) return false;
    const ts = this.teams[team];
    const def = category === 'building' ? BUILDINGS[type] : UNITS[type];
    ts.credits -= def.cost;
    ts.queues[category].push({
      type,
      cost: def.cost,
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
      if (def) ts.credits += def.cost;
      ts.readyBuilding = null;
      return true;
    }
    const q = ts.queues[category];
    if (!q || index < 0 || index >= q.length) return false;
    const [removed] = q.splice(index, 1);
    if (removed) ts.credits += removed.cost;
    return true;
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

    let sx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    let sz = clamp(wz, 1.0, WORLD_SIZE - 1.0);
    if (!this.pathfinder.isWorldWalkable(sx, sz)) {
      const t = this.map.worldToTile(sx, sz);
      const safe = this.pathfinder.findNearestWalkable(t.tx, t.tz, 8);
      if (safe) {
        const w = this.map.tileToWorld(safe.tx, safe.tz);
        sx = w.x;
        sz = w.z;
      }
    }

    const sy = this.map.getHeightAtWorld(sx, sz);
    const maxHp = Math.round(def.hp * faction.hpMult);

    const unit = {
      id: this.nextEntityId++,
      kind: 'unit',
      type,
      category: def.category,
      team,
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
      kills: 0,
      hp: maxHp,
      maxHp,
      speed: def.speed * faction.speedMult,
      turnRate: def.turnRate,
      radius: def.radius,
      sight: def.sight,
      radResist: def.radResist,
      weapon: def.weapon ? { ...def.weapon } : null,
      cooldown: 0,
      recoil: 0,
      walkPhase: this.rng.range(0, Math.PI * 2),
      takingRad: false,

      // Orders & Pathing
      state: type === 'harvester' ? HARV_STATE.SEEK_CRYSTAL : 'IDLE',
      path: [],
      attackMove: false,
      attackTargetId: null,
      moveGoal: null,
      stuckTimer: 0,
      lastDistToWaypoint: Infinity,

      // Harvester fields
      cargoCapacity: def.cargoCapacity || 0,
      harvestRate: def.harvestRate || 0,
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

  issueMove(unitIds, wx, wz, options = {}) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const attackMove = !!options.attackMove;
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

      const path = this.pathfinder.findPathWorld(u.x, u.z, tx, tz);
      u.path = path.length > 0 ? path : [{ x: tx, z: tz }];
      u.moveGoal = { x: tx, z: tz };
      u.attackMove = attackMove;
      u.attackTargetId = null;
      u.state = attackMove ? 'ATTACK_MOVE' : 'MOVING';
      u.stuckTimer = 0;
    }
  }

  issueAttack(unitIds, targetId) {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const target = this.findEntityById(targetId);
    if (!target || target.hp <= 0) return;

    for (let i = 0; i < ids.length; i++) {
      const u = this.units.find((item) => item.id === ids[i] && item.hp > 0);
      if (!u || !u.weapon) continue;
      u.attackTargetId = target.id;
      u.attackMove = false;
      u.state = 'ATTACKING';
      u.path = this.pathfinder.findPathWorld(u.x, u.z, target.x, target.z);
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
      u.attackTargetId = null;
      u.attackMove = false;
      u.moveGoal = null;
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

    // Snapshot previous transforms for 60 FPS render interpolation & decay hit flashes
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      u.prevYaw = u.yaw;
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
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
      b.buildProgress = b.buildAnim ?? 1.0;
    }

    this.tick++;
    this.time += stepDt;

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
      this.fog.update(this, 0);
    }

    this._checkVictory();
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

      // Droid & Vehicle queues
      for (const cat of ['droid', 'vehicle']) {
        const q = ts.queues[cat];
        if (q.length === 0) continue;
        const trainerType = cat === 'droid' ? 'droidbay' : 'factory';
        const trainer = this.buildings.find((b) => b.team === t && b.hp > 0 && b.type === trainerType);
        if (!trainer) continue;

        const item = q[0];
        item.progress += rate;
        if (item.progress >= item.buildTime) {
          q.shift();
          const exitTile = this.findExitTileNearBuilding(trainer);
          const exitWorld = exitTile
            ? this.map.tileToWorld(exitTile.tx, exitTile.tz)
            : { x: trainer.x, z: trainer.z + trainer.h };
          const unit = this.spawnUnit(t, item.type, exitWorld.x, exitWorld.z, trainer.turretYaw);
          if (unit && unit.type !== 'harvester' && trainer.rallyPoint) {
            this.issueMove([unit.id], trainer.rallyPoint.x, trainer.rallyPoint.z, { attackMove: true });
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

      // Building repair
      if (b.repairing && b.hp < b.maxHp) {
        const ts = this.teams[b.team];
        if (ts.credits > 0) {
          const heal = Math.min(b.maxHp - b.hp, 25 * dt);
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

      // Defensive structures (Turret & Prism Obelisk)
      if (b.weapon) {
        const ts = this.teams[b.team];
        if (b.requiresPower && ts.lowPower) {
          b.charge = Math.max(0, b.charge - dt * 1.5);
          continue;
        }

        b.cooldown = Math.max(0, b.cooldown - dt * ts.powerFactor);
        if (b.requiresPower) {
          b.charge = clamp(1.0 - b.cooldown / b.weapon.cooldown, 0, 1);
        }

        const target = this._findBestTarget(b.x, b.z, b.team, b.weapon.range);
        if (target) {
          const targetYaw = Math.atan2(target.x - b.x, target.z - b.z);
          b.turretYaw = lerpAngle(b.turretYaw, targetYaw, clamp(6.0 * dt, 0, 1));
          if (b.cooldown <= 0 && Math.abs(angleDiff(b.turretYaw, targetYaw)) < 0.45) {
            this._fireWeapon(b, b.weapon, target);
          }
        }
      }
    }
  }

  _updateUnits(dt) {
    // 1. Update each unit's state machine, movement, harvesting, and combat
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;

      u.cooldown = Math.max(0, u.cooldown - dt);
      u.recoil *= Math.exp(-dt * 12);

      // Harvester self-repair
      if (u.selfRepair > 0 && u.hp < u.maxHp) {
        u.hp = Math.min(u.maxHp, u.hp + u.selfRepair * dt);
      }

      if (u.type === 'harvester') {
        this._updateHarvester(u, dt);
      } else {
        this._updateCombatUnit(u, dt);
      }
    }

    // 2. Apply gentle separation steering so units never stack onto a single pixel
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
      if (u.state === HARV_STATE.UNLOADING || u.state === HARV_STATE.HARVESTING) continue;

      const { sx, sz } = computeSeparation(u, this.units, 2.4);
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
  }

  _updateHarvester(u, dt) {
    // Tick down crystal blacklist cooldowns
    if (u.badCrystalCooldown.size > 0) {
      for (const [k, exp] of u.badCrystalCooldown.entries()) {
        if (this.time >= exp) u.badCrystalCooldown.delete(k);
      }
    }

    // Allow manual move override until arrival
    if (u.state === 'MOVING') {
      const arrived = this._followPath(u, dt);
      if (arrived) {
        if (u.cargo >= u.cargoCapacity) {
          u.targetRefineryId = null;
          u.state = HARV_STATE.RETURN_REFINERY;
        } else {
          u.state = HARV_STATE.SEEK_CRYSTAL;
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
        // Look for immediate neighbor crystal before travelling far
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

      // 4.5 Hz hydraulic scoop oscillation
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

      // Align with Refinery's right-front asphalt docking ramp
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

    // 1. Validate explicit attack target
    let target = u.attackTargetId ? this.findEntityById(u.attackTargetId) : null;
    if (target && target.hp <= 0) {
      u.attackTargetId = null;
      target = null;
    }

    // 2. Auto-acquire enemy when IDLE or ATTACK_MOVE
    if (!target && weapon && (u.state === 'IDLE' || u.state === 'ATTACK_MOVE')) {
      const scanRange = u.state === 'ATTACK_MOVE' ? weapon.range + 4.0 : weapon.range + 3.0;
      target = this._findBestTarget(u.x, u.z, u.team, scanRange);
    }

    // 3. Movement & Engagement
    if (u.state === 'MOVING') {
      const arrived = this._followPath(u, dt);
      if (arrived) u.state = 'IDLE';
      // Even while pure-moving, turret can track/shoot targets strictly within range
      if (weapon) {
        const opp = this._findBestTarget(u.x, u.z, u.team, weapon.range);
        if (opp) this._aimAndFire(u, opp, dt);
        else u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
    }

    if (target && weapon) {
      const dist = Math.hypot(target.x - u.x, target.z - u.z);
      const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : (target.radius || 0.5);
      const effectiveRange = weapon.range + targetRadius;

      if (dist > effectiveRange) {
        // Chase target
        if (u.path.length === 0 || this.tick % 10 === 0) {
          u.path = this.pathfinder.findPathWorld(u.x, u.z, target.x, target.z);
        }
        this._followPath(u, dt);
      } else {
        // Hold firing position
        if (u.state === 'ATTACKING') u.path = [];
        this._aimAndFire(u, target, dt);
        return;
      }
      this._aimAndFire(u, target, dt, false);
      return;
    }

    if (u.state === 'ATTACK_MOVE') {
      const arrived = this._followPath(u, dt);
      if (arrived) u.state = 'IDLE';
      if (weapon) {
        u.turretYaw = lerpAngle(u.turretYaw, u.yaw, clamp(u.turnRate * dt, 0, 1));
      }
      return;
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

    if (!canFire) return;
    const dist = Math.hypot(target.x - u.x, target.z - u.z);
    const targetRadius = target.kind === 'building' ? Math.max(target.w, target.h) * 0.8 : (target.radius || 0.5);
    if (dist <= u.weapon.range + targetRadius && u.cooldown <= 0 && Math.abs(angleDiff(u.turretYaw, targetYaw)) < 0.4) {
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

    if (dist < 0.45) {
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

    const stepDist = Math.min(dist, u.speed * dt);
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const nx = clamp(u.x + dirX * stepDist, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + dirZ * stepDist, 1.0, WORLD_SIZE - 1.0);

    if (this.pathfinder.isWorldWalkable(nx, nz)) {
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

  _findBestTarget(x, z, team, maxRange) {
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.team === team) continue;
      const d = Math.hypot(u.x - x, u.z - z);
      if (d <= maxRange + (u.radius || 0.5)) {
        // Slightly prioritize combat units over harvesters
        const score = d + (u.type === 'harvester' ? 2.0 : 0);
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

  _fireWeapon(attacker, weapon, target) {
    attacker.cooldown = weapon.cooldown;
    attacker.recoil = -0.35;

    const faction = this.getFaction(attacker.team);
    const dmg = weapon.damage * faction.damageMult;
    const muzzleDist = attacker.kind === 'building' ? 0.9 : (attacker.radius || 0.5) + 0.5;
    const muzzleY = attacker.y + (attacker.kind === 'building' ? 2.6 : 1.1);
    const mx = attacker.x + Math.sin(attacker.turretYaw) * muzzleDist;
    const mz = attacker.z + Math.cos(attacker.turretYaw) * muzzleDist;

    // Muzzle flash FX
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

    if (weapon.projectile === 'prism') {
      // Instant Prism Obelisk beam
      const ty = target.y + 1.0;
      this.beams.push({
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
        this._applySplash(target.x, target.z, weapon.splash, dmg * 0.5, attacker, target.id);
      }
      this.pushAudioEvent('prism', { x: mx, z: mz, tx: target.x, tz: target.z, team: attacker.team });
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
      ty: target.y + 0.6,
      tz: target.z,
      speed: weapon.speed || 25,
      progress: 0,
      duration: Math.max(0.05, travelTime),
      damage: dmg,
      splash: weapon.splash || 0,
      bonusVsDroid: weapon.bonusVsDroid || 1.0,
      bonusVsBuilding: weapon.bonusVsBuilding || 1.0,
    });
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      // Track moving targets smoothly for fast direct-fire rounds (not ballistic mortar)
      if (p.type !== 'mortar' && p.targetId) {
        const tgt = this.findEntityById(p.targetId);
        if (tgt && tgt.hp > 0) {
          p.tx = tgt.x;
          p.ty = tgt.y + 0.6;
          p.tz = tgt.z;
        }
      }

      p.progress += dt / p.duration;
      const t = clamp(p.progress, 0, 1);
      p.x = p.startX + (p.tx - p.startX) * t;
      p.z = p.startZ + (p.tz - p.startZ) * t;
      const arc = p.type === 'mortar' ? Math.sin(t * Math.PI) * 5.5 : p.type === 'shell' ? Math.sin(t * Math.PI) * 0.7 : 0;
      p.y = p.startY + (p.ty - p.startY) * t + arc;

      if (p.progress >= 1.0) {
        this._detonateProjectile(p);
        this.projectiles.splice(i, 1);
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
      }
    }

    if (p.splash > 0) {
      this._applySplash(p.tx, p.tz, p.splash, p.damage * 0.75, attacker, target?.id, p);

      // Heavy explosive shells & mortars can detonate Voltaic crystals!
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

    const isExplosion = p.type === 'mortar' || p.type === 'shell';
    const fxRadius = Math.max(0.8, p.splash || 0.8);
    this.effects.push({
      type: isExplosion ? 'explosion' : p.type === 'chem' ? 'chem_splash' : 'impact',
      x: p.tx,
      y: this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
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
    if (target.kind === 'unit' && target.category === 'droid' && weaponInfo?.bonusVsDroid) {
      mult *= weaponInfo.bonusVsDroid;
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
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.id === excludeId || u.team === attackerTeam) continue;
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

    // Loaded Harvester explodes and scatters Vitrix crystals!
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
    if (def?.volatileOnDeath) {
      this._scatterCrystalBurst(building.x, building.z, CRYSTAL_VOLTAIC, 5, 45);
    }
  }

  _scatterCrystalBurst(wx, wz, variant, count, blastDamage) {
    const center = this.map.worldToTile(wx, wz);
    const radius = 4.5;

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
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
        if (arr[i].type && arr === this.popups) {
          // popups don't have .type, handled below
        }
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
