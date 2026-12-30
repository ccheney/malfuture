import { MAP_SIZE } from '../../../../engine/math.js';
import { surveySector } from '../../../campaign/deadWeight/survey.js';
import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import { resolveBuildingDef } from '../../../config.js';
import type { SimBuildingState, SimUnitState } from '../../../simulation.js';
import type { Field } from '../types.js';
import { spawnDetachmentFormation } from '../encounter.js';

export interface WarSite {
  readonly key: string;
  readonly cell: Cell;
  readonly team: number;
  readonly id: number;
  readonly kind: 'unit' | 'building';
  readonly role: 'protect' | 'target' | 'support' | 'hazard' | 'prize';
  readonly label: string;
}
export type WarActor = SimBuildingState | SimUnitState;
const cache = new WeakMap<Field, { source: string; sites: readonly WarSite[] }>();
// Only the serialized reference list is authoritative. The index is discarded on
// any mutation or load, including a checkpoint that predates a replacement site.
export function warSites(sim: Field): readonly WarSite[] {
  const source = sim.campaignRuntime?.getFlag('dw:sites');
  if (typeof source !== 'string') return [];
  const cached = cache.get(sim);
  if (cached?.source === source) return cached.sites;
  const sites = JSON.parse(source) as WarSite[];
  cache.set(sim, { source, sites });
  return sites;
}
export function bindSite(sim: Field, site: WarSite) {
  const rt = sim.campaignRuntime!;
  const sites = warSites(sim).filter((x) => x.key !== site.key);
  rt.setFlag('dw:sites', JSON.stringify([...sites, site]));
  rt.setFlag('dw:site:' + site.key, site.id);
  rt.setFlag('campaign:named_' + site.kind + ':' + site.id, site.label);
}
export function actor(sim: Field, site: WarSite): WarActor | undefined {
  const entity = site.kind === 'building' ? sim.buildingById.get(site.id) : sim.unitById.get(site.id);
  return entity && entity.hp > 0 ? entity : undefined;
}
export function spawnSiteBuilding(
  sim: Field,
  team: number,
  cell: Cell,
  type: string,
  tier = 1,
  slot = 0
): SimBuildingState {
  const def = resolveBuildingDef(type, sim.teams[team].faction);
  if (!def) throw new Error('Unknown installation ' + type);
  const { tx, tz } = sim.map.campaign.cells[cell].center;
  const w = def.w,
    h = def.h;
  const opts = { free: true, instant: true, ignoreInfluence: true, yardTier: tier };
  // Alternate quadrants instead of building a solid wall across the lane.
  const sx = slot % 2 === 0 ? -1 : 1,
    sz = slot % 4 < 2 ? -1 : 1;
  for (let radius = 2; radius <= 22; radius++) {
    for (let z = -radius; z <= radius; z++)
      for (let x = -radius; x <= radius; x++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== radius) continue;
        const bx = tx - x * sx - Math.floor(w / 2),
          bz = tz - z * sz - Math.floor(h / 2);
        if (bx < 1 || bz < 1 || bx + w >= MAP_SIZE || bz + h >= MAP_SIZE) continue;
        if (!sim.map.buildGrid[bz * MAP_SIZE + bx]) continue;
        if (!sim.canPlaceBuilding(team, type, bx, bz, opts)) continue;
        const b = sim.placeBuilding(team, type, bx, bz, opts);
        if (b) return b;
      }
  }
  throw new Error('No footprint for ' + type + ' at ' + cell + ' in ' + sim.campaignRuntime?.scenarioId);
}

export function group(sim: Field, team: number, cell: Cell, units: readonly string[], hold = false) {
  const p = sim.map.campaign.cells[cell].worldCenter;
  return spawnDetachmentFormation(sim, team, units, p.x, p.z, team ? Math.PI : 0, { holdPosition: hold });
}

export function sectorOf(sim: Field, x: number, z: number): Cell {
  return surveySector(sim.map, x, z) ?? 'C3';
}
