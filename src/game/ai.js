/**
 * Skirmish AI Commander ('normal' | 'brutal'):
 * - Economy, storage & power grid management
 * - Full 3-tier base expansion (radar, repairbay, sam, helipad, superweapon)
 * - Research upgrade progression (upg_rad_shield, upg_armor_hp, upg_voltaic_ammo, etc.)
 * - Mixed-arms unit production (droids, rocket, purge, harvesters, scouts, flamer, tank, siege, gunship)
 * - Periodic Recon Sweep & Catalyst Strike commander powers
 * - Base defense & coordinated attack waves
 */

import { MAP_SIZE, WORLD_SIZE } from '../engine/math.js';
import { BUILDINGS, BUILD_RADIUS_TILES } from './config.js';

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

export class AICommander {
  constructor(sim, team = 1, difficulty = 'normal') {
    this.sim = sim;
    this.team = team;
    this.difficulty = difficulty === 'brutal' ? 'brutal' : 'normal';

    this.thinkInterval = this.difficulty === 'brutal' ? 0.45 : 0.75;
    this.thinkTimer = 0.2;
    this.waveTimer = 0;
    this.stagingTicks = 0;

    this.targetHarvesters = this.difficulty === 'brutal' ? 3 : 2;
    this.waveSize = this.difficulty === 'brutal' ? 6 : 5;
    this.waveMaxInterval = this.difficulty === 'brutal' ? 30 : 45;
    this.maxTurrets = this.difficulty === 'brutal' ? 4 : 3;
    this.maxSam = this.difficulty === 'brutal' ? 2 : 1;
    this.maxObelisks = this.difficulty === 'brutal' ? 2 : 1;
    this.maxRefineries = 2;

    this.activeDefendingIds = new Set();
  }

  update(dt) {
    if (!this.sim || this.sim.gameOver) return;
    this.thinkTimer += dt;
    this.waveTimer += dt;
    if (this.thinkTimer < this.thinkInterval) return;
    this.thinkTimer = 0;

    const teamState = this.sim.teams[this.team];
    if (!teamState) return;

    const myBuildings = this.sim.buildings.filter((b) => b.team === this.team && b.hp > 0);
    if (myBuildings.length === 0) return;

    const myUnits = this.sim.units.filter((u) => u.team === this.team && u.hp > 0);

    this.handleBuildingPlacement(teamState, myBuildings);
    this.handleBuildingQueue(teamState, myBuildings);
    this.handleResearch(teamState);
    this.handleUnitProduction(teamState, myBuildings, myUnits);
    this.handlePowers(teamState, myBuildings);
    this.handleDefense(myBuildings, myUnits);
    this.handleAttackWaves(myBuildings, myUnits);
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

  findBuildSpot(type, myBuildings) {
    const def = BUILDINGS[type];
    if (!def) return null;
    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    if (!anchor) return null;

    const cx = anchor.tx + Math.floor(anchor.w / 2);
    const cz = anchor.tz + Math.floor(anchor.h / 2);
    const isDefense = type === 'turret' || type === 'sam' || type === 'obelisk' || type === 'hive' || type === 'emptower';

    const mapMid = MAP_SIZE * 0.5;
    const dirX = Math.sign(mapMid - cx);
    const dirZ = Math.sign(mapMid - cz);

    let bestSpot = null;
    let bestScore = Infinity;

    for (let dz = -BUILD_RADIUS_TILES; dz <= BUILD_RADIUS_TILES; dz++) {
      for (let dx = -BUILD_RADIUS_TILES; dx <= BUILD_RADIUS_TILES; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (!this.sim.canPlaceBuilding(this.team, type, tx, tz)) continue;

        const dist = Math.hypot(dx, dz);
        let score = dist;

        const hasPadMargin = this.hasOneTileMargin(tx, tz, def.w, def.h);
        if (!hasPadMargin) score += 4.5;

        if (isDefense) {
          const forwardDot = dx * dirX + dz * dirZ;
          score = Math.abs(dist - 8) - forwardDot * 0.6;
        } else if (type === 'refinery') {
          score = Math.abs(dist - 5.5) - (dx * dirX + dz * dirZ) * 0.25;
        }

        if (score < bestScore) {
          bestScore = score;
          bestSpot = { tx, tz };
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

    let desired = null;

    if (powerMargin < 45 || teamState.lowPower) {
      desired = 'power';
    } else if (!hasDroidBay) {
      desired = 'droidbay';
    } else if (refCount < 1) {
      desired = 'refinery';
    } else if (extractorCount < 1 && teamState.credits >= 480) {
      desired = 'extractor';
    } else if (!hasFactory) {
      desired = 'factory';
    } else if (!hasRadar) {
      desired = 'radar';
    } else if (teamState.credits >= teamState.storageCap * 0.85 && siloCount < 2) {
      desired = 'silo';
    } else if (turretCount < 2) {
      desired = 'turret';
    } else if (refCount < this.maxRefineries && teamState.credits >= 900) {
      desired = 'refinery';
    } else if (!hasRepairBay && teamState.credits >= 700) {
      desired = 'repairbay';
    } else if (hasRadar && empCount < 1 && teamState.credits >= 700) {
      desired = 'emptower';
    } else if (hasFactory && hasRadar && hiveCount < 1 && teamState.credits >= 750) {
      desired = 'hive';
    } else if (hasRadar && samCount < this.maxSam) {
      desired = 'sam';
    } else if (!hasTech) {
      desired = 'tech';
    } else if (hasTech && !hasHelipad) {
      desired = 'helipad';
    } else if (turretCount < this.maxTurrets) {
      desired = 'turret';
    } else if (hasTech && obeliskCount < this.maxObelisks) {
      desired = 'obelisk';
    } else if (hasTech && !hasSuperweapon && teamState.credits >= 2200) {
      desired = 'superweapon';
    }

    if (desired && this.sim.canQueueProduction(this.team, 'building', desired)) {
      this.sim.queueProduction(this.team, 'building', desired);
    }
  }

  handleResearch(teamState) {
    if (!teamState.queues?.research || teamState.queues.research.length > 0) return;
    for (let i = 0; i < AI_RESEARCH_PRIORITY.length; i++) {
      const id = AI_RESEARCH_PRIORITY[i];
      if (this.sim.canQueueResearch(this.team, id)) {
        this.sim.queueResearch(this.team, id);
        break;
      }
    }
  }

  handleUnitProduction(teamState, myBuildings, myUnits) {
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

    const needHarvesterUrgently = hasFactory && harvCount === 0;

    if ((hasFactory || hasHelipad) && teamState.queues.vehicle.length === 0) {
      let vehType = null;
      if (hasFactory && harvCount < this.targetHarvesters && (harvCount === 0 || tankCount + flamerCount >= 1)) {
        vehType = 'harvester';
      } else if (hasHelipad && gunshipCount < (this.difficulty === 'brutal' ? 3 : 2) && teamState.credits >= 900) {
        vehType = 'gunship';
      } else if (hasFactory && hasTech && railgunCount < 2 && teamState.credits >= 1250) {
        vehType = 'railgun';
      } else if (hasFactory && hasRadar && empWalkerCount < 2 && teamState.credits >= 720) {
        vehType = 'empwalker';
      } else if (hasFactory && hasRadar && swarmerCount < 2 && teamState.credits >= 820) {
        vehType = 'swarmer';
      } else if (hasFactory && hasTech && siegeCount < 2 && teamState.credits >= 1150) {
        vehType = 'siege';
      } else if (hasFactory && flamerCount < 2 && teamState.credits >= 580) {
        vehType = 'flamer';
      } else if (hasFactory && (tankCount < 4 || this.sim.rng.next() < 0.55)) {
        vehType = 'tank';
      } else if (hasFactory && scoutCount < 2) {
        vehType = 'scout';
      } else if (hasHelipad && teamState.credits >= 900 && this.sim.rng.next() < 0.35) {
        vehType = 'gunship';
      } else if (hasFactory) {
        vehType = 'tank';
      } else if (hasHelipad) {
        vehType = 'gunship';
      }

      if (vehType && this.sim.canQueueProduction(this.team, 'vehicle', vehType)) {
        this.sim.queueProduction(this.team, 'vehicle', vehType);
      }
    }

    if (hasDroidBay && teamState.queues.droid.length === 0 && !needHarvesterUrgently) {
      let droidType = null;
      if (hasTech && purgeCount < 3 && teamState.credits >= 320) {
        droidType = 'purge';
      } else if (rocketCount < 3) {
        droidType = 'rocket';
      } else if (droidCount < 5) {
        droidType = 'droid';
      } else if (rocketCount < 5) {
        droidType = 'rocket';
      } else if (hasTech && purgeCount < 6) {
        droidType = 'purge';
      }

      if (droidType && this.sim.canQueueProduction(this.team, 'droid', droidType)) {
        this.sim.queueProduction(this.team, 'droid', droidType);
      }
    }
  }

  handlePowers(teamState, myBuildings) {
    if (!teamState.powerCooldowns) return;

    if (
      this.hasBuilding(myBuildings, 'radar') &&
      teamState.powerCooldowns.recon_sweep <= 0 &&
      this.sim.time >= 18
    ) {
      const enemyBld = this.sim.buildings.find((b) => b.team !== this.team && b.hp > 0);
      const tx = enemyBld ? enemyBld.x : WORLD_SIZE * 0.5;
      const tz = enemyBld ? enemyBld.z : WORLD_SIZE * 0.5;
      this.sim.castPower(this.team, 'recon_sweep', tx, tz);
    }

    if (
      this.hasBuilding(myBuildings, 'emptower') &&
      (teamState.powerCooldowns.emp_shockwave || 0) <= 0
    ) {
      const targetUnit = this.sim.units.find(
        (u) => u.team !== this.team && u.hp > 0 && (u.flying || u.type === 'swarmer' || u.type === 'railgun')
      );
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
        this.sim.buildings.find((b) => b.team !== this.team && b.hp > 0 && b.type !== 'yard') ||
        this.sim.buildings.find((b) => b.team !== this.team && b.hp > 0);
      if (enemyTarget) {
        this.sim.castPower(this.team, 'catalyst_strike', enemyTarget.x, enemyTarget.z);
      }
    }
  }

  handleDefense(myBuildings, myUnits) {
    const enemies = this.sim.units.filter((u) => u.team !== this.team && u.hp > 0);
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

  handleAttackWaves(myBuildings, myUnits) {
    const gracePeriod = this.difficulty === 'brutal' ? 50 : 75;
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

    const garrisonReserve = 2;
    if (idleAttackers.length <= garrisonReserve) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const homeX = anchor ? anchor.x : (this.team === 1 ? WORLD_SIZE * 0.88 : WORLD_SIZE * 0.12);
    const homeZ = anchor ? anchor.z : (this.team === 1 ? WORLD_SIZE * 0.12 : WORLD_SIZE * 0.88);

    idleAttackers.sort(
      (a, b) => Math.hypot(b.x - homeX, b.z - homeZ) - Math.hypot(a.x - homeX, a.z - homeZ)
    );
    const squad = idleAttackers.slice(0, idleAttackers.length - garrisonReserve);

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
    if (!hasHeavyOrDroid && this.waveTimer < this.waveMaxInterval * 1.5) {
      return;
    }

    if (rallyingHeavy > 0 && squad.length < this.waveSize + 2 && this.waveTimer < this.waveMaxInterval) {
      return;
    }

    const ready =
      squad.length >= this.waveSize ||
      (this.waveTimer >= this.waveMaxInterval && squad.length >= 3);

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

    const enemyBuildings = this.sim.buildings.filter((b) => b.team !== this.team && b.hp > 0);
    const enemyHarvesters = this.sim.units.filter(
      (u) => u.team !== this.team && u.hp > 0 && u.type === 'harvester'
    );

    let target = null;
    if (enemyHarvesters.length > 0 && this.sim.rng.next() < 0.3) {
      target = enemyHarvesters[0];
    } else if (enemyBuildings.length > 0) {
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

    // Occasionally contest a neutral or player-held Salvage Relay if idle scout/squad
    if (!target && this.sim.salvageNodes?.length) {
      const unclaimed = this.sim.salvageNodes.filter((n) => n.owner !== this.team);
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
