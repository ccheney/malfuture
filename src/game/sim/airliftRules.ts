import type { UnitState } from '../types.js';

export const DROPSHIP_CAPACITY = 4;
export const DROPSHIP_RANGE = 48;
export const DROPSHIP_COOLDOWN = 25;

export function readyToLoad(ship: UnitState): boolean {
  return (
    ship.type === 'dropship' &&
    ship.hp > 0 &&
    !ship.isDecoy &&
    !ship.dropTarget &&
    !(ship.empTimer > 0) &&
    (ship.liftCooldown ?? 0) <= 0 &&
    (ship.passengerCount ?? 0) < DROPSHIP_CAPACITY
  );
}

export function canBoardDropship(unit: UnitState, ship: UnitState): boolean {
  return (
    readyToLoad(ship) &&
    unit.team === ship.team &&
    unit.hp > 0 &&
    unit.category === 'droid' &&
    !unit.flying &&
    !unit.isDecoy &&
    !unit.isBroodling &&
    !unit.morphing &&
    (unit.morphProgress ?? 0) <= 0 &&
    !unit.morphTargetType &&
    unit.garrisonedIn == null &&
    unit.hasRelicId == null &&
    !(unit.empTimer > 0) &&
    (unit.harpoonedTimer ?? 0) <= 0
  );
}

export function inDropshipRange(ship: UnitState, x: number, z: number): boolean {
  return !ship.liftOrigin || Math.hypot(x - ship.liftOrigin.x, z - ship.liftOrigin.z) <= DROPSHIP_RANGE + 1e-6;
}
