/**
 * Rustborn Nomads (`rustborn`) Native Full-Footprint 3D Building Suite (28 structures).
 *
 * Exports `buildRustbornBuildings(ctx)` returning all 28 native-scale (`nativeScale: true`)
 * procedural cel-shaded models referencing the authoritative Google Nano Banana 3 sheets
 * in `docs/art-references/buildings/rustborn/*.png`.
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { buildRustbornDefenses } from './defenses.js';
import { buildRustbornEconomy } from './economy.js';
import { createRustbornPalette } from './palette.js';
import { buildRustbornProduction } from './production.js';
import { buildRustbornTechAndWalls } from './techAndWalls.js';

export { createRustbornPalette, RUSTBORN_ART_REFS, RUSTBORN_FACTION, type RustbornPalette } from './palette.js';

export function buildRustbornBuildings(ctx: BuildingBuilderContext): Record<string, ModelDef<CpuMesh>> {
  const P = createRustbornPalette(ctx.M);
  return {
    ...buildRustbornEconomy(ctx, P),
    ...buildRustbornProduction(ctx, P),
    ...buildRustbornTechAndWalls(ctx, P),
    ...buildRustbornDefenses(ctx, P),
  };
}
