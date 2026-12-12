import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { wharf } from './industries/wharf.js';
import { foundry } from './industries/foundry.js';
import { circuit } from './industries/circuit.js';
import { transit } from './industries/transit.js';
import { server } from './industries/server.js';
import { radio } from './industries/radio.js';

// Each district runs from its signature landmark through two mid-rise blocks,
// two low shops and an outlying yard. Placement and mesh registration share IDs.
const districts = { wharf, foundry, circuit, transit, server, radio };
export const industries: Record<string, string[]> = Object.fromEntries(
  Object.entries(districts).map(([district, lots]) => [district, Object.keys(lots)])
);

export function buildIndustries(models: ModelMap<CpuMesh>): void {
  for (const lots of Object.values(districts)) {
    for (const [id, build] of Object.entries(lots)) install(models, id, build);
  }
}
