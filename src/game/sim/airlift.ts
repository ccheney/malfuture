/** Infantry transfers. Only the ship participates in targeting, movement and fog while airborne. */
import { TILE_SIZE, WORLD_SIZE } from '../../engine/math.js';
import { UNITS } from '../config.js';
import type { SimUnitState, Simulation } from '../simulation.js';
import type { AirPassenger, UnitState } from '../types.js';
import { recordKillCredit, startUnitMove, type KillAttackerRef } from './simHelpers.js';
import {
  DROPSHIP_CAPACITY,
  DROPSHIP_COOLDOWN,
  DROPSHIP_RANGE,
  inDropshipRange,
  canBoardDropship,
  readyToLoad,
} from './airliftRules.js';

const BOARD_DISTANCE = 2.4;
const DROP_DISTANCE = 0.85;
type Point = { x: number; z: number };

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// Freeze infantry effects in transit. Stowing a unit must not cleanse a mark or regenerate a spent shield.
const STATUS_FIELDS = [
  'shieldHp',
  'maxShieldHp',
  'shieldRegenDelay',
  'overshield',
  'overshieldTimer',
  'cloaked',
  'stealthed',
  'cloakTimer',
  'firingRevealTimer',
  'leapCooldown',
  'pounceCooldown',
  'corrosionStacks',
  'corrosionTimer',
  'bountyTimer',
  'bountyMarkTeam',
  'thermalMarkTimer',
  'thermalMarkMult',
  'preyMarkTimer',
  'preyHuntTimer',
  'preySpeedMult',
  'burnTimer',
  'burnDps',
  'cryoChillTimer',
  'exposedTimer',
  'sightJamTimer',
  'sightJamMult',
  'magneticSlowTimer',
  'magneticSlowMult',
  'orbitalMirrorTimer',
  'orbitalMirrorDmgMult',
  'orbitalMirrorRangeMult',
  'blindFlashTimer',
  'freezeTimer',
  'armorFractureTimer',
  'armorFractureReduction',
  'xp',
] as const;

function passengerOf(u: SimUnitState): AirPassenger {
  const p: AirPassenger = {
    id: u.id,
    team: u.team,
    type: u.type,
    hp: u.hp,
    maxHp: u.maxHp,
    popCost: u.popCost ?? 1,
    kills: u.kills,
    vetRank: u.vetRank,
    vetXp: u.vetXp ?? 0,
    stance: u.stance,
    cooldown: u.cooldown,
    walkPhase: u.walkPhase,
  };
  for (const key of STATUS_FIELDS) {
    const value = u[key];
    if (typeof value === 'number' || typeof value === 'boolean') (p.status ??= {})[key] = value;
  }
  return p;
}

function transferEffect(sim: Simulation, ship: SimUnitState, u: SimUnitState, boarding: boolean): void {
  sim.pushEffect({
    type: 'airlift',
    team: ship.team,
    variant: boarding ? 1 : 2,
    x: u.x,
    y: u.y,
    z: u.z,
    tx: ship.x,
    ty: ship.y,
    tz: ship.z,
    life: 0.6,
    maxLife: 0.6,
  });
}

function board(sim: Simulation, u: SimUnitState, ship: SimUnitState): void {
  const index = sim.units.indexOf(u);
  if (index < 0) return;
  delete u.boardTargetId;
  ship.liftOrigin ??= { x: ship.x, z: ship.z };
  ship.passengerCount = (ship.passengers ??= []).push(passengerOf(u));
  sim.units.splice(index, 1);
  sim.unitById.delete(u.id);
  transferEffect(sim, ship, u, true);
}

function loadDropship(this: Simulation, team: number, unitIds: readonly number[], dropshipId: number): boolean {
  const ship = this.unitById.get(dropshipId);
  if (!ship || ship.team !== team || !readyToLoad(ship)) return false;
  const candidates: SimUnitState[] = [];
  for (const id of new Set(unitIds)) {
    const unit = this.unitById.get(id);
    if (unit && !this.legends?.special(id) && canBoardDropship(unit, ship)) candidates.push(unit);
  }
  candidates.sort((a, b) => distance(a, ship) - distance(b, ship) || a.id - b.id);
  let seats = DROPSHIP_CAPACITY - (ship.passengerCount ?? 0);
  let ordered = false;
  let boarded = false;
  for (const unit of candidates) {
    if (!seats) break;
    if (distance(unit, ship) <= BOARD_DISTANCE) {
      board(this, unit, ship);
      boarded = true;
    } else {
      // An unreachable rendezvous must leave existing orders intact. The ordinary move
      // fallback can end too far away to board when the ship hovers over water.
      const path = this.pathfinder.findPathWorld(unit.x, unit.z, ship.x, ship.z, {
        teamId: team,
        teamAlliance: this._getAlliance(team),
        movementClass: unit.movementClass,
      });
      if (!path.length || distance(ship, path[path.length - 1]) > BOARD_DISTANCE) continue;
      startUnitMove(unit, ship.x, ship.z, path, false);
      unit._pendingGarrisonId = undefined;
      unit.pathBlocked = false;
      unit.pathBlockedReason = undefined;
      unit.boardTargetId = ship.id;
    }
    seats--;
    ordered = true;
  }
  if (ordered) this.issueStop(ship.id);
  if (boarded) this._rebuildUnitSpatialGrid();
  return ordered;
}

/** Reserve the whole squad's landing positions before releasing anyone, including when ground changes in flight. */
function landingSites(sim: Simulation, ship: SimUnitState, target: Point, count: number): Point[] | null {
  const alliance = sim._getAlliance(ship.team);
  const clear = (x: number, z: number) => sim.pathfinder.isWorldWalkableFast(x, z, alliance, 0, ship.team);
  if (!clear(target.x, target.z)) return null;
  const sites: Point[] = [];
  const tile = sim.map.worldToTile(target.x, target.z);
  // One droid per tile centre gives even the largest infantry clearance from adjacent walls.
  for (let ring = 0; ring <= 2; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const pos = sim.map.tileToWorld(tile.tx + dx, tile.tz + dz);
        if (distance(pos, target) > TILE_SIZE * 1.65 || !clear(pos.x, pos.z)) continue;
        if (ship.liftOrigin && distance(pos, ship.liftOrigin) > DROPSHIP_RANGE) continue;
        if (sim.units.some((u) => !u.flying && u.hp > 0 && distance(pos, u) < u.radius + 0.5)) continue;
        sites.push(pos);
        if (sites.length === count) return sites;
      }
    }
  }
  return null;
}

function disembark(sim: Simulation, ship: SimUnitState, target: Point): boolean {
  const manifest = ship.passengers;
  if (!manifest?.length) return false;
  const sites = landingSites(sim, ship, target, manifest.length);
  sim.issueStop(ship.id);
  if (!sites) {
    ship.pathBlocked = true;
    ship.pathBlockedReason = 'blocked';
    return false;
  }
  for (let i = 0; i < manifest.length; i++) {
    const p = manifest[i];
    const pos = sites[i];
    const u = sim.spawnUnit(ship.team, p.type, pos.x, pos.z, ship.yaw, p)!;
    u.kills = p.kills;
    u.vetRank = p.vetRank;
    u.vetXp = p.vetXp;
    u.popCost = p.popCost;
    u.stance = p.stance;
    u.guardAnchor = u.stance === 'guard' ? pos : null;
    u.cooldown = p.cooldown;
    u.hp = p.hp;
    u.maxHp = p.maxHp;
    if (p.status) {
      for (const key of STATUS_FIELDS) {
        const value = p.status[key];
        if (value !== undefined) (u as Record<string, unknown>)[key] = value;
      }
    }
    sim._recalcUnitStats(u);
    u._prevHp = u.hp;
    transferEffect(sim, ship, u, false);
  }
  ship.passengerCount = 0;
  delete ship.passengers;
  delete ship.liftOrigin;
  ship.liftCooldown = DROPSHIP_COOLDOWN;
  ship.pathBlocked = false;
  ship.pathBlockedReason = undefined;
  return true;
}

function unloadDropship(this: Simulation, team: number, dropshipId: number, x: number, z: number): boolean {
  const ship = this.unitById.get(dropshipId);
  if (
    !ship ||
    ship.type !== 'dropship' ||
    ship.team !== team ||
    ship.hp <= 0 ||
    !ship.passengers?.length ||
    ship.empTimer > 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(z) ||
    x < 1 ||
    z < 1 ||
    x > WORLD_SIZE - 1 ||
    z > WORLD_SIZE - 1 ||
    !inDropshipRange(ship, x, z)
  )
    return false;
  const target = { x, z };
  if (distance(ship, target) <= DROP_DISTANCE) return disembark(this, ship, target);
  // Terrain and occupancy are intentionally checked only when the aircraft reaches the destination.
  this.issueMove(ship.id, x, z);
  ship.dropTarget = target;
  return true;
}

export const airliftMethods = { loadDropship, unloadDropship };

/** Run after movement and separation. Never splice the units array inside its normal update loop. */
export function stepAirlifts(sim: Simulation, dt: number): void {
  let boarded = false;
  for (let i = sim.units.length - 1; i >= 0; i--) {
    const u = sim.units[i];
    if (u.hp <= 0) continue;
    if (u.boardTargetId != null) {
      const ship = sim.unitById.get(u.boardTargetId);
      if (!ship || !canBoardDropship(u, ship) || ship.state !== 'IDLE') {
        delete u.boardTargetId;
      } else if (distance(ship, u) <= BOARD_DISTANCE) {
        board(sim, u, ship);
        boarded = true;
      } else if (u.state !== 'MOVING' || !u.moveGoal || distance(ship, u.moveGoal) > BOARD_DISTANCE) {
        delete u.boardTargetId;
      }
      continue;
    }
    if (u.type !== 'dropship') continue;
    if (u.liftCooldown) u.liftCooldown = Math.max(0, u.liftCooldown - dt);
    if (!u.liftOrigin) continue;
    const d = distance(u, u.liftOrigin);
    // Wind, collisions and queued orders must respect the same radius as direct movement.
    if (d > DROPSHIP_RANGE) {
      u.x = u.liftOrigin.x + (u.x - u.liftOrigin.x) * (DROPSHIP_RANGE / d);
      u.z = u.liftOrigin.z + (u.z - u.liftOrigin.z) * (DROPSHIP_RANGE / d);
      u.y = sim.map.getHeightAtWorld(u.x, u.z) + u.hoverHeight;
      if (u.moveGoal && !inDropshipRange(u, u.moveGoal.x, u.moveGoal.z)) sim.issueStop(u.id);
    }
    if (!u.dropTarget || u.empTimer > 0) continue;
    if (distance(u, u.dropTarget) <= DROP_DISTANCE) {
      disembark(sim, u, u.dropTarget);
    } else if (!u.path.length) {
      // Wind and air separation can displace a stopped ship. The requested drop remains
      // authoritative even if a restored route ended just short of the destination.
      u.state = 'MOVING';
      u.moveGoal = { ...u.dropTarget };
      u.path = [{ ...u.dropTarget }];
    }
  }
  if (boarded) sim._rebuildUnitSpatialGrid();
}

export function losePassengers(sim: Simulation, ship: SimUnitState, attacker: KillAttackerRef | null): void {
  if (!ship.passengers) return;
  for (const p of ship.passengers) {
    sim.stats[ship.team].unitsLost++;
    sim._recordEntityLoss('unit', p.id, p.type, ship.team, ship.x, ship.z, attacker?.team ?? null);
    recordKillCredit(sim, attacker, ship.team);
  }
  delete ship.passengers;
  delete ship.liftOrigin;
  delete ship.dropTarget;
  ship.passengerCount = 0;
}

/** Sparse extension shared by full saves and network unit rows, with no new bytes on ordinary units. */
export type AirliftState = Pick<
  UnitState,
  'passengers' | 'boardTargetId' | 'dropTarget' | 'liftOrigin' | 'liftCooldown'
>;

export function packAirlift(unit: UnitState): AirliftState | undefined {
  if (unit.boardTargetId != null) return { boardTargetId: unit.boardTargetId };
  if (!unit.passengers?.length && !unit.liftCooldown) return undefined;
  const out: AirliftState = {};
  if (unit.liftCooldown) out.liftCooldown = unit.liftCooldown;
  if (unit.liftOrigin) out.liftOrigin = { ...unit.liftOrigin };
  if (unit.dropTarget) out.dropTarget = { ...unit.dropTarget };
  if (unit.passengers)
    out.passengers = unit.passengers.map((p) => ({ ...p, ...(p.status && { status: { ...p.status } }) }));
  return out;
}

export function restoreAirlift(unit: UnitState, data: AirliftState | undefined): void {
  if (data?.boardTargetId != null) unit.boardTargetId = data.boardTargetId;
  else if (unit.boardTargetId != null) delete unit.boardTargetId;
  if (unit.type !== 'dropship') return;
  unit.liftCooldown = data?.liftCooldown ?? 0;
  unit.passengers = data?.passengers
    ?.filter((p) => p.team === unit.team && p.hp > 0 && UNITS[p.type]?.category === 'droid')
    .slice(0, DROPSHIP_CAPACITY)
    .map((p) => ({ ...p, ...(p.status && { status: { ...p.status } }) }));
  unit.passengerCount = unit.passengers?.length ?? 0;
  unit.liftOrigin = unit.passengerCount && data?.liftOrigin ? { ...data.liftOrigin } : undefined;
  unit.dropTarget = unit.passengerCount && data?.dropTarget ? { ...data.dropTarget } : undefined;
}
