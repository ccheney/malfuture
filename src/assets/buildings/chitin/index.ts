/**
 * Chitin Covenant — native models for all 28 structures.
 *
 * Art references
 *   - `docs/art-references/buildings/chitin/01_style_anchor.png`
 *   - `docs/art-references/buildings/chitin/02_yard_t1_t4.png`
 *   - `docs/art-references/buildings/chitin/03_refinery_t1_t3.png`
 *   - `docs/art-references/buildings/chitin/04_extractor_t1_t3.png`
 *   - `docs/art-references/buildings/chitin/05_factory_and_bays.png`
 *   - `docs/art-references/buildings/chitin/06_economy_storage.png`
 *   - `docs/art-references/buildings/chitin/07_orbital_tech_wonder.png`
 *   - `docs/art-references/buildings/chitin/08_walls_and_defenses.png`
 */

import type { CpuMesh, ModelDef } from '../../models.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { buildChitinEconomyBuildings } from './economy.js';
import { buildChitinProductionBuildings } from './production.js';
import { buildChitinTechAndWallBuildings } from './techAndWalls.js';
import { buildChitinDefenseBuildings } from './defenses.js';

export function buildChitinBuildings(ctx: BuildingBuilderContext): Record<string, ModelDef<CpuMesh>> {
  return {
    ...buildChitinEconomyBuildings(ctx),
    ...buildChitinProductionBuildings(ctx),
    ...buildChitinTechAndWallBuildings(ctx),
    ...buildChitinDefenseBuildings(ctx),
  };
}
