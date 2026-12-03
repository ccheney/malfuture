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

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, UNITS, REPAIR_CONFIG } from '../config.js';

export const PERCEPTION_UPDATE_INTERVAL = 0.5;
export const UNIT_MEMORY_DECAY_SEC = 16.0;
export const DAMAGE_ALERT_DECAY_SEC = 8.0;

const DEFENSE_BUILDING_TYPES = new Set([
  'turret',
  'sam',
  'obelisk',
  'emptower',
  'hive',
  'wallturret',
  'sleeper',
  'aegis_dome',
]);

const PRODUCTION_BUILDING_TYPES = new Set([
  'droidbay',
  'factory',
  'helipad',
]);

const WALL_BUILDING_TYPES = new Set([
  'wall',
  'wallturret',
  'wallgate',
]);

const HEAVY_UNIT_TYPES = new Set([
  'tank',
  'siege',
  'railgun',
  'leviathan',
]);

const INFANTRY_UNIT_TYPES = new Set([
  'droid',
  'rocket',
  'purge',
  'engineer',
]);

const UNIT_THREAT_WEIGHTS = {
  harvester: 0.5,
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
  siege: 5.5,
  railgun: 6.2,
  leviathan: 12.0,
};

function resolveFeaturePos(sim, obj) {
  if (!obj) return null;
  if (Number.isFinite(obj.wx) && Number.isFinite(obj.wz)) {
    return { x: obj.wx, z: obj.wz };
  }
  if (Number.isFinite(obj.x) && Number.isFinite(obj.z)) {
    return { x: obj.x, z: obj.z };
  }
  if (Number.isFinite(obj.tx) && Number.isFinite(obj.tz)) {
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

function getMovementClass(u, def) {
  if (u.movementClass) return u.movementClass;
  if (u.flying || def?.flying) return 'air';
  if (def?.movementClass) return def.movementClass;
  if (u.hover || u.maglev || def?.maglev) return 'hover';
  return 'ground';
}

function computeUnitThreatValue(u, def) {
  const base = UNIT_THREAT_WEIGHTS[u.type] ?? Math.max(0.6, ((def?.cost || 300) + (def?.alloyCost || 0) * 1.5) / 260);
  const maxHp = Math.max(1, u.maxHp || def?.hp || 100);
  const hpFrac = clamp((u.hp ?? maxHp) / maxHp, 0, 1);
  return base * (0.55 + 0.45 * hpFrac);
}

function isBuildingInLiveVision(fog, b) {
  if (!fog || !b) return false;
  if (Number.isFinite(b.x) && Number.isFinite(b.z) && fog.isWorldVisible(b.x, b.z)) {
    return true;
  }
  if (Number.isFinite(b.tx) && Number.isFinite(b.tz) && typeof fog.isVisible === 'function') {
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
  constructor(sim, teamId, diffConfig = {}) {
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

    this.knownRelics = [];
    this.exposedRelics = [];
    this.visibleRelics = [];
    this.knownCaches = [];
    this.knownVaults = [];
    this.knownGeoVents = [];
    this.knownStealthParks = [];
    this.knownCryoLeaks = [];
    this.knownTransformers = [];
    this.knownRelays = [];
    this.knownLandmarks = [];

    this._myBuildings = [];
    this._myUnits = [];

    // Threat & friendly damage telemetry
    this.underAttack = false;
    this.baseThreatPos = null;
    this.recentDamageEvents = [];
    this._prevFriendlyHp = new Map();
  }

  isEnemy(otherTeam) {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
    if (otherTeam === this.team) return false;
    if (typeof this.sim?.isEnemyTeam === 'function') {
      return this.sim.isEnemyTeam(this.team, otherTeam);
    }
    const myTeam = this.sim?.teams?.[this.team];
    const other = this.sim?.teams?.[otherTeam];
    if (
      myTeam &&
      other &&
      myTeam.allianceTeam !== undefined &&
      other.allianceTeam !== undefined
    ) {
      return myTeam.allianceTeam !== other.allianceTeam;
    }
    return otherTeam !== this.team;
  }

  isAlly(otherTeam) {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
    if (otherTeam === this.team) return true;
    if (typeof this.sim?.isAllyTeam === 'function') {
      return this.sim.isAllyTeam(this.team, otherTeam);
    }
    const myTeam = this.sim?.teams?.[this.team];
    const other = this.sim?.teams?.[otherTeam];
    if (
      myTeam &&
      other &&
      myTeam.allianceTeam !== undefined &&
      other.allianceTeam !== undefined
    ) {
      return myTeam.allianceTeam === other.allianceTeam;
    }
    return otherTeam === this.team;
  }

  update(dt = 0) {
    if (!this.sim) return null;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.timer += step;
    if (this._hasPerceived && this.timer < this.updateInterval) {
      return null;
    }
    this.timer = 0;
    return this._runPerception();
  }

  perceive(force = false) {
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

  _runPerception() {
    const sim = this.sim;
    const now = Number.isFinite(sim.time) ? sim.time : 0;
    this._lastPerceiveTime = now;
    this._hasPerceived = true;

    const fog = typeof sim.updateTeamFog === 'function'
      ? sim.updateTeamFog(this.team)
      : (sim.teamFogs?.[this.team] || sim.fog || null);
    this._lastFog = fog;

    // 1. Collect own live forces
    const myBuildings = [];
    const myUnits = [];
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
    this._myBuildings = myBuildings;
    this._myUnits = myUnits;

    // 2. Track recent friendly damage alerts (own telemetry only, zero FoW leaks)
    this._updateDamageEvents(myBuildings, myUnits, now);

    // 3. Perceive enemy buildings strictly inside live FoW & sleeper visibility
    this._perceiveEnemyBuildings(buildings, fog, now);

    // 4. Perceive enemy units & neutral Vault guards strictly inside live FoW & non-concealed
    this._perceiveEnemyUnits(units, fog, now);
    this._perceiveNeutralGuards(fog, now);

    // 5. Aggregate observed threat breakdown
    this._updateObservedThreats(fog);

    // 6. Infer likely unvisited enemy spawns & known base clusters
    this._updateInferredSpawns(myBuildings, fog);

    // 7. Update map feature memory (FoW-gated except exposed relics)
    this._updateFeatureMemory(fog, now);

    // 8. Evaluate base attack state from visible threats + own damage alerts
    this._updateUnderAttackState(myBuildings, myUnits, fog, now);

    return this.getSnapshot();
  }

  _updateDamageEvents(myBuildings, myUnits, now) {
    const nextHp = new Map();
    const combatDelay = REPAIR_CONFIG?.combatDelay ?? 4.0;

    for (let i = 0; i < this.recentDamageEvents.length; i++) {
      if (now - this.recentDamageEvents[i].time > DAMAGE_ALERT_DECAY_SEC) {
        this.recentDamageEvents.splice(i, 1);
        i--;
      }
    }

    const recordHit = (key, entity, severity) => {
      const prevHp = this._prevFriendlyHp.get(key);
      nextHp.set(key, entity.hp);
      const hpDropped = prevHp !== undefined && entity.hp < prevHp - 0.5;
      const recentlyHit = (entity.selfRepairCooldown || 0) > combatDelay - 1.2 || (entity.hitFlash || 0) > 0.25;
      if (hpDropped || (prevHp === undefined && recentlyHit)) {
        this.recentDamageEvents.push({
          x: entity.x,
          z: entity.z,
          severity,
          time: now,
          entityId: entity.id,
        });
      }
    };

    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      recordHit(`b:${b.id}`, b, b.type === 'yard' ? 3.0 : 2.0);
    }

    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type === 'harvester' || u.type === 'mcv') {
        recordHit(`u:${u.id}`, u, 1.5);
      }
    }

    this._prevFriendlyHp = nextHp;
  }

  _perceiveEnemyBuildings(buildings, fog, now) {
    const visibleIds = new Set();
    const aliveEnemyById = new Map();

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.hp <= 0 || !this.isEnemy(b.team)) continue;
      aliveEnemyById.set(b.id, b);

      if (!isBuildingInLiveVision(fog, b)) continue;

      if (b.type === 'sleeper') {
        if (this.sim.sleepers && typeof this.sim.sleepers.isVisibleToTeam === 'function') {
          if (!this.sim.sleepers.isVisibleToTeam(b, this.team)) continue;
        } else if (b.stealthed) {
          continue;
        }
      }

      const def = BUILDINGS[b.type];
      visibleIds.add(b.id);
      this.knownEnemyBuildings.set(b.id, {
        id: b.id,
        type: b.type,
        team: b.team,
        x: b.x,
        z: b.z,
        tx: b.tx,
        tz: b.tz,
        w: b.w || def?.w || 1,
        h: b.h || def?.h || 1,
        lastSeen: now,
        isDefense: DEFENSE_BUILDING_TYPES.has(b.type) || def?.uiCategory === 'defenses' || Boolean(def?.weapon),
        isProduction: PRODUCTION_BUILDING_TYPES.has(b.type) || Boolean(def?.trains),
        isYard: b.type === 'yard',
        hpEst: b.hp,
        maxHp: b.maxHp || def?.hp || b.hp,
      });
    }

    // Prune knownEnemyBuildings ONLY when live FoW sees that tile empty
    if (fog) {
      for (const [id, rec] of this.knownEnemyBuildings.entries()) {
        if (visibleIds.has(id)) continue;
        if (!isBuildingInLiveVision(fog, rec)) continue;
        const stillThere = aliveEnemyById.get(id);
        if (!stillThere || stillThere.hp <= 0) {
          this.knownEnemyBuildings.delete(id);
        }
      }
    }
  }

  _perceiveEnemyUnits(units, fog, now) {
    // Decay after 16s, or clear stale ghost if its last-seen tile is currently in live FoW
    for (const [id, rec] of this.knownEnemyUnits.entries()) {
      if (now - rec.lastSeen > UNIT_MEMORY_DECAY_SEC) {
        this.knownEnemyUnits.delete(id);
      } else if (fog && fog.isWorldVisible(rec.x, rec.z)) {
        this.knownEnemyUnits.delete(id);
      }
    }

    if (!fog) return;

    const hazards = this.sim.hazards;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.hp <= 0 || u.garrisonedIn || !this.isEnemy(u.team)) continue;
      if (!fog.isWorldVisible(u.x, u.z)) continue;
      if (hazards && typeof hazards.isUnitConcealed === 'function' && hazards.isUnitConcealed(u, this.team)) {
        continue;
      }
      if (u.stealthed && !u.relicExposed) continue;

      const def = UNITS[u.type];
      const movementClass = getMovementClass(u, def);
      this.knownEnemyUnits.set(u.id, {
        id: u.id,
        type: u.type,
        team: u.team,
        x: u.x,
        z: u.z,
        flying: Boolean(u.flying || def?.flying),
        movementClass,
        lastSeen: now,
        threatValue: computeUnitThreatValue(u, def),
        hpEst: u.hp,
        maxHp: u.maxHp || def?.hp || u.hp,
        isHarvester: u.type === 'harvester',
      });
    }
  }

  _perceiveNeutralGuards(fog, now) {
    if (!fog || typeof fog.isWorldVisible !== 'function') return;
    const guards = this.sim?.caches?.neutralEntities || [];
    const byId = new Map();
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

  _updateObservedThreats(fog) {
    const counts = {
      air: 0,
      swarm: 0,
      heavy: 0,
      walls: 0,
      infantry: 0,
      hover: 0,
      sleepers: 0,
    };

    const countedSleeperBuildingIds = new Set();
    for (const rec of this.knownEnemyBuildings.values()) {
      if (rec.type === 'helipad') counts.air += 2;
      if (rec.type === 'hive') counts.swarm += 2;
      if (WALL_BUILDING_TYPES.has(rec.type)) counts.walls += 1;
      if (rec.type === 'droidbay') counts.infantry += 1;
      if (rec.type === 'factory') counts.heavy += 1;
      if (rec.type === 'sleeper') {
        counts.sleepers += 1;
        countedSleeperBuildingIds.add(rec.id);
      }
    }

    // Count exposed/sensor-revealed sleepers if not already counted via buildings
    const sleepers = this.sim.sleepers?.sleepers;
    if (fog && Array.isArray(sleepers)) {
      for (let i = 0; i < sleepers.length; i++) {
        const s = sleepers[i];
        if (!s || s.state === 'depleted' || !this.isEnemy(s.team)) continue;
        if (s.buildingId !== null && countedSleeperBuildingIds.has(s.buildingId)) continue;
        if (!fog.isWorldVisible(s.x, s.z)) continue;
        if (typeof this.sim.sleepers.isVisibleToTeam === 'function' && !this.sim.sleepers.isVisibleToTeam(s, this.team)) {
          continue;
        }
        counts.sleepers += 1;
      }
    }

    for (const rec of this.knownEnemyUnits.values()) {
      if (rec.flying || rec.type === 'gunship') counts.air += 1;
      if (rec.type === 'swarmer') counts.swarm += 1;
      if (HEAVY_UNIT_TYPES.has(rec.type)) {
        counts.heavy += rec.type === 'leviathan' ? 3 : 1;
      }
      if (INFANTRY_UNIT_TYPES.has(rec.type)) counts.infantry += 1;
      if (rec.movementClass === 'hover' || rec.type === 'skimmer') counts.hover += 1;
    }

    this.observedThreats = counts;
  }

  _getHomeCenter(myBuildings) {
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

  _updateInferredSpawns(myBuildings, fog) {
    const map = this.sim?.map;
    const mapSize = map?.size || MAP_SIZE;
    const worldSize = mapSize * TILE_SIZE;
    const home = this._getHomeCenter(myBuildings);
    const mirrorX = worldSize - home.x;
    const mirrorZ = worldSize - home.z;

    const spawns = Array.isArray(map?.spawns) ? map.spawns : [];
    const unvisited = [];

    for (let i = 0; i < spawns.length; i++) {
      if (i === this.team || this.isAlly(i)) continue;
      const sp = spawns[i];
      const pos = resolveFeaturePos(this.sim, sp);
      if (!pos) continue;

      if (Math.hypot(pos.x - home.x, pos.z - home.z) < 24) continue;
      if (myBuildings.some((b) => Math.hypot(b.x - pos.x, b.z - pos.z) < 20)) continue;

      const explored = fog ? fog.isWorldExplored(pos.x, pos.z) : false;
      if (explored) continue;

      // Score likelihood using static geometry (mirror symmetry + distance + known unit direction hints)
      const mirrorDist = Math.hypot(pos.x - mirrorX, pos.z - mirrorZ);
      const mirrorScore = 1.0 / (1.0 + mirrorDist / Math.max(40, worldSize * 0.35));

      let unitHintBoost = 0;
      for (const u of this.knownEnemyUnits.values()) {
        const du = Math.hypot(u.x - pos.x, u.z - pos.z);
        if (du < 70) {
          unitHintBoost = Math.max(unitHintBoost, (70 - du) / 140);
        }
      }

      const likelihood = clamp(0.45 + mirrorScore * 0.45 + unitHintBoost, 0.1, 0.99);
      unvisited.push({
        x: pos.x,
        z: pos.z,
        tx: sp.tx ?? Math.floor(pos.x / TILE_SIZE),
        tz: sp.tz ?? Math.floor(pos.z / TILE_SIZE),
        spawnIndex: i,
        likelihood,
        explored: false,
        confirmed: false,
        kind: 'spawn',
      });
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
        if (fog && fog.isWorldExplored(cx, cz)) continue;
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
    const confirmedBases = [];
    const seenClusters = [];
    const prioritized = Array.from(this.knownEnemyBuildings.values()).sort((a, b) => {
      const aRank = a.isYard ? 3 : a.isProduction ? 2 : 1;
      const bRank = b.isYard ? 3 : b.isProduction ? 2 : 1;
      return bRank - aRank;
    });

    for (let i = 0; i < prioritized.length; i++) {
      const b = prioritized[i];
      let cluster = null;
      for (let c = 0; c < seenClusters.length; c++) {
        if (Math.hypot(b.x - seenClusters[c].x, b.z - seenClusters[c].z) <= 28) {
          cluster = seenClusters[c];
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
        seenClusters.push(cluster);
        confirmedBases.push(cluster);
      } else {
        cluster.buildingCount++;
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

  _updateFeatureMemory(fog, now) {
    const sim = this.sim;

    // 1. Relics (exposed or carried are global intel; otherwise FoW-gated)
    const exposedRelics = [];
    const visibleRelics = [];
    const relics = sim.relics?.relics || [];
    const activeRelicIds = new Set();

    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      activeRelicIds.add(r.id);

      const isExposed = Boolean(r.exposed || r.carrierId != null);
      const isVisible = Boolean(fog && fog.isWorldVisible(r.x, r.z));
      const isExplored = Boolean(fog && fog.isWorldExplored(r.x, r.z));

      if (!isExposed && !isVisible && !isExplored) continue;

      const rec = {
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
    const activeCacheIds = new Set();
    for (let i = 0; i < caches.length; i++) {
      const c = caches[i];
      if (!c || c.collected) continue;
      activeCacheIds.add(c.id);
      const isVis = Boolean(fog && fog.isWorldVisible(c.x, c.z));
      const isExp = Boolean(fog && fog.isWorldExplored(c.x, c.z));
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
      if (!activeCacheIds.has(id) && fog && fog.isWorldVisible(rec.x, rec.z)) {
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
      const isVis = Boolean(fog && fog.isWorldVisible(v.x, v.z));
      const isExp = Boolean(fog && fog.isWorldExplored(v.x, v.z));
      if (!isVis && !isExp) continue;

      const prev = this._vaultMap.get(v.id);
      let guardCount = prev?.guardCount ?? 3;
      if (isVis) {
        guardCount = 0;
        for (let gi = 0; gi < guards.length; gi++) {
          const g = guards[gi];
          if (g && g.hp > 0 && g.vaultId === v.id && fog.isWorldVisible(g.x, g.z)) {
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
      const isVis = Boolean(fog && fog.isWorldVisible(pos.x, pos.z));
      const isExp = Boolean(fog && fog.isWorldExplored(pos.x, pos.z));
      const ownedByUs = v.tappedByTeam === this.team;
      if (!isVis && !isExp && !ownedByUs) continue;

      const prev = this._geoVentMap.get(v.id ?? i);
      const key = v.id ?? i;
      this._geoVentMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        tx: Math.floor(pos.x / TILE_SIZE),
        tz: Math.floor(pos.z / TILE_SIZE),
        radius: v.radius || 5.0,
        suppressed: (isVis || ownedByUs) ? Boolean(v.suppressed) : Boolean(prev?.suppressed),
        tappedByTeam: (isVis || ownedByUs) ? (v.tappedByTeam ?? -1) : (prev?.tappedByTeam ?? -1),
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
      if (!fog || !fog.isWorldExplored(pos.x, pos.z)) continue;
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
      const isVis = Boolean(fog && fog.isWorldVisible(pos.x, pos.z));
      const isExp = Boolean(fog && fog.isWorldExplored(pos.x, pos.z));
      if (!isVis && !isExp) continue;
      const key = c.id ?? i;
      this._cryoLeakMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        radius: c.radius || 6.5,
        steamTimer: isVis ? (c.steamTimer || 0) : 0,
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
      const isVis = Boolean(fog && fog.isWorldVisible(pos.x, pos.z));
      const isExp = Boolean(fog && fog.isWorldExplored(pos.x, pos.z));
      if (!isVis && !isExp) continue;
      const key = t.id ?? i;
      const prev = this._transformerMap.get(key);
      this._transformerMap.set(key, {
        id: key,
        x: pos.x,
        z: pos.z,
        hp: isVis ? (t.hp ?? 250) : (prev?.hp ?? t.hp ?? 250),
        maxHp: t.maxHp ?? 250,
        destroyed: isVis ? Boolean(t.destroyed || t.hp <= 0) : Boolean(prev?.destroyed),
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
      const isVis = Boolean(fog && fog.isWorldVisible(sn.x, sn.z));
      const isExp = Boolean(fog && fog.isWorldExplored(sn.x, sn.z));
      const isOurs = sn.owner === this.team;
      if (!isVis && !isExp && !isOurs) continue;

      const key = sn.id ?? i + 1;
      const prev = this._relayMap.get(key);
      this._relayMap.set(key, {
        id: key,
        tx: sn.tx,
        tz: sn.tz,
        x: sn.x,
        z: sn.z,
        owner: (isVis || isOurs) ? (sn.owner ?? -1) : (prev?.owner ?? -1),
        captureTeam: isVis ? (sn.captureTeam ?? -1) : (prev?.captureTeam ?? -1),
        captureProgress: isVis ? (sn.captureProgress ?? 0) : (prev?.captureProgress ?? 0),
        lastSeen: now,
      });
    }
    this.knownRelays = Array.from(this._relayMap.values());

    // 9. Tech Landmarks (FoW-gated, except landmarks owned by us)
    const landmarks = sim.worldMechanics?.techLandmarks || [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm) continue;
      const isVis = Boolean(fog && fog.isWorldVisible(lm.x, lm.z));
      const isExp = Boolean(fog && fog.isWorldExplored(lm.x, lm.z));
      const isOurs = lm.owner === this.team;
      if (!isVis && !isExp && !isOurs) continue;

      const key = lm.id ?? i;
      const prev = this._landmarkMap.get(key);
      this._landmarkMap.set(key, {
        id: key,
        type: lm.type,
        x: lm.x,
        z: lm.z,
        owner: (isVis || isOurs) ? (lm.owner ?? -1) : (prev?.owner ?? -1),
        lastSeen: now,
      });
    }
    this.knownLandmarks = Array.from(this._landmarkMap.values());
  }

  _updateUnderAttackState(myBuildings, myUnits, fog, now) {
    let bestThreat = null;
    let bestDist = Infinity;

    for (const e of this.knownEnemyUnits.values()) {
      // Prioritize enemies currently visible or very recently spotted near home
      if (now - e.lastSeen > 4.0) continue;
      if (fog && !fog.isWorldVisible(e.x, e.z) && now - e.lastSeen > 2.0) continue;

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
          if (u.type !== 'harvester') continue;
          const d = Math.hypot(e.x - u.x, e.z - u.z);
          if (d < 16 && d < bestDist) {
            bestDist = d;
            bestThreat = { x: e.x, z: e.z, unitId: e.id };
          }
        }
      }
    }

    let recentHit = null;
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

  getSnapshot() {
    return {
      time: this.sim?.time || 0,
      team: this.team,
      fog: this._lastFog,
      myBuildings: this._myBuildings,
      myUnits: this._myUnits,
      knownEnemyBuildings: this.knownEnemyBuildings,
      knownEnemyUnits: this.knownEnemyUnits,
      knownNeutralGuards: this.knownNeutralGuards,
      observedThreats: { ...this.observedThreats },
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
      underAttack: this.underAttack,
      baseThreatPos: this.baseThreatPos ? { ...this.baseThreatPos } : null,
      recentDamageEvents: this.recentDamageEvents,
    };
  }
}
