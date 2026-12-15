/**
 * Shared low-level helpers used across the AI perception, spatial influence,
 * and squad-commander layers.
 */

import { isSupportVehicle } from '../sim/supportOrders.js';
import { TILE_SIZE } from '../../engine/math.js';
import type { AISimulationLike } from './perception.js';

/** Production orders and cache raids share the Easy opening's force limit. */
export function openingCombatLimit(difficulty: string, time: number): number {
  return difficulty === 'easy' && time <= 365 ? 5 : Infinity;
}

export function countsTowardCombatLimit(type: string): boolean {
  return type !== 'harvester' && type !== 'salvager' && type !== 'mcv' && !isSupportVehicle(type);
}

function getTeamAlliance(sim: AISimulationLike | null | undefined, teamId: number): number | undefined {
  return sim?.teams?.[teamId]?.allianceTeam;
}

/**
 * Returns whether `otherTeam` is an enemy of `myTeamId` using simulation hooks
 * or alliance-group comparison when available.
 */
export function isEnemyTeamFor(
  sim: AISimulationLike | null | undefined,
  myTeamId: number,
  otherTeam: number | null | undefined
): boolean {
  if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
  if (otherTeam === myTeamId) return false;
  if (typeof sim?.isEnemyTeam === 'function') {
    return sim.isEnemyTeam(myTeamId, otherTeam);
  }
  const myAlliance = getTeamAlliance(sim, myTeamId);
  const otherAlliance = getTeamAlliance(sim, otherTeam);
  if (myAlliance !== undefined && otherAlliance !== undefined) {
    return myAlliance !== otherAlliance;
  }
  return true;
}

/**
 * Returns whether `otherTeam` is an ally of `myTeamId` (including self) using
 * simulation hooks or alliance-group comparison when available.
 */
export function isAllyTeamFor(
  sim: AISimulationLike | null | undefined,
  myTeamId: number,
  otherTeam: number | null | undefined
): boolean {
  if (otherTeam === undefined || otherTeam === null || otherTeam < 0) return false;
  if (otherTeam === myTeamId) return true;
  if (typeof sim?.isAllyTeam === 'function') {
    return sim.isAllyTeam(myTeamId, otherTeam);
  }
  const myAlliance = getTeamAlliance(sim, myTeamId);
  const otherAlliance = getTeamAlliance(sim, otherTeam);
  if (myAlliance !== undefined && otherAlliance !== undefined) {
    return myAlliance === otherAlliance;
  }
  return false;
}

/**
 * Iterates every map tile `(tx, tz)` in row-major order, passing its flat index
 * and world-space tile center `(wx, wz)`.
 */
export function forEachMapTile(
  mapSize: number,
  visitor: (tx: number, tz: number, idx: number, wx: number, wz: number) => void
): void {
  for (let tz = 0; tz < mapSize; tz++) {
    const row = tz * mapSize;
    const wz = (tz + 0.5) * TILE_SIZE;
    for (let tx = 0; tx < mapSize; tx++) {
      visitor(tx, tz, row + tx, (tx + 0.5) * TILE_SIZE, wz);
    }
  }
}
