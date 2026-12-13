/**
 * Harvester and Salvager state machines, crystal/scrap targeting, and dropoff pathfinding recovery.
 */

import { SCRAP_SPARK } from './effectAudio.js';
import { debitHull } from './hulkSalvage.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerpAngle } from '../../engine/math.js';
import { FACILITY_TIERS, UNITS } from '../config.js';
import { CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, CRYSTAL_STARFIRE, getCrystalMaxAmount } from '../crystalSim.js';
import { formatSimTextFallback, simText, type WorkerPathBlockedCode } from '../simTextKeys.js';
import type { SimBuildingState, SimScrapField, SimUnitState, Simulation } from '../simulation.js';
import type { ExtendedWaypoint } from './commands.js';

export const HARV_STATE = {
  SEEK_CRYSTAL: 'SEEK_CRYSTAL',
  MOVE_TO_CRYSTAL: 'MOVE_TO_CRYSTAL',
  HARVESTING: 'HARVESTING',
  RETURN_REFINERY: 'RETURN_REFINERY',
  UNLOADING: 'UNLOADING',
} as const;

const HARVEST_ANCHOR_RADIUS_TILES = 8;

export const SALVAGER_STATE = {
  SEEK_SCRAP: 'SEEK_SCRAP',
  MOVE_TO_SCRAP: 'MOVE_TO_SCRAP',
  GATHER_SCRAP: 'GATHER_SCRAP',
  RETURN_SMELTER: 'RETURN_SMELTER',
  UNLOAD_SCRAP: 'UNLOAD_SCRAP',
} as const;

// A mixed selection can give a worker an attack-move, directly or from a
// queued waypoint. It has no weapon, so finish the move and resume its job.
// Handle the order here so workers already in that state in a save recover too.
function followWorkerOrder(sim: Simulation, u: SimUnitState, dt: number, capacity: number): boolean {
  if (u.state !== 'MOVING' && u.state !== 'ATTACK_MOVE' && u.state !== 'IDLE') return false;
  u.attackMove = false;
  if (u.state !== 'IDLE') {
    u.state = 'MOVING';
    if (!sim._followPath(u, dt)) return true;
  }
  u.moveGoal = null;
  if (sim._advanceWaypointOrPatrol(u)) return true;

  if (u.type === 'harvester') {
    u.targetRefineryId = null;
    u.state = u.cargo >= capacity ? HARV_STATE.RETURN_REFINERY : HARV_STATE.SEEK_CRYSTAL;
  } else {
    u.targetSmelterId = null;
    u.state = u.cargo >= capacity ? SALVAGER_STATE.RETURN_SMELTER : SALVAGER_STATE.SEEK_SCRAP;
  }
  return true;
}

function isWorkerInBlockedCooldown(
  sim: Simulation,
  u: SimUnitState,
  dt: number,
  reasonCode: WorkerPathBlockedCode,
  detailKey: string
): boolean {
  if (u._blockedGridVer !== sim.pathfinder._gridVersion || sim.time >= (u._blockedRepathAt || 0)) {
    return false;
  }
  u._blockedSec = (u._blockedSec || 0) + dt;
  if (u._blockedSec >= 1.2) {
    sim._reportWorkerPathBlocked(u, reasonCode, detailKey);
  }
  return true;
}

function recordWorkerSeekFailure(
  sim: Simulation,
  u: SimUnitState,
  dt: number,
  reasonCode: WorkerPathBlockedCode,
  detailKey: string
): void {
  u._blockedSec = (u._blockedSec || 0) + dt;
  if (u._blockedSec >= 0.25) {
    u._blockedRepathAt = sim.time + 0.75;
    u._blockedGridVer = sim.pathfinder._gridVersion;
  }
  if (u._blockedSec >= 1.2) {
    sim._reportWorkerPathBlocked(u, reasonCode, detailKey);
  }
}

function tryTransitionFullWorkerToReturn(
  sim: Simulation,
  u: SimUnitState,
  cap: number,
  returnState: string,
  clearTargetDropoff: () => void
): boolean {
  if (u.cargo < cap) return false;
  const nextKind = (u.waypoints?.[0] as ExtendedWaypoint | undefined)?.kind;
  if ((nextKind === 'returnCargo' || nextKind === 'move') && sim._advanceWaypointOrPatrol(u)) {
    return true;
  }
  clearTargetDropoff();
  u.state = returnState;
  u.path = [];
  return true;
}

function turnWorkerTowardAndScoop(u: SimUnitState, targetX: number, targetZ: number, dt: number): void {
  const faceYaw = Math.atan2(targetX - u.x, targetZ - u.z);
  u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
  u.turretYaw = u.yaw;
  u.scoopPhase += dt * 4.5 * Math.PI * 2;
}

function assignDropoffRouteOrFallback(
  sim: Simulation,
  u: SimUnitState,
  primary: SimBuildingState,
  preferredDock: { x: number; z: number } | undefined,
  isEligibleAlt: (b: SimBuildingState) => boolean,
  onSwitch: (b: SimBuildingState) => void,
  dt: number,
  detailKey: string
): boolean {
  let route = sim._findReachableDropoffPath(u, primary, preferredDock);
  if (!route) {
    for (let bi = 0; bi < sim.buildings.length; bi++) {
      const b = sim.buildings[bi];
      if (!b || b.id === primary.id || b.team !== u.team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0) continue;
      if (!isEligibleAlt(b)) continue;
      const altRoute = sim._findReachableDropoffPath(u, b);
      if (altRoute) {
        onSwitch(b);
        route = altRoute;
        break;
      }
    }
  }
  if (route) {
    sim._clearWorkerPathBlocked(u);
    u.path = route.path;
    return true;
  }
  u._blockedSec = (u._blockedSec || 0) + dt;
  u._blockedRepathAt = sim.time + 1.0;
  u._blockedGridVer = sim.pathfinder._gridVersion;
  if (u._blockedSec >= 1.2) {
    sim._reportWorkerPathBlocked(u, 'blocked', detailKey);
  }
  return false;
}

function getHarvesterMoveClass(u: SimUnitState): string {
  return u.movementClass || (u.maglev || u.canCrossWater ? 'hover' : 'ground');
}

function getHarvesterRange(sim: Simulation, u: SimUnitState): number {
  return sim.teams[u.team]?.faction === 'glassbone' ? 3.5 : 1.85;
}

function getEffectiveWorkerUnloadTime(sim: Simulation, u: SimUnitState, drop: SimBuildingState): number {
  const defUnload = UNITS[u.type]?.unloadTime || (u.type === 'salvager' ? 2.6 : 3.0);
  let baseTime = u.unloadTime || defUnload;
  if (drop.type === 'refinery' || drop.type === 'extractor') {
    const tier = clamp(drop.yardTier || 1, 1, 3);
    const tierUnload = FACILITY_TIERS[drop.type][tier]?.unloadTime;
    if (tierUnload !== undefined) {
      const unitRatio = u.unloadTime && defUnload > 0 ? Math.min(1.0, u.unloadTime / defUnload) : 1.0;
      baseTime = tierUnload * unitRatio;
    }
  }
  if (sim.teams[u.team]?.research?.has('upg_logistics_net')) {
    baseTime *= 0.65;
  }
  return Math.max(0.25, baseTime);
}

function isDockOccupiedBySibling(sim: Simulation, u: SimUnitState, dockX: number, dockZ: number): boolean {
  for (let i = 0; i < sim.units.length; i++) {
    const other = sim.units[i];
    if (!other || other.id === u.id || other.team !== u.team || other.hp <= 0 || other.type !== 'harvester') continue;
    if (Math.hypot(other.x - dockX, other.z - dockZ) <= 2.4) return true;
  }
  return false;
}

/**
 * Deposits a worker's raw payload into the team's raw buffer.
 * Returns `true` when the entire payload was delivered (caller should clear cargo and leave dock),
 * or `false` when paused/partially delivered (caller should remain in unloading state without wasting cargo).
 */
function deliverWorkerRawPayload(
  sim: Simulation,
  u: SimUnitState,
  drop: SimBuildingState,
  kind: 'vtx' | 'scrap',
  rawPayload: number,
  effUnloadTime: number
): boolean {
  if (rawPayload <= 0) return true;
  const isVtx = kind === 'vtx';
  const ts = sim.teams[u.team];
  const room = isVtx
    ? Math.max(0, (ts?.rawVtxCap ?? 0) - (ts?.rawVtx ?? 0))
    : Math.max(0, (ts?.rawScrapCap ?? 0) - (ts?.rawScrap ?? 0));
  const activeProcessRate = isVtx ? (ts?.vtxProcessRate ?? 0) : (ts?.scrapProcessRate ?? 0);
  const deposit = (amt: number) =>
    isVtx
      ? sim.depositRawVtx(u.team, amt, { worldX: drop.x, worldZ: drop.z })
      : sim.depositRawScrap(u.team, amt, { worldX: drop.x, worldZ: drop.z });
  // Avoid drip-feeding sub-batch crumbs ("+1 SCRAP") while facilities are actively draining;
  // wait until a meaningful batch fits so workers never stall on cargo rounding or spam popups.
  const minBatch = Math.min(rawPayload, Math.max(4, rawPayload * 0.25));
  if (room <= 0.01) {
    deposit(rawPayload);
    u.unloadTimer = effUnloadTime;
    return false;
  }
  if (room < minBatch - 1e-6 && activeProcessRate > 0.05) {
    u.unloadTimer = effUnloadTime;
    return false;
  }
  const added = deposit(rawPayload);
  const addedRounded = Math.round(added);
  if (addedRounded > 0) {
    const popupKey = isVtx ? 'economy.rawVtxPopup' : 'economy.rawScrapPopup';
    sim.popups.push({
      text: isVtx ? `+${addedRounded} RAW VTX` : `+${addedRounded} SCRAP`,
      textKey: popupKey,
      textParams: { amount: addedRounded },
      x: drop.x,
      y: (drop.y ?? sim.map.getHeightAtWorld(drop.x, drop.z)) + 3.2,
      z: drop.z,
      team: u.team,
      color: isVtx ? '#a8ff4a' : '#f5a623',
      life: isVtx ? 1.4 : 1.5,
      maxLife: isVtx ? 1.4 : 1.5,
    });
    sim.pushAudioEvent('unload', { x: drop.x, z: drop.z, amount: addedRounded, team: u.team });
  }
  if (added < rawPayload - 0.5) {
    const remainRatio = clamp((rawPayload - added) / rawPayload, 0, 1);
    const nextCargo = Math.max(0, Math.min(u.cargo - 1, Math.floor(u.cargo * remainRatio + 1e-6)));
    u.cargo = nextCargo;
    if (isVtx) {
      u.cargoValue = nextCargo > 0 ? Math.max(0, (u.cargoValue || 0) * remainRatio) : 0;
      u.cargoViridian = nextCargo > 0 ? Math.floor((u.cargoViridian || 0) * remainRatio + 1e-6) : 0;
      u.cargoVoltaic = nextCargo > 0 ? Math.floor((u.cargoVoltaic || 0) * remainRatio + 1e-6) : 0;
      u.cargoStarfire = nextCargo > 0 ? Math.floor((u.cargoStarfire || 0) * remainRatio + 1e-6) : 0;
    }
    if (u.cargo <= 0) {
      return true;
    }
    u.unloadTimer = effUnloadTime * 0.5;
    return false;
  }
  return true;
}

function routeHarvesterToWorld(
  sim: Simulation,
  u: SimUnitState,
  wx: number,
  wz: number
): Array<{ x: number; z: number }> {
  return sim.pathfinder.findPathWorld(u.x, u.z, wx, wz, {
    teamAlliance: sim._getAlliance(u.team),
    teamId: u.team,
    movementClass: getHarvesterMoveClass(u),
  });
}

function countSiblingHarvesterClaims(
  sim: Simulation,
  u: SimUnitState,
  getKey: (other: SimUnitState) => number | null
): Map<number, number> | null {
  let counts: Map<number, number> | null = null;
  for (let i = 0; i < sim.units.length; i++) {
    const other = sim.units[i];
    if (!other || other.id === u.id || other.team !== u.team || other.hp <= 0 || other.type !== 'harvester') {
      continue;
    }
    const key = getKey(other);
    if (key == null) continue;
    if (!counts) counts = new Map();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export const harvesterMethods = {
  _clearWorkerPathBlocked(this: Simulation, u: SimUnitState): void {
    if (!u) return;
    u.pathBlocked = false;
    u.pathBlockedReason = undefined;
    u._blockedSec = 0;
    u._blockedRepathAt = 0;
    u._blockedGridVer = undefined;
  },

  _reportWorkerPathBlocked(
    this: Simulation,
    u: SimUnitState,
    reasonCode: WorkerPathBlockedCode,
    detailKey = 'worker.blocked'
  ): void {
    if (!u) return;
    u.pathBlocked = true;
    u.pathBlockedReason = reasonCode === 'no_path' ? 'no_path' : 'blocked';
    if (u.team === (this.localTeam ?? 0) && this.time >= (u._nextBlockedAlertAt || 0)) {
      u._nextBlockedAlertAt = this.time + 16.0;
      const alertLabel = formatSimTextFallback(simText(detailKey));
      this.pushAlertPing('blocked', u.x, u.z, alertLabel, 'path_blocked', 6.5, { textKey: detailKey });
      this.popups.push({
        text: formatSimTextFallback(simText('worker.pathBlockedPopup')),
        textKey: 'worker.pathBlockedPopup',
        x: u.x,
        y: (u.y ?? this.map.getHeightAtWorld(u.x, u.z)) + 2.4,
        z: u.z,
        team: u.team,
        color: '#ff6b4a',
        life: 2.4,
        maxLife: 2.4,
      });
    }
  },

  _findReachableDropoffPath(
    this: Simulation,
    u: SimUnitState,
    building: SimBuildingState,
    preferredWorld: { x: number; z: number } | null = null
  ): { path: Array<{ x: number; z: number }>; dest: { x: number; z: number } } | null {
    if (!u || !building) return null;
    const teamAlliance = this._getAlliance(u.team);
    const moveClass = getHarvesterMoveClass(u);
    const tryDest = (
      wx: number,
      wz: number
    ): { path: Array<{ x: number; z: number }>; dest: { x: number; z: number } } | null => {
      const t = this.map.worldToTile(wx, wz);
      if (!this.pathfinder.isTileWalkable(t.tx, t.tz, { teamAlliance, teamId: u.team, movementClass: moveClass })) {
        return null;
      }
      const start = this.map.worldToTile(u.x, u.z);
      if (start.tx === t.tx && start.tz === t.tz) {
        return { path: [{ x: wx, z: wz }], dest: { x: wx, z: wz } };
      }
      const path = this.pathfinder.findPathWorld(u.x, u.z, wx, wz, {
        teamAlliance,
        teamId: u.team,
        movementClass: moveClass,
        allowPartial: false,
      });
      return path.length > 0 ? { path, dest: { x: wx, z: wz } } : null;
    };

    if (preferredWorld) {
      const hit = tryDest(preferredWorld.x, preferredWorld.z);
      if (hit) return hit;
    }

    const candidates: Array<[number, number]> = [];
    for (let dx = 0; dx < building.w; dx++) candidates.push([building.tx + dx, building.tz + building.h]);
    for (let dx = 0; dx < building.w; dx++) candidates.push([building.tx + dx, building.tz - 1]);
    for (let dz = 0; dz < building.h; dz++) candidates.push([building.tx + building.w, building.tz + dz]);
    for (let dz = 0; dz < building.h; dz++) candidates.push([building.tx - 1, building.tz + dz]);

    // Crawlers unload on any edge. Approaching the south exit first can
    // send one around a whole ridge, even with the north edge in reach.
    if (u.isSalvager || u.type === 'salvager') {
      const dx = u.x / TILE_SIZE - 0.5;
      const dz = u.z / TILE_SIZE - 0.5;
      const distance = ([x, z]: [number, number]) => (x - dx) ** 2 + (z - dz) ** 2;
      candidates.sort((a, b) => distance(a) - distance(b));
    }
    for (let i = 0; i < candidates.length; i++) {
      const [cx, cz] = candidates[i];
      if (!this.map.inBounds(cx, cz)) continue;
      const w = this.map.tileToWorld(cx, cz);
      const hit = tryDest(w.x, w.z);
      if (hit) return hit;
    }
    return null;
  },

  _updateHarvester(this: Simulation, u: SimUnitState, dt: number): void {
    if (u.badCrystalCooldown.size > 0) {
      for (const [k, exp] of u.badCrystalCooldown.entries()) {
        if (this.time >= exp) u.badCrystalCooldown.delete(k);
      }
    }

    if (followWorkerOrder(this, u, dt, u.cargoCapacity)) return;

    if (u.state === HARV_STATE.SEEK_CRYSTAL) {
      if (u.cargo >= u.cargoCapacity) {
        u.targetRefineryId = null;
        u.state = HARV_STATE.RETURN_REFINERY;
        u.path = [];
        return;
      }
      if (isWorkerInBlockedCooldown(this, u, dt, 'no_path', 'worker.harvesterTrappedVitrix')) {
        return;
      }
      const target = this._findBestCrystalForHarvester(u);
      if (target) {
        u.targetCrystal = target;
        const w = this.crystalSim.getTileCrystalWorldPos(target.tx, target.tz);
        const start = this.map.worldToTile(u.x, u.z);
        const dist = Math.hypot(w.x - u.x, w.z - u.z);
        const harvRange = getHarvesterRange(this, u);
        if (dist <= harvRange || (start.tx === target.tx && start.tz === target.tz)) {
          this._clearWorkerPathBlocked(u);
          u.path = [];
          u.state = HARV_STATE.HARVESTING;
          u.stuckTimer = 0;
          return;
        }
        const moveClass = getHarvesterMoveClass(u);
        let path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, {
          teamAlliance: this._getAlliance(u.team),
          teamId: u.team,
          movementClass: moveClass,
          allowPartial: false,
        });
        if (path.length === 0 && harvRange > 2.0) {
          const partial = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, {
            teamAlliance: this._getAlliance(u.team),
            teamId: u.team,
            movementClass: moveClass,
            allowPartial: true,
          });
          if (partial.length > 0) {
            const end = partial[partial.length - 1];
            if (Math.hypot(end.x - w.x, end.z - w.z) <= harvRange) {
              path = partial;
            }
          }
        }
        if (path.length > 0) {
          this._clearWorkerPathBlocked(u);
          u.path = path;
          u.state = HARV_STATE.MOVE_TO_CRYSTAL;
          u.stuckTimer = 0;
        } else {
          u.badCrystalCooldown.set(target.tz * MAP_SIZE + target.tx, this.time + 5.0);
          recordWorkerSeekFailure(this, u, dt, 'no_path', 'worker.harvesterTrappedVitrix');
        }
      } else if (u.badCrystalCooldown.size > 0) {
        u._blockedSec = (u._blockedSec || 0) + dt;
        if (u._blockedSec >= 1.2) {
          this._reportWorkerPathBlocked(u, 'no_path', 'worker.harvesterTrappedVitrix');
        }
      } else {
        this._clearWorkerPathBlocked(u);
      }
      return;
    }

    if (u.state === HARV_STATE.MOVE_TO_CRYSTAL) {
      if (!u.targetCrystal) {
        if (!this._advanceWaypointOrPatrol(u)) {
          u.state = HARV_STATE.SEEK_CRYSTAL;
        }
        return;
      }
      const { tx, tz } = u.targetCrystal;
      if (!this._isHarvestableCrystalTile(tx, tz)) {
        u.targetCrystal = null;
        if (!this._advanceWaypointOrPatrol(u)) {
          u.state = HARV_STATE.SEEK_CRYSTAL;
        }
        return;
      }
      const w = this.crystalSim.getTileCrystalWorldPos(tx, tz);
      const dist = Math.hypot(w.x - u.x, w.z - u.z);
      const harvRange = getHarvesterRange(this, u);
      const arriveDist = harvRange > 2.0 ? harvRange : 1.65;
      const fallbackDist = harvRange > 2.0 ? harvRange + 0.2 : 2.15;
      if (dist <= arriveDist) {
        u.path = [];
        u.state = HARV_STATE.HARVESTING;
        u.stuckTimer = 0;
        return;
      }
      const arrived = this._followPath(u, dt);
      if (arrived || u.stuckTimer > 3.5) {
        if (Math.hypot(w.x - u.x, w.z - u.z) <= fallbackDist) {
          u.state = HARV_STATE.HARVESTING;
        } else {
          u.badCrystalCooldown.set(tz * MAP_SIZE + tx, this.time + 5.0);
          if (!this._advanceWaypointOrPatrol(u)) {
            u.state = HARV_STATE.SEEK_CRYSTAL;
          }
        }
      }
      return;
    }

    if (u.state === HARV_STATE.HARVESTING) {
      if (
        tryTransitionFullWorkerToReturn(this, u, u.cargoCapacity, HARV_STATE.RETURN_REFINERY, () => {
          u.targetRefineryId = null;
        })
      ) {
        return;
      }

      const harvRange = getHarvesterRange(this, u);
      const adjMaxDist = harvRange > 2.0 ? harvRange : 2.15;
      const keepRange = harvRange > 2.0 ? harvRange + 0.25 : 2.25;
      let tc = u.targetCrystal;
      if (!tc || !this._isHarvestableCrystalTile(tc.tx, tc.tz)) {
        if (u.waypoints && u.waypoints.length > 0 && this._advanceWaypointOrPatrol(u)) {
          return;
        }
        const adj = this._findAdjacentCrystal(u);
        if (adj) {
          u.targetCrystal = adj;
          const w = this.crystalSim.getTileCrystalWorldPos(adj.tx, adj.tz);
          if (Math.hypot(w.x - u.x, w.z - u.z) > adjMaxDist) {
            u.path = routeHarvesterToWorld(this, u, w.x, w.z);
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
      if (Math.hypot(w.x - u.x, w.z - u.z) > keepRange) {
        u.path = routeHarvesterToWorld(this, u, w.x, w.z);
        u.state = u.path.length > 0 ? HARV_STATE.MOVE_TO_CRYSTAL : HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      turnWorkerTowardAndScoop(u, w.x, w.z, dt);
      const faction = this.getFaction(u.team);
      const harvestMult = faction.harvestMult ?? faction.harvestRateMult ?? 1.0;
      u.harvestAccum += u.harvestRate * harvestMult * dt;

      if (u.harvestAccum >= 1.0) {
        const want = Math.min(Math.floor(u.harvestAccum), u.cargoCapacity - u.cargo);
        if (want > 0) {
          const res = this.crystalSim.harvestTile(tc.tx, tc.tz, want);
          if (res.harvested > 0) {
            if (
              u.harvestAnchor &&
              !this._isHarvestableCrystalTile(u.harvestAnchor.tx, u.harvestAnchor.tz) &&
              Math.hypot(tc.tx - u.harvestAnchor.tx, tc.tz - u.harvestAnchor.tz) <= HARVEST_ANCHOR_RADIUS_TILES
            ) {
              u.harvestAnchor = { tx: tc.tx, tz: tc.tz };
            }
            u.harvestAccum = Math.max(0, u.harvestAccum - res.harvested);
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
          } else {
            u.harvestAccum = Math.min(u.harvestAccum, 1.0);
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

      tryTransitionFullWorkerToReturn(this, u, u.cargoCapacity, HARV_STATE.RETURN_REFINERY, () => {
        u.targetRefineryId = null;
      });
      return;
    }

    if (u.state === HARV_STATE.RETURN_REFINERY) {
      const candRef = u.targetRefineryId != null ? this.buildingById.get(u.targetRefineryId) : undefined;
      let ref =
        (candRef &&
        candRef.team === u.team &&
        candRef.hp > 0 &&
        (candRef.buildProgress ?? 1.0) >= 1.0 &&
        candRef.type === 'refinery'
          ? candRef
          : null) || this._findNearestRefinery(u);
      if (!ref) return;
      u.targetRefineryId = ref.id;

      const dockX = clamp(ref.x + 1.38, 1.5, WORLD_SIZE - 1.5);
      const dockZ = clamp(ref.z + ref.h * TILE_SIZE * 0.5 + 1.0, 1.5, WORLD_SIZE - 1.5);
      const dist = Math.hypot(dockX - u.x, dockZ - u.z);
      const dxEdge = Math.max(0, Math.abs(u.x - ref.x) - ref.w * TILE_SIZE * 0.5);
      const dzEdge = Math.max(0, Math.abs(u.z - ref.z) - ref.h * TILE_SIZE * 0.5);
      const edgeDist = Math.hypot(dxEdge, dzEdge);
      const refTier = clamp(ref.yardTier || 1, 1, 3);
      const harvAlliance = this._getAlliance(u.team);
      const moveCode = u.maglev || u.movementClass === 'hover' || u.canCrossWater ? 1 : 0;
      const dockWalkable = this.pathfinder.isWorldWalkableFast(dockX, dockZ, harvAlliance, moveCode, u.team);
      const southAdjacent = u.z >= ref.z - 0.4 && edgeDist <= 2.25;
      const perimeterDockReady = refTier >= 2 && edgeDist <= 2.3;
      if (dist <= 1.25 || perimeterDockReady || (southAdjacent && (!dockWalkable || (u.stuckTimer || 0) > 1.2))) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
        return;
      }

      if (u.path.length === 0) {
        if (isWorkerInBlockedCooldown(this, u, dt, 'blocked', 'worker.harvesterBlockedRefinery')) {
          return;
        }
        const preferredDock =
          refTier >= 2 && isDockOccupiedBySibling(this, u, dockX, dockZ) ? undefined : { x: dockX, z: dockZ };
        const ok = assignDropoffRouteOrFallback(
          this,
          u,
          ref,
          preferredDock,
          (b) => b.type === 'refinery',
          (b) => {
            ref = b;
            u.targetRefineryId = b.id;
          },
          dt,
          'worker.harvesterBlockedRefinery'
        );
        if (!ok) return;
      }
      const arrived = this._followPath(u, dt);
      const postDist = Math.hypot(dockX - u.x, dockZ - u.z);
      const postDx = Math.max(0, Math.abs(u.x - ref.x) - ref.w * TILE_SIZE * 0.5);
      const postDz = Math.max(0, Math.abs(u.z - ref.z) - ref.h * TILE_SIZE * 0.5);
      const postEdgeDist = Math.hypot(postDx, postDz);
      const postSouthAdj = u.z >= ref.z - 0.4 && postEdgeDist <= 2.35;
      const postPerimeterReady = refTier >= 2 && postEdgeDist <= 2.5;
      if (
        postDist <= 1.25 ||
        postPerimeterReady ||
        (arrived && postDist <= 2.2) ||
        (postSouthAdj && (!dockWalkable || (u.stuckTimer || 0) > 1.2))
      ) {
        this._clearWorkerPathBlocked(u);
        u.path = [];
        u.state = HARV_STATE.UNLOADING;
        u.unloadTimer = 0;
      } else if (arrived || u.stuckTimer > 3.5) {
        const preferredDock =
          refTier >= 2 && isDockOccupiedBySibling(this, u, dockX, dockZ) ? null : { x: dockX, z: dockZ };
        const route = this._findReachableDropoffPath(u, ref, preferredDock);
        if (route) {
          this._clearWorkerPathBlocked(u);
          u.path = route.path;
        } else {
          u.path = [];
          this._reportWorkerPathBlocked(u, 'blocked', 'worker.harvesterBlockedRefinery');
        }
        u.stuckTimer = 0;
      }
      return;
    }

    if (u.state === HARV_STATE.UNLOADING) {
      const candRef = u.targetRefineryId != null ? this.buildingById.get(u.targetRefineryId) : undefined;
      const ownCand =
        candRef && candRef.hp > 0 && candRef.team === u.team && candRef.type === 'refinery' ? candRef : null;
      const ref = ownCand || this._findNearestRefinery(u);
      if (!ref) {
        u.targetRefineryId = null;
        u.state = HARV_STATE.SEEK_CRYSTAL;
        return;
      }
      if (ref !== ownCand) {
        u.targetRefineryId = ref.id;
        u.state = HARV_STATE.RETURN_REFINERY;
        u.path = [];
        return;
      }

      ref.unloading = true;
      u.yaw = lerpAngle(u.yaw, Math.PI, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;
      const effUnloadTime = getEffectiveWorkerUnloadTime(this, u, ref);
      const refAdjMult = this.strategy?.getAdjacencyBonus?.(ref)?.prodSpeedMult ?? 1.0;
      u.unloadTimer += dt * refAdjMult;

      if (u.unloadTimer >= effUnloadTime) {
        const rawPayload = Math.round(
          (u.cargoValue || 0) *
            (this.relics?.getTeamBonuses?.(u.team)?.yieldMult ?? 1.0) *
            (this.doomsday?.getEconomyYieldMult?.() ?? 1.0) *
            this._getUnfairAiMult(u.team, 'incomeMult')
        );
        if (!deliverWorkerRawPayload(this, u, ref, 'vtx', rawPayload, effUnloadTime)) {
          return;
        }
        u.cargo = 0;
        u.cargoValue = 0;
        u.cargoViridian = 0;
        u.cargoVoltaic = 0;
        u.cargoStarfire = 0;
        u.cargoVariant = 0;
        u.unloadTimer = 0;
        if (!this._advanceWaypointOrPatrol(u)) {
          u.state = HARV_STATE.SEEK_CRYSTAL;
        }
      }
    }
  },

  _findBestCrystalForHarvester(this: Simulation, u: SimUnitState): { tx: number; tz: number } | null {
    const ref = this._findNearestRefinery(u);
    const rx = ref ? ref.x : u.x;
    const rz = ref ? ref.z : u.z;

    // Track crystal tiles already claimed by sibling harvesters so fleets fan out across the field.
    const claimedTiles = countSiblingHarvesterClaims(this, u, (other) => {
      if (other.state !== HARV_STATE.HARVESTING && other.state !== HARV_STATE.MOVE_TO_CRYSTAL) return null;
      const tc = other.targetCrystal;
      return tc ? tc.tz * MAP_SIZE + tc.tx : null;
    });

    let best: { tx: number; tz: number } | null = null;
    let bestScore = Infinity;
    const anchor = u.harvestAnchor ?? null;
    let anchorBest: { tx: number; tz: number } | null = null;
    let anchorBestScore = Infinity;
    let anyTileInAnchorRadius = false;

    const cs = this.crystalSim;
    const considerTile = (tx: number, tz: number, idx: number): void => {
      const amt = cs.amount[idx];
      if (amt <= 0) return;
      if (!this._isHarvestableCrystalTile(tx, tz)) return;

      const variant = cs.variant[idx];
      const amtFrac = amt / getCrystalMaxAmount(variant);
      const variantBonus = variant === CRYSTAL_STARFIRE ? 12.0 : variant === CRYSTAL_VOLTAIC ? 6.0 : 0;
      const contentionPenalty = claimedTiles ? (claimedTiles.get(idx) || 0) * 8.5 : 0;

      if (anchor) {
        const dAnchor = Math.hypot(tx - anchor.tx, tz - anchor.tz);
        if (dAnchor <= HARVEST_ANCHOR_RADIUS_TILES) {
          anyTileInAnchorRadius = true;
          if (!u.badCrystalCooldown.has(idx)) {
            const anchorScore = dAnchor * 2.5 - variantBonus * 0.5 - amtFrac * 2.0 + contentionPenalty;
            if (anchorScore < anchorBestScore) {
              anchorBestScore = anchorScore;
              anchorBest = { tx, tz };
            }
          }
        }
      }

      if (u.badCrystalCooldown.has(idx)) return;

      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      const dUnit = Math.hypot(wx - u.x, wz - u.z);
      const dRef = Math.hypot(wx - rx, wz - rz);
      const score = dUnit * 0.7 + dRef * 0.55 - variantBonus - amtFrac * 5.0 + contentionPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = { tx, tz };
      }
    };

    const activeTiles = cs.activeCrystalTiles;
    const activeCount = cs.activeCrystalCount;
    if (activeTiles && activeCount !== undefined && activeCount >= 0) {
      for (let k = 0; k < activeCount; k++) {
        const idx = activeTiles[k];
        const tx = idx % MAP_SIZE;
        considerTile(tx, (idx - tx) / MAP_SIZE, idx);
      }
    } else {
      for (let tz = 0; tz < MAP_SIZE; tz++) {
        for (let tx = 0; tx < MAP_SIZE; tx++) {
          considerTile(tx, tz, tz * MAP_SIZE + tx);
        }
      }
    }

    if (anchor) {
      if (anchorBest) return anchorBest;
      if (anyTileInAnchorRadius) return null;
      // Assigned crystal field is fully depleted — release anchor so harvester moves to remaining fields.
      u.harvestAnchor = null;
    }
    return best;
  },

  _findAdjacentCrystal(this: Simulation, u: SimUnitState): { tx: number; tz: number } | null {
    const { tx: cx, tz: cz } = this.map.worldToTile(u.x, u.z);
    const cs = this.crystalSim;
    let best: { tx: number; tz: number } | null = null;
    let bestScore = Infinity;
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (!this._isHarvestableCrystalTile(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        if (u.badCrystalCooldown.has(idx)) continue;
        const d = Math.hypot(dx, dz);
        const variant = cs.variant[idx];
        const variantBias = variant === CRYSTAL_STARFIRE ? 1.2 : variant === CRYSTAL_VOLTAIC ? 0.6 : 0;
        const score = d - variantBias;
        if (score < bestScore) {
          bestScore = score;
          best = { tx, tz };
        }
      }
    }
    return best;
  },

  _findNearestRefinery(this: Simulation, u: SimUnitState): SimBuildingState | null {
    // Spread harvesters across multiple refineries instead of queueing at a single busy dock.
    const busyCounts = countSiblingHarvesterClaims(this, u, (other) =>
      other.state === HARV_STATE.UNLOADING || other.state === HARV_STATE.RETURN_REFINERY
        ? (other.targetRefineryId ?? null)
        : null
    );

    let best: SimBuildingState | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.team !== u.team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || b.type !== 'refinery') continue;
      const d = Math.hypot(b.x - u.x, b.z - u.z);
      const busy = busyCounts ? busyCounts.get(b.id) || 0 : 0;
      // Light load-balance penalty (~2.5 tiles per busy harvester) so nearby idle docks are used without long detours.
      const score = d + busy * 5.0;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return best;
  },

  _canGatherScrapFromHere(this: Simulation, u: SimUnitState, field: SimScrapField): boolean {
    const uTile = this.map.worldToTile(u.x, u.z);
    const fTile = this.map.worldToTile(field.x, field.z);
    return this.pathfinder.hasLineOfSight(uTile.tx, uTile.tz, fTile.tx, fTile.tz, {
      teamAlliance: this._getAlliance(u.team),
      teamId: u.team,
      movementClass: getHarvesterMoveClass(u),
    });
  },

  _updateSalvager(this: Simulation, u: SimUnitState, dt: number): void {
    if (!u.badScrapCooldown) u.badScrapCooldown = new Map();
    if (u.badScrapCooldown.size > 0) {
      for (const [k, exp] of u.badScrapCooldown.entries()) {
        if (this.time >= exp) u.badScrapCooldown.delete(k);
      }
    }
    const cap = u.cargoCap || u.cargoCapacity || 32;
    u.cargoCap = cap;
    u.cargoCapacity = cap;

    if (followWorkerOrder(this, u, dt, cap)) return;

    if (u.state === SALVAGER_STATE.SEEK_SCRAP) {
      if (u.cargo >= cap) {
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
        return;
      }
      if (isWorkerInBlockedCooldown(this, u, dt, 'no_path', 'worker.salvagerTrappedScrap')) {
        return;
      }
      const target = this._findBestScrapForSalvager(u);
      if (target) {
        u.targetScrapId = target.id;
        const path = this.pathfinder.findPathWorld(u.x, u.z, target.x, target.z, {
          teamAlliance: this._getAlliance(u.team),
          teamId: u.team,
          movementClass: getHarvesterMoveClass(u),
          allowPartial: false,
        });
        if (
          path.length > 0 ||
          (Math.hypot(target.x - u.x, target.z - u.z) <= 2.4 && this._canGatherScrapFromHere(u, target))
        ) {
          this._clearWorkerPathBlocked(u);
          u.path = path;
          u.state = SALVAGER_STATE.MOVE_TO_SCRAP;
          u.stuckTimer = 0;
        } else {
          u.badScrapCooldown.set(target.id, this.time + 5.0);
          recordWorkerSeekFailure(this, u, dt, 'no_path', 'worker.salvagerTrappedScrap');
        }
      } else if (u.cargo > 0) {
        this._clearWorkerPathBlocked(u);
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
      } else if (u.badScrapCooldown.size > 0) {
        u._blockedSec = (u._blockedSec || 0) + dt;
        if (u._blockedSec >= 1.2) {
          this._reportWorkerPathBlocked(u, 'no_path', 'worker.salvagerTrappedScrap');
        }
      } else {
        this._clearWorkerPathBlocked(u);
      }
      return;
    }

    if (u.state === SALVAGER_STATE.MOVE_TO_SCRAP) {
      const candField = u.targetScrapId != null ? this.scrapFieldById.get(u.targetScrapId) : undefined;
      const field = candField && candField.amount > 0 ? candField : undefined;
      if (!field) {
        u.targetScrapId = null;
        if (!this._advanceWaypointOrPatrol(u)) {
          u.state = SALVAGER_STATE.SEEK_SCRAP;
        }
        return;
      }
      const dist = Math.hypot(field.x - u.x, field.z - u.z);
      if (dist <= 2.4 && this._canGatherScrapFromHere(u, field)) {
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
        if (Math.hypot(field.x - u.x, field.z - u.z) <= 3.2 && this._canGatherScrapFromHere(u, field)) {
          u.path = [];
          u.state = SALVAGER_STATE.GATHER_SCRAP;
        } else {
          u.badScrapCooldown.set(field.id, this.time + 5.0);
          u.targetScrapId = null;
          if (!this._advanceWaypointOrPatrol(u)) {
            u.state = SALVAGER_STATE.SEEK_SCRAP;
          }
        }
      }
      return;
    }

    if (u.state === SALVAGER_STATE.GATHER_SCRAP) {
      if (
        tryTransitionFullWorkerToReturn(this, u, cap, SALVAGER_STATE.RETURN_SMELTER, () => {
          u.targetSmelterId = null;
        })
      ) {
        return;
      }
      const candField = u.targetScrapId != null ? this.scrapFieldById.get(u.targetScrapId) : undefined;
      const field = candField && candField.amount > 0 ? candField : null;
      if (!field) {
        u.targetScrapId = null;
        if (u.waypoints && u.waypoints.length > 0 && this._advanceWaypointOrPatrol(u)) {
          return;
        }
        // Bank the last partial load before leaving a depleted field.
        if (u.cargo > 0) {
          u.targetSmelterId = null;
          u.state = SALVAGER_STATE.RETURN_SMELTER;
        } else {
          u.state = SALVAGER_STATE.SEEK_SCRAP;
        }
        u.path = [];
        return;
      }
      const dist = Math.hypot(field.x - u.x, field.z - u.z);
      if (dist > 3.2 || !this._canGatherScrapFromHere(u, field)) {
        u.path = this._computePathForUnit(u, field.x, field.z);
        u.state = u.path.length > 0 ? SALVAGER_STATE.MOVE_TO_SCRAP : SALVAGER_STATE.SEEK_SCRAP;
        return;
      }

      turnWorkerTowardAndScoop(u, field.x, field.z, dt);

      const gatherRate = u.gatherRate || UNITS.salvager?.gatherRate || 4.0;
      u.harvestAccum += gatherRate * dt;
      if (u.harvestAccum >= 1.0) {
        const want = Math.min(Math.floor(u.harvestAccum), cap - u.cargo, Math.floor(field.amount));
        if (want > 0) {
          u.harvestAccum -= want;
          u.cargo += want;
          field.amount = Math.max(0, field.amount - want);
          if (field.hulkPieceId != null) debitHull(this, field, want);
          if (field.isWreckagePile) {
            this.waveSurvival?.onWreckageReclaimed?.(u.team, want);
          }
          // Keep depleted hull access points for fog-of-war memory.
          if (field.amount <= 0 && field.isWreckagePile && field.hulkPieceId == null) {
            const removeIdx = this.scrapFields.indexOf(field);
            if (removeIdx >= 0) this.scrapFields.splice(removeIdx, 1);
            this.scrapFieldById.delete(field.id);
            u.targetScrapId = null;
          }
        }
      }

      u.sparkTimer += dt;
      if (u.sparkTimer >= 0.4) {
        u.sparkTimer = 0;
        this.pushEffect({
          type: 'repair_spark',
          variant: SCRAP_SPARK,
          x: field.x,
          y: (field.y ?? this.map.getHeightAtWorld(field.x, field.z)) + 0.5,
          z: field.z,
          bx: u.x,
          bz: u.z,
          life: 0.3,
          maxLife: 0.3,
        });
      }

      tryTransitionFullWorkerToReturn(this, u, cap, SALVAGER_STATE.RETURN_SMELTER, () => {
        u.targetSmelterId = null;
      });
      return;
    }

    if (u.state === SALVAGER_STATE.RETURN_SMELTER) {
      const candDrop = u.targetSmelterId != null ? this.buildingById.get(u.targetSmelterId) : undefined;
      let drop =
        (candDrop &&
        candDrop.team === u.team &&
        candDrop.hp > 0 &&
        (candDrop.buildProgress ?? 1.0) >= 1.0 &&
        (candDrop.type === 'extractor' || candDrop.type === 'yard')
          ? candDrop
          : null) || this._findNearestAlloyDropoff(u);
      if (u.path.length && drop?.id !== u.targetSmelterId) u.path = [];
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
        if (isWorkerInBlockedCooldown(this, u, dt, 'blocked', 'worker.salvagerBlockedSmelter')) {
          return;
        }
        const ok = assignDropoffRouteOrFallback(
          this,
          u,
          drop,
          undefined,
          (b) => b.type === 'extractor' || b.type === 'yard',
          (b) => {
            drop = b;
            u.targetSmelterId = b.id;
          },
          dt,
          'worker.salvagerBlockedSmelter'
        );
        if (!ok) return;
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
          this._reportWorkerPathBlocked(u, 'blocked', 'worker.salvagerBlockedSmelter');
        }
        u.stuckTimer = 0;
      }
      return;
    }

    if (u.state === SALVAGER_STATE.UNLOAD_SCRAP) {
      const candDrop = u.targetSmelterId != null ? this.buildingById.get(u.targetSmelterId) : undefined;
      const ownCand =
        candDrop &&
        candDrop.team === u.team &&
        candDrop.hp > 0 &&
        (candDrop.type === 'extractor' || candDrop.type === 'yard')
          ? candDrop
          : null;
      const drop = ownCand || this._findNearestAlloyDropoff(u);
      if (!drop) {
        u.targetSmelterId = null;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        return;
      }
      if (drop !== ownCand) {
        u.targetSmelterId = drop.id;
        u.state = SALVAGER_STATE.RETURN_SMELTER;
        u.path = [];
        return;
      }

      drop.unloading = true;
      const faceYaw = Math.atan2(drop.x - u.x, drop.z - u.z);
      u.yaw = lerpAngle(u.yaw, faceYaw, clamp(u.turnRate * dt, 0, 1));
      u.turretYaw = u.yaw;
      const effUnloadTime = getEffectiveWorkerUnloadTime(this, u, drop);
      const dropAdjMult = this.strategy?.getAdjacencyBonus?.(drop)?.prodSpeedMult ?? 1.0;
      u.unloadTimer += dt * dropAdjMult;

      if (u.unloadTimer >= effUnloadTime) {
        const faction = this.getFaction(u.team);
        const docSalMult = this.strategy?.getDoctrineBonuses?.(u.team)?.salvageMult ?? 1.0;
        const yieldMult =
          (this.relics?.getTeamBonuses?.(u.team)?.yieldMult ?? 1.0) * (this.doomsday?.getEconomyYieldMult?.() ?? 1.0);
        const rawPayload = Math.round(
          (u.cargo || 0) *
            yieldMult *
            docSalMult *
            (faction.salvageMult ?? 1.0) *
            this._getUnfairAiMult(u.team, 'incomeMult')
        );
        if (!deliverWorkerRawPayload(this, u, drop, 'scrap', rawPayload, effUnloadTime)) {
          return;
        }
        u.cargo = 0;
        u.unloadTimer = 0;
        u.targetSmelterId = null;
        if (!this._advanceWaypointOrPatrol(u)) {
          u.state = SALVAGER_STATE.SEEK_SCRAP;
        }
      }
    }
  },

  _findBestScrapForSalvager(this: Simulation, u: SimUnitState): SimScrapField | null {
    const drop = this._findNearestAlloyDropoff(u);
    const rx = drop ? drop.x : u.x;
    const rz = drop ? drop.z : u.z;
    let best: SimScrapField | null = null;
    let bestScore = Infinity;
    const fields = this.scrapFields || [];
    const alliance = this._getAlliance(u.team);
    const moveCode = getHarvesterMoveClass(u) === 'hover' ? 1 : 0;
    for (let i = 0; i < fields.length; i++) {
      const sf = fields[i];
      if (!sf || sf.amount <= 0) continue;
      if (u.badScrapCooldown?.has(sf.id)) continue;
      const dUnit = Math.hypot(sf.x - u.x, sf.z - u.z);
      const dDrop = Math.hypot(sf.x - rx, sf.z - rz);
      const score = dUnit * 0.7 + dDrop * 0.65 - (sf.isWreckagePile ? 4.0 : 0);
      // Routes to blocked goals can end on a nearby tile. Gathering also
      // requires a clear line to the pile itself, so skip a covered deposit.
      if (score < bestScore && this.pathfinder.isWorldWalkableFast(sf.x, sf.z, alliance, moveCode, u.team)) {
        bestScore = score;
        best = sf;
      }
    }
    return best;
  },

  _findNearestAlloyDropoff(this: Simulation, u: SimUnitState): SimBuildingState | null {
    // Count sibling salvagers already returning/unloading at each smelter so fleets spread across nearby smelters.
    let claimCounts: Map<number, number> | null = null;
    for (let i = 0; i < this.units.length; i++) {
      const other = this.units[i];
      if (!other || other.id === u.id || other.team !== u.team || other.hp <= 0 || !other.isSalvager) continue;
      if (
        other.targetSmelterId != null &&
        (other.state === SALVAGER_STATE.RETURN_SMELTER || other.state === SALVAGER_STATE.UNLOAD_SCRAP)
      ) {
        if (!claimCounts) claimCounts = new Map();
        claimCounts.set(other.targetSmelterId, (claimCounts.get(other.targetSmelterId) || 0) + 1);
      }
    }

    let bestSmelter: SimBuildingState | null = null;
    let bestSmelterScore = Infinity;
    let bestYard: SimBuildingState | null = null;
    let bestYardDist = Infinity;
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.team !== u.team || b.hp <= 0 || (b.buildProgress ?? 1.0) < 1.0 || b.packing) continue;
      const d = Math.hypot(b.x - u.x, b.z - u.z);
      if (b.type === 'extractor') {
        const claims = claimCounts?.get(b.id) ?? 0;
        const score = d + claims * 6.5;
        if (score < bestSmelterScore) {
          bestSmelterScore = score;
          bestSmelter = b;
        }
      } else if (b.type === 'yard' && d < bestYardDist) {
        bestYardDist = d;
        bestYard = b;
      }
    }
    return bestSmelter || bestYard;
  },
};
