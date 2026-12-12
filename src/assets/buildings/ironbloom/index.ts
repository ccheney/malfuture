/** Ironbloom native architecture. See docs/art-references/buildings/ironbloom. */

import type { CpuMesh, ModelDef } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { buildIronbloomDefenseBuildings } from './defenses.js';
import { buildIronbloomEconomyBuildings } from './economy.js';
import { createIronbloomPalette } from './palette.js';
import { buildIronbloomProductionBuildings } from './production.js';
import { buildIronbloomTechAndWallBuildings } from './techAndWalls.js';

export function buildIronbloomBuildings(ctx: BuildingBuilderContext): Record<string, ModelDef<CpuMesh>> {
  const palette = createIronbloomPalette(ctx.M);
  return {
    ...buildIronbloomEconomyBuildings(ctx, palette),
    ...buildIronbloomProductionBuildings(ctx, palette),
    ...buildIronbloomTechAndWallBuildings(ctx, palette),
    ...buildIronbloomDefenseBuildings(ctx, palette),
  };
}
