import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { transit, power, signal } from './reclamation/networks.js';
import { flood, habitat } from './reclamation/settlements.js';
import { waste, extract } from './reclamation/recovery.js';

// Each set starts at the tallest landmark and descends toward smaller satellites.
const sets = { transit, waste, power, flood, habitat, signal, extract };
export const relicTypes: Record<string, string[]> = Object.fromEntries(
  Object.entries(sets).map(([name, members]) => [name, Object.keys(members)])
);

export function buildReclamation(models: ModelMap<CpuMesh>): void {
  for (const members of Object.values(sets))
    for (const [id, build] of Object.entries(members)) install(models, id, build);
}
