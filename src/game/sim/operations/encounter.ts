import { resolveBuildingDef } from '../../config.js';
import { forEachFootprintTile } from '../simHelpers.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../../engine/math.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import type { Simulation, SimBuildingState, SimUnitState } from '../../simulation.js';
import type { Field } from './types.js';

function isWalkableClear(sim: Simulation, wx: number, wz: number, pad = 1.0): boolean {
  const tx = clamp(Math.floor(wx / TILE_SIZE), 1, MAP_SIZE - 2);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 1, MAP_SIZE - 2);
  if (sim.map?.walkGrid && sim.map.walkGrid[tz * MAP_SIZE + tx] !== 1) return false;
  return !sim.buildings.some((b) => {
    if (!b || b.hp <= 0) return false;
    return (
      wx >= b.tx * TILE_SIZE - pad &&
      wx <= (b.tx + b.w) * TILE_SIZE + pad &&
      wz >= b.tz * TILE_SIZE - pad &&
      wz <= (b.tz + b.h) * TILE_SIZE + pad
    );
  });
}

export function resolveClearCampaignPos(sim: Simulation, wx: number, wz: number, radius = 0): [number, number] {
  const cx0 = clamp(wx, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
  const cz0 = clamp(wz, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
  // Reinforcements joining an existing formation also need space between
  // the units. A walkable tile alone can put them underneath a tank.
  const clear = (x: number, z: number) =>
    isWalkableClear(sim, x, z) &&
    (!radius ||
      !sim.units.some(
        (u) => !u.dead && !u.flying && !u.garrisonedIn && Math.hypot(u.x - x, u.z - z) < u.radius + radius
      ));
  if (clear(cx0, cz0)) return [cx0, cz0];
  for (let r = 1; r <= 10; r++) {
    const step = r * TILE_SIZE;
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const px = clamp(cx0 + Math.cos(ang) * step, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      const pz = clamp(cz0 + Math.sin(ang) * step, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      if (clear(px, pz)) return [px, pz];
    }
  }
  return radius ? resolveClearCampaignPos(sim, wx, wz) : [cx0, cz0];
}

export function spawnDetachmentFormation(
  sim: Simulation,
  team: number,
  unitTypes: readonly string[],
  centerX: number,
  centerZ: number,
  yaw: number,
  opts: { holdPosition?: boolean } = {}
): SimUnitState[] {
  const spawned: SimUnitState[] = [];
  const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(unitTypes.length))));
  for (let i = 0; i < unitTypes.length; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const ox = (col - (cols - 1) * 0.5) * 2.5;
    const oz = (row - 0.5) * 2.5;
    const [ux, uz] = resolveClearCampaignPos(sim, centerX + ox, centerZ + oz);
    const u = sim.spawnUnit(team, unitTypes[i], ux, uz, yaw) as SimUnitState | null;
    if (u) {
      if (opts.holdPosition) {
        // Stance is respected by target acquisition and restored in saves.
        sim.setUnitStance(u.id, 'hold');
      }
      spawned.push(u);
    }
  }
  return spawned;
}

// Chapter patrols and reinforcements are directed by the script rather than
// a skirmish base. A stationary group stays at its assigned site.
export function spawnCrew(
  sim: Field,
  team: 0 | 1,
  at: SurveyGridCoord,
  types: readonly string[],
  target?: SurveyGridCoord
): SimUnitState[] {
  if (!sim.teams[team]) return [];
  const origin = sim.map.campaign.cells[at].worldCenter;
  const destination = target && sim.map.campaign.cells[target].worldCenter;
  const group = spawnDetachmentFormation(sim, team, types, origin.x, origin.z, team ? Math.PI : 0, {
    holdPosition: team === 1 && !destination,
  });
  if (destination && group.length)
    sim.issueMove(
      group.map((u) => u.id),
      destination.x,
      destination.z,
      { attackMove: true }
    );
  return group;
}

// Keep the middle of a road passable. Each objective gets a real footprint
// on its own district's buildable tiles, outside normal Yard influence.
export function placeObjective(sim: Field, team: 0 | 1, type: string, at: SurveyGridCoord): SimBuildingState | null {
  const opts = { free: true, instant: true, ignoreInfluence: true };
  if (!sim.teams[team]) return null;
  const dim = resolveBuildingDef(type, sim.teams[team].faction);
  if (!dim) return null;
  const { w, h } = dim;
  const { tx, tz } = sim.map.campaign.cells[at].center;
  for (let r = 2; r <= 8; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = tx + dx - Math.floor(w / 2),
          z = tz + dz - Math.floor(h / 2);
        if (forEachFootprintTile(sim.map, x, z, w, h, (_x, _z, i) => !sim.map.buildGrid[i] || !sim.map.walkGrid[i]))
          continue;
        if (!sim.canPlaceBuilding(team, type, x, z, opts)) continue;
        const placed = sim.placeBuilding(team, type, x, z, opts);
        if (placed) return placed;
      }
  return null;
}
