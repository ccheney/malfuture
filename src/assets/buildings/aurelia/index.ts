/** All 28 Aurelia models, authored in the native tile scale from the eight building sheets. */
import type { CpuMesh, ModelDef } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { createAureliaPalette } from './palette.js';
import { buildAureliaEconomyBuildings } from './economy.js';
import { buildAureliaProductionBuildings } from './production.js';
import { buildAureliaTechAndWallBuildings } from './techAndWalls.js';
import { buildAureliaDefenseBuildings } from './defenses.js';

export function buildAureliaBuildings(ctx: BuildingBuilderContext): Record<string, ModelDef<CpuMesh>> {
  const palette = createAureliaPalette(ctx.M);
  return {
    ...buildAureliaEconomyBuildings(ctx, palette),
    ...buildAureliaProductionBuildings(ctx, palette),
    ...buildAureliaTechAndWallBuildings(ctx, palette),
    ...buildAureliaDefenseBuildings(ctx, palette),
  };
}
