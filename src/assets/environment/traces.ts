import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { power, transit } from './traces/roads.js';
import { camp, flood } from './traces/trail.js';
import { rot, orchard } from './traces/groves.js';
import { anomaly } from './traces/anomaly.js';

// Each vignette is a single static mesh. Only its surroundings determine
// which group is sampled, so the scenery never needs a simulation identity.
const groups = { power, transit, camp, flood, rot, orchard, anomaly };

export const traceTypes: Record<string, string[]> = Object.fromEntries(
  Object.entries(groups).map(([name, traces]) => [name, Object.keys(traces)])
);

export function buildTraces(models: ModelMap<CpuMesh>): void {
  for (const traces of Object.values(groups)) {
    for (const [id, sculpt] of Object.entries(traces)) install(models, id, sculpt);
  }
}
