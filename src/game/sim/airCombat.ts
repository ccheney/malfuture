import { BUILDINGS, UNITS } from '../config.js';
import type { WeaponLike } from '../simulation.js';
import type { WeaponDef } from '../types.js';

export function canAttackLayer(weapon: WeaponDef, flying: unknown): boolean {
  return flying === true ? weapon.canHitAir : !weapon.airOnly;
}

/** A projectile retains the launcher's type even after its destruction and across saves. */
export function isAirOnly(weapon: WeaponLike | null | undefined): boolean {
  if (!weapon) return false;
  if ('attackerType' in weapon && weapon.attackerType) {
    const source = BUILDINGS[weapon.attackerType] ?? UNITS[weapon.attackerType];
    return Boolean(source?.weapon?.airOnly);
  }
  return 'airOnly' in weapon && Boolean(weapon.airOnly);
}

export function airCombatSource(type: string | undefined): string | undefined {
  return type === 'sam' || type === 'interceptor' || type === 'gunship' ? type : undefined;
}
