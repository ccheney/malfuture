import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import { getYardDeployBaseTile } from '../sim/simHelpers.js';
import type { AIInfluenceMap } from './influenceMap.js';
import type { AIBuildingState, AIFogLike, AISimulationLike, AIUnitState } from './perception.js';

export const YARD_SPACING = 22;
const MAX_THREAT = 5;
const ROUTES_PER_THINK = 12;

type Site = { x: number; z: number; tx: number; tz: number; score: number };

/** Placement rules include live blockers. Probe only footprints the team
 * can see, including the four corners of a yard on a fog boundary. */
function knownFootprint(fog: AIFogLike, tx: number, tz: number, w: number, h: number): boolean {
  for (let z = tz; z < tz + h; z++) {
    for (let x = tx; x < tx + w; x++) {
      const wx = (x + 0.5) * TILE_SIZE,
        wz = (z + 0.5) * TILE_SIZE;
      const known =
        fog.isVisible?.(x, z) ??
        fog.isWorldVisible?.(wx, wz) ??
        fog.isExplored?.(x, z) ??
        fog.isWorldExplored?.(wx, wz);
      if (!known) return false;
    }
  }
  return true;
}

/** Ordinary movement permits a partial path to a disconnected shore. A
 * capacity expansion must be able to reach its exact deployment tile. */
function canReach(sim: AISimulationLike, influence: AIInfluenceMap, u: AIUnitState, site: Site): boolean {
  const path = sim.pathfinder?.findPathWorld?.(u.x, u.z, site.x, site.z, {
    teamId: u.team,
    teamAlliance: sim.teams?.[u.team]?.allianceTeam ?? u.team,
    movementClass: u.movementClass ?? 'ground',
    allowPartial: false,
  });
  if (!path) return false;
  const end = path.at(-1);
  if (!end || Math.hypot(site.x - end.x, site.z - end.z) > 0.5) return false;
  let from = { x: u.x, z: u.z };
  for (const to of path) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 4);
    for (let j = 1; j <= steps; j++) {
      if (
        influence.sample('threat', from.x + ((to.x - from.x) * j) / steps, from.z + ((to.z - from.z) * j) / steps) >
        MAX_THREAT
      )
        return false;
    }
    from = to;
  }
  return true;
}

/** A mature base needs clear land, even when the highest-value resource
 * basin already has a yard. Never require construction influence or a pylon. */
export function chooseCapacitySite(
  sim: AISimulationLike,
  influence: AIInfluenceMap,
  u: AIUnitState,
  yards: AIBuildingState[],
  fog: AIFogLike | null | undefined,
  attempt: number
): { x: number; z: number; here: boolean } | null {
  if (!sim.canDeployMcvAt || !fog) return null;
  const { baseTx, baseTz, yw, yh } = getYardDeployBaseTile(u.x, u.z);
  const size = sim.map?.size ?? MAP_SIZE;
  const radius = Math.min(size, 24 + attempt * 4);
  const sites: Site[] = [];
  for (let tz = Math.max(0, baseTz - radius); tz <= Math.min(size - yh, baseTz + radius); tz++) {
    for (let tx = Math.max(0, baseTx - radius); tx <= Math.min(size - yw, baseTx + radius); tx++) {
      const x = (tx + yw * 0.5) * TILE_SIZE,
        z = (tz + yh * 0.5) * TILE_SIZE;
      if (yards.some((b) => (x - b.x) ** 2 + (z - b.z) ** 2 < YARD_SPACING ** 2)) continue;
      if (!knownFootprint(fog, tx, tz, yw, yh)) continue;
      const risk = influence.sample('threat', x, z);
      if (risk > MAX_THREAT) continue;
      if (tx === baseTx && tz === baseTz) {
        if (sim.canDeployMcvAt(u.team, tx, tz, u.id)) return { x, z, here: true };
        continue;
      }
      const score = Math.hypot(x - u.x, z - u.z) + risk * 6 - Math.min(6, influence.sample('resource', x, z));
      sites.push({ x, z, tx, tz, score });
    }
  }
  sites.sort((a, b) => a.score - b.score);
  // Rotate attempts when a changed obstacle or a disconnected basin
  // invalidates the nearest choices. Keep pathfinding work bounded.
  let tried = 0;
  for (let i = 0; i < sites.length && tried < ROUTES_PER_THINK; i++) {
    const site = sites[(i + attempt * ROUTES_PER_THINK) % sites.length];
    if (!sim.canDeployMcvAt(u.team, site.tx, site.tz, u.id)) continue;
    tried++;
    if (canReach(sim, influence, u, site)) return { x: site.x, z: site.z, here: false };
  }
  return null;
}
