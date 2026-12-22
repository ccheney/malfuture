/**
 * Glassbone Collective — Native Full-Footprint Building Pack (all 28 structures).
 *
 * Exports `buildGlassboneBuildings(ctx)` combining economy, production, tech/walls, and defenses,
 * directly authored against `docs/art-references/buildings/glassbone/01..08.png`.
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { createArchitecturePalette } from './palette.js';
import { buildGlassboneEconomy } from './economy.js';
import { buildGlassboneProduction } from './production.js';
import { buildGlassboneTechAndWalls } from './techAndWalls.js';
import { buildGlassboneDefenses } from './defenses.js';

export function buildGlassboneBuildings(ctx: BuildingBuilderContext): Record<string, ModelDef<CpuMesh>> {
  const pal = createArchitecturePalette(ctx.M);
  return {
    ...buildGlassboneEconomy(ctx, pal),
    ...buildGlassboneProduction(ctx, pal),
    ...buildGlassboneTechAndWalls(ctx, pal),
    ...buildGlassboneDefenses(ctx, pal),
  };
}
