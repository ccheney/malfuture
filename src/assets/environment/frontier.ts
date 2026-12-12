import type { CpuMesh, ModelMap } from '../models.js';
import { install } from './workshop.js';
import { bees, wayfarer, resort } from './frontier/camps.js';
import { cloud, glass } from './frontier/relics.js';
import { symbiosis, night } from './frontier/wilds.js';

// Each set runs from its tallest landmark down to the edges of the clearing.
const clusters = { bees, wayfarer, cloud, resort, glass, symbiosis, night };
export const frontierTypes: Record<string, string[]> = Object.fromEntries(
  Object.entries(clusters).map(([key, assets]) => [key, Object.keys(assets)])
);
export function buildFrontier(models: ModelMap<CpuMesh>): void {
  for (const assets of Object.values(clusters))
    for (const [id, build] of Object.entries(assets)) install(models, id, build);
}
