/**
 * Fair, Non-Cheating Skirmish AI Commander ('easy' | 'normal' | 'hard' | 'brutal'):
 * - Zero resource stipends and zero production speed cheats (1.0x income & build rates across all difficulties)
 * - Strictly reads its own team's Fog of War (`sim.updateTeamFog(this.team)`) + scouted intel memory
 * - Active scouting & Salvage Relay capture across unexplored sectors
 * - Economy expansion (multiple Harvesters, Refineries, Alloy Smelters), faction multi-tier walls + wall turrets
 * - Counter-composition vs observed threats, repair-depot retreat micro & coordinated attack waves
 */

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../engine/math.js';
import {
  AI_DIFFICULTIES,
  BUILDINGS,
  UNITS,
  BUILD_RADIUS_TILES,
  SALVAGE_INFLUENCE_RADIUS,
} from './config.js';

const AI_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_armor_hp',
  'upg_wall_t2',
  'upg_rad_shield',
  'upg_sat_optics',
  'upg_voltaic_ammo',
  'upg_sensors',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_power_grid',
  'upg_wall_t3',
];

const CHITIN_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_swarm_ai',
  'upg_armor_hp',
  'upg_wall_t2',
  'upg_voltaic_ammo',
  'upg_ai_telemetry',
  'upg_sat_optics',
  'upg_sensors',
  'upg_power_grid',
  'upg_wall_t3',
  'upg_rad_shield',
];

export class AICommander {
  constructor(sim, teamId = 1, options = {}) {
    this.sim = sim;
    this.team = teamId;

    const rawDifficulty = typeof options === 'string'
      ? options
      : (options && typeof options === 'object' ? options.difficulty : 'normal');
    this.difficulty = AI_DIFFICULTIES[rawDifficulty] ? rawDifficulty : 'normal';
    this.diffConfig = AI_DIFFICULTIES[this.difficulty];

    // Fair play: 1.0x economy & build speed on every difficulty
    this.incomeMult = 1.0;
    this.buildRateMult = 1.0;
    this.waveScale = this.diffConfig.waveScale;

    this.thinkInterval = this.diffConfig.thinkInterval;
    this.openingDelaySec = this.diffConfig.openingDelaySec ?? 0;
    this.unitProdCooldown = this.diffConfig.unitProdCooldown ?? 0;
    this.maxCombatUnits = this.diffConfig.maxCombatUnits ?? 50;
    this.minEarlyDefenders = this.diffConfig.minEarlyDefenders ?? 4;
    this.scoutInterval = this.diffConfig.scoutInterval ?? 24;
    this.waveCooldownSec = this.diffConfig.waveCooldownSec ?? 45;
    this.allowEarlyHarass = Boolean(this.diffConfig.allowEarlyHarass);
    this.harvRaidChance = this.diffConfig.harvRaidChance ?? 0.28;
    this.usesPowers = this.diffConfig.usesPowers !== false;
    this.allowFactoryAfterSec = this.diffConfig.allowFactoryAfterSec ?? 0;
    this.allowTech = this.diffConfig.allowTech !== false;

    this.thinkTimer = ((this.team % 6) * 0.13) % Math.max(0.2, this.thinkInterval);
    this.unitProdTimer = 0;
    this.waveTimer = 0;
    this.scoutTimer = 0;
    this.stagingTicks = 0;
    this._savingForBuilding = null;

    this.targetHarvesters = this.diffConfig.targetHarvesters ?? (this.difficulty === 'easy' ? 1 : this.difficulty === 'normal' ? 2 : 3);
    this.maxRefineries = this.diffConfig.maxRefineries ?? (this.difficulty === 'easy' ? 1 : this.difficulty === 'brutal' ? 3 : 2);
    this.maxWalls = this.diffConfig.maxWalls ?? 0;
    this.maxWallTurrets = this.diffConfig.maxWallTurrets ?? 0;
    this.usesCounters = Boolean(this.diffConfig.usesCounters);
    this.usesRetreatMicro = Boolean(this.diffConfig.usesRetreatMicro);
    this.capturesRelays = Boolean(this.diffConfig.capturesRelays);

    this.waveSize = this.difficulty === 'easy' ? 3 : this.difficulty === 'normal' ? 4 : this.difficulty === 'hard' ? 5 : 6;
    this.waveMaxInterval = this.waveCooldownSec;
    this.maxTurrets = this.diffConfig.maxTurrets ?? Math.max(1, Math.round(2.5 * this.waveScale));
    this.maxSam = Math.max(1, Math.round(1.2 * this.waveScale));
    this.maxObelisks = !this.allowTech ? 0 : Math.max(1, Math.round(1.2 * this.waveScale));
    this.maxHives = Math.max(1, Math.round(1.2 * this.waveScale));

    // Fog-of-War bounded military intelligence (only populated when spotted in live vision)
    this.knownEnemyBuildings = new Map();
    this.knownEnemyUnits = new Map();
    this.observedThreats = { air: 0, swarm: 0, heavy: 0, walls: 0 };

    this.activeDefendingIds = new Set();
    this.scoutingUnitIds = new Set();
    this.retreatingUnitIds = new Set();
    this._scanStamp = new Uint32Array(MAP_SIZE * MAP_SIZE);
    this._scanId = 0;
    this._exploreLandmarks = null;
  }

  isEnemy(otherTeam) {
    if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
    if (otherTeam === this.team) return false;
    if (typeof this.sim.isEnemyTeam === 'function') {
      return this.sim.isEnemyTeam(this.team, otherTeam);
    }
    const myTeam = this.sim.teams?.[this.team];
    const other = this.sim.teams?.[otherTeam];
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

  getFactionId(teamState) {
    return teamState?.faction || teamState?.factionId || 'ironbloom';
  }

  isChitin(teamState) {
    return this.getFactionId(teamState) === 'chitin';
  }

  // Retained as no-op for API compatibility — AI never receives resource or speed cheats.
  applyDifficultyScaling() {}

  _getScoutGraceSec(teamState) {
    const chitin = this.isChitin(teamState);
    const baseScout = this.diffConfig.scoutGraceSec ?? (
      this.difficulty === 'easy' ? 120
      : this.difficulty === 'normal' ? 55
      : this.difficulty === 'hard' ? 42
      : 41
    );
    return chitin ? Math.max(41, Math.round(baseScout * 0.95)) : baseScout;
  }

  _getGracePeriodSec(teamState) {
    const chitin = this.isChitin(teamState);
    const baseGrace = this.diffConfig.attackGraceSec ?? (
      this.difficulty === 'easy' ? 210
      : this.difficulty === 'normal' ? 110
      : this.difficulty === 'hard' ? 68
      : 44
    );
    return chitin ? Math.max(41, Math.round(baseGrace * 0.95)) : baseGrace;
  }

  _refreshIntel() {
    const fog = typeof this.sim.updateTeamFog === 'function'
      ? this.sim.updateTeamFog(this.team)
      : this.sim.fog;
    if (!fog) return null;

    const now = this.sim.time || 0;
    const visibleEnemyBuildings = new Set();
    const aliveBuildingById = new Map();

    for (let i = 0; i < this.sim.buildings.length; i++) {
      const b = this.sim.buildings[i];
      if (!b || b.hp <= 0 || !this.isEnemy(b.team)) continue;
      aliveBuildingById.set(b.id, b);
      if (fog.isWorldVisible(b.x, b.z)) {
        visibleEnemyBuildings.add(b.id);
        this.knownEnemyBuildings.set(b.id, {
          id: b.id,
          type: b.type,
          team: b.team,
          x: b.x,
          z: b.z,
          lastSeen: now,
        });
      }
    }

    // Prune scouted buildings once we have live vision confirming they were destroyed/sold
    for (const [id, rec] of this.knownEnemyBuildings.entries()) {
      if (visibleEnemyBuildings.has(id)) continue;
      if (fog.isWorldVisible(rec.x, rec.z)) {
        const stillThere = aliveBuildingById.get(id);
        if (!stillThere || stillThere.hp <= 0) {
          this.knownEnemyBuildings.delete(id);
        }
      }
    }

    const counts = { air: 0, swarm: 0, heavy: 0, walls: 0 };
    for (const rec of this.knownEnemyBuildings.values()) {
      if (rec.type === 'helipad') counts.air += 2;
      if (rec.type === 'hive') counts.swarm += 2;
      if (rec.type === 'wall' || rec.type === 'wallturret') counts.walls++;
    }

    for (const [id, rec] of this.knownEnemyUnits.entries()) {
      if (now - rec.lastSeen > 14.0 || fog.isWorldVisible(rec.x, rec.z)) {
        this.knownEnemyUnits.delete(id);
      }
    }

    for (let i = 0; i < this.sim.units.length; i++) {
      const u = this.sim.units[i];
      if (!u || u.hp <= 0 || !this.isEnemy(u.team)) continue;
      if (!fog.isWorldVisible(u.x, u.z)) continue;
      this.knownEnemyUnits.set(u.id, {
        id: u.id,
        type: u.type,
        team: u.team,
        x: u.x,
        z: u.z,
        flying: Boolean(u.flying),
        lastSeen: now,
      });
      if (u.flying || u.type === 'gunship') counts.air++;
      if (u.type === 'swarmer') counts.swarm++;
      if (u.type === 'tank' || u.type === 'siege' || u.type === 'railgun') counts.heavy++;
    }

    this.observedThreats = counts;
    return fog;
  }

  _ensureExploreLandmarks(homeX, homeZ) {
    if (this._exploreLandmarks) return this._exploreLandmarks;
    const list = [];
    const seen = new Set();
    const pushPoint = (wx, wz, kind) => {
      const rx = Math.round(wx / 4) * 4;
      const rz = Math.round(wz / 4) * 4;
      const key = `${rx},${rz}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ x: wx, z: wz, kind });
    };

    const margin = 20;
    const mid = WORLD_SIZE * 0.5;
    // Static map geometry landmarks only (never queries live enemy positions)
    pushPoint(mid, mid, 'center');
    const corners = [
      [margin, margin],
      [WORLD_SIZE - margin, margin],
      [margin, WORLD_SIZE - margin],
      [WORLD_SIZE - margin, WORLD_SIZE - margin],
      [mid, margin + 8],
      [mid, WORLD_SIZE - margin - 8],
      [margin + 8, mid],
      [WORLD_SIZE - margin - 8, mid],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [cx, cz] = corners[i];
      if (Math.hypot(cx - homeX, cz - homeZ) > 36) {
        pushPoint(cx, cz, 'sector');
      }
    }
    if (Array.isArray(this.sim.salvageNodes)) {
      for (let i = 0; i < this.sim.salvageNodes.length; i++) {
        const sn = this.sim.salvageNodes[i];
        if (sn) pushPoint(sn.x, sn.z, 'relay');
      }
    }

    // Order further sectors after closer mid/relay targets so early scouts fan outward naturally
    list.sort((a, b) => Math.hypot(b.x - homeX, b.z - homeZ) - Math.hypot(a.x - homeX, a.z - homeZ));
    this._exploreLandmarks = list;
    return list;
  }

  _pickUnexploredSector(fog, homeX, homeZ, preferRelay = false) {
    const landmarks = this._ensureExploreLandmarks(homeX, homeZ);
    const candidates = [];
    for (let i = 0; i < landmarks.length; i++) {
      const pt = landmarks[i];
      if (!fog || !fog.isWorldExplored(pt.x, pt.z)) {
        candidates.push(pt);
      }
    }
    if (candidates.length > 0) {
      if (preferRelay) {
        const relay = candidates.find((c) => c.kind === 'relay');
        if (relay) return relay;
      }
      return candidates[this.sim.rng.int(0, Math.min(2, candidates.length - 1))];
    }
    if (Array.isArray(this.sim.salvageNodes) && this.capturesRelays) {
      const unclaimed = this.sim.salvageNodes.filter(
        (n) => n.owner !== this.team && (n.owner < 0 || this.isEnemy(n.owner))
      );
      if (unclaimed.length > 0) {
        return unclaimed[this.sim.rng.int(0, unclaimed.length - 1)];
      }
    }
    return landmarks.length > 0 ? landmarks[this.sim.rng.int(0, landmarks.length - 1)] : null;
  }

  update(dt) {
    if (!this.sim || this.sim.gameOver) return;

    const teamState = this.sim.teams?.[this.team];
    if (!teamState || teamState.defeated) return;

    this.thinkTimer += dt;
    this.unitProdTimer += dt;
    this.waveTimer += dt;
    this.scoutTimer += dt;
    if (this.thinkTimer < this.thinkInterval) return;
    this.thinkTimer = 0;

    const myBuildings = this.sim.buildings.filter((b) => b.team === this.team && b.hp > 0);
    if (myBuildings.length === 0) return;

    const myUnits = this.sim.units.filter((u) => u.team === this.team && u.hp > 0);
    const fog = this._refreshIntel();

    // Respect human-like opening pause on Easy / Normal before starting production
    if ((this.sim.time || 0) < this.openingDelaySec) {
      this.handleDefense(myBuildings, myUnits, fog);
      return;
    }

    const combatUnitCount = myUnits.filter((u) => u.type !== 'harvester').length;
    const harvUnitCount = myUnits.length - combatUnitCount;
    const prioritizeEarlyUnits = this.hasBuilding(myBuildings, 'droidbay') && combatUnitCount < this.minEarlyDefenders;

    this.handleBuildingPlacement(teamState, myBuildings);
    if (prioritizeEarlyUnits) {
      this.handleUnitProduction(teamState, myBuildings, myUnits);
      this.handleBuildingQueue(teamState, myBuildings, harvUnitCount, combatUnitCount);
    } else {
      this.handleBuildingQueue(teamState, myBuildings, harvUnitCount, combatUnitCount);
      this.handleUnitProduction(teamState, myBuildings, myUnits);
    }
    this.handleResearch(teamState);
    this.handlePowers(teamState, myBuildings, fog);
    this.handleDefense(myBuildings, myUnits, fog);
    this.handleRetreatMicro(myBuildings, myUnits);
    this.handleScouting(teamState, myBuildings, myUnits, fog);
    this.handleAttackWaves(teamState, myBuildings, myUnits, fog);
  }

  hasBuilding(myBuildings, type) {
    return myBuildings.some((b) => b.type === type);
  }

  countBuildings(myBuildings, type) {
    let c = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      if (myBuildings[i].type === type) c++;
    }
    return c;
  }

  handleBuildingPlacement(teamState, myBuildings) {
    if (!teamState.readyBuilding) return;
    const type = teamState.readyBuilding;
    const spot = this.findBuildSpot(type, myBuildings);
    if (spot) {
      const placed = this.sim.placeBuilding(this.team, type, spot.tx, spot.tz);
      if (placed) myBuildings.push(placed);
    } else {
      teamState.readyBuilding = null;
    }
  }

  _getInfluenceAnchors(myBuildings) {
    const anchors = [];
    const salvageNodes = this.sim.salvageNodes || [];

    if (typeof this.sim.getInfluenceSources === 'function') {
      const sources = this.sim.getInfluenceSources(this.team);
      if (Array.isArray(sources) && sources.length > 0) {
        const yard = myBuildings.find((b) => b.type === 'yard');
        const yardTx = yard ? yard.tx + Math.floor(yard.w / 2) : -1;
        const yardTz = yard ? yard.tz + Math.floor(yard.h / 2) : -1;

        for (let i = 0; i < sources.length; i++) {
          const s = sources[i];
          const tx = Math.round(s.tx);
          const tz = Math.round(s.tz);
          const radiusTiles = s.radiusTiles || BUILD_RADIUS_TILES;
          const isYard = yard && Math.abs(tx - yardTx) <= 1 && Math.abs(tz - yardTz) <= 1;
          const isSalvage = s.kind === 'salvage' || salvageNodes.some(
            (n) => n.owner === this.team && Math.abs((n.tx ?? Math.round(n.x * 0.5)) - tx) <= 1 && Math.abs((n.tz ?? Math.round(n.z * 0.5)) - tz) <= 1
          );
          anchors.push({ tx, tz, radiusTiles, isYard, isSalvage });
        }
        return anchors;
      }
    }

    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      const bDef = BUILDINGS[b.type];
      anchors.push({
        tx: b.tx + Math.floor((b.w || 1) / 2),
        tz: b.tz + Math.floor((b.h || 1) / 2),
        radiusTiles: bDef?.influenceRadius || BUILD_RADIUS_TILES,
        isYard: b.type === 'yard',
        isSalvage: false,
      });
    }

    for (let i = 0; i < salvageNodes.length; i++) {
      const n = salvageNodes[i];
      if (n.owner !== this.team) continue;
      let ntx = n.tx;
      let ntz = n.tz;
      if ((ntx === undefined || ntz === undefined) && typeof this.sim.map?.worldToTile === 'function') {
        const tile = this.sim.map.worldToTile(n.x, n.z);
        ntx = tile.tx;
        ntz = tile.tz;
      }
      if (ntx === undefined || ntz === undefined) continue;
      anchors.push({
        tx: Math.round(ntx),
        tz: Math.round(ntz),
        radiusTiles: SALVAGE_INFLUENCE_RADIUS,
        isYard: false,
        isSalvage: true,
      });
    }

    return anchors;
  }

  _footprintHasCrystals(tx, tz, w, h) {
    const amt = this.sim.crystalSim?.amount;
    if (!amt) return false;
    for (let dz = 0; dz < h; dz++) {
      const rowOff = (tz + dz) * MAP_SIZE;
      for (let dx = 0; dx < w; dx++) {
        if (amt[rowOff + tx + dx] > 0) return true;
      }
    }
    return false;
  }

  _adjacentWallCount(myBuildings, tx, tz) {
    let count = 0;
    for (let i = 0; i < myBuildings.length; i++) {
      const b = myBuildings[i];
      if (!BUILDINGS[b.type]?.isWall) continue;
      if (Math.abs(b.tx - tx) + Math.abs(b.tz - tz) === 1) count++;
    }
    return count;
  }

  findBuildSpot(type, myBuildings) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (!yard) return null;

    const homeCx = yard.tx + Math.floor((yard.w || 1) / 2);
    const homeCz = yard.tz + Math.floor((yard.h || 1) / 2);
    const isWall = Boolean(def.isWall);
    const isDefense = type === 'turret' || type === 'sam' || type === 'obelisk' || type === 'hive' || type === 'emptower';
    const isExpansionRefinery = type === 'refinery' && this.countBuildings(myBuildings, 'refinery') >= 1;

    const mapMid = MAP_SIZE * 0.5;
    const dirX = Math.sign(mapMid - homeCx);
    const dirZ = Math.sign(mapMid - homeCz);

    const anchors = this._getInfluenceAnchors(myBuildings);
    if (anchors.length === 0) return null;

    anchors.sort((a, b) => {
      if (isDefense || isExpansionRefinery) {
        if (a.isSalvage !== b.isSalvage) return a.isSalvage ? -1 : 1;
        return (b.radiusTiles || 0) - (a.radiusTiles || 0);
      }
      if (a.isYard !== b.isYard) return a.isYard ? -1 : 1;
      return Math.hypot(a.tx - homeCx, a.tz - homeCz) - Math.hypot(b.tx - homeCx, b.tz - homeCz);
    });

    this._scanId = (this._scanId + 1) >>> 0;
    if (this._scanId === 0) {
      this._scanStamp.fill(0);
      this._scanId = 1;
    }
    const stamp = this._scanId;

    let bestSpot = null;
    let bestScore = Infinity;

    for (let ai = 0; ai < anchors.length; ai++) {
      const anchor = anchors[ai];
      const acx = anchor.tx;
      const acz = anchor.tz;
      const rad = Math.ceil(anchor.radiusTiles || BUILD_RADIUS_TILES);
      const radSq = (rad + 0.5) * (rad + 0.5);

      let relayDefenseCount = 0;
      if (anchor.isSalvage && isDefense) {
        for (let bi = 0; bi < myBuildings.length; bi++) {
          const mb = myBuildings[bi];
          if (mb.type === 'turret' || mb.type === 'sam' || mb.type === 'obelisk' || mb.type === 'hive' || mb.type === 'emptower') {
            if (Math.hypot(mb.tx - acx, mb.tz - acz) <= SALVAGE_INFLUENCE_RADIUS) {
              relayDefenseCount++;
            }
          }
        }
      }

      const minDz = Math.max(-rad, -acz);
      const maxDz = Math.min(rad, MAP_SIZE - 1 - acz);
      const minDx = Math.max(-rad, -acx);
      const maxDx = Math.min(rad, MAP_SIZE - 1 - acx);

      for (let dz = minDz; dz <= maxDz; dz++) {
        const tz = acz + dz;
        const rowOff = tz * MAP_SIZE;
        const dzSq = dz * dz;
        for (let dx = minDx; dx <= maxDx; dx++) {
          if (dx * dx + dzSq > radSq) continue;
          const tx = acx + dx;
          const idx = rowOff + tx;
          if (this._scanStamp[idx] === stamp) continue;
          this._scanStamp[idx] = stamp;

          if (!this.sim.canPlaceBuilding(this.team, type, tx, tz)) continue;

          const distHome = Math.hypot(tx - homeCx, tz - homeCz);
          const distAnchor = Math.hypot(dx, dz);
          const forwardDotHome = (tx - homeCx) * dirX + (tz - homeCz) * dirZ;
          const forwardDotLocal = dx * dirX + dz * dirZ;

          let score = distHome;
          if (!isWall && !this.hasOneTileMargin(tx, tz, def.w, def.h)) score += 4.5;
          // Preserve harvestable Vitrix crystals whenever clear build ground exists
          if (this._footprintHasCrystals(tx, tz, def.w, def.h)) score += 10.0;

          if (isWall) {
            const adj = this._adjacentWallCount(myBuildings, tx, tz);
            score = Math.abs(distHome - 9.0) * 1.4 - forwardDotHome * 0.65 - adj * 5.2;
            if (adj >= 2) score += 2.5; // Encourage extending lines rather than blobs
          } else if (isDefense) {
            if (anchor.isSalvage && relayDefenseCount < 2) {
              score = Math.abs(distAnchor - 5.0) - forwardDotLocal * 0.45 - 4.0 + (score - distHome);
            } else {
              score = Math.abs(distHome - 10.0) - forwardDotHome * 0.55 + (score - distHome);
            }
          } else if (type === 'refinery') {
            if (anchor.isSalvage && isExpansionRefinery) {
              score = Math.abs(distAnchor - 5.0) - 3.0 + (score - distHome);
            } else {
              score = Math.abs(distHome - 6.0) - forwardDotHome * 0.25 + (score - distHome);
            }
          } else if (anchor.isSalvage) {
            score = distHome + 8.0 + (score - distHome);
          }

          if (score < bestScore) {
            bestScore = score;
            bestSpot = { tx, tz };
          }
        }
      }
    }

    return bestSpot;
  }

  hasOneTileMargin(tx, tz, w, h) {
    const grid = this.sim.pathfinder.buildingGrid;
    for (let z = tz - 1; z <= tz + h; z++) {
      for (let x = tx - 1; x <= tx + w; x++) {
        if (x < 0 || x >= MAP_SIZE || z < 0 || z >= MAP_SIZE) continue;
        if (x >= tx && x < tx + w && z >= tz && z < tz + h) continue;
        if (grid[z * MAP_SIZE + x]) return false;
      }
    }
    return true;
  }

  handleBuildingQueue(teamState, myBuildings, harvUnitCount = 1, combatUnitCount = 0) {
    if (teamState.readyBuilding || teamState.queues.building.length > 0) return;
    if (!this.hasBuilding(myBuildings, 'yard')) return;

    const chitin = this.isChitin(teamState);
    const easy = this.difficulty === 'easy';
    const costMult = chitin ? 0.85 : 1.0;

    const pendingPower = myBuildings
      .filter((b) => b.type === 'power' && (b.buildProgress ?? 1.0) < 1.0)
      .reduce((acc, b) => acc + (BUILDINGS[b.type]?.power || 100), 0);
    const powerMargin = (teamState.powerProduced + pendingPower) - teamState.powerConsumed;
    const hasDroidBay = this.hasBuilding(myBuildings, 'droidbay');
    const hasFactory = this.hasBuilding(myBuildings, 'factory');
    const hasRadar = this.hasBuilding(myBuildings, 'radar');
    const hasRepairBay = this.hasBuilding(myBuildings, 'repairbay');
    const hasTech = this.hasBuilding(myBuildings, 'tech');
    const hasHelipad = this.hasBuilding(myBuildings, 'helipad');
    const hasSuperweapon = this.hasBuilding(myBuildings, 'superweapon');

    const refCount = this.countBuildings(myBuildings, 'refinery');
    const extractorCount = this.countBuildings(myBuildings, 'extractor');
    const siloCount = this.countBuildings(myBuildings, 'silo');
    const wallCount = this.countBuildings(myBuildings, 'wall');
    const wallGateCount = this.countBuildings(myBuildings, 'wallgate');
    const wallTurretCount = this.countBuildings(myBuildings, 'wallturret');
    const turretCount = this.countBuildings(myBuildings, 'turret');
    const samCount = this.countBuildings(myBuildings, 'sam');
    const hiveCount = this.countBuildings(myBuildings, 'hive');
    const empCount = this.countBuildings(myBuildings, 'emptower');
    const obeliskCount = this.countBuildings(myBuildings, 'obelisk');

    const desiredRefineries = chitin ? Math.min(3, this.maxRefineries + 1) : this.maxRefineries;
    const desiredHives = chitin ? Math.max(2, Math.round(2 * this.waveScale)) : this.maxHives;
    const needAntiAir = this.usesCounters && this.observedThreats.air > 0;
    const needEmp = this.usesCounters && (this.observedThreats.swarm > 0 || this.observedThreats.air >= 2);

    let desired = null;

    if (powerMargin < 35 || (teamState.lowPower && pendingPower === 0)) {
      desired = 'power';
    } else if (!hasDroidBay) {
      desired = 'droidbay';
    } else if (refCount < 1) {
      desired = 'refinery';
    } else if (!hasFactory && (this.sim.time || 0) >= this.allowFactoryAfterSec) {
      desired = 'factory';
    } else if (extractorCount < 1 && teamState.credits >= Math.round(BUILDINGS.extractor.cost * costMult)) {
      desired = 'extractor';
    } else if (refCount < Math.min(2, desiredRefineries) && teamState.credits >= Math.round(BUILDINGS.refinery.cost * costMult)) {
      desired = 'refinery';
    } else if (!hasRadar && (this.difficulty !== 'easy' || this.sim.time > 210)) {
      desired = 'radar';
    } else if (teamState.credits >= teamState.storageCap * 0.85 && siloCount < 2) {
      desired = 'silo';
    } else if (this.maxWalls > 0 && wallCount < this.maxWalls && teamState.credits >= Math.round(BUILDINGS.wall.cost * costMult)) {
      desired = 'wall';
    } else if (this.maxWalls > 0 && wallCount >= 3 && wallGateCount < 1 && teamState.credits >= Math.round(BUILDINGS.wallgate.cost * costMult)) {
      desired = 'wallgate';
    } else if (this.maxWallTurrets > 0 && wallCount >= 2 && wallTurretCount < this.maxWallTurrets) {
      desired = 'wallturret';
    } else if (chitin && hasFactory && hasRadar && hiveCount < desiredHives && teamState.credits >= Math.round(BUILDINGS.hive.cost * costMult)) {
      desired = 'hive';
    } else if (turretCount < Math.min(2, this.maxTurrets)) {
      desired = 'turret';
    } else if (hasRadar && needEmp && empCount < 1) {
      desired = 'emptower';
    } else if (hasRadar && needAntiAir && samCount < this.maxSam + 1) {
      desired = 'sam';
    } else if (refCount < desiredRefineries && teamState.credits >= Math.round(BUILDINGS.refinery.cost * costMult)) {
      desired = 'refinery';
    } else if (!hasRepairBay && !easy && teamState.credits >= Math.round(BUILDINGS.repairbay.cost * costMult)) {
      desired = 'repairbay';
    } else if (hasRadar && empCount < 1 && !easy) {
      desired = 'emptower';
    } else if (hasFactory && hasRadar && hiveCount < desiredHives) {
      desired = 'hive';
    } else if (hasRadar && samCount < this.maxSam) {
      desired = 'sam';
    } else if (this.allowTech && !hasTech) {
      desired = 'tech';
    } else if (this.allowTech && hasTech && !hasHelipad && !easy) {
      desired = 'helipad';
    } else if (turretCount < this.maxTurrets) {
      desired = 'turret';
    } else if (this.allowTech && hasTech && obeliskCount < this.maxObelisks) {
      desired = 'obelisk';
    } else if (this.allowTech && hasTech && !hasSuperweapon && !easy && teamState.credits >= Math.round(BUILDINGS.superweapon.cost * costMult)) {
      desired = 'superweapon';
    }

    const macroSavingTypes = new Set(['power', 'droidbay', 'refinery', 'factory', 'extractor', 'radar', 'tech']);
    const needHarv2First = hasFactory && this.targetHarvesters >= 2 && harvUnitCount < 2;
    const canQueueDesired = desired && !(needHarv2First && desired !== 'power' && desired !== 'droidbay');
    if (canQueueDesired && this.sim.canQueueProduction(this.team, 'building', desired)) {
      this._savingForBuilding = null;
      this.sim.queueProduction(this.team, 'building', desired);
    } else if (desired && macroSavingTypes.has(desired) && !needHarv2First) {
      const bDef = BUILDINGS[desired];
      const coreEarly = desired === 'power' || desired === 'droidbay' || desired === 'factory' || (desired === 'refinery' && refCount < 1);
      if (bDef && this.sim.hasPrereqs(this.team, bDef.prereq) && (coreEarly || combatUnitCount >= 5)) {
        this._savingForBuilding = {
          type: desired,
          credits: Math.round(bDef.cost * costMult),
          alloy: Math.round((bDef.alloyCost || 0) * costMult),
        };
      } else {
        this._savingForBuilding = null;
      }
    } else {
      this._savingForBuilding = null;
    }
  }

  handleResearch(teamState) {
    if (!teamState.queues?.research || teamState.queues.research.length > 0) return;
    if (this.difficulty === 'easy' && this.sim.time < 90) return;
    const priority = this.isChitin(teamState) ? CHITIN_RESEARCH_PRIORITY : AI_RESEARCH_PRIORITY;
    for (let i = 0; i < priority.length; i++) {
      const id = priority[i];
      if (this.sim.canQueueResearch(this.team, id)) {
        this.sim.queueResearch(this.team, id);
        break;
      }
    }
  }

  handleUnitProduction(teamState, myBuildings, myUnits) {
    const chitin = this.isChitin(teamState);
    const hasDroidBay = this.hasBuilding(myBuildings, 'droidbay');
    const hasFactory = this.hasBuilding(myBuildings, 'factory');
    const hasRadar = this.hasBuilding(myBuildings, 'radar');
    const hasHelipad = this.hasBuilding(myBuildings, 'helipad');
    const hasTech = this.hasBuilding(myBuildings, 'tech');

    let harvCount = 0;
    let droidCount = 0;
    let rocketCount = 0;
    let purgeCount = 0;
    let scoutCount = 0;
    let flamerCount = 0;
    let tankCount = 0;
    let swarmerCount = 0;
    let empWalkerCount = 0;
    let siegeCount = 0;
    let railgunCount = 0;
    let gunshipCount = 0;

    for (let i = 0; i < myUnits.length; i++) {
      const t = myUnits[i].type;
      if (t === 'harvester') harvCount++;
      else if (t === 'droid') droidCount++;
      else if (t === 'rocket') rocketCount++;
      else if (t === 'purge') purgeCount++;
      else if (t === 'scout') scoutCount++;
      else if (t === 'flamer') flamerCount++;
      else if (t === 'tank') tankCount++;
      else if (t === 'swarmer') swarmerCount++;
      else if (t === 'empwalker') empWalkerCount++;
      else if (t === 'siege') siegeCount++;
      else if (t === 'railgun') railgunCount++;
      else if (t === 'gunship') gunshipCount++;
    }

    const desiredHarvesters = chitin ? Math.min(4, this.targetHarvesters + 1) : this.targetHarvesters;
    const needHarvesterUrgently = hasFactory && harvCount === 0;
    const combatCount = myUnits.length - harvCount;
    const scale = this.waveScale;
    const costMult = chitin ? 0.85 : 1.0;

    if (combatCount >= this.maxCombatUnits && !needHarvesterUrgently) {
      return;
    }

    if (
      this.unitProdCooldown > 0 &&
      this.unitProdTimer < this.unitProdCooldown &&
      !needHarvesterUrgently &&
      this.activeDefendingIds.size === 0
    ) {
      return;
    }

    // Reserve credits & alloy while saving for a priority macro tech building once basic garrison exists
    const isSavingForBuilding =
      this._savingForBuilding &&
      !needHarvesterUrgently &&
      this.activeDefendingIds.size === 0 &&
      combatCount >= this.minEarlyDefenders;

    const easyReserve = this.difficulty === 'easy' ? 500 : 0;
    const buildingCreditReserve = isSavingForBuilding ? this._savingForBuilding.credits : 0;
    const buildingAlloyReserve = isSavingForBuilding ? (this._savingForBuilding.alloy || 0) : 0;
    const availCredits = Math.max(0, teamState.credits - Math.max(easyReserve, buildingCreditReserve));
    const availAlloy = Math.max(0, (teamState.alloy ?? 0) - buildingAlloyReserve);
    const obs = this.usesCounters ? this.observedThreats : { air: 0, swarm: 0, heavy: 0, walls: 0 };

    let queuedAny = false;
    const tryQueueUnit = (cat, uType) => {
      if (!uType) return false;
      const uDef = UNITS[uType];
      if (!uDef) return false;
      if (uType !== 'harvester') {
        const effC = Math.round(uDef.cost * costMult);
        const effA = Math.round((uDef.alloyCost || 0) * costMult);
        if (availCredits < effC || availAlloy < effA) return false;
      }
      if (this.sim.canQueueProduction(this.team, cat, uType)) {
        if (this.sim.queueProduction(this.team, cat, uType)) {
          queuedAny = true;
          return true;
        }
      }
      return false;
    };

    if ((hasFactory || hasHelipad) && teamState.queues.vehicle.length === 0) {
      let vehType = null;
      const gunshipCap = Math.max(1, Math.round(2 * scale));
      const swarmerCap = chitin ? Math.max(3, Math.round(3 * scale)) : Math.max(1, Math.round(2 * scale));
      const flamerCap = chitin ? Math.max(2, Math.round(2.5 * scale)) : Math.max(1, Math.round(2 * scale));
      const railCap = Math.max(1, Math.round(2 * scale));
      const siegeCap = Math.max(1, Math.round(2 * scale)) + (obs.walls >= 2 ? 1 : 0);
      const tankCap = this.difficulty === 'easy' ? 2 : Math.max(3, Math.round(4 * scale));

      if (hasFactory && harvCount < desiredHarvesters && (harvCount === 0 || scoutCount + tankCount + droidCount >= 2)) {
        vehType = 'harvester';
      } else if (hasFactory && scoutCount < 1 && availCredits >= Math.round(UNITS.scout.cost * costMult)) {
        vehType = 'scout';
      } else if (obs.swarm > 0 && hasFactory && hasRadar && empWalkerCount < 2 && availCredits >= Math.round(UNITS.empwalker.cost * costMult)) {
        vehType = 'empwalker';
      } else if (obs.walls >= 2 && hasFactory && hasTech && siegeCount < siegeCap && availCredits >= Math.round(UNITS.siege.cost * costMult)) {
        vehType = 'siege';
      } else if (chitin && hasFactory && hasRadar && swarmerCount < swarmerCap && availCredits >= Math.round(UNITS.swarmer.cost * costMult)) {
        vehType = 'swarmer';
      } else if (hasHelipad && gunshipCount < gunshipCap && availCredits >= Math.round(UNITS.gunship.cost * costMult)) {
        vehType = 'gunship';
      } else if (hasFactory && hasTech && railgunCount < railCap && availCredits >= Math.round(UNITS.railgun.cost * costMult)) {
        vehType = 'railgun';
      } else if (hasFactory && hasRadar && empWalkerCount < Math.max(1, Math.round(1.4 * scale)) && availCredits >= Math.round(UNITS.empwalker.cost * costMult)) {
        vehType = 'empwalker';
      } else if (hasFactory && hasRadar && swarmerCount < swarmerCap && availCredits >= Math.round(UNITS.swarmer.cost * costMult)) {
        vehType = 'swarmer';
      } else if (hasFactory && hasTech && siegeCount < siegeCap && availCredits >= Math.round(UNITS.siege.cost * costMult)) {
        vehType = 'siege';
      } else if (hasFactory && flamerCount < flamerCap && availCredits >= Math.round(UNITS.flamer.cost * costMult)) {
        vehType = 'flamer';
      } else if (hasFactory && (tankCount < tankCap || (this.difficulty !== 'easy' && this.sim.rng.next() < 0.6))) {
        vehType = 'tank';
      } else if (hasFactory && scoutCount < 2) {
        vehType = 'scout';
      } else if (hasHelipad && availCredits >= Math.round(UNITS.gunship.cost * costMult) && this.sim.rng.next() < 0.35) {
        vehType = 'gunship';
      } else if (hasFactory && this.difficulty !== 'easy') {
        vehType = chitin && hasRadar && this.sim.rng.next() < 0.4 ? 'swarmer' : 'tank';
      } else if (hasHelipad && this.difficulty !== 'easy') {
        vehType = 'gunship';
      }

      tryQueueUnit('vehicle', vehType);
    }

    if (hasDroidBay && teamState.queues.droid.length === 0 && !needHarvesterUrgently && combatCount < this.maxCombatUnits) {
      let droidType = null;
      const easy = this.difficulty === 'easy';
      const purgeTargetEarly = easy ? 0 : chitin ? Math.max(4, Math.round(4 * scale)) : Math.max(2, Math.round(3 * scale));
      const purgeCap = easy ? 0 : chitin ? Math.max(6, Math.round(7 * scale)) : Math.max(4, Math.round(6 * scale));
      const droidCap = easy ? 4 : chitin ? Math.max(6, Math.round(8 * scale)) : Math.max(4, Math.round(5 * scale));
      const rocketCap = easy ? 2 : (obs.air > 0 ? 2 : 0) + (chitin ? Math.max(4, Math.round(6 * scale)) : Math.max(3, Math.round(5 * scale)));

      if (hasTech && purgeCount < purgeTargetEarly && availCredits >= Math.round(UNITS.purge.cost * costMult)) {
        droidType = 'purge';
      } else if (obs.air > 0 && rocketCount < rocketCap) {
        droidType = 'rocket';
      } else if (chitin && droidCount < Math.max(4, Math.round(5 * scale))) {
        droidType = 'droid';
      } else if (rocketCount < (easy ? 1 : Math.max(2, Math.round(3 * scale)))) {
        droidType = 'rocket';
      } else if (droidCount < droidCap) {
        droidType = 'droid';
      } else if (rocketCount < rocketCap) {
        droidType = 'rocket';
      } else if (hasTech && purgeCount < purgeCap) {
        droidType = 'purge';
      }

      tryQueueUnit('droid', droidType);
    }

    if (queuedAny) {
      this.unitProdTimer = 0;
    }
  }

  handlePowers(teamState, myBuildings, fog) {
    if (!this.usesPowers || !teamState.powerCooldowns) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const homeX = anchor ? anchor.x : WORLD_SIZE * 0.5;
    const homeZ = anchor ? anchor.z : WORLD_SIZE * 0.5;

    if (
      this.hasBuilding(myBuildings, 'radar') &&
      teamState.powerCooldowns.recon_sweep <= 0 &&
      this.sim.time >= 18
    ) {
      // Cast Sat-Scan legitimately at unexplored sectors or contested Salvage Relays
      const reconTarget = this._pickUnexploredSector(fog, homeX, homeZ, true);
      const tx = reconTarget ? reconTarget.x : WORLD_SIZE * 0.5;
      const tz = reconTarget ? reconTarget.z : WORLD_SIZE * 0.5;
      this.sim.castPower(this.team, 'recon_sweep', tx, tz);
    }

    if (
      this.hasBuilding(myBuildings, 'emptower') &&
      (teamState.powerCooldowns.emp_shockwave || 0) <= 0
    ) {
      // Target ONLY visible high-value threats
      let targetUnit = null;
      let bestDist = Infinity;
      for (const rec of this.knownEnemyUnits.values()) {
        if (!rec.flying && rec.type !== 'swarmer' && rec.type !== 'railgun') continue;
        if (fog && !fog.isWorldVisible(rec.x, rec.z)) continue;
        const d = Math.hypot(rec.x - homeX, rec.z - homeZ);
        if (d < bestDist) {
          bestDist = d;
          targetUnit = rec;
        }
      }
      if (targetUnit) {
        this.sim.castPower(this.team, 'emp_shockwave', targetUnit.x, targetUnit.z);
      }
    }

    if (
      this.hasBuilding(myBuildings, 'superweapon') &&
      !teamState.lowPower &&
      teamState.powerCooldowns.catalyst_strike <= 0 &&
      this.sim.time >= 75 &&
      this.knownEnemyBuildings.size > 0
    ) {
      // Target ONLY previously scouted enemy buildings
      let best = null;
      let bestScore = -Infinity;
      for (const rec of this.knownEnemyBuildings.values()) {
        const val = rec.type === 'superweapon' ? 40 : rec.type === 'tech' ? 30 : rec.type === 'factory' ? 25 : 10;
        const distPen = Math.hypot(rec.x - homeX, rec.z - homeZ) * 0.1;
        if (val - distPen > bestScore) {
          bestScore = val - distPen;
          best = rec;
        }
      }
      if (best) {
        this.sim.castPower(this.team, 'catalyst_strike', best.x, best.z);
      }
    }
  }

  handleDefense(myBuildings, myUnits, fog) {
    if (this.knownEnemyUnits.size === 0) {
      this.activeDefendingIds.clear();
      return;
    }

    let threat = null;
    let bestThreatDist = Infinity;

    for (const e of this.knownEnemyUnits.values()) {
      if (fog && !fog.isWorldVisible(e.x, e.z)) continue;
      for (let j = 0; j < myBuildings.length; j++) {
        const b = myBuildings[j];
        const d = Math.hypot(e.x - b.x, e.z - b.z);
        if (d < 26 && d < bestThreatDist) {
          bestThreatDist = d;
          threat = e;
        }
      }
    }

    if (!threat) {
      for (let i = 0; i < myUnits.length; i++) {
        const h = myUnits[i];
        if (h.type !== 'harvester') continue;
        for (const e of this.knownEnemyUnits.values()) {
          if (fog && !fog.isWorldVisible(e.x, e.z)) continue;
          const d = Math.hypot(e.x - h.x, e.z - h.z);
          if (d < 16 && d < bestThreatDist) {
            bestThreatDist = d;
            threat = e;
          }
        }
      }
    }

    if (!threat) {
      this.activeDefendingIds.clear();
      return;
    }

    const defenders = [];
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type === 'harvester' || !u.weapon) continue;
      if (this.retreatingUnitIds.has(u.id)) continue;
      if (threat.flying && !u.weapon.canHitAir) continue;
      if (u.state === 'IDLE' || this.activeDefendingIds.has(u.id)) {
        defenders.push(u.id);
        this.activeDefendingIds.add(u.id);
      }
    }

    if (defenders.length > 0) {
      this.sim.issueMove(defenders, threat.x, threat.z, { attackMove: true });
    }
  }

  handleRetreatMicro(myBuildings, myUnits) {
    if (!this.usesRetreatMicro) return;
    const depot = myBuildings.find(
      (b) => b.type === 'repairbay' && (b.buildProgress ?? 1.0) >= 1.0 && !b.poweredOff
    );
    if (!depot) {
      this.retreatingUnitIds.clear();
      return;
    }
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (!u || u.category !== 'vehicle' || u.type === 'harvester' || u.flying) continue;
      const frac = u.hp / Math.max(1, u.maxHp);
      if (this.retreatingUnitIds.has(u.id)) {
        if (frac >= 0.78) {
          this.retreatingUnitIds.delete(u.id);
        }
      } else if (frac < 0.35 && u.type !== 'scout') {
        this.retreatingUnitIds.add(u.id);
        this.activeDefendingIds.delete(u.id);
        this.sim.issueMove([u.id], depot.x, depot.z, { attackMove: false });
      }
    }
  }

  handleScouting(teamState, myBuildings, myUnits, fog) {
    // Respect early opening scout grace period before dispatching forward scouts
    if (this.sim.time < this._getScoutGraceSec(teamState)) {
      this.scoutTimer = 0;
      return;
    }
    if (this.scoutTimer < this.scoutInterval) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const homeX = anchor ? anchor.x : WORLD_SIZE * 0.5;
    const homeZ = anchor ? anchor.z : WORLD_SIZE * 0.5;

    let candidate = myUnits.find(
      (u) => u.type === 'scout' && u.state === 'IDLE' && !this.activeDefendingIds.has(u.id)
    );
    if (!candidate && this.difficulty !== 'easy' && myUnits.length >= 4) {
      candidate = myUnits.find(
        (u) => u.type === 'droid' && u.state === 'IDLE' && !this.activeDefendingIds.has(u.id)
      );
    }
    if (!candidate) return;

    const pt = this._pickUnexploredSector(fog, homeX, homeZ, this.capturesRelays);
    if (!pt) return;
    this.scoutTimer = 0;
    this.scoutingUnitIds.add(candidate.id);
    this.sim.issueMove([candidate.id], pt.x, pt.z, { attackMove: true });
  }

  handleAttackWaves(teamState, myBuildings, myUnits, fog) {
    const chitin = this.isChitin(teamState);
    const gracePeriod = this._getGracePeriodSec(teamState);

    if (this.sim.time < gracePeriod) {
      this.waveTimer = 0;
      return;
    }

    const idleAttackers = [];
    let rallyingHeavy = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type === 'harvester' || !u.weapon) continue;
      if (this.activeDefendingIds.has(u.id) || this.retreatingUnitIds.has(u.id)) continue;
      if (u.state === 'IDLE') {
        idleAttackers.push(u);
      } else if (u.state === 'ATTACK_MOVE' && u.type !== 'scout') {
        rallyingHeavy++;
      }
    }

    const garrisonReserve = (this.difficulty === 'easy' || idleAttackers.length >= 6) ? (chitin ? 1 : 2) : 1;
    if (idleAttackers.length <= garrisonReserve) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    let homeX = WORLD_SIZE * 0.5;
    let homeZ = WORLD_SIZE * 0.5;
    if (anchor) {
      homeX = anchor.x;
      homeZ = anchor.z;
    } else if (this.sim.map?.spawns?.[this.team] && typeof this.sim.map.tileToWorld === 'function') {
      const sp = this.sim.map.spawns[this.team];
      const w = this.sim.map.tileToWorld(sp.tx, sp.tz);
      homeX = w.x;
      homeZ = w.z;
    }

    idleAttackers.sort(
      (a, b) => Math.hypot(b.x - homeX, b.z - homeZ) - Math.hypot(a.x - homeX, a.z - homeZ)
    );
    let squad = idleAttackers.slice(0, idleAttackers.length - garrisonReserve);
    if (this.difficulty === 'easy' && squad.length > 4) {
      squad = squad.slice(0, 4);
    }

    const effectiveWaveSize = chitin ? this.waveSize + 1 : this.waveSize;
    const effectiveWaveInterval = chitin
      ? Math.max(18, Math.round(this.waveCooldownSec * 0.85))
      : this.waveCooldownSec;

    const hasHeavyOrDroid = squad.some(
      (u) =>
        u.type === 'tank' ||
        u.type === 'swarmer' ||
        u.type === 'empwalker' ||
        u.type === 'railgun' ||
        u.type === 'siege' ||
        u.type === 'flamer' ||
        u.type === 'gunship' ||
        u.type === 'droid' ||
        u.type === 'rocket' ||
        u.type === 'purge'
    );
    if (!hasHeavyOrDroid && this.waveTimer < effectiveWaveInterval * 1.5) {
      return;
    }

    if (rallyingHeavy > 0 && squad.length < effectiveWaveSize + 2 && this.waveTimer < effectiveWaveInterval) {
      return;
    }

    // Select targets ONLY from Fog-of-War known/visible intel (or explore if enemy base is still unspotted)
    const knownHarvesters = [];
    for (const rec of this.knownEnemyUnits.values()) {
      if (rec.type === 'harvester') knownHarvesters.push(rec);
    }

    const earlyHarassReady =
      this.allowEarlyHarass &&
      this.sim.time >= gracePeriod &&
      this.sim.time < gracePeriod + 55 &&
      squad.length >= 2 &&
      (knownHarvesters.length > 0 || this.knownEnemyBuildings.size > 0);

    // Prevent back-to-back wave spam on Easy by requiring waveCooldownSec between waves
    const minSpacing = this.difficulty === 'easy' ? effectiveWaveInterval : 14;
    const spacedReady = this.waveTimer >= minSpacing && squad.length >= effectiveWaveSize;
    const timerReady = this.waveTimer >= effectiveWaveInterval && squad.length >= 3;
    const ready = earlyHarassReady || spacedReady || timerReady;

    if (!ready) return;

    const anchorUnits = squad.filter((u) => u.type !== 'scout' && !u.flying);
    const centerPool = anchorUnits.length > 0 ? anchorUnits : squad;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < centerPool.length; i++) {
      cx += centerPool[i].x;
      cz += centerPool[i].z;
    }
    cx /= centerPool.length;
    cz /= centerPool.length;

    let maxSpread = 0;
    for (let i = 0; i < squad.length; i++) {
      const d = Math.hypot(squad[i].x - cx, squad[i].z - cz);
      if (d > maxSpread) maxSpread = d;
    }

    if (maxSpread > 10.0 && this.stagingTicks < 10) {
      this.stagingTicks++;
      this.sim.issueMove(squad.map((u) => u.id), cx, cz, { attackMove: true });
      return;
    }
    this.stagingTicks = 0;

    let target = null;
    const harvRaidChance = chitin ? Math.max(this.harvRaidChance, 0.35) : this.harvRaidChance;

    if (knownHarvesters.length > 0 && this.sim.rng.next() < harvRaidChance) {
      let bestD = Infinity;
      for (let i = 0; i < knownHarvesters.length; i++) {
        const h = knownHarvesters[i];
        const d = Math.hypot(h.x - cx, h.z - cz);
        if (d < bestD) {
          bestD = d;
          target = h;
        }
      }
    } else if (this.capturesRelays && this.sim.salvageNodes?.length && this.sim.rng.next() < (chitin ? 0.28 : 0.18)) {
      const unclaimed = this.sim.salvageNodes.filter(
        (n) => n.owner !== this.team && (n.owner < 0 || this.isEnemy(n.owner))
      );
      if (unclaimed.length > 0) {
        unclaimed.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
        target = unclaimed[0];
      }
    }

    if (!target && this.knownEnemyBuildings.size > 0) {
      let bestD = Infinity;
      for (const b of this.knownEnemyBuildings.values()) {
        const d = Math.hypot(b.x - cx, b.z - cz);
        if (d < bestD) {
          bestD = d;
          target = b;
        }
      }
    }

    if (!target && this.knownEnemyUnits.size > 0) {
      let bestD = Infinity;
      for (const u of this.knownEnemyUnits.values()) {
        const d = Math.hypot(u.x - cx, u.z - cz);
        if (d < bestD) {
          bestD = d;
          target = u;
        }
      }
    }

    // Legitimate search-and-destroy into unexplored map sectors / Salvage Relays when enemy hasn't been spotted yet
    if (!target) {
      target = this._pickUnexploredSector(fog, homeX, homeZ, this.capturesRelays);
    }

    if (!target) return;
    this.waveTimer = 0;
    const ids = squad.map((u) => u.id);
    this.sim.issueMove(ids, target.x, target.z, { attackMove: true });
  }
}

export const AIController = AICommander;
