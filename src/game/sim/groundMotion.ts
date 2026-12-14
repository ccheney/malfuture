import type { Pathfinder } from '../pathfinding.js';
import type { BridgeWorld } from '../map/bridgeGeometry.js';
import { groundMoveCode, movementHeight, type MovingBody } from './movementHeight.js';

export type GroundMotionFinder = Partial<Pick<Pathfinder, 'canMoveWorldFast' | 'isWorldWalkableFast'>> & {
  isWorldWalkable?: (x: number, z: number, alliance?: number) => boolean;
};

interface MotionWorld extends BridgeWorld {
  _getAlliance?: (team: number) => number;
  pathfinder?: GroundMotionFinder | null;
}

/** Tethers, shockwaves and magnetic pulls obey the same barriers as orders.
 * A pouncing Mantis can leap over a gap but still needs a legal landing. */
export function displaceGroundUnit(
  sim: MotionWorld,
  u: MovingBody & { team: number; x: number; z: number; y?: number },
  x: number,
  z: number,
  leap = false
): boolean {
  const pf = sim.pathfinder;
  const alliance = sim._getAlliance?.(u.team) ?? -1;
  const move = groundMoveCode(u);
  if (!leap && pf?.canMoveWorldFast) {
    if (!pf.canMoveWorldFast(u.x, u.z, x, z, alliance, move, u.team)) return false;
  } else if (pf?.isWorldWalkableFast) {
    if (!pf.isWorldWalkableFast(x, z, alliance, move, u.team)) return false;
  } else if (pf?.isWorldWalkable && !pf.isWorldWalkable(x, z, alliance)) return false;
  u.x = x;
  u.z = z;
  u.y = movementHeight(sim, u, x, z);
  return true;
}
