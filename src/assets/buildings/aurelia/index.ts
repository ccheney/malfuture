/**
 * Aurelia Directorate (`aurelia`) complete 27-building native-scale (`nativeScale: true`) catalog.
 *
 * All 27 models are authored directly from the authoritative Google Nano Banana 3 reference sheets
 * in `docs/art-references/buildings/aurelia/01_style_anchor.png` through `08_walls_and_defenses.png`.
 */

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
