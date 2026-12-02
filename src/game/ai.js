/**
 * Skirmish AI Commander ('normal' | 'brutal'):
 * - Economy & power grid management
 * - Base expansion & tech progression
 * - Balanced unit production (enforcer droids, purge droids, scouts, tanks, siege, harvesters)
 * - Base defense & harvester protection
 * - Periodic coordinated attack waves
 */

import { MAP_SIZE, TILE_SIZE } from '../engine/math.js';
import { BUILDINGS, BUILD_RADIUS_TILES } from './config.js';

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
    this.maxTurrets = this.difficulty === 'brutal' ? 5 : 3;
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
    this.handleUnitProduction(teamState, myBuildings, myUnits);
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
      this.sim.placeBuilding(this.team, type, spot.tx, spot.tz);
    } else {
      // Cancel if completely out of space so queue isn't permanently deadlocked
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
    const isDefense = type === 'turret' || type === 'obelisk';

    // Map center direction to place defenses toward the front lines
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

        // Encourage slight spacing between non-defense buildings so harvesters don't jam
        const hasPadMargin = this.hasOneTileMargin(tx, tz, def.w, def.h);
        if (!hasPadMargin) score += 4.5;

        if (isDefense) {
          // Prefer forward edge facing center (40,40)
          const forwardDot = dx * dirX + dz * dirZ;
          score = Math.abs(dist - 8) - forwardDot * 0.6;
        } else if (type === 'refinery') {
          // Prefer outer side closer to valley crystals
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
    const hasTech = this.hasBuilding(myBuildings, 'tech');
    const refCount = this.countBuildings(myBuildings, 'refinery');
    const siloCount = this.countBuildings(myBuildings, 'silo');
    const turretCount = this.countBuildings(myBuildings, 'turret');
    const obeliskCount = this.countBuildings(myBuildings, 'obelisk');

    let desired = null;

    if (powerMargin < 35 || teamState.lowPower) {
      desired = 'power';
    } else if (!hasDroidBay) {
      desired = 'droidbay';
    } else if (refCount < 1) {
      desired = 'refinery';
    } else if (!hasFactory) {
      desired = 'factory';
    } else if (teamState.credits >= teamState.storageCap * 0.85 && siloCount < 2) {
      desired = 'silo';
    } else if (turretCount < 2) {
      desired = 'turret';
    } else if (refCount < this.maxRefineries && teamState.credits >= 900) {
      desired = 'refinery';
    } else if (!hasTech) {
      desired = 'tech';
    } else if (turretCount < this.maxTurrets) {
      desired = 'turret';
    } else if (hasTech && obeliskCount < this.maxObelisks) {
      desired = 'obelisk';
    }

    if (desired && this.sim.canQueueProduction(this.team, 'building', desired)) {
      this.sim.queueProduction(this.team, 'building', desired);
    }
  }

  handleUnitProduction(teamState, myBuildings, myUnits) {
    const hasDroidBay = this.hasBuilding(myBuildings, 'droidbay');
    const hasFactory = this.hasBuilding(myBuildings, 'factory');
    const hasTech = this.hasBuilding(myBuildings, 'tech');

    let harvCount = 0;
    let droidCount = 0;
    let purgeCount = 0;
    let scoutCount = 0;
    let tankCount = 0;
    let siegeCount = 0;

    for (let i = 0; i < myUnits.length; i++) {
      const t = myUnits[i].type;
      if (t === 'harvester') harvCount++;
      else if (t === 'droid') droidCount++;
      else if (t === 'purge') purgeCount++;
      else if (t === 'scout') scoutCount++;
      else if (t === 'tank') tankCount++;
      else if (t === 'siege') siegeCount++;
    }

    // Emergency harvester reserve
    const needHarvesterUrgently = hasFactory && harvCount === 0;

    if (hasFactory && teamState.queues.vehicle.length === 0) {
      let vehType = null;
      if (harvCount < this.targetHarvesters && (harvCount === 0 || tankCount >= 1)) {
        vehType = 'harvester';
      } else if (hasTech && siegeCount < 2 && teamState.credits >= 1150) {
        vehType = 'siege';
      } else if (tankCount < 4 || this.sim.rng.next() < 0.7) {
        vehType = 'tank';
      } else if (scoutCount < 3) {
        vehType = 'scout';
      } else {
        vehType = 'tank';
      }

      if (vehType && this.sim.canQueueProduction(this.team, 'vehicle', vehType)) {
        this.sim.queueProduction(this.team, 'vehicle', vehType);
      }
    }

    if (hasDroidBay && teamState.queues.droid.length === 0 && !needHarvesterUrgently) {
      let droidType = null;
      if (hasTech && purgeCount < 4 && teamState.credits >= 320) {
        droidType = 'purge';
      } else if (droidCount < 6) {
        droidType = 'droid';
      } else if (hasTech && purgeCount < 6) {
        droidType = 'purge';
      }

      if (droidType && this.sim.canQueueProduction(this.team, 'droid', droidType)) {
        this.sim.queueProduction(this.team, 'droid', droidType);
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

    // Check threats near buildings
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

    // Check threats near harvesters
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

    // Reserve 2 defenders closest to base as home garrison
    const garrisonReserve = 2;
    if (idleAttackers.length <= garrisonReserve) return;

    const anchor = myBuildings.find((b) => b.type === 'yard') || myBuildings[0];
    const homeX = anchor ? anchor.x : (this.team === 1 ? 134 : 24);
    const homeZ = anchor ? anchor.z : (this.team === 1 ? 24 : 134);

    // Sort furthest from home first so the 2 closest to home stay as garrison
    idleAttackers.sort(
      (a, b) => Math.hypot(b.x - homeX, b.z - homeZ) - Math.hypot(a.x - homeX, a.z - homeZ)
    );
    const squad = idleAttackers.slice(0, idleAttackers.length - garrisonReserve);

    const hasHeavyOrDroid = squad.some(
      (u) => u.type === 'tank' || u.type === 'siege' || u.type === 'droid' || u.type === 'purge'
    );
    if (!hasHeavyOrDroid && this.waveTimer < this.waveMaxInterval * 1.5) {
      return;
    }

    // Wait briefly for slow droids/tanks finishing their rally walk to join the squad
    if (rallyingHeavy > 0 && squad.length < this.waveSize + 2 && this.waveTimer < this.waveMaxInterval) {
      return;
    }

    const ready =
      squad.length >= this.waveSize ||
      (this.waveTimer >= this.waveMaxInterval && squad.length >= 3);

    if (!ready) return;

    // Ensure squad cohesion before advancing so fast scouts don't run ahead solo
    const anchorUnits = squad.filter((u) => u.type !== 'scout');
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
      // Pick closest enemy building to center of attack group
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

    if (!target) return;
    this.waveTimer = 0;
    const ids = squad.map((u) => u.id);
    this.sim.issueMove(ids, target.x, target.z, { attackMove: true });
  }
}
