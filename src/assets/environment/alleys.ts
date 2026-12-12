import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { lanternRow } from './alleys/lantern.js';
import { salvageRow } from './alleys/salvage.js';
import { velvetRow } from './alleys/velvet.js';
import { loomRow } from './alleys/loom.js';
import { spiceRow } from './alleys/spice.js';

// Each row is ordered from the district landmark to two mid-rise lots,
// two low shops or houses, and finally an open-air fringe lot.
const rows = { lantern: lanternRow, salvage: salvageRow, velvet: velvetRow, loom: loomRow, spice: spiceRow };
export const alleys: Record<string, string[]> = Object.fromEntries(
  Object.entries(rows).map(([key, row]) => [key, Object.keys(row)])
);

export function buildAlleys(models: ModelMap<CpuMesh>): void {
  for (const row of Object.values(rows)) for (const [id, build] of Object.entries(row)) install(models, id, build);
}
