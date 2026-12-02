/**
 * Skirmish AI Commander ('easy' | 'normal' | 'hard' | 'brutal'):
 * - Multi-team (2..6 players) & alliance-aware target selection
 * - Economy, storage & power grid management scaled by AI_DIFFICULTIES
 * - Full 3-tier base expansion (radar, repairbay, sam, hive, emptower, helipad, superweapon)
 * - Research upgrade progression & faction-specific personalities (Chitin bio-swarm!)
 * - Mixed-arms unit production, commander powers, base defense & coordinated attack waves
 */

import { MAP_SIZE, WORLD_SIZE } from '../engine/math.js';
import {
  AI_DIFFICULTIES,
  BUILDINGS,
  BUILD_RADIUS_TILES,
  SALVAGE_INFLUENCE_RADIUS,
} from './config.js';

const AI_RESEARCH_PRIORITY = [
  'upg_rad_shield',
  'upg_armor_hp',
  'upg_sat_optics',
  'upg_voltaic_ammo',
  'upg_sensors',
  'upg_ai_telemetry',
  'upg_swarm_ai',
  'upg_harv_boost',
  'upg_power_grid',
];

// Chitin Covenant is inherently Vitrix-immune, so it prioritizes swarm & economy upgrades first.
const CHITIN_RESEARCH_PRIORITY = [
  'upg_harv_boost',
  'upg_swarm_ai',
  'upg_armor_hp',
  'upg_voltaic_ammo',
  'upg_ai_telemetry',
  'upg_sat_optics',
  'upg_sensors',
  'upg_power_grid',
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

    this.incomeMult = this.diffConfig.incomeMult;
    this.buildRateMult = this.diffConfig.buildRateMult;
    this.waveScale = this.diffConfig.waveScale;

    this.thinkInterval = this.diffConfig.thinkInterval;
    // Stagger initial think offset per team so 6-player matches spread AI work smoothly
    this.thinkTimer = ((this.team % 6) * 0.13) % Math.max(0.2, this.thinkInterval);
    this.waveTimer = 0;
    this.stagingTicks = 0;

    this.targetHarvesters =
      this.difficulty === 'easy' ? 1
      : this.difficulty === 'normal' ? 2
      : 3;
    this.waveSize = Math.max(3, Math.round(5 * this.waveScale));
    this.waveMaxInterval = Math.max(24, Math.round(45 / Math.sqrt(this.waveScale)));
    this.maxTurrets = Math.max(1, Math.round(3 * this.waveScale));
    this.maxSam = Math.max(1, Math.round(1.2 * this.waveScale));
    this.maxObelisks = this.difficulty === 'easy' ? 0 : Math.max(1, Math.round(1.2 * this.waveScale));
    this.maxHives = Math.max(1, Math.round(1.2 * this.waveScale));
    this.maxRefineries =
      this.difficulty === 'easy' ? 1
      : this.difficulty === 'brutal' ? 3
      : 2;

    this.activeDefendingIds = new Set();
    this._scanStamp = new Uint32Array(MAP_SIZE * MAP_SIZE);
    this._scanId = 0;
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

  applyDifficultyScaling(teamState, dt) {
    if (!teamState || teamState.simAppliesDifficultyMults) return;

    // Economy stipend scaling for Hard / Brutal (Normal = 1.0x, Easy handled via conservative expansion & slower build rate)
    if (this.incomeMult > 1.0) {
      const extraFactor = this.incomeMult - 1.0;
      const creditBonus = extraFactor * 18.0 * dt;
      const cap = teamState.storageCap || 2000;
      if (teamState.credits < cap) {
        teamState.credits = Math.min(cap, teamState.credits + creditBonus);
      }
      teamState.alloy = (teamState.alloy ?? 0) + extraFactor * 2.5 * dt;
    }

    // Production speed scaling across active queues without double-completing items
    if (this.buildRateMult !== 1.0 && teamState.queues) {
      const pf = teamState.powerFactor ?? 1.0;
      const delta = (this.buildRateMult - 1.0) * dt * pf;
      const queueNames = ['building', 'droid', 'vehicle', 'research'];
      for (let i = 0; i < queueNames.length; i++) {
        const q = teamState.queues[queueNames[i]];
        if (!q || q.length === 0) continue;
        const item = q[0];
        if (!item || typeof item.progress !== 'number' || typeof item.buildTime !== 'number') continue;
        if (delta > 0) {
          const capProgress = Math.max(0, item.buildTime - 0.01);
          if (item.progress < capProgress) {
            item.progress = Math.min(capProgress, item.progress + delta);
          }
        } else {
          item.progress = Math.max(0, item.progress + delta);
        }
      }
    }
  }

  update(dt) {
    if (!this.sim || this.sim.gameOver) return;

    const teamState = this.sim.teams?.[this.team];
    if (!teamState || teamState.defeated) return;

    this.applyDifficultyScaling(teamState, dt);

    this.thinkTimer += dt;
    this.waveTimer += dt;
    if (this.thinkTimer < this.thinkInterval) return;
    this.thinkTimer = 0;

    const myBuildings = this.sim.buildings.filter((b) => b.team === this.team && b.hp > 0);
    if (myBuildings.length === 0) return;

    const myUnits = this.sim.units.filter((u) => u.team === this.team && u.hp > 0);

    this.handleBuildingPlacement(teamState, myBuildings);
    this.handleBuildingQueue(teamState, myBuildings);
    this.handleResearch(teamState);
    this.handleUnitProduction(teamState, myBuildings, myUnits);
    this.handlePowers(teamState, myBuildings);
    this.handleDefense(myBuildings, myUnits);
    this.handleAttackWaves(teamState, myBuildings, myUnits);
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

  findBuildSpot(type, myBuildings) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const yard = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (!yard) return null;

    const homeCx = yard.tx + Math.floor((yard.w || 1) / 2);
    const homeCz = yard.tz + Math.floor((yard.h || 1) / 2);
    const isDefense = type === 'turret' || type === 'sam' || type === 'obelisk' || type === 'hive' || type === 'emptower';
    const isExpansionRefinery = type === 'refinery' && this.countBuildings(myBuildings, 'refinery') >= 1;

    const mapMid = MAP_SIZE * 0.5;
    const dirX = Math.sign(mapMid - homeCx);
    const dirZ = Math.sign(mapMid - homeCz);

    const anchors = this._getInfluenceAnchors(myBuildings);
    if (anchors.length === 0) return null;

    // Order anchors so Yard is checked first for core base, and Salvage Relays / forward structures for outposts
    anchors.sort((a, b) => {
      if (isDefense || isExpansionRefinery) {
        if (a.isSalvage !== b.isSalvage) return a.isSalvage ? -1 : 1;
        return (b.radiusTiles || 0) - (a.radiusTiles || 0);
      }
      if (a.isYard !== b.isYard) return a.isYard ? -1 : 1;
      return Math.hypot(a.tx - homeCx, a.tz - homeCz) - Math.hypot(b.tx - homeCx, b.tz - homeCz);
    });

    // Advance dedupe stamp (wrap safely)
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

      // Count nearby existing defenses around a Salvage Relay so AI fortifies captured relays without over-stacking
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
          if (!this.hasOneTileMargin(tx, tz, def.w, def.h)) score += 4.5;

          if (isDefense) {
            if (anchor.isSalvage && relayDefenseCount < 2) {
              // Fortify captured forward Salvage Relays along the perimeter
              score = Math.abs(distAnchor - 5.0) - forwardDotLocal * 0.45 - 4.0;
            } else {
              score = Math.abs(distHome - 10.0) - forwardDotHome * 0.55;
            }
          } else if (type === 'refinery') {
            if (anchor.isSalvage && isExpansionRefinery) {
              score = Math.abs(distAnchor - 5.0) - 3.0;
            } else {
              score = Math.abs(distHome - 6.0) - forwardDotHome * 0.25;
            }
          } else if (anchor.isSalvage) {
            // Keep non-outpost tech/power buildings closer to main base unless main base is full
            score = distHome + 8.0;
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

  handleBuildingQueue(teamState, myBuildings) {
    if (teamState.readyBuilding || teamState.queues.building.length > 0) return;
    if (!this.hasBuilding(myBuildings, 'yard')) return;

    const chitin = this.isChitin(teamState);
    const easy = this.difficulty === 'easy';

    const powerMargin = teamState.powerProduced - teamState.powerConsumed;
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
    const turretCount = this.countBuildings(myBuildings, 'turret');
    const samCount = this.countBuildings(myBuildings, 'sam');
    const hiveCount = this.countBuildings(myBuildings, 'hive');
    const empCount = this.countBuildings(myBuildings, 'emptower');
    const obeliskCount = this.countBuildings(myBuildings, 'obelisk');

    const desiredRefineries = chitin ? Math.min(3, this.maxRefineries + 1) : this.maxRefineries;
    const desiredHives = chitin ? Math.max(2, Math.round(2 * this.waveScale)) : this.maxHives;

    let desired = null;

    if (powerMargin < 45 || teamState.lowPower) {
      desired = 'power';
    } else if (!hasDroidBay) {
      desired = 'droidbay';
    } else if (refCount < 1) {
      desired = 'refinery';
    } else if (chitin && refCount < Math.min(2, desiredRefineries) && teamState.credits >= 720) {
      // Chitin expands Vitrix harvesting early to fuel constant bio-swarm waves
      desired = 'refinery';
    } else if (extractorCount < 1 && teamState.credits >= 480) {
      desired = 'extractor';
    } else if (!hasFactory) {
      desired = 'factory';
    } else if (!hasRadar) {
      desired = 'radar';
    } else if (teamState.credits >= teamState.storageCap * 0.85 && siloCount < 2) {
      desired = 'silo';
    } else if (chitin && hasFactory && hasRadar && hiveCount < desiredHives && teamState.credits >= 640) {
      // Chitin rushes Swarm Hive Turrets ahead of conventional fortifications
      desired = 'hive';
    } else if (turretCount < Math.min(2, this.maxTurrets)) {
      desired = 'turret';
    } else if (refCount < desiredRefineries && teamState.credits >= (chitin ? 765 : 900)) {
      desired = 'refinery';
    } else if (!hasRepairBay && !easy && teamState.credits >= 700) {
      desired = 'repairbay';
    } else if (hasRadar && empCount < 1 && !easy && teamState.credits >= 700) {
      desired = 'emptower';
    } else if (hasFactory && hasRadar && hiveCount < desiredHives && teamState.credits >= 750) {
      desired = 'hive';
    } else if (hasRadar && samCount < this.maxSam) {
      desired = 'sam';
    } else if (!hasTech && (!easy || this.sim.time > 180)) {
      desired = 'tech';
    } else if (hasTech && !hasHelipad && !easy) {
      desired = 'helipad';
    } else if (turretCount < this.maxTurrets) {
      desired = 'turret';
    } else if (hasTech && obeliskCount < this.maxObelisks) {
      desired = 'obelisk';
    } else if (hasTech && !hasSuperweapon && !easy && teamState.credits >= (chitin ? 1870 : 2200)) {
      desired = 'superweapon';
    }

    if (desired && this.sim.canQueueProduction(this.team, 'building', desired)) {
      this.sim.queueProduction(this.team, 'building', desired);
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
    const scale = this.waveScale;

    // Easy AI maintains a light credit reserve so it does not spam nonstop
    const easyReserve = this.difficulty === 'easy' ? 350 : 0;
    const availCredits = Math.max(0, teamState.credits - easyReserve);

    if ((hasFactory || hasHelipad) && teamState.queues.vehicle.length === 0) {
      let vehType = null;
      const gunshipCap = Math.max(1, Math.round(2 * scale));
      const swarmerCap = chitin ? Math.max(3, Math.round(3 * scale)) : Math.max(1, Math.round(2 * scale));
      const flamerCap = chitin ? Math.max(2, Math.round(2.5 * scale)) : Math.max(1, Math.round(2 * scale));
      const railCap = Math.max(1, Math.round(2 * scale));
      const siegeCap = Math.max(1, Math.round(2 * scale));

      if (hasFactory && harvCount < desiredHarvesters && (harvCount === 0 || tankCount + flamerCount + swarmerCount >= 1)) {
        vehType = 'harvester';
      } else if (chitin && hasFactory && hasRadar && swarmerCount < swarmerCap && availCredits >= 680) {
        // Chitin leans heavily into Hive Carriers (swarmer) for aerial/ground drone saturation
        vehType = 'swarmer';
      } else if (hasHelipad && gunshipCount < gunshipCap && availCredits >= (chitin ? 765 : 900)) {
        vehType = 'gunship';
      } else if (hasFactory && hasTech && railgunCount < railCap && availCredits >= (chitin ? 1060 : 1250)) {
        vehType = 'railgun';
      } else if (hasFactory && hasRadar && empWalkerCount < Math.max(1, Math.round(1.6 * scale)) && availCredits >= (chitin ? 610 : 720)) {
        vehType = 'empwalker';
      } else if (hasFactory && hasRadar && swarmerCount < swarmerCap && availCredits >= (chitin ? 700 : 820)) {
        vehType = 'swarmer';
      } else if (hasFactory && hasTech && siegeCount < siegeCap && availCredits >= (chitin ? 980 : 1150)) {
        vehType = 'siege';
      } else if (hasFactory && flamerCount < flamerCap && availCredits >= (chitin ? 490 : 580)) {
        vehType = 'flamer';
      } else if (chitin && hasFactory && scoutCount < Math.max(2, Math.round(3 * scale)) && this.sim.rng.next() < 0.45) {
        vehType = 'scout';
      } else if (hasFactory && (tankCount < Math.max(3, Math.round(4 * scale)) || this.sim.rng.next() < 0.55)) {
        vehType = 'tank';
      } else if (hasFactory && scoutCount < 2) {
        vehType = 'scout';
      } else if (hasHelipad && availCredits >= (chitin ? 765 : 900) && this.sim.rng.next() < 0.35) {
        vehType = 'gunship';
      } else if (hasFactory) {
        vehType = chitin && hasRadar && this.sim.rng.next() < 0.4 ? 'swarmer' : 'tank';
      } else if (hasHelipad) {
        vehType = 'gunship';
      }

      if (vehType && this.sim.canQueueProduction(this.team, 'vehicle', vehType)) {
        this.sim.queueProduction(this.team, 'vehicle', vehType);
      }
    }

    if (hasDroidBay && teamState.queues.droid.length === 0 && !needHarvesterUrgently) {
      let droidType = null;
      const purgeTargetEarly = chitin ? Math.max(4, Math.round(4 * scale)) : Math.max(2, Math.round(3 * scale));
      const purgeCap = chitin ? Math.max(6, Math.round(7 * scale)) : Math.max(4, Math.round(6 * scale));
      const droidCap = chitin ? Math.max(6, Math.round(8 * scale)) : Math.max(4, Math.round(5 * scale));
      const rocketCap = chitin ? Math.max(4, Math.round(6 * scale)) : Math.max(3, Math.round(5 * scale));

      if (hasTech && purgeCount < purgeTargetEarly && availCredits >= (chitin ? 270 : 320)) {
        droidType = 'purge';
      } else if (chitin && droidCount < Math.max(4, Math.round(5 * scale))) {
        // Chitin opens fast with swarming Enforcer Droids that heal on Vitrix fields
        droidType = 'droid';
      } else if (rocketCount < Math.max(2, Math.round(3 * scale))) {
        droidType = 'rocket';
      } else if (droidCount < droidCap) {
        droidType = 'droid';
      } else if (rocketCount < rocketCap) {
        droidType = 'rocket';
      } else if (hasTech && purgeCount < purgeCap) {
        droidType = 'purge';
      }

      if (droidType && this.sim.canQueueProduction(this.team, 'droid', droidType)) {
        this.sim.queueProduction(this.team, 'droid', droidType);
      }
    }
  }

  handlePowers(teamState, myBuildings) {
    if (!teamState.powerCooldowns) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const homeX = anchor ? anchor.x : WORLD_SIZE * 0.5;
    const homeZ = anchor ? anchor.z : WORLD_SIZE * 0.5;

    if (
      this.hasBuilding(myBuildings, 'radar') &&
      teamState.powerCooldowns.recon_sweep <= 0 &&
      this.sim.time >= 18
    ) {
      const enemyBld = this._findNearestEnemyBuilding(homeX, homeZ);
      const tx = enemyBld ? enemyBld.x : WORLD_SIZE * 0.5;
      const tz = enemyBld ? enemyBld.z : WORLD_SIZE * 0.5;
      this.sim.castPower(this.team, 'recon_sweep', tx, tz);
    }

    if (
      this.hasBuilding(myBuildings, 'emptower') &&
      (teamState.powerCooldowns.emp_shockwave || 0) <= 0
    ) {
      let targetUnit = null;
      let bestDist = Infinity;
      for (let i = 0; i < this.sim.units.length; i++) {
        const u = this.sim.units[i];
        if (!this.isEnemy(u.team) || u.hp <= 0) continue;
        if (!u.flying && u.type !== 'swarmer' && u.type !== 'railgun') continue;
        const d = Math.hypot(u.x - homeX, u.z - homeZ);
        if (d < bestDist) {
          bestDist = d;
          targetUnit = u;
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
      this.sim.time >= 75
    ) {
      const enemyTarget =
        this._findNearestEnemyBuilding(homeX, homeZ, true) ||
        this._findNearestEnemyBuilding(homeX, homeZ, false);
      if (enemyTarget) {
        this.sim.castPower(this.team, 'catalyst_strike', enemyTarget.x, enemyTarget.z);
      }
    }
  }

  _findNearestEnemyBuilding(refX, refZ, excludeYard = false) {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.sim.buildings.length; i++) {
      const b = this.sim.buildings[i];
      if (!this.isEnemy(b.team) || b.hp <= 0) continue;
      if (excludeYard && b.type === 'yard') continue;
      const d = Math.hypot(b.x - refX, b.z - refZ);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  handleDefense(myBuildings, myUnits) {
    const enemies = this.sim.units.filter((u) => this.isEnemy(u.team) && u.hp > 0);
    if (enemies.length === 0) {
      this.activeDefendingIds.clear();
      return;
    }

    let threat = null;
    let bestThreatDist = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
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
        for (let j = 0; j < enemies.length; j++) {
          const e = enemies[j];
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

  handleAttackWaves(teamState, myBuildings, myUnits) {
    const chitin = this.isChitin(teamState);
    const baseGrace =
      this.difficulty === 'easy' ? 105
      : this.difficulty === 'normal' ? 75
      : this.difficulty === 'hard' ? 60
      : 48;
    const gracePeriod = chitin ? Math.round(baseGrace * 0.76) : baseGrace;

    if (this.sim.time < gracePeriod) {
      this.waveTimer = 0;
      return;
    }

    const idleAttackers = [];
    let rallyingHeavy = 0;
    for (let i = 0; i < myUnits.length; i++) {
      const u = myUnits[i];
      if (u.type === 'harvester' || !u.weapon) continue;
      if (this.activeDefendingIds.has(u.id)) continue;
      if (u.state === 'IDLE') {
        idleAttackers.push(u);
      } else if (u.state === 'ATTACK_MOVE' && u.type !== 'scout') {
        rallyingHeavy++;
      }
    }

    const garrisonReserve = chitin ? 1 : 2;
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
    const squad = idleAttackers.slice(0, idleAttackers.length - garrisonReserve);

    const effectiveWaveSize = chitin ? this.waveSize + 1 : this.waveSize;
    const effectiveWaveInterval = chitin
      ? Math.max(18, Math.round(this.waveMaxInterval * 0.78))
      : this.waveMaxInterval;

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

    const ready =
      squad.length >= effectiveWaveSize ||
      (this.waveTimer >= effectiveWaveInterval && squad.length >= 3);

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

    const enemyBuildings = this.sim.buildings.filter((b) => this.isEnemy(b.team) && b.hp > 0);
    const enemyHarvesters = this.sim.units.filter(
      (u) => this.isEnemy(u.team) && u.hp > 0 && u.type === 'harvester'
    );

    let target = null;
    const harvRaidChance = chitin ? 0.45 : 0.30;

    if (enemyHarvesters.length > 0 && this.sim.rng.next() < harvRaidChance) {
      // Pick closest hostile harvester so multi-player FFA raids stay spatially natural
      let bestD = Infinity;
      for (let i = 0; i < enemyHarvesters.length; i++) {
        const h = enemyHarvesters[i];
        const d = Math.hypot(h.x - cx, h.z - cz);
        if (d < bestD) {
          bestD = d;
          target = h;
        }
      }
    } else if (chitin && this.sim.salvageNodes?.length && this.sim.rng.next() < 0.22) {
      // Chitin aggressively contests map control & Vitrix expansion relays
      const unclaimed = this.sim.salvageNodes.filter((n) => n.owner !== this.team && (n.owner < 0 || this.isEnemy(n.owner)));
      if (unclaimed.length > 0) {
        unclaimed.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
        target = unclaimed[0];
      }
    }

    if (!target && enemyBuildings.length > 0) {
      let bestD = Infinity;
      for (let i = 0; i < enemyBuildings.length; i++) {
        const b = enemyBuildings[i];
        const d = Math.hypot(b.x - cx, b.z - cz);
        if (d < bestD) {
          bestD = d;
          target = b;
        }
      }
    }

    if (!target) {
      const enemyUnits = this.sim.units.filter((u) => this.isEnemy(u.team) && u.hp > 0);
      if (enemyUnits.length > 0) {
        let bestD = Infinity;
        for (let i = 0; i < enemyUnits.length; i++) {
          const u = enemyUnits[i];
          const d = Math.hypot(u.x - cx, u.z - cz);
          if (d < bestD) {
            bestD = d;
            target = u;
          }
        }
      }
    }

    // Occasionally contest a neutral or enemy-held Salvage Relay
    if (!target && this.sim.salvageNodes?.length) {
      const unclaimed = this.sim.salvageNodes.filter((n) => n.owner !== this.team && (n.owner < 0 || this.isEnemy(n.owner)));
      if (unclaimed.length > 0) {
        unclaimed.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
        target = unclaimed[0];
      }
    }

    if (!target) return;
    this.waveTimer = 0;
    const ids = squad.map((u) => u.id);
    this.sim.issueMove(ids, target.x, target.z, { attackMove: true });
  }
}

export const AIController = AICommander;
