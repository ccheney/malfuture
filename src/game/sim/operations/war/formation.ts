import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import { resolveBuildingDef, resolveUnitDef } from '../../../config.js';
import type { SimBuildingState } from '../../../simulation.js';
import type { Field } from '../types.js';

/** Concentric tile search. The same map and orders always yield the same layout. */
function* rings(tx: number, tz: number, radius: number) {
  yield { tx, tz };
  for (let d = 1; d <= radius; d++) {
    for (let n = -d; n < d; n++) {
      yield { tx: tx + n, tz: tz - d };
      yield { tx: tx + d, tz: tz + n };
      yield { tx: tx - n, tz: tz + d };
      yield { tx: tx - d, tz: tz - n };
    }
  }
}

export function placeCampBuilding(
  sim: Field,
  team: number,
  type: string,
  cell: Cell,
  dx: number,
  dz: number,
  yardTier = 1
): SimBuildingState | null {
  const def = resolveBuildingDef(type, sim.teams[team].faction);
  if (!def) return null;
  const { tx: x, tz: z } = sim.map.campaign.cells[cell].center;
  const sx = x + dx - Math.floor(def.w / 2);
  const sz = z + dz - Math.floor(def.h / 2);
  const options = { free: true, instant: true, ignoreInfluence: true, yardTier };
  // Never flatten a cliff, bury a starter deposit or obstruct an exit.
  candidates: for (const { tx, tz } of rings(sx, sz, 19)) {
    if (!sim.map.inBounds(tx, tz) || !sim.map.inBounds(tx + def.w - 1, tz + def.h - 1)) continue;
    for (let j = tz; j < tz + def.h; j++) {
      for (let i = tx; i < tx + def.w; i++) {
        const k = j * sim.map.size + i;
        if (
          !sim.map.buildGrid[k] ||
          !sim.map.walkGrid[k] ||
          sim.pathfinder.buildingGrid[k] ||
          sim.crystalSim?.amount[k] ||
          sim.crystalSim?.roots[k]
        )
          continue candidates;
      }
    }
    if (sim.canPlaceBuilding(team, type, tx, tz, options)) {
      return sim.placeBuilding(team, type, tx, tz, options);
    }
  }
  return null;
}

export function deployTroop(
  sim: Field,
  team: number,
  type: string,
  x: number,
  z: number,
  towards: { x: number; z: number }
) {
  const options = { teamId: team, teamAlliance: sim._getAlliance(team) };
  const def = resolveUnitDef(type, sim.teams[team].faction);
  if (!def) throw new Error(`Unknown detachment unit ${type}`);
  for (const { tx, tz } of rings(x, z, 14)) {
    if (!sim.map.inBounds(tx, tz) || !sim.pathfinder.isTileWalkable(tx, tz, options)) continue;
    const w = sim.map.tileToWorld(tx, tz);
    if (sim.units.some((u) => u.hp > 0 && Math.hypot(w.x - u.x, w.z - u.z) < (u.radius || 1) + (def.radius || 1) + 0.3))
      continue;
    const unit = sim.spawnUnit(team, type, w.x, w.z, Math.atan2(towards.x - w.x, towards.z - w.z));
    if (unit) return unit;
  }
}
