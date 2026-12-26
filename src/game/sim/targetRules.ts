import { TILE_SIZE } from '../../engine/math.js';
import { BUILDINGS, UNITS } from '../config.js';
import type { SimBuildingState, SimUnitState, SimTarget, Simulation, WeaponLike } from '../simulation.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import { canAttackLayer } from './airCombat.js';
import { canTargetHeavyDrone } from './logisticsTriage.js';
import {
  BUILDING_LOS_EYE_OFFSET,
  UNIT_LOS_EYE_OFFSET,
  computeObserverSightTiles,
  hasTerrainLineOfSight,
} from '../fogOfWar.js';
function isTargetVisibleInFog(
  teamFog:
    | { isWorldVisible?: (wx: number, wz: number) => boolean; isVisible?: (tx: number, tz: number) => boolean }
    | null
    | undefined,
  target: { x: number; z: number; kind?: string; tx?: number; tz?: number; w?: number; h?: number }
): boolean {
  if (!teamFog) return false;
  if (teamFog.isWorldVisible?.(target.x, target.z)) return true;
  if (
    target.kind === 'building' &&
    typeof target.tx === 'number' &&
    typeof target.tz === 'number' &&
    teamFog.isVisible
  ) {
    const tx0 = target.tx;
    const tz0 = target.tz;
    const tx1 = tx0 + Math.max(1, target.w ?? 1) - 1;
    const tz1 = tz0 + Math.max(1, target.h ?? 1) - 1;
    return (
      teamFog.isVisible(tx0, tz0) ||
      teamFog.isVisible(tx1, tz0) ||
      teamFog.isVisible(tx0, tz1) ||
      teamFog.isVisible(tx1, tz1)
    );
  }
  return false;
}

/**
 * Vision-gated target visibility check (team FoW + unobstructed direct self-sight fallback).
 * Preserves all existing stealth/concealment gates while preventing blind firing into shroud
 * or uphill across blocking cliffs without a spotter.
 */
export function canActorSeeTarget(
  sim: Simulation,
  team: number,
  x: number,
  z: number,
  target: {
    x: number;
    z: number;
    kind?: string;
    tx?: number;
    tz?: number;
    w?: number;
    h?: number;
    radius?: number;
    flying?: boolean;
  },
  actor?: SimUnitState | SimBuildingState
): boolean {
  if (sim.teams?.[team]?.isWaveDirector) return true;
  const teamFog = sim.getTeamFog?.(team) ?? sim.teamFogs?.[team] ?? (team === (sim.localTeam ?? 0) ? sim.fog : null);
  if (!sim.fog && !teamFog) return true;
  if (isTargetVisibleInFog(teamFog, target)) return true;
  const ox = actor ? actor.x : x;
  const oz = actor ? actor.z : z;
  const isFlying = Boolean(actor && actor.kind === 'unit' && actor.flying);
  const baseSight = actor
    ? actor.sight || (actor.kind === 'building' ? BUILDINGS[actor.type]?.sight : UNITS[actor.type]?.sight) || 12
    : 12;
  const effSightTiles = computeObserverSightTiles(
    baseSight,
    sim.map,
    ox / TILE_SIZE,
    oz / TILE_SIZE,
    isFlying,
    actor?.sightJamTimer,
    actor?.sightJamMult
  );
  const targetRadius =
    target.kind === 'building' ? Math.max(target.w ?? 1, target.h ?? 1) * TILE_SIZE * 0.5 : target.radius || 0.5;
  const maxSightWorld = effSightTiles * TILE_SIZE + targetRadius;
  const dx = target.x - ox;
  const dz = target.z - oz;
  if (dx * dx + dz * dz > maxSightWorld * maxSightWorld) return false;
  if (isFlying || target.flying || !sim.map?.heights) return true;
  const eyeOffset = actor?.kind === 'building' ? BUILDING_LOS_EYE_OFFSET : UNIT_LOS_EYE_OFFSET;
  return hasTerrainLineOfSight(sim.map, ox, oz, target.x, target.z, { eyeOffset });
}

/** Team-owned targets require a state of war. Neutral map objects have separate rules. */
export function hostileTarget(sim: Simulation, team: number, target: SimTarget): boolean {
  return target.team == null || target.team < 0 || sim.isEnemyTeam(team, target.team);
}

export function canDirectAttack(sim: Simulation, u: SimUnitState, target: SimTarget): boolean {
  if (
    !u.weapon ||
    target.hp <= 0 ||
    !hostileTarget(sim, u.team, target) ||
    !canAttackLayer(u.weapon, target.flying) ||
    !canTargetHeavyDrone(sim, u.team, target)
  )
    return false;
  if (target.kind === 'unit') return !isEnemyUnitConcealedToViewer(target, sim, u.team);
  if (target.kind === 'building') return !isEnemySleeperHiddenToViewer(target, sim, u.team);
  return true;
}

/** Resolve relations once for each launched round, even if the launcher later disappears. */
export function hostileTeamsAtLaunch(sim: Simulation, team: number): number {
  let mask = 0;
  for (let i = 0; i < sim.teams.length; i++) if (sim.isEnemyTeam(team, i)) mask |= 1 << i;
  return mask;
}
export function allowsImpact(
  sim: Simulation,
  info: WeaponLike | null,
  source: number,
  team: number | undefined
): boolean {
  if (team == null || team < 0) return true;
  const mask = info && 'hostileTeams' in info ? info.hostileTeams : undefined;
  if (typeof mask === 'number') return !!(mask & (1 << team));
  return source < 0 || sim.isEnemyTeam(source, team);
}
