import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { drive, haul } from './roadside/highway.js';
import { jet, coast } from './roadside/ports.js';
import { solar, barter, overlook } from './roadside/wayside.js';

// First model in each group is the landmark. Satellite lots use the same
// compact base so their visible silhouettes can change without moving a road.
const groups = { drive, haul, jet, coast, solar, barter, overlook };
export const roadsideTypes: Record<string, string[]> = Object.fromEntries(
  Object.entries(groups).map(([name, builders]) => [name, Object.keys(builders)])
);
export function buildRoadside(models: ModelMap<CpuMesh>): void {
  for (const builders of Object.values(groups)) {
    for (const [id, furnish] of Object.entries(builders)) {
      install(models, id, (m) => {
        m.foot(1.85, 1.85);
        furnish(m);
      });
    }
  }
}
